import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LIVE_NOTIFICATION_GATEWAY,
  DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS,
  LIVE_PING_BASE_INTERVAL_MS,
  LIVE_PING_INITIAL_STAGGER_MAX_MS,
  LIVE_PING_MAX_BACKOFF_MS,
  LIVE_PING_SCREEN_OFF_INTERVAL_MS,
  computeInitialStaggerDelayMs,
  computeLiveConsumedPercent,
  computeNextPingDelayMs,
  evaluateLiveConnectionHealth,
  formatArabicDaysCount,
  formatLiveConsumedPercentLabel,
  formatLivePingLabel,
  formatLiveRemainBytesLabel,
  formatLiveSessionTimeLeftLabel,
  formatLiveSpeedProfileLabel,
  getLiveConnectionHealthPresentation,
  getRuntimeStateSummaryAr,
  normalizeSmartLiveNotificationSettings,
  resolveLiveCardValidityLabel,
  resolveLiveMonitorRuntimeState,
  sanitizeGatewayHost,
  sanitizeNotificationSpeedProfile,
  sanitizeNotificationVoucherCode,
} from './liveNotificationLogic';
import {
  loadSmartLiveNotificationSettings,
  saveSmartLiveNotificationSettings,
  type StorageLike,
} from './androidBridge';
import { resolveNotificationDeepLinkTarget } from './sessionAlertsLogic';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('evaluateLiveConnectionHealth combines Wi-Fi, session, and Ping without ever logging out on Ping timeout', () => {
  // Stable connection
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: 14,
      consecutivePingFailures: 0,
    }),
    'CONNECTED'
  );

  // High latency >= 150ms -> UNSTABLE
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: 185,
      consecutivePingFailures: 0,
    }),
    'UNSTABLE'
  );

  // 1 Ping timeout -> UNSTABLE (never DISCONNECTED)
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: null,
      consecutivePingFailures: 1,
    }),
    'UNSTABLE'
  );

  // 2+ consecutive Ping timeouts -> GATEWAY_UNREACHABLE (never DISCONNECTED / never logout)
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: null,
      consecutivePingFailures: 2,
    }),
    'GATEWAY_UNREACHABLE'
  );
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: null,
      consecutivePingFailures: 7,
    }),
    'GATEWAY_UNREACHABLE'
  );

  // Ping disabled while logged in on Wi-Fi -> CONNECTED
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: false,
      pingMs: null,
      consecutivePingFailures: 4,
    }),
    'CONNECTED'
  );

  // Checking state
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: null,
      consecutivePingFailures: 0,
      isChecking: true,
    }),
    'CHECKING'
  );

  // First reading pending
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: null,
      consecutivePingFailures: 0,
    }),
    'CHECKING'
  );

  // Wi-Fi disconnected -> DISCONNECTED
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: false,
      hotspotLoggedIn: true,
      pingEnabled: true,
      pingMs: 12,
      consecutivePingFailures: 0,
    }),
    'DISCONNECTED'
  );

  // Hotspot not logged in -> DISCONNECTED
  assert.equal(
    evaluateLiveConnectionHealth({
      wifiConnected: true,
      hotspotLoggedIn: false,
      pingEnabled: true,
      pingMs: 12,
      consecutivePingFailures: 0,
    }),
    'DISCONNECTED'
  );
});

test('resolveLiveMonitorRuntimeState reports truthful runtime state and never marks PERMISSION_DENIED as active', () => {
  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: false,
      enabled: true,
      permissionGranted: true,
      wifiConnected: true,
      hotspotLoggedIn: true,
    }),
    'UNSUPPORTED_WEB'
  );

  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: true,
      enabled: false,
      permissionGranted: true,
      wifiConnected: true,
      hotspotLoggedIn: true,
    }),
    'DISABLED'
  );

  // Permission denied MUST NOT report ACTIVE even when logged in on Wi-Fi
  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: true,
      enabled: true,
      permissionGranted: false,
      wifiConnected: true,
      hotspotLoggedIn: true,
    }),
    'PERMISSION_DENIED'
  );

  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: true,
      enabled: true,
      permissionGranted: true,
      wifiConnected: true,
      hotspotLoggedIn: false,
    }),
    'WAITING_LOGIN'
  );

  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: true,
      enabled: true,
      permissionGranted: true,
      wifiConnected: false,
      hotspotLoggedIn: true,
    }),
    'PAUSED_NO_WIFI'
  );

  assert.equal(
    resolveLiveMonitorRuntimeState({
      supported: true,
      enabled: true,
      permissionGranted: true,
      wifiConnected: true,
      hotspotLoggedIn: true,
    }),
    'ACTIVE'
  );
});

