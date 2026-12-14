import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { NitroSealedCardOutcome } from '../types/nitroFeatures';
import { normalizeVoucherCardKey } from './adSystemLogic';
import {
  csprngBasisPointWebCrypto,
  sealCardOutcomesWebCrypto,
  sha256Hex16WebCrypto,
  unsealCardOutcomesWebCrypto,
} from './nitroCardsCrypto';

const FIRESTORE_SEALED_REGEX =
  /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function buildSampleSixCards(uid: string, roundId: string): NitroSealedCardOutcome[] {
  return Array.from({ length: 6 }, (_, idx) => ({
    cardId: `nc_${roundId}_${idx}_deadbeef`,
    cardIndex: idx,
    roundId,
    uid,
    createdAtMillis: 1_760_000_000_000 + idx,
    isWinner: idx === 2,
    prizeRuleId: idx === 2 ? 'tier-1' : null,
    prizeProfile: idx === 2 ? 'كرت 200 ريال' : null,
    rollBasisPoints: idx === 2 ? 120 : 8800,
  }));
}

test('sealCardOutcomesWebCrypto & unsealCardOutcomesWebCrypto round-trip and match firestore.rules regex', async () => {
  const uid = 'user_abc123XYZ';
  const roundId = 'rnd_m12345_abcd1234';
  const projectId = 'speedy-surf-98spf';
  const cards = buildSampleSixCards(uid, roundId);

  const cipher = await sealCardOutcomesWebCrypto({
    uid,
    roundId,
    projectId,
    sealedCards: cards,
  });

  assert.match(cipher, FIRESTORE_SEALED_REGEX);
  assert.ok(cipher.length >= 32 && cipher.length <= 8192);

  const unsealed = await unsealCardOutcomesWebCrypto({
    uid,
    roundId,
    projectId,
    sealedCipher: cipher,
  });

  assert.deepEqual(unsealed, cards);
});

test('unsealCardOutcomesWebCrypto rejects tampered ciphertext or cross-user replay', async () => {
  const uid = 'user_owner_1';
  const roundId = 'rnd_m99999_11223344';
  const projectId = 'speedy-surf-98spf';
  const cards = buildSampleSixCards(uid, roundId);

  const cipher = await sealCardOutcomesWebCrypto({
    uid,
    roundId,
    projectId,
    sealedCards: cards,
  });

  // Cross-user replay must fail AAD + key verification
  await assert.rejects(
    () =>
      unsealCardOutcomesWebCrypto({
        uid: 'user_attacker_2',
        roundId,
        projectId,
        sealedCipher: cipher,
      }),
    /فشل التحقق التشفيري/
  );

  // Tampered payload byte must fail AES-GCM auth tag verification
  const parts = cipher.split('.');
  const firstChar = parts[3][0];
  parts[3] = (firstChar === 'A' ? 'B' : 'A') + parts[3].slice(1);
  await assert.rejects(
    () =>
      unsealCardOutcomesWebCrypto({
        uid,
        roundId,
        projectId,
        sealedCipher: parts.join('.'),
      }),
    /فشل التحقق التشفيري/
  );
});

test('csprngBasisPointWebCrypto generates valid integers strictly inside [0, 9999]', () => {
  for (let i = 0; i < 200; i += 1) {
    const bp = csprngBasisPointWebCrypto();
    assert.ok(Number.isInteger(bp));
    assert.ok(bp >= 0 && bp < 10_000);
  }
});

test('sha256Hex16WebCrypto matches Node crypto SHA-256 hex prefix for voucher hashes', async () => {
  const sampleVoucher = '  NITRO-3464-9988  ';
  const canonical = normalizeVoucherCardKey(sampleVoucher);
  const expected = createHash('sha256')
    .update(canonical, 'utf8')
    .digest('hex')
    .slice(0, 16);

  const actual = await sha256Hex16WebCrypto(sampleVoucher);
  assert.equal(actual, expected);
  assert.match(actual, /^[0-9a-f]{16}$/);
});
