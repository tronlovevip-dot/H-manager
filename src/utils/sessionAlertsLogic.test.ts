import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSessionSystemNotificationPayload,
  mapToastCategoryToAlertType,
  resolveNotificationChannelDiagnostics,
  resolveNotificationDeepLinkTarget,
} from './sessionAlertsLogic';
import {
  buildManualQuickLoginToast,
  evaluateSessionToastThresholds,
  evaluateUnexpectedDisconnectExpiration,
} from './hudThemeLogic';
import { inspectPolledStatusBody } from './mikrotikGateway';

test('resolveNotificationChannelDiagnostics reports accurate channel state across Android and Web', () => {
  const androidGranted = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: true,
    androidNotificationsGranted: true,
    hasBrowserNotificationApi: true,
    browserPermission: 'default',
  });
  assert.equal(androidGranted.mode, 'android-native');
  assert.equal(androidGranted.permission, 'granted');
  assert.equal(androidGranted.canDeliverOsNotification, true);
  assert.equal(androidGranted.canRequestPermission, false);

  const androidDenied = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: true,
    androidNotificationsGranted: false,
    hasBrowserNotificationApi: false,
  });
  assert.equal(androidDenied.mode, 'android-native');
  assert.equal(androidDenied.permission, 'denied');
  assert.equal(androidDenied.canDeliverOsNotification, false);
  assert.equal(androidDenied.canRequestPermission, true);

  const webPrompt = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: false,
    hasBrowserNotificationApi: true,
    browserPermission: 'default',
  });
  assert.equal(webPrompt.mode, 'web-notification');
  assert.equal(webPrompt.permission, 'prompt');
  assert.equal(webPrompt.canDeliverOsNotification, false);
  assert.equal(webPrompt.canRequestPermission, true);

  const webGranted = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: false,
    hasBrowserNotificationApi: true,
    browserPermission: 'granted',
  });
  assert.equal(webGranted.mode, 'web-notification');
  assert.equal(webGranted.permission, 'granted');
  assert.equal(webGranted.canDeliverOsNotification, true);
  assert.equal(webGranted.canRequestPermission, false);

  const webDenied = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: false,
    hasBrowserNotificationApi: true,
    browserPermission: 'denied',
  });
  assert.equal(webDenied.mode, 'web-notification');
  assert.equal(webDenied.permission, 'denied');
  assert.equal(webDenied.canDeliverOsNotification, false);
  assert.equal(webDenied.canRequestPermission, false);

  const unsupported = resolveNotificationChannelDiagnostics({
    hasNativeAndroidBridge: false,
    hasBrowserNotificationApi: false,
  });
  assert.equal(unsupported.mode, 'in-app-only');
  assert.equal(unsupported.permission, 'unsupported');
  assert.equal(unsupported.canDeliverOsNotification, false);
});

test('buildSessionSystemNotificationPayload maps all balance and time alert categories cleanly', () => {
  assert.equal(mapToastCategoryToAlertType('QUOTA_LOW'), 'quota_low');
  assert.equal(mapToastCategoryToAlertType('QUOTA_EXHAUSTED'), 'quota_exhausted');
  assert.equal(mapToastCategoryToAlertType('TIME_EXPIRING'), 'time_expiring');
  assert.equal(mapToastCategoryToAlertType('TIME_EXPIRED'), 'time_expired');
  assert.equal(mapToastCategoryToAlertType('SYSTEM_NOTICE'), 'system_notice');

  const { newToasts } = evaluateSessionToastThresholds({
    remainBytes: 100 * 1024 * 1024,
    totalBytes: 1000 * 1024 * 1024,
    remainSeconds: 8 * 60,
    voucherCode: 'NITRO999',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: true,
    nowMillis: 1700000000000,
  });

  assert.equal(newToasts.length, 2);
  const quotaPayload = buildSessionSystemNotificationPayload(newToasts[0]);
  assert.equal(quotaPayload.alertType, 'quota_low');
  assert.equal(quotaPayload.severity, 'warning');
  assert.equal(quotaPayload.tag, 'nitro-alert-quota_low');
  assert.equal(quotaPayload.requireInteraction, false);
  assert.ok(quotaPayload.title.includes('10%'));

  const timePayload = buildSessionSystemNotificationPayload(newToasts[1]);
  assert.equal(timePayload.alertType, 'time_expiring');
  assert.equal(timePayload.severity, 'warning');
  assert.equal(timePayload.tag, 'nitro-alert-time_expiring');
  assert.ok(timePayload.body.includes('8 دقيقة'));
});

