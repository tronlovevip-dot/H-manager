import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
  chunkFcmTokens,
  extractInvalidFcmTokens,
  isValidFcmToken,
  maskFcmToken,
  resolvePushActionDestination,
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

test('validateBroadcastNotificationInput trims valid payloads and rejects empty/oversized inputs', () => {
  const ok = validateBroadcastNotificationInput({
    title: '  عرض نيترو الجديد  ',
    body: '  تم تفعيل مضاعفة الرصيد لكروت 500 ريال اليوم!  ',
    targetAudience: 'client',
    targetRoute: 'games',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized?.title, 'عرض نيترو الجديد');
  assert.equal(ok.sanitized?.targetAudience, 'client');
  assert.equal(ok.sanitized?.targetRoute, 'games');

  const bad = validateBroadcastNotificationInput({
    title: ' ',
    body: 'x',
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.errors.length, 2);
});

test('resolvePushActionDestination routes taps safely and blocks non-admins from admin sections', () => {
  assert.deepEqual(
    resolvePushActionDestination({ type: 'ota_pending' }, true),
    { route: 'admin', adminSection: 'ota-updates' }
  );
  assert.deepEqual(
    resolvePushActionDestination({ type: 'ota_pending' }, false),
    { route: 'home' }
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