test('150-client scalability math distributes initial stagger evenly and applies backoff + screen-off throttling', () => {
  const buckets = [0, 0, 0, 0];
  for (let i = 1; i <= 150; i += 1) {
    const delay = computeInitialStaggerDelayMs(`nitro-android-device-${i}-hw`);
    assert.ok(
      delay >= 0 && delay < LIVE_PING_INITIAL_STAGGER_MAX_MS,
      `Delay out of range: ${delay}`
    );
    buckets[Math.floor(delay / 1_000)] += 1;
  }
  // Ensure deterministic and reasonably distributed across all 4 seconds (no thundering herd)
  for (const count of buckets) {
    assert.ok(count >= 15, `Expected spread across all 4 stagger buckets, got ${JSON.stringify(buckets)}`);
  }
  assert.equal(
    computeInitialStaggerDelayMs('nitro-android-device-42-hw'),
    computeInitialStaggerDelayMs('nitro-android-device-42-hw')
  );

  // Base 10s interval with zero jitter
  assert.equal(
    computeNextPingDelayMs({
      consecutiveFailures: 0,
      screenInteractive: true,
      jitterUnit: 0,
    }),
    LIVE_PING_BASE_INTERVAL_MS
  );

  // Failure backoff escalates 12s -> 18s -> 30s
  const f1 = computeNextPingDelayMs({
    consecutiveFailures: 1,
    screenInteractive: true,
    jitterUnit: 0,
  });
  const f2 = computeNextPingDelayMs({
    consecutiveFailures: 2,
    screenInteractive: true,
    jitterUnit: 0,
  });
  const f3 = computeNextPingDelayMs({
    consecutiveFailures: 3,
    screenInteractive: true,
    jitterUnit: 0,
  });
  assert.equal(f1, 12_000);
  assert.equal(f2, 18_000);
  assert.equal(f3, LIVE_PING_MAX_BACKOFF_MS);

  // Screen off or battery saver throttles to ~30s
  assert.equal(
    computeNextPingDelayMs({
      consecutiveFailures: 0,
      screenInteractive: false,
      jitterUnit: 0,
    }),
    LIVE_PING_SCREEN_OFF_INTERVAL_MS
  );
  assert.equal(
    computeNextPingDelayMs({
      consecutiveFailures: 0,
      screenInteractive: true,
      powerSaveMode: true,
      jitterUnit: 0,
    }),
    LIVE_PING_SCREEN_OFF_INTERVAL_MS
  );
});