test('evaluateSessionToastThresholds honors exact percentage, time-only cards, and quota-only cards without false positives', () => {
  // 1. Small card with 120 MB remaining out of 200 MB (60%): must NOT trigger at 20% threshold (no 150MB hardcode!)
  const smallCardHealthy = evaluateSessionToastThresholds({
    remainBytes: 120 * 1024 * 1024,
    totalBytes: 200 * 1024 * 1024,
    remainSeconds: 45 * 60,
    voucherCode: 'SMALL200',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: true,
  });
  assert.equal(smallCardHealthy.newToasts.length, 0);

  // 2. Time-only unlimited-data card (bytesIn > 0, remainBytes = 0, hasDataQuota = false):
  // MUST emit TIME_EXPIRING and MUST NOT false-fire QUOTA_EXHAUSTED!
  const timeOnlyCard = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: 250 * 1024 * 1024,
    remainSeconds: 10 * 60,
    voucherCode: 'TIMEONLY',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: false,
    hasTimeLimit: true,
  });
  assert.deepEqual(
    timeOnlyCard.newToasts.map((t) => t.category),
    ['TIME_EXPIRING']
  );

  // 3. Quota-only unlimited-time card (hasTimeLimit = false, remainSeconds = 0):
  // MUST emit QUOTA_LOW and MUST NOT false-fire TIME_EXPIRED!
  const quotaOnlyCard = evaluateSessionToastThresholds({
    remainBytes: 150 * 1024 * 1024,
    totalBytes: 1000 * 1024 * 1024,
    remainSeconds: 0,
    voucherCode: 'QUOTAONLY',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: false,
  });
  assert.deepEqual(
    quotaOnlyCard.newToasts.map((t) => t.category),
    ['QUOTA_LOW']
  );

  // 4. Exhausted finite balance & expired finite time emit critical notifications
  const exhausted = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: 500 * 1024 * 1024,
    remainSeconds: 0,
    voucherCode: 'DONE01',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: true,
  });
  assert.deepEqual(
    exhausted.newToasts.map((t) => t.category),
    ['QUOTA_EXHAUSTED', 'TIME_EXPIRED']
  );
  assert.equal(
    buildSessionSystemNotificationPayload(exhausted.newToasts[0]).requireInteraction,
    true
  );

  // 5. Re-running with returned triggeredKeys produces zero duplicate alerts
  const deduped = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: 500 * 1024 * 1024,
    remainSeconds: 0,
    voucherCode: 'DONE01',
    triggeredKeys: exhausted.nextTriggeredKeys,
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: true,
  });
  assert.equal(deduped.newToasts.length, 0);
});

