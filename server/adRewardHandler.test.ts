import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVerifyRewardWrites,
  resolveUserNitroPoints,
} from './adRewardHandler';

test('resolveUserNitroPoints defaults absent balance to 3 and preserves explicit 0', () => {
  assert.equal(resolveUserNitroPoints({}), 3);
  assert.equal(resolveUserNitroPoints(undefined), 3);
  assert.equal(resolveUserNitroPoints({ remaining_game_attempts: 0 }), 0);
  assert.equal(resolveUserNitroPoints({ remaining_game_attempts: 7 }), 7);
  assert.equal(resolveUserNitroPoints({ remaining_game_attempts: -5 }), 0);
});

test('buildVerifyRewardWrites preserves started_at and users timestamps via updateMask', () => {
  const writes = buildVerifyRewardWrites({
    uid: 'user_1',
    adId: 'ad_promo_1',
    sessionId: 'sess_1234',
    sessionDocId: 'user_1_sess_1234',
    sessionUpdateTime: '2026-12-20T10:00:00.000Z',
    claimId: 'user_1_sess_1234',
    capId: 'user_1_2026-12-20_0123456789abcdef_ad_promo_1',
    capExists: false,
    userUpdateTime: '2026-12-20T09:55:00.000Z',
    dateYmd: '2026-12-20',
    voucherHash: '0123456789abcdef',
    maskedVoucher: '12***89',
    placement: 'OVERLAY',
    rewardAttempts: 2,
    safeWatchedSeconds: 15,
    requiredSeconds: 15,
    currentDailyClaims: 0,
    effectiveDailyCap: 2,
    nextAttempts: 5,
  });

  assert.equal(writes.length, 4);

  // 1. ad_watch_sessions update must only touch `status` + server timestamp `completed_at`
  const sessionWrite = writes[0] as {
    updateMask?: { fieldPaths?: string[] };
    update?: { fields?: Record<string, unknown> };
    updateTransforms?: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.deepEqual(sessionWrite.updateMask?.fieldPaths, ['status']);
  assert.deepEqual(Object.keys(sessionWrite.update?.fields ?? {}), ['status']);
  assert.equal('started_at' in (sessionWrite.update?.fields ?? {}), false);
  assert.deepEqual(sessionWrite.updateTransforms, [
    { fieldPath: 'completed_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  // 4. users update must NOT put updated_at in updateMask or spread stringified timestamps
  const userWrite = writes[3] as {
    updateMask?: { fieldPaths?: string[] };
    update?: { fields?: Record<string, unknown> };
    updateTransforms?: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.deepEqual(userWrite.updateMask?.fieldPaths, [
    'remaining_game_attempts',
    'last_reward_claim_id',
  ]);
  assert.deepEqual(
    Object.keys(userWrite.update?.fields ?? {}).sort(),
    ['last_reward_claim_id', 'remaining_game_attempts']
  );
  assert.deepEqual(userWrite.updateTransforms, [
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);
});