test('telemetry formatters and card validity handle real data and missing fields honestly', () => {
  assert.equal(sanitizeGatewayHost('http://10.0.0.1/status'), '10.0.0.1');
  assert.equal(sanitizeGatewayHost('192.168.88.1:80'), '192.168.88.1');
  assert.equal(sanitizeGatewayHost('invalid-host'), DEFAULT_LIVE_NOTIFICATION_GATEWAY);
  assert.equal(sanitizeGatewayHost('999.0.0.1'), DEFAULT_LIVE_NOTIFICATION_GATEWAY);

  assert.equal(
    formatLivePingLabel({
      pingEnabled: false,
      wifiConnected: true,
      pingMs: 12,
      consecutiveFailures: 0,
    }),
    'معطّل'
  );
  assert.equal(
    formatLivePingLabel({
      pingEnabled: true,
      wifiConnected: false,
      pingMs: 12,
      consecutiveFailures: 0,
    }),
    'غير متصل'
  );
  assert.equal(
    formatLivePingLabel({
      pingEnabled: true,
      wifiConnected: true,
      pingMs: null,
      consecutiveFailures: 2,
    }),
    'لا يستجيب'
  );
  assert.equal(
    formatLivePingLabel({
      pingEnabled: true,
      wifiConnected: true,
      pingMs: 18,
      consecutiveFailures: 0,
    }),
    '18 ms'
  );
  assert.equal(
    formatLivePingLabel({
      pingEnabled: true,
      wifiConnected: true,
      pingMs: null,
      consecutiveFailures: 0,
    }),
    'جارٍ القياس'
  );

  assert.equal(formatLiveRemainBytesLabel({ remainBytes: null, hasDataQuota: true }), 'غير متوفر');
  assert.equal(formatLiveRemainBytesLabel({ remainBytes: 0, hasDataQuota: false }), 'غير محدود');
  assert.equal(formatLiveRemainBytesLabel({ remainBytes: 0, hasDataQuota: true }), '0 B');
  assert.equal(
    formatLiveRemainBytesLabel({ remainBytes: 2.5 * 1024 * 1024 * 1024, hasDataQuota: true }),
    '2.5 GB'
  );
  assert.equal(
    formatLiveRemainBytesLabel({ remainBytes: 420 * 1024 * 1024, hasDataQuota: true }),
    '420 MB'
  );

  assert.equal(formatLiveSessionTimeLeftLabel({ timeLeftSeconds: 3600, hasTimeLimit: false }), 'مفتوح');
  assert.equal(
    formatLiveSessionTimeLeftLabel({ timeLeftSeconds: null, hasTimeLimit: false, telemetryKnown: false }),
    'غير متوفر'
  );
  assert.equal(formatLiveSessionTimeLeftLabel({ timeLeftSeconds: null, hasTimeLimit: true }), 'غير متوفر');
  assert.equal(formatLiveSessionTimeLeftLabel({ timeLeftSeconds: 5400, hasTimeLimit: true }), '01:30');
  assert.equal(formatLiveSessionTimeLeftLabel({ timeLeftSeconds: 90_000, hasTimeLimit: true }), '1ي 01:00');

  assert.equal(formatArabicDaysCount(0), 'أقل من يوم');
  assert.equal(formatArabicDaysCount(1), 'يوم واحد');
  assert.equal(formatArabicDaysCount(2), 'يومان');
  assert.equal(formatArabicDaysCount(5), '5 أيام');
  assert.equal(formatArabicDaysCount(30), '30 يوماً');

  // Voucher sanitization rejects placeholder strings like متصل or $(username)
  assert.equal(sanitizeNotificationVoucherCode('متصل'), '');
  assert.equal(sanitizeNotificationVoucherCode('ACTIVE'), '');
  assert.equal(sanitizeNotificationVoucherCode('$(username)'), '');
  assert.equal(sanitizeNotificationVoucherCode(' 88224466 '), '88224466');

  // Validity ignores router placeholders and returns غير محددة when telemetry is known or غير متوفر when pending
  assert.equal(
    resolveLiveCardValidityLabel({ explicitValidityRaw: '$(validity)', hasTimeLimit: false }),
    'غير محددة'
  );
  assert.equal(
    resolveLiveCardValidityLabel({ explicitValidityRaw: 'غير محددة', hasTimeLimit: false, telemetryKnown: false }),
    'غير متوفر'
  );
  assert.equal(
    resolveLiveCardValidityLabel({ explicitValidityRaw: '30 يوماً' }),
    '30 يوماً'
  );
  assert.equal(
    resolveLiveCardValidityLabel({
      expiresAtMillis: 1_700_000_000_000 + 3 * 86_400_000,
      nowMillis: 1_700_000_000_000,
    }),
    '3 أيام'
  );
  assert.equal(
    resolveLiveCardValidityLabel({ hasTimeLimit: true, timeLeftSeconds: 4 * 86_400 }),
    '4 أيام'
  );

  // Arabic presentations exist for all states
  assert.equal(getLiveConnectionHealthPresentation('CONNECTED').tone, 'emerald');
  assert.equal(getLiveConnectionHealthPresentation('GATEWAY_UNREACHABLE').tone, 'rose');
  assert.equal(getRuntimeStateSummaryAr('PERMISSION_DENIED').tone, 'rose');
  assert.equal(getRuntimeStateSummaryAr('ACTIVE').tone, 'emerald');

  // Speed profile sanitization & Arabic label formatting
  assert.equal(sanitizeNotificationSpeedProfile('$(speed)'), '');
  assert.equal(sanitizeNotificationSpeedProfile('--'), '');
  assert.equal(formatLiveSpeedProfileLabel(''), 'سرعة افتراضية');
  assert.equal(formatLiveSpeedProfileLabel('1M/1M'), 'سرعة اقتصادية');
  assert.equal(formatLiveSpeedProfileLabel('بطيئ/Slow Speed/1M-2M'), 'سرعة بطيئة');
  assert.equal(formatLiveSpeedProfileLabel('2M/4M'), 'سرعة متوسطة');
  assert.equal(formatLiveSpeedProfileLabel('عالي/High Speed/4M-8M'), 'سرعة عالية');
  assert.equal(formatLiveSpeedProfileLabel('0M/0M'), 'سرعة بلا حدود');
  assert.equal(formatLiveSpeedProfileLabel('خاص بالأدارة/Manager'), 'خاص بالإدارة');
  assert.equal(formatLiveSpeedProfileLabel('سرعة الألعاب/Gaming'), 'سرعة الألعاب');

  // Consumed balance percentage ONLY (never displays MB/GB)
  assert.equal(
    computeLiveConsumedPercent({ usedBytes: 0, remainBytes: 1000, hasDataQuota: true }),
    0
  );
  assert.equal(
    formatLiveConsumedPercentLabel({ usedBytes: 0, remainBytes: 1000, hasDataQuota: true }),
    '0%'
  );
  assert.equal(
    formatLiveConsumedPercentLabel({ usedBytes: 300, remainBytes: 700, hasDataQuota: true }),
    '30%'
  );
  assert.equal(
    formatLiveConsumedPercentLabel({ usedBytes: 1000, remainBytes: 0, hasDataQuota: true }),
    '100%'
  );
  assert.equal(
    formatLiveConsumedPercentLabel({ usedBytes: 500, remainBytes: 0, hasDataQuota: false }),
    '—'
  );
  assert.equal(
    formatLiveConsumedPercentLabel({ usedBytes: null, remainBytes: 700, hasDataQuota: true }),
    '—'
  );
});

