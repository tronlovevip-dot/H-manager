import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSixCardBatch,
  evaluateCardRevealTransition,
  type InternalNitroCardRound,
} from '../src/utils/nitroCardsEngine';
import {
  runWithUserMutex,
  sealCardOutcomesPayload,
  unsealCardOutcomesPayload,
} from './nitroCardsHandler';

test('Server AES-256-GCM sealing hides outcomes, authenticates round+uid AAD, and rejects tampering', () => {
  const secret = 'test-server-only-signing-secret-2026';
  const batch = createSixCardBatch({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 500,
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  const cipher = sealCardOutcomesPayload({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    sealedCards: batch.sealedCards,
    secretOverride: secret,
  });

  // Ciphertext MUST NOT contain readable outcome or cardId JSON strings
  assert.equal(cipher.startsWith('v1.'), true);
  assert.equal(cipher.includes('isWinner'), false);
  assert.equal(cipher.includes('nc_rnd_seal_01_0'), false);

  // Valid server unseal succeeds
  const unsealed = unsealCardOutcomesPayload({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    sealedCipher: cipher,
    secretOverride: secret,
  });
  assert.equal(unsealed.length, 6);
  assert.equal(unsealed[0].cardId, 'nc_rnd_seal_01_0');
  assert.equal(unsealed[0].isWinner, true);

  // Tampering any byte fails GCM authentication immediately
  const tampered = `${cipher.slice(0, -2)}AA`;
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_alice',
      roundId: 'rnd_seal_01',
      sealedCipher: tampered,
      secretOverride: secret,
    })
  );

  // Cross-user AAD replay fails immediately
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_mallory',
      roundId: 'rnd_seal_01',
      sealedCipher: cipher,
      secretOverride: secret,
    })
  );

  // Cross-round AAD replay fails immediately
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_alice',
      roundId: 'rnd_other_round',
      sealedCipher: cipher,
      secretOverride: secret,
    })
  );
});

test('Server per-user mutex prevents concurrent double-deduction and exceeding attempt balance', async () => {
  let sharedAttempts = 2;
  let sharedRound: InternalNitroCardRound = createSixCardBatch({
    uid: 'uid_race',
    roundId: 'rnd_race_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 8500,
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  // Fire 6 concurrent reveal requests simultaneously against only 2 available attempts
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, idx) =>
      runWithUserMutex('uid_race', async () => {
        // Simulate async I/O latency
        await new Promise((r) => setTimeout(r, 5));
        const res = evaluateCardRevealTransition({
          round: sharedRound,
          uid: 'uid_race',
          cardId: `nc_rnd_race_01_${idx}`,
          revealRequestId: `req_race_${idx}`,
          remainingAttempts: sharedAttempts,
          stock: [],
          nowMillis: 1_700_000_001_000 + idx,
        });
        if (res.ok && res.attemptDeducted) {
          sharedRound = res.nextRound;
          sharedAttempts = res.nextRemainingAttempts;
        }
        return res;
      })
    )
  );

  const succeeded = results.filter((r) => r.ok);
  const rejected = results.filter((r) => !r.ok);

  assert.equal(succeeded.length, 2, 'يجب أن تنجح محاولتان فقط بقدر الرصيد الفعلي');
  assert.equal(rejected.length, 4, 'يجب رفض جميع الطلبات المتزامنة التي تتجاوز الرصيد');
  assert.equal(sharedAttempts, 0, 'لا يجوز أن ينخفض الرصيد تحت الصفر');
  assert.ok(rejected.every((r) => r.errorCode === 'NO_ATTEMPTS_REMAINING'));
});
