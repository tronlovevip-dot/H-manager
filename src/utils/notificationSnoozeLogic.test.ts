import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearWebNotificationSnooze,
  computeNotificationSnoozeUntil,
  formatSnoozeRemainingAr,
  formatSnoozeResumeTimeAr,
  getNotificationSnoozeRemainingMs,
  isDisableNotificationsGuideDeepLink,
  isNotificationsSnoozed,
  NITRO_NOTIFICATION_BRAND_TITLE_AR,
  NOTIFICATION_ACTION_DISABLE_LABEL_AR,
  NOTIFICATION_ACTION_SNOOZE_LABEL_AR,
  NOTIFICATION_DISABLE_GUIDE_ROUTE,
  NOTIFICATION_DISABLE_WARNING_TITLE_AR,
  NOTIFICATION_SNOOZE_DURATION_MS,
  NOTIFICATION_SNOOZE_HOURS,
  NOTIFICATION_SNOOZE_STORAGE_KEY,
  readWebNotificationSnoozeUntil,
  shouldSuppressDropdownNotification,
  writeWebNotificationSnoozeUntil,
  type StorageLike,
} from './notificationSnoozeLogic';
import { resolveNotificationDeepLinkTarget } from './sessionAlertsLogic';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('computeNotificationSnoozeUntil calculates exact 12-hour snooze window', () => {
  const now = 1_760_000_000_000;
  const until = computeNotificationSnoozeUntil(now);
  assert.equal(NOTIFICATION_SNOOZE_HOURS, 12);
  assert.equal(until - now, NOTIFICATION_SNOOZE_DURATION_MS);
  assert.equal(until - now, 12 * 60 * 60 * 1000);
});

test('isNotificationsSnoozed and shouldSuppressDropdownNotification enforce boundary accurately', () => {
  const now = 1_760_000_000_000;
  const until = computeNotificationSnoozeUntil(now, 12);

  assert.equal(isNotificationsSnoozed(until, now), true);
  assert.equal(shouldSuppressDropdownNotification(until, now + 60_000), true);
  assert.equal(isNotificationsSnoozed(until, until), false);
  assert.equal(isNotificationsSnoozed(until, until + 1), false);
  assert.equal(isNotificationsSnoozed(0, now), false);
  assert.equal(isNotificationsSnoozed(null, now), false);
});

test('formatSnoozeRemainingAr and getNotificationSnoozeRemainingMs format Arabic countdown cleanly', () => {
  const now = 1_760_000_000_000;
  const until11h45m = now + (11 * 60 + 45) * 60_000;
  assert.equal(getNotificationSnoozeRemainingMs(until11h45m, now), (11 * 60 + 45) * 60_000);
  assert.equal(formatSnoozeRemainingAr(until11h45m, now), 'متبقي 11 س و45 د');

  const until12hExact = now + 12 * 60 * 60_000;
  assert.equal(formatSnoozeRemainingAr(until12hExact, now), 'متبقي 12 ساعات');

  const until30s = now + 30_000;
  assert.equal(formatSnoozeRemainingAr(until30s, now), 'متبقي أقل من دقيقة');

  assert.equal(formatSnoozeRemainingAr(0, now), 'الإشعارات نشطة حالياً');
  assert.ok(formatSnoozeResumeTimeAr(until12hExact).length > 0);
});

test('web storage helpers persist, read, and clear snooze timestamps safely', () => {
  const storage = createMemoryStorage();
  const targetUntil = 1_760_043_200_000;

  assert.equal(readWebNotificationSnoozeUntil(storage), 0);
  writeWebNotificationSnoozeUntil(targetUntil, storage);
  assert.equal(storage.getItem(NOTIFICATION_SNOOZE_STORAGE_KEY), String(targetUntil));
  assert.equal(readWebNotificationSnoozeUntil(storage), targetUntil);

  clearWebNotificationSnooze(storage);
  assert.equal(readWebNotificationSnoozeUntil(storage), 0);
});

test('disable_notifications_guide deep-link is recognized across both helpers', () => {
  assert.equal(
    isDisableNotificationsGuideDeepLink({ route: NOTIFICATION_DISABLE_GUIDE_ROUTE }),
    true
  );
  assert.equal(
    isDisableNotificationsGuideDeepLink({ route: 'disable-notifications-guide' }),
    true
  );
  assert.equal(isDisableNotificationsGuideDeepLink({ route: 'home' }), false);

  const resolved = resolveNotificationDeepLinkTarget({
    route: NOTIFICATION_DISABLE_GUIDE_ROUTE,
  });
  assert.deepEqual(resolved, {
    portalRoute: 'settings',
    openDisableNotificationsGuide: true,
  });
});