test('End-to-end Android Kotlin and Web notification bridge contracts are wired for balance & time alerts', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const androidRoot = path.resolve(
    process.cwd(),
    'app/src/main/java/com/nitro/hotspot'
  );

  const sessionDomain = fs.readFileSync(
    path.join(srcRoot, 'state/useHotspotSessionDomain.ts'),
    'utf8'
  );
  assert.ok(sessionDomain.includes('AndroidBridge.dispatchSessionOsNotification'));
  assert.ok(sessionDomain.includes('AndroidBridge.syncLiveHotspotTelemetry'));
  assert.ok(sessionDomain.includes('hasDataQuota'));
  assert.ok(!sessionDomain.includes("if (!session.loggedIn || screen !== 'status') return;"));

  const webBridge = fs.readFileSync(
    path.join(androidRoot, 'web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridge.includes('fun showSessionAlertNotification'));
  assert.ok(webBridge.includes('fun syncLiveHotspotTelemetryJson'));
  assert.ok(webBridge.includes('quotaAlertEnabled'));
  assert.ok(webBridge.includes('minThresholdMb'));

  const notificationHelper = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  assert.ok(notificationHelper.includes('fun notifySessionAlert'));
  assert.ok(notificationHelper.includes('VISIBILITY_PUBLIC'));

  const usageWorker = fs.readFileSync(
    path.join(androidRoot, 'alerts/UsageAlertWorker.kt'),
    'utf8'
  );
  assert.ok(usageWorker.includes('pollRouterStatusOnce'));
  assert.ok(usageWorker.includes('isQuotaAlertEnabled'));
  assert.ok(usageWorker.includes('config.quotaAlertEnabled || config.timeAlertEnabled'));

  const mikrotikRepo = fs.readFileSync(
    path.join(androidRoot, 'data/repository/MikrotikUsageRepository.kt'),
    'utf8'
  );
  assert.ok(mikrotikRepo.includes('fun updateLiveStatusFromWeb'));
  assert.ok(mikrotikRepo.includes('fun clearLiveStatus'));
  assert.ok(mikrotikRepo.includes('TRANSPORT_WIFI'));

  const usageMath = fs.readFileSync(
    path.join(androidRoot, 'utils/UsageAnalyticsMath.kt'),
    'utf8'
  );
  assert.ok(!usageMath.includes('loggedIn = loggedIn && username.isNotBlank()'));
});

test('buildSessionSystemNotificationPayload assigns targetRoute accurately for balance vs time alerts', () => {
  const { newToasts } = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: 500 * 1024 * 1024,
    remainSeconds: 0,
    voucherCode: 'ROUTE01',
    triggeredKeys: [],
    quotaWarningPercent: 20,
    timeWarningMinutes: 15,
    hasDataQuota: true,
    hasTimeLimit: true,
  });

  const quotaExhaustedPayload = buildSessionSystemNotificationPayload(newToasts[0]);
  assert.equal(quotaExhaustedPayload.alertType, 'quota_exhausted');
  assert.equal(quotaExhaustedPayload.targetRoute, 'quick-login');

  const timeExpiredPayload = buildSessionSystemNotificationPayload(newToasts[1]);
  assert.equal(timeExpiredPayload.alertType, 'time_expired');
  assert.equal(timeExpiredPayload.targetRoute, 'quick-login');

  const systemNoticePayload = buildSessionSystemNotificationPayload({
    id: 'sys-1',
    category: 'SYSTEM_NOTICE',
    severity: 'info',
    titleAr: 'إشعار النظام',
    messageAr: 'تحديث روتيني',
    badgeEn: 'SYSTEM NOTICE',
    createdAtMillis: Date.now(),
  });
  assert.equal(systemNoticePayload.targetRoute, 'home');
});

test('resolveNotificationDeepLinkTarget routes app usage and balance depletion notifications to Consumption Apps tab', () => {
  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'app_data_usage',
      packageName: 'com.google.android.youtube',
    }),
    {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'apps',
      highlightPackageName: 'com.google.android.youtube',
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'app-usage',
      alertType: 'quota_low',
    }),
    {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'apps',
      highlightPackageName: undefined,
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      alertType: 'quota_exhausted',
      packageName: '__nitro_quota__',
    }),
    {
      portalRoute: 'home',
      openQuickLogin: true,
      quickLoginReason: 'quota_exhausted',
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'quick_login',
      alertType: 'time_expired',
    }),
    {
      portalRoute: 'home',
      openQuickLogin: true,
      quickLoginReason: 'time_expired',
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      packageName: 'com.whatsapp',
    }),
    {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'apps',
      highlightPackageName: 'com.whatsapp',
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'usage_analytics',
      alertType: 'time_expiring',
    }),
    {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'all',
    }
  );

  assert.deepEqual(resolveNotificationDeepLinkTarget({ route: 'luck_games' }), {
    portalRoute: 'games',
  });
  assert.deepEqual(resolveNotificationDeepLinkTarget({ route: 'support_chat' }), {
    portalRoute: 'chat',
  });
  assert.deepEqual(resolveNotificationDeepLinkTarget({ route: 'home' }), {
    portalRoute: 'home',
  });
  assert.equal(resolveNotificationDeepLinkTarget(null), null);
  assert.equal(resolveNotificationDeepLinkTarget({ route: 'unknown_route' }), null);
});

