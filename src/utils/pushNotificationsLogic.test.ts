import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_BROADCAST_DURATION_MINUTES,
  PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
  chunkFcmTokens,
  computeBroadcastExpiresAtMillis,
  extractInvalidFcmTokens,
  formatBroadcastDurationAr,
  formatBroadcastRemainingTimeAr,
  isBroadcastAlertActive,
  isValidFcmToken,
  maskFcmToken,
  resolvePushActionDestination,
  shouldShowBroadcastToViewer,
  validateBroadcastNotificationInput,
} from './pushNotificationsLogic';

test('isValidFcmToken accepts realistic FCM tokens and blocks path injection or short strings', () => {
  const sampleToken = 'cXyZ9876543210:APA91bF_Valid-Token.Example~1234567890';
  assert.equal(isValidFcmToken(sampleToken), true);
  assert.equal(isValidFcmToken('short'), false);
  assert.equal(isValidFcmToken('bad/token/with/slashes/12345678901234567890'), false);
  assert.equal(isValidFcmToken('bad..traversal..12345678901234567890'), false);
  assert.equal(maskFcmToken(sampleToken), 'cXyZ9876…567890');
  assert.equal(PUSH_HIGH_IMPORTANCE_CHANNEL_ID, 'high_importance_channel');
});

test('validateBroadcastNotificationInput trims valid payloads, validates durationMinutes, and rejects invalid inputs', () => {
  const ok = validateBroadcastNotificationInput({
    title: '  عرض نيترو الجديد  ',
    body: '  تم تفعيل مضاعفة الرصيد لكروت 500 ريال اليوم!  ',
    targetAudience: 'client',
    targetRoute: 'games',
    durationMinutes: 180,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized?.title, 'عرض نيترو الجديد');
  assert.equal(ok.sanitized?.targetAudience, 'client');
  assert.equal(ok.sanitized?.targetRoute, 'games');
  assert.equal(ok.sanitized?.durationMinutes, 180);

  const defaultDur = validateBroadcastNotificationInput({
    title: 'تنبيه صيانة',
    body: 'سيتم تحديث السيرفر خلال عشر دقائق.',
  });
  assert.equal(defaultDur.valid, true);
  assert.equal(defaultDur.sanitized?.durationMinutes, DEFAULT_BROADCAST_DURATION_MINUTES);

  const bad = validateBroadcastNotificationInput({
    title: ' ',
    body: 'x',
    durationMinutes: 0,
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.errors.length, 3);
});

test('broadcast expiration and Arabic countdown helpers auto-expire alerts cleanly', () => {
  const baseNow = 1_750_000_000_000;
  const expiresAt = computeBroadcastExpiresAtMillis(baseNow, 90);
  assert.equal(expiresAt, baseNow + 90 * 60_000);

  const activeAlert = {
    isActive: true,
    title: 'تنبيه',
    body: 'محتوى التنبيه الجماعي',
    targetAudience: 'all' as const,
    createdAtMillis: baseNow,
    durationMinutes: 90,
    expiresAtMillis: expiresAt,
  };

  assert.equal(isBroadcastAlertActive(activeAlert, baseNow + 10_000), true);
  assert.equal(isBroadcastAlertActive(activeAlert, expiresAt), false);
  assert.equal(isBroadcastAlertActive({ ...activeAlert, isActive: false }, baseNow), false);

  assert.equal(shouldShowBroadcastToViewer({ ...activeAlert, targetAudience: 'admin' }, false, baseNow), false);
  assert.equal(shouldShowBroadcastToViewer({ ...activeAlert, targetAudience: 'admin' }, true, baseNow), true);
  assert.equal(shouldShowBroadcastToViewer({ ...activeAlert, targetAudience: 'client' }, false, baseNow), true);

  assert.equal(formatBroadcastDurationAr(30), '30 دقيقة');
  assert.equal(formatBroadcastDurationAr(60), 'ساعة');
  assert.equal(formatBroadcastDurationAr(1440), 'يوم');
  assert.equal(formatBroadcastRemainingTimeAr(baseNow + 45 * 60_000, baseNow), 'متبقي 45 د');
  assert.equal(formatBroadcastRemainingTimeAr(baseNow + 95 * 60_000, baseNow), 'متبقي 1 س 35 د');
  assert.equal(formatBroadcastRemainingTimeAr(baseNow - 1000, baseNow), 'منتهي');
});

test('resolvePushActionDestination routes taps safely and blocks non-admins from admin sections', () => {
  assert.deepEqual(
    resolvePushActionDestination({ route: 'admin', adminSection: 'notifications' }, true),
    { route: 'admin', adminSection: 'notifications' }
  );
  assert.deepEqual(
    resolvePushActionDestination({ route: 'admin', adminSection: 'unknown-section' }, true),
    { route: 'admin', adminSection: 'notifications' }
  );
  assert.deepEqual(
    resolvePushActionDestination({ route: 'admin', adminSection: 'inbox' }, false),
    { route: 'home' }
  );
  assert.deepEqual(
    resolvePushActionDestination({ route: 'chat' }, false),
    { route: 'chat' }
  );
  assert.deepEqual(
    resolvePushActionDestination({ type: 'support_reply' }, true),
    { route: 'admin', adminSection: 'inbox' }
  );
});

test('chunkFcmTokens deduplicates/batches <=500 and extractInvalidFcmTokens isolates unregistered devices', () => {
  const t1 = 'token_0001:APA91bValidTokenAlpha123456';
  const t2 = 'token_0002:APA91bValidTokenBeta1234567';
  const t3 = 'token_0003:APA91bValidTokenGamma123456';

  const chunks = chunkFcmTokens([t1, t1, 'bad', t2, t3], 2);
  assert.deepEqual(chunks, [[t1, t2], [t3]]);

  const invalid = extractInvalidFcmTokens(
    [t1, t2, t3],
    [
      { success: true },
      { success: false, errorCode: 'messaging/registration-token-not-registered' },
      { success: false, errorCode: 'messaging/internal-error' },
    ]
  );
  assert.deepEqual(invalid, [t2]);
});

test('Android APK wires FirebaseMessagingService, high_importance_channel, and background broadcast worker', () => {
  const root = process.cwd();
  const manifest = fs.readFileSync(path.join(root, 'app/src/main/AndroidManifest.xml'), 'utf8');
  const gradle = fs.readFileSync(path.join(root, 'app/build.gradle.kts'), 'utf8');
  const worker = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/UsageAlertWorker.kt'),
    'utf8'
  );
  const fcmService = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroFirebaseMessagingService.kt'),
    'utf8'
  );

  assert.match(gradle, /firebase\.messaging\.ktx/);
  assert.match(manifest, /NitroFirebaseMessagingService/);
  assert.match(manifest, /high_importance_channel/);
  assert.match(worker, /checkAndNotifyActiveBroadcast/);
  assert.match(fcmService, /FirebaseMessagingService/);
});