test('smart live notification settings persist cleanly and deep-link opens connection status screen', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(
    loadSmartLiveNotificationSettings(storage),
    DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS
  );

  const saved = saveSmartLiveNotificationSettings(
    normalizeSmartLiveNotificationSettings({
      enabled: true,
      pingEnabled: false,
      showBalance: true,
      showTimeLeft: false,
      showValidity: true,
      gatewayHost: 'http://10.0.0.1/',
    }),
    storage
  );
  assert.equal(saved.pingEnabled, false);
  assert.equal(saved.showTimeLeft, false);
  assert.equal(saved.gatewayHost, '10.0.0.1');

  const reloaded = loadSmartLiveNotificationSettings(storage);
  assert.deepEqual(reloaded, saved);

  // Notification tap deep-link routes to home + opens connection status screen
  assert.deepEqual(resolveNotificationDeepLinkTarget({ route: 'connection_status' }), {
    portalRoute: 'home',
    openConnectionStatus: true,
  });
  assert.deepEqual(resolveNotificationDeepLinkTarget({ route: 'live_connection' }), {
    portalRoute: 'home',
    openConnectionStatus: true,
  });
});

test('Android native architecture files and Android 13/14/15 safeguards are wired cleanly', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const manifest = read('app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE_SPECIAL_USE/);
  assert.match(manifest, /android\.permission\.RECEIVE_BOOT_COMPLETED/);
  assert.match(manifest, /NitroLiveConnectionService/);
  assert.match(manifest, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/);
  assert.match(manifest, /NitroBootReceiver/);

  const pinger = read('app/src/main/java/com/nitro/hotspot/alerts/NitroGatewayPinger.kt');
  assert.match(pinger, /TRANSPORT_WIFI/);
  assert.match(pinger, /wifiNetwork\.socketFactory\.createSocket/);
  assert.match(pinger, /AtomicBoolean/);
  assert.match(pinger, /PING_TIMEOUT_MS/);

  const service = read('app/src/main/java/com/nitro/hotspot/alerts/NitroLiveConnectionService.kt');
  assert.match(service, /override fun onTimeout/);
  assert.match(service, /FOREGROUND_SERVICE_TYPE_SPECIAL_USE/);
  assert.doesNotMatch(service, /FOREGROUND_SERVICE_TYPE_DATA_SYNC/);
  assert.match(service, /ACTION_SCREEN_ON/);
  assert.match(service, /mikrotikUsageRepository\.liveRouterStatus/);
  assert.match(service, /computeInitialStaggerDelayMs/);
  assert.match(service, /fun promoteToForegroundIfNeeded/);
  assert.match(service, /fun repostIfActive/);
  assert.match(service, /postFallbackNotificationIfEligible/);
  assert.match(service, /isInitialEmission/);
  assert.match(service, /applyPolledStatusToSnapshot/);
  assert.match(service, /telemetryKnown/);

  const math = read('app/src/main/java/com/nitro/hotspot/alerts/NitroLiveNotificationMath.kt');
  assert.match(math, /fun sanitizeVoucherCode/);

  const receiver = read('app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationActionReceiver.kt');
  assert.match(receiver, /ACTION_REFRESH_LIVE_CONNECTION/);
  assert.match(receiver, /ACTION_REPOST_LIVE_CONNECTION/);
  assert.match(receiver, /NitroLiveConnectionService\.repostIfActive/);

  const helper = read('app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt');
  assert.match(helper, /CHANNEL_LIVE_CONNECTION/);
  assert.match(helper, /NOTIFICATION_ID_LIVE_CONNECTION/);
  assert.match(helper, /notification_nitro_live_collapsed/);
  assert.match(helper, /notification_nitro_live_expanded/);
  assert.match(helper, /DecoratedCustomViewStyle/);
  assert.match(helper, /ROUTE_CONNECTION_STATUS/);
  assert.match(helper, /setDeleteIntent\(repostPendingIntent\)/);
  assert.match(helper, /ACTION_REPOST_LIVE_CONNECTION/);
  assert.match(helper, /wrapLtrMetricForRtl/);

  const bridge = read('app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt');
  assert.match(bridge, /fun getLiveNotificationSettingsJson/);
  assert.match(bridge, /fun saveLiveNotificationSettingsJson/);
  assert.match(bridge, /fun getLiveNotificationStateJson/);
  assert.match(bridge, /fun refreshLiveNotificationNow/);
  assert.match(bridge, /resetExplicitLogoutFlag/);
  assert.match(bridge, /NitroLiveConnectionService\.onHotspotLoginSuccess/);
  assert.match(bridge, /NitroLiveConnectionService\.stop/);
  assert.match(bridge, /sanitizeVoucherCode/);

  const repo = read('app/src/main/java/com/nitro/hotspot/data/repository/MikrotikUsageRepository.kt');
  assert.match(repo, /fun resetExplicitLogoutFlag/);
  assert.match(repo, /\/status\?var=callBack/);
  assert.match(repo, /parseMikrotikStatusPayload/);

  const sessionDomain = read('src/state/useHotspotSessionDomain.ts');
  assert.doesNotMatch(sessionDomain, /transition\.resolvedVoucher \|\| 'متصل'/);
  assert.match(sessionDomain, /sanitizeNotificationVoucherCode/);

  const mainActivity = read('app/src/main/java/com/nitro/hotspot/MainActivity.kt');
  assert.match(mainActivity, /NitroLiveConnectionService\.ACTION_STATE_CHANGED/);
  assert.match(mainActivity, /NitroLiveConnectionService\.promoteToForegroundIfNeeded/);
  assert.match(mainActivity, /nitro:live-notification-state/);
  assert.match(mainActivity, /NOTIFICATION_ID_LIVE_CONNECTION/);

  const collapsedXml = read('app/src/main/res/layout/notification_nitro_live_collapsed.xml');
  const expandedXml = read('app/src/main/res/layout/notification_nitro_live_expanded.xml');
  assert.match(collapsedXml, /nitro_live_collapsed_status_pill/);
  assert.match(collapsedXml, /شبكة نيترو/);
  assert.doesNotMatch(collapsedXml, /NITRO NETWORK/);
  assert.match(expandedXml, /شبكة نيترو/);
  assert.doesNotMatch(expandedXml, /NITRO NETWORK/);
  assert.doesNotMatch(expandedXml, /nitro_live_expanded_footer/);
  assert.doesNotMatch(expandedXml, /بوابة /);
  assert.match(expandedXml, /nitro_live_tile_ping/);
  assert.match(expandedXml, /nitro_live_tile_balance/);
  assert.match(expandedXml, /nitro_live_tile_timer/);
  assert.match(expandedXml, /nitro_live_tile_validity/);
  assert.match(expandedXml, /nitro_live_tile_speed/);
  assert.match(expandedXml, /nitro_live_val_speed/);
  assert.match(expandedXml, /nitro_live_tile_consumed/);
  assert.match(expandedXml, /nitro_live_val_consumed/);
  assert.match(expandedXml, /نوع السرعة/);
  assert.match(expandedXml, /الرصيد المستهلك/);

  // Smart Live Notification Kotlin builder brand/fields/removed footer & refresh action
  assert.match(helper, /nitro_live_val_speed/);
  assert.match(helper, /nitro_live_val_consumed/);
  assert.match(helper, /BRAND_TITLE_AR/);
  assert.doesNotMatch(helper, /NITRO NETWORK/);
  assert.doesNotMatch(helper, /تحديث الآن/);
  assert.doesNotMatch(helper, /آخر تحديث/);
  assert.doesNotMatch(helper, /nitro_live_expanded_footer/);

  // Verify every app R.layout.*, R.drawable.*, R.color.*, and R.id.* in NitroNotificationHelper exists on disk
  const appLayouts = [...new Set([...helper.matchAll(/(?<!android\.)R\.layout\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]))];
  const appDrawables = [...new Set([...helper.matchAll(/(?<!android\.)R\.drawable\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]))];
  const appColors = [...new Set([...helper.matchAll(/(?<!android\.)R\.color\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]))];
  const appIds = [...new Set([...helper.matchAll(/(?<!android\.)R\.id\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]))];

  const allLayoutXml = appLayouts
    .map((name) => {
      const p = path.join(root, `app/src/main/res/layout/${name}.xml`);
      assert.ok(fs.existsSync(p), `Missing layout XML: ${name}`);
      return fs.readFileSync(p, 'utf8');
    })
    .join('\n');

  const layoutDrawables = [
    ...new Set([...allLayoutXml.matchAll(/@drawable\/([a-zA-Z0-9_]+)/g)].map((m) => m[1])),
  ];

  for (const drawableName of new Set([...appDrawables, ...layoutDrawables])) {
    assert.ok(
      fs.existsSync(path.join(root, `app/src/main/res/drawable/${drawableName}.xml`)) ||
        fs.existsSync(path.join(root, `app/src/main/res/drawable/${drawableName}.png`)),
      `Missing drawable resource: ${drawableName}`
    );
  }
  const dayColors = read('app/src/main/res/values/colors.xml');
  const nightColors = read('app/src/main/res/values-night/colors.xml');
  for (const colorName of appColors) {
    assert.ok(dayColors.includes(`name="${colorName}"`), `Missing day color: ${colorName}`);
    assert.ok(nightColors.includes(`name="${colorName}"`), `Missing night color: ${colorName}`);
  }
  for (const idName of appIds) {
    assert.ok(allLayoutXml.includes(`@+id/${idName}`), `Missing layout view id: ${idName}`);
  }

  const settingsUi = read('src/components/portal/SmartLiveNotificationCard.tsx');
  assert.match(settingsUi, /إشعار معلومات الاتصال الذكي/);
  assert.match(settingsUi, /smart-live-notif-master-toggle/);
  assert.match(settingsUi, /smart-live-notif-ping-toggle/);
  assert.match(settingsUi, /smart-live-notif-balance-toggle/);
  assert.match(settingsUi, /smart-live-notif-time-toggle/);
  assert.match(settingsUi, /smart-live-notif-validity-toggle/);
});