test('Android and Web notification tap deep-link contracts preserve cold-start taps and highlight target apps', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const androidRoot = path.resolve(
    process.cwd(),
    'app/src/main/java/com/nitro/hotspot'
  );

  const mainActivity = fs.readFileSync(
    path.join(androidRoot, 'MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivity.includes('__NITRO_PENDING_DEEP_LINK__'));
  assert.ok(mainActivity.includes('nitro:deep-link'));
  assert.ok(mainActivity.includes('dispatchPendingDeepLink()'));

  const notificationHelper = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  assert.ok(notificationHelper.includes('NitroRoutes.APP_DATA_USAGE'));
  assert.ok(notificationHelper.includes('EXTRA_OPEN_APP_PACKAGE'));

  const androidBridge = fs.readFileSync(
    path.join(srcRoot, 'utils/androidBridge.ts'),
    'utf8'
  );
  assert.ok(androidBridge.includes('notif.onclick'));
  assert.ok(androidBridge.includes("new CustomEvent('nitro:deep-link'"));

  const portalPreview = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );
  assert.ok(portalPreview.includes('resolveNotificationDeepLinkTarget'));
  assert.ok(portalPreview.includes('pendingDeepLink'));
  assert.ok(portalPreview.includes('highlightedAppPackage'));
  assert.ok(portalPreview.includes('highlightedPackageName={highlightedAppPackage}'));

  const consumptionHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ConsumptionHubView.tsx'),
    'utf8'
  );
  assert.ok(consumptionHub.includes('highlightedPackageName'));

  const appDataUsage = fs.readFileSync(
    path.join(srcRoot, 'components/portal/AppDataUsageView.tsx'),
    'utf8'
  );
  assert.ok(appDataUsage.includes('data-highlighted'));
  assert.ok(appDataUsage.includes('app-alert-highlight-'));

  const hudThemeCss = fs.readFileSync(
    path.join(srcRoot, 'styles/hudTheme.css'),
    'utf8'
  );
  assert.ok(hudThemeCss.includes('.hud-subpanel[data-highlighted="true"]'));
  assert.ok(hudThemeCss.includes('.dark .hud-subpanel[data-highlighted="true"]'));
});