test('Android native notification contract enforces شبكة نيترو header, 12h snooze, and both action buttons', () => {
  const root = process.cwd();
  const helperSrc = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  const receiverSrc = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationActionReceiver.kt'),
    'utf8'
  );
  const manifestSrc = fs.readFileSync(
    path.join(root, 'app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const mainActivitySrc = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  const bridgeSrc = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  const collapsedXml = fs.readFileSync(
    path.join(root, 'app/src/main/res/layout/notification_nitro_collapsed.xml'),
    'utf8'
  );
  const expandedXml = fs.readFileSync(
    path.join(root, 'app/src/main/res/layout/notification_nitro_expanded.xml'),
    'utf8'
  );

  // Brand title & action labels
  assert.ok(helperSrc.includes(`BRAND_TITLE_AR = "${NITRO_NOTIFICATION_BRAND_TITLE_AR}"`));
  assert.ok(helperSrc.includes(`ACTION_LABEL_DISABLE_AR = "${NOTIFICATION_ACTION_DISABLE_LABEL_AR}"`));
  assert.ok(helperSrc.includes(`ACTION_LABEL_SNOOZE_AR = "${NOTIFICATION_ACTION_SNOOZE_LABEL_AR}"`));
  assert.ok(helperSrc.includes('NotificationCompat.DecoratedCustomViewStyle()'));
  assert.ok(helperSrc.includes('isNotificationsSnoozed(context)'));

  // Android 12+ trampoline compliance: Disable action launches MainActivity directly via PendingIntent.getActivity
  assert.ok(helperSrc.includes('ROUTE_DISABLE_NOTIFICATIONS_GUIDE'));
  assert.ok(helperSrc.includes('PendingIntent.getActivity('));
  assert.ok(helperSrc.includes('PendingIntent.getBroadcast('));

  // Receiver handles 12-hour snooze cleanly in background
  assert.ok(receiverSrc.includes('ACTION_SNOOZE_12H'));
  assert.ok(receiverSrc.includes('snoozeAllNotificationsForHours'));
  assert.ok(manifestSrc.includes('.alerts.NitroNotificationActionReceiver'));

  // MainActivity cancels active notification on deep-link and syncs snooze state
  assert.ok(mainActivitySrc.includes('EXTRA_NOTIFICATION_ID'));
  assert.ok(mainActivitySrc.includes('nitro:notification-snooze-changed'));

  // WebView bridge exposes snooze APIs
  assert.ok(bridgeSrc.includes('fun getNotificationSnoozeUntilMillis()'));
  assert.ok(bridgeSrc.includes('fun snoozeNotificationsForHours('));
  assert.ok(bridgeSrc.includes('fun clearNotificationSnooze()'));

  // RemoteViews XML headers
  assert.ok(collapsedXml.includes(NITRO_NOTIFICATION_BRAND_TITLE_AR));
  assert.ok(expandedXml.includes(NITRO_NOTIFICATION_BRAND_TITLE_AR));
  assert.ok(expandedXml.includes('18sp'));
});

test('Web UI components expose شبكة نيترو brand heading, both action buttons, and explicit disable warning', () => {
  const root = process.cwd();
  const toastSrc = fs.readFileSync(
    path.join(root, 'src/components/portal/HudToastStack.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.join(root, 'src/components/portal/DisableNotificationsGuideModal.tsx'),
    'utf8'
  );

  assert.ok(toastSrc.includes('NITRO_NOTIFICATION_BRAND_TITLE_AR'));
  assert.ok(toastSrc.includes('NOTIFICATION_ACTION_DISABLE_LABEL_AR'));
  assert.ok(toastSrc.includes('NOTIFICATION_ACTION_SNOOZE_LABEL_AR'));

  assert.ok(modalSrc.includes('NOTIFICATION_DISABLE_WARNING_TITLE_AR'));
  assert.ok(modalSrc.includes('openAppNotificationSettings'));
  assert.ok(modalSrc.includes('disable-guide-pointer-arrow'));
  assert.ok(NOTIFICATION_DISABLE_WARNING_TITLE_AR.includes('لن يتم استلام'));
});