test('Smart Live Notification persistence and Android notification reliability regressions stay guarded', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const service = read('app/src/main/java/com/nitro/hotspot/alerts/NitroLiveConnectionService.kt');
  assert.match(service, /ensureBootstrapForegroundBeforeStop/);
  assert.match(service, /override fun onTaskRemoved/);
  assert.match(service, /fun onNetworkAuthorized/);
  assert.match(service, /scheduleLogoutConfirmationIfNeeded/);
  assert.match(service, /reattachForegroundNotification/);
  assert.match(service, /STOP_FOREGROUND_DETACH/);
  assert.match(service, /isLiveNotificationChannelEnabled/);

  const systemBridge = read('app/src/main/java/com/nitro/hotspot/utils/AndroidSystemBridge.kt');
  assert.match(systemBridge, /areNotificationsEnabled\(\)/);
  assert.match(systemBridge, /fun isLiveNotificationChannelEnabled/);

  const vpnService = read('app/src/main/java/com/nitro/hotspot/firewall/NitroAppFirewallVpnService.kt');
  assert.match(vpnService, /ensureBootstrapForegroundBeforeStop/);
  assert.match(vpnService, /override fun onTimeout/);

  const guardManager = read('app/src/main/java/com/nitro/hotspot/network/NitroNetworkGuardManager.kt');
  assert.match(guardManager, /NetworkGuard\.probeNitroNetwork/);
  assert.match(guardManager, /fun isAuthorizedOrAdminBypass\(\): Boolean/);
  assert.match(guardManager, /NetworkGuardStatus\.AUTHORIZED/);
  assert.doesNotMatch(guardManager, /fun isAuthorizedNow\(\): Boolean = true/);

  const captivePortal = read('app/src/main/java/com/nitro/hotspot/network/NitroCaptivePortalManager.kt');
  assert.match(captivePortal, /NitroLiveConnectionService\.onNetworkAuthorized/);

  const bootReceiver = read('app/src/main/java/com/nitro/hotspot/alerts/NitroBootReceiver.kt');
  assert.match(bootReceiver, /NetworkType\.CONNECTED/);
  assert.match(bootReceiver, /Result\.retry\(\)/);

  const monitorService = read('app/src/main/java/com/nitro/hotspot/alerts/AppUsageMonitorService.kt');
  assert.match(monitorService, /override fun onTimeout/);

  const repo = read('app/src/main/java/com/nitro/hotspot/data/repository/MikrotikUsageRepository.kt');
  assert.match(repo, /if \(_liveRouterStatus\.value\?\.loggedIn == false\)/);

  const helper = read('app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt');
  assert.match(helper, /FOREGROUND_SERVICE_IMMEDIATE/);
  assert.match(helper, /KEY_SHOWN_IDS_ORDERED/);
  assert.doesNotMatch(helper, /kotlin\.math\.abs\(/);

  const fcm = read('app/src/main/java/com/nitro/hotspot/alerts/NitroFirebaseMessagingService.kt');
  assert.match(fcm, /saveCachedDeviceRole/);
  assert.match(fcm, /getCachedDeviceRole/);
  assert.match(fcm, /ACTION_FCM_MESSAGE_RECEIVED/);
  assert.match(fcm, /broadcastForegroundFcmMessage/);

  const mainActivity = read('app/src/main/java/com/nitro/hotspot/MainActivity.kt');
  assert.match(mainActivity, /getStringExtra\("targetRoute"\)/);
  assert.match(mainActivity, /getStringExtra\("route"\)/);
  assert.match(mainActivity, /registerFcmEventsReceiver/);
  assert.match(mainActivity, /nitro:fcm-message/);
  assert.match(mainActivity, /onPageFinished[\s\S]*dispatchNotificationSnoozeStateToWeb\(\)/);

  const webPush = read('src/services/pushNotifications.ts');
  assert.match(webPush, /nitro:fcm-message/);
});