test('Web Notification.onclick dispatches nitro:deep-link targeting App Usage and closes the notification', async () => {
  const listeners = new Map<string, Array<(ev: { detail?: unknown }) => void>>();
  let focused = false;
  const createdNotifications: Array<{
    title: string;
    options?: NotificationOptions;
    onclick: (() => void) | null;
    closed: boolean;
    close: () => void;
  }> = [];

  class MockNotification {
    static permission = 'granted';
    title: string;
    options?: NotificationOptions;
    onclick: (() => void) | null = null;
    closed = false;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.options = options;
      createdNotifications.push(this);
    }
    close() {
      this.closed = true;
    }
  }

  class MockCustomEvent {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevCustomEvent = (globalThis as Record<string, unknown>).CustomEvent;

  const mockWindow = {
    Notification: MockNotification,
    focus: () => {
      focused = true;
    },
    addEventListener: (type: string, cb: (ev: { detail?: unknown }) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
    dispatchEvent: (ev: { type: string; detail?: unknown }) => {
      const list = listeners.get(ev.type) ?? [];
      for (const cb of list) cb(ev);
      return true;
    },
  };

  (globalThis as Record<string, unknown>).window = mockWindow;
  (globalThis as Record<string, unknown>).CustomEvent = MockCustomEvent;

  try {
    const { AndroidBridge } = await import('./androidBridge');
    const dispatchedDetails: Array<{ route?: string; alertType?: string }> = [];
    mockWindow.addEventListener('nitro:deep-link', (ev) => {
      dispatchedDetails.push(ev.detail as { route?: string; alertType?: string });
    });

    const delivered = await AndroidBridge.dispatchSessionOsNotification({
      id: 'quota-low-click-test',
      category: 'QUOTA_LOW',
      severity: 'warning',
      titleAr: 'تنبيه: استهلاك مرتفع للرصيد',
      messageAr: 'تبقى 15% فقط من باقة الإنترنت.',
      badgeEn: 'QUOTA 15% LOW',
      createdAtMillis: Date.now(),
    });

    assert.equal(delivered, true);
    assert.equal(createdNotifications.length, 1);
    const created = createdNotifications[0];
    assert.equal(typeof created.onclick, 'function');

    created.onclick?.();

    assert.equal(focused, true);
    assert.equal(created.closed, true);
    assert.deepEqual(dispatchedDetails, [
      { route: 'app-usage', alertType: 'quota_low' },
    ]);
    assert.deepEqual(resolveNotificationDeepLinkTarget(dispatchedDetails[0]), {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'apps',
      highlightPackageName: undefined,
    });
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    if (prevCustomEvent === undefined) {
      delete (globalThis as Record<string, unknown>).CustomEvent;
    } else {
      (globalThis as Record<string, unknown>).CustomEvent = prevCustomEvent;
    }
  }
});

test('QUOTA_EXHAUSTED and TIME_EXPIRED notices display consumed data, duration expired label, and enable Quick Login', () => {
  const consumedBytes = 750 * 1024 * 1024;
  const { newToasts } = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: consumedBytes,
    consumedBytes,
    remainSeconds: 0,
    voucherCode: 'EXP1234',
    triggeredKeys: [],
    hasDataQuota: true,
    hasTimeLimit: true,
    nowMillis: 1700000100000,
  });

  assert.equal(newToasts.length, 2);
  const quotaToast = newToasts[0];
  assert.equal(quotaToast.category, 'QUOTA_EXHAUSTED');
  assert.equal(quotaToast.quickLoginEnabled, true);
  assert.ok(quotaToast.metricBadge?.includes('تم استهلاك 750 ميجابايت'));
  assert.ok(quotaToast.messageAr.includes('750 ميجابايت'));
  assert.ok(quotaToast.messageAr.includes('الدخول السريع'));

  const timeToast = newToasts[1];
  assert.equal(timeToast.category, 'TIME_EXPIRED');
  assert.equal(timeToast.quickLoginEnabled, true);
  assert.ok(timeToast.titleAr.includes('انتهت المدة'));
  assert.ok(timeToast.metricBadge?.includes('انتهت المدة'));
  assert.ok(timeToast.metricBadge?.includes('750 ميجابايت'));

  // Time-only card (bytesIn+out consumed 512MB, no finite data quota) still reports "انتهت المدة" + consumed amount
  const timeOnlyExpired = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes: 512 * 1024 * 1024,
    consumedBytes: 512 * 1024 * 1024,
    remainSeconds: 0,
    voucherCode: 'TIMEONLY99',
    triggeredKeys: [],
    hasDataQuota: false,
    hasTimeLimit: true,
    nowMillis: 1700000200000,
  });
  assert.equal(timeOnlyExpired.newToasts.length, 1);
  assert.equal(timeOnlyExpired.newToasts[0].category, 'TIME_EXPIRED');
  assert.ok(timeOnlyExpired.newToasts[0].metricBadge?.includes('انتهت المدة'));
  assert.ok(timeOnlyExpired.newToasts[0].metricBadge?.includes('512 ميجابايت'));

  // Manual quick login fallback toast preserves requested expiration reason
  const manualTimeToast = buildManualQuickLoginToast({
    reason: 'time_expired',
    consumedBytes: 120 * 1024 * 1024,
    voucherCode: 'TIMEONLY99',
  });
  assert.equal(manualTimeToast.category, 'TIME_EXPIRED');
  assert.equal(manualTimeToast.quickLoginEnabled, true);
  assert.ok(manualTimeToast.metricBadge?.includes('انتهت المدة'));
});

test('evaluateUnexpectedDisconnectExpiration preserves last-known consumed bytes and deduplicates router drops', () => {
  const dropQuota = evaluateUnexpectedDisconnectExpiration({
    voucherCode: 'DROP55',
    consumedBytes: 2 * 1024 * 1024 * 1024,
    remainBytes: 1024 * 1024,
    hasDataQuota: true,
    hasTimeLimit: false,
    remainSeconds: 0,
    expirationHint: 'quota',
    triggeredKeys: [],
    nowMillis: 1700000300000,
  });

  assert.equal(dropQuota.newToasts.length, 1);
  assert.equal(dropQuota.newToasts[0].category, 'QUOTA_EXHAUSTED');
  assert.equal(dropQuota.newToasts[0].quickLoginEnabled, true);
  assert.ok(dropQuota.newToasts[0].metricBadge?.includes('2.00 جيجابايت'));

  // Second poll with same triggeredKeys emits zero duplicate notices
  const deduped = evaluateUnexpectedDisconnectExpiration({
    voucherCode: 'DROP55',
    consumedBytes: 2 * 1024 * 1024 * 1024,
    remainBytes: 1024 * 1024,
    hasDataQuota: true,
    hasTimeLimit: false,
    remainSeconds: 0,
    expirationHint: 'quota',
    triggeredKeys: dropQuota.nextTriggeredKeys,
    nowMillis: 1700000305000,
  });
  assert.equal(deduped.newToasts.length, 0);

  // Router disconnect triggered by time limit reports "انتهت المدة"
  const dropTime = evaluateUnexpectedDisconnectExpiration({
    voucherCode: 'DROPTIME',
    consumedBytes: 400 * 1024 * 1024,
    remainBytes: 0,
    hasDataQuota: false,
    hasTimeLimit: true,
    remainSeconds: 15,
    expirationHint: 'time',
    triggeredKeys: [],
  });
  assert.equal(dropTime.newToasts.length, 1);
  assert.equal(dropTime.newToasts[0].category, 'TIME_EXPIRED');
  assert.ok(dropTime.newToasts[0].metricBadge?.includes('انتهت المدة'));
  assert.ok(dropTime.newToasts[0].metricBadge?.includes('400 ميجابايت'));
});

test('inspectPolledStatusBody distinguishes explicit MikroTik logout and expiration limits from active sessions', () => {
  const loggedOutJson = inspectPolledStatusBody(
    JSON.stringify({ logged_in: false, error: 'uptime limit reached' })
  );
  assert.equal(loggedOutJson.snapshot, null);
  assert.equal(loggedOutJson.explicitlyLoggedOut, true);
  assert.equal(loggedOutJson.expirationErrorHint, 'time');

  const loginHtml = inspectPolledStatusBody(
    '<html><body><form name="login" action="/login"><input name="username"/><div class="err">traffic limit reached</div></form></body></html>'
  );
  assert.equal(loginHtml.snapshot, null);
  assert.equal(loginHtml.explicitlyLoggedOut, true);
  assert.equal(loginHtml.expirationErrorHint, 'quota');
});

test('Android Kotlin expiration and Quick Login deep-link contracts are wired end-to-end', () => {
  const androidRoot = path.resolve(
    process.cwd(),
    'app/src/main/java/com/nitro/hotspot'
  );
  const helper = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.join(androidRoot, 'MainActivity.kt'),
    'utf8'
  );
  const usageWorker = fs.readFileSync(
    path.join(androidRoot, 'alerts/UsageAlertWorker.kt'),
    'utf8'
  );
  const smartEngine = fs.readFileSync(
    path.join(androidRoot, 'alerts/SmartAlertEngine.kt'),
    'utf8'
  );

  assert.ok(helper.includes('ROUTE_QUICK_LOGIN = "quick_login"'));
  assert.ok(helper.includes('EXTRA_ALERT_TYPE = "nitro_alert_type"'));
  assert.ok(mainActivity.includes('EXTRA_ALERT_TYPE'));
  assert.ok(mainActivity.includes('put("alertType", alertType)'));
  assert.ok(!usageWorker.includes('if (config.quotaAlertEnabled && liveStatus.remainBytes > 0L'));
  assert.ok(usageWorker.includes('!liveStatus.hasUnlimitedDataExplicit'));
  assert.ok(usageWorker.includes('!liveStatus.hasUnlimitedTimeExplicit'));
  assert.ok(usageWorker.includes('evaluateUnexpectedDisconnectExpiration'));
  assert.ok(smartEngine.includes('__nitro_quota_exhausted__'));
  assert.ok(smartEngine.includes('__nitro_time_expired__'));
});

test('resolveNotificationDeepLinkTarget routes portal_login and captive_portal notifications directly to smart voucher home screen', () => {
  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'portal_login',
      alertType: 'captive_portal',
    }),
    {
      portalRoute: 'home',
      openPortalLogin: true,
    }
  );

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({
      route: 'captive_portal',
    }),
    {
      portalRoute: 'home',
      openPortalLogin: true,
    }
  );
});

test('NITRO Captive Portal Android native, Manifest, Bridge, and Web contracts are wired end-to-end', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const appMainRoot = path.resolve(process.cwd(), 'app/src/main');
  const androidRoot = path.join(appMainRoot, 'java/com/nitro/hotspot');

  const manifest = fs.readFileSync(path.join(appMainRoot, 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifest.includes('android.net.conn.CAPTIVE_PORTAL'));
  assert.ok(manifest.includes('android:host="portal-login"'));
  assert.ok(manifest.includes('android:scheme="nitrohotspot"'));

  const portalManager = fs.readFileSync(
    path.join(androidRoot, 'network/NitroCaptivePortalManager.kt'),
    'utf8'
  );
  assert.ok(portalManager.includes('TRANSPORT_WIFI'));
  assert.ok(portalManager.includes('NET_CAPABILITY_VALIDATED'));
  assert.ok(portalManager.includes('fun attachIncomingPortalIntent'));
  assert.ok(portalManager.includes('fun completeValidationAfterAuth'));
  assert.ok(portalManager.includes('fun cancelActivePortalSession'));

  const systemBridge = fs.readFileSync(
    path.join(androidRoot, 'utils/AndroidSystemBridge.kt'),
    'utf8'
  );
  assert.ok(systemBridge.includes('fun findTargetWifiNetwork'));
  assert.ok(systemBridge.includes('fun reportCaptivePortalValidated'));
  assert.ok(systemBridge.includes('reportCaptivePortalDismissed'));
  assert.ok(systemBridge.includes('reportNetworkConnectivity(wifiNetwork, true)'));
  assert.ok(systemBridge.includes('probeMikrotikCaptivePortalOverWifi'));

  const webBridge = fs.readFileSync(
    path.join(androidRoot, 'web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridge.includes('fun getCaptivePortalStateJson'));
  assert.ok(webBridge.includes('fun recheckCaptivePortal'));
  assert.ok(webBridge.includes('fun cancelCaptivePortalSession'));
  assert.ok(webBridge.includes('completeValidationAfterAuth()'));

  const helper = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  assert.ok(helper.includes('ROUTE_PORTAL_LOGIN = "portal_login"'));
  assert.ok(helper.includes('fun notifyCaptivePortalSignIn'));
  assert.ok(helper.includes('fun cancelCaptivePortalNotification'));

  const mainActivity = fs.readFileSync(
    path.join(androidRoot, 'MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivity.includes('handleCaptivePortalIntent'));
  assert.ok(mainActivity.includes('nitro:captive-portal-state'));
  assert.ok(mainActivity.includes('skipSplash=1'));

  const portalPreview = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );
  assert.ok(portalPreview.includes('openPortalLogin'));
  assert.ok(portalPreview.includes('captive-portal-login-banner'));
  assert.ok(portalPreview.includes('captive-portal-retry-banner'));
});

test('evaluateUnexpectedDisconnectExpiration ignores disconnects on open unlimited vouchers when no limit was hit', () => {
  const res = evaluateUnexpectedDisconnectExpiration({
    voucherCode: 'OPEN_UNL',
    consumedBytes: 250 * 1024 * 1024,
    remainBytes: 0,
    hasDataQuota: false,
    hasTimeLimit: false,
    remainSeconds: 0,
    expirationHint: null,
    triggeredKeys: [],
    nowMillis: 1_700_000_500_000,
  });
  assert.equal(res.newToasts.length, 0);
});

test('NitroNotificationHelper implements notifySupportMessage and notifyMultiUseOwnerAlert required by NitroFirebaseMessagingService', () => {
  const androidRoot = path.resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot');
  const helper = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  const fcmService = fs.readFileSync(
    path.join(androidRoot, 'alerts/NitroFirebaseMessagingService.kt'),
    'utf8'
  );

  assert.ok(fcmService.includes('NitroNotificationHelper.notifySupportMessage('));
  assert.ok(fcmService.includes('NitroNotificationHelper.notifyMultiUseOwnerAlert('));

  assert.ok(helper.includes('fun notifySupportMessage('));
  assert.ok(helper.includes('messageId: String'));
  assert.ok(helper.includes('actorName: String'));
  assert.ok(helper.includes('NitroRoutes.SUPPORT_CHAT'));

  assert.ok(helper.includes('fun notifyMultiUseOwnerAlert('));
  assert.ok(helper.includes('incidentId: String'));
  assert.ok(helper.includes('voucherMasked: String'));
  assert.ok(helper.includes('ROUTE_MULTI_USE = "multi_use"'));

  assert.deepEqual(
    resolveNotificationDeepLinkTarget({ route: 'multi_use', alertType: 'multi_use_alert' }),
    { portalRoute: 'voucher-protection', openMultiUseSection: true }
  );
  assert.deepEqual(
    resolveNotificationDeepLinkTarget({ route: 'support_chat', alertType: 'support_message' }),
    { portalRoute: 'chat' }
  );
});





