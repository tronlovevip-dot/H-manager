import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildNitroUserAttemptDecrementPatch,
  extractFirestoreErrorCode,
  isNitroFirestoreConnectivityError,
  isNitroFirestoreContentionError,
  isNitroSafeDocId,
  mapNitroDirectFirestoreErrorAr,
  sanitizeNitroRevealRequestId,
} from './nitroDirectErrorLogic';

test('sanitizeNitroRevealRequestId guarantees valid firestore.rules isValidId output', () => {
  const cardId = 'nc_rnd_m5x12abc_1a2b3c4d_5_9e8f7a6b';
  assert.equal(sanitizeNitroRevealRequestId('rev_valid_1234', cardId), 'rev_valid_1234');
  assert.equal(sanitizeNitroRevealRequestId('', cardId), `rev_${cardId}`);
  assert.equal(sanitizeNitroRevealRequestId('ab', cardId), `rev_${cardId}`);

  const overlyLong = `rev_${'x'.repeat(200)}`;
  const sanitizedLong = sanitizeNitroRevealRequestId(overlyLong, cardId);
  assert.equal(sanitizedLong.length, 120);
  assert.equal(isNitroSafeDocId(sanitizedLong), true);

  const weirdChars = sanitizeNitroRevealRequestId('rev:card/5?foo=1', cardId);
  assert.equal(isNitroSafeDocId(weirdChars), true);
});

test('Firestore error classifiers detect connectivity, contention, and prefixed codes', () => {
  assert.equal(extractFirestoreErrorCode({ code: 'firestore/permission-denied' }), 'permission-denied');
  assert.equal(extractFirestoreErrorCode({ code: 'ABORTED' }), 'aborted');

  assert.equal(isNitroFirestoreConnectivityError({ code: 'unavailable' }), true);
  assert.equal(isNitroFirestoreConnectivityError(new Error('Client is offline')), true);
  assert.equal(isNitroFirestoreConnectivityError({ code: 'permission-denied' }), false);

  assert.equal(isNitroFirestoreContentionError({ code: 'aborted' }), true);
  assert.equal(isNitroFirestoreContentionError({ code: 'failed-precondition' }), true);
  assert.equal(isNitroFirestoreContentionError({ code: 'permission-denied' }), false);
});

test('mapNitroDirectFirestoreErrorAr maps permission, contention, quota, and Arabic errors clearly', () => {
  const unverifiedMsg = mapNitroDirectFirestoreErrorAr({
    err: { code: 'permission-denied' },
    fallbackAr: 'fallback',
    hasCurrentUser: true,
    emailVerified: false,
  });
  assert.ok(unverifiedMsg.includes('تأكيد البريد الإلكتروني'));

  const verifiedPermMsg = mapNitroDirectFirestoreErrorAr({
    err: { code: 'permission-denied' },
    fallbackAr: 'fallback',
    hasCurrentUser: true,
    emailVerified: true,
  });
  assert.ok(verifiedPermMsg.includes('صلاحيات الحساب'));

  const contentionMsg = mapNitroDirectFirestoreErrorAr({
    err: { code: 'aborted' },
    fallbackAr: 'fallback',
    hasCurrentUser: true,
    emailVerified: true,
  });
  assert.ok(contentionMsg.includes('تزامن طلب آخر'));

  const quotaMsg = mapNitroDirectFirestoreErrorAr({
    err: { code: 'resource-exhausted' },
    fallbackAr: 'fallback',
    hasCurrentUser: true,
    emailVerified: true,
  });
  assert.ok(quotaMsg.includes('الحد اليومي'));

  const arabicPassThrough = mapNitroDirectFirestoreErrorAr({
    err: new Error('رسالة عربية واضحة'),
    fallbackAr: 'fallback',
    hasCurrentUser: true,
    emailVerified: true,
  });
  assert.equal(arabicPassThrough, 'رسالة عربية واضحة');
});

test('buildNitroUserAttemptDecrementPatch updates ONLY remaining_game_attempts and updated_at', () => {
  const sentinel = { __serverTimestamp: true };
  const patch = buildNitroUserAttemptDecrementPatch(4.9, sentinel);
  assert.deepEqual(Object.keys(patch).sort(), ['remaining_game_attempts', 'updated_at']);
  assert.equal(patch.remaining_game_attempts, 4);
  assert.equal(patch.updated_at, sentinel);

  const clampedZero = buildNitroUserAttemptDecrementPatch(-3, sentinel);
  assert.equal(clampedZero.remaining_game_attempts, 0);
});

test('Web, Android Kotlin, OTA manager, and Firestore rules keep Nitro Card reveal contract aligned', () => {
  const directSrc = readFileSync(
    resolve(process.cwd(), 'src/services/nitroCardsDirectFirestore.ts'),
    'utf8'
  );
  const kotlinRepoSrc = readFileSync(
    resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot/data/repository/LuckGameRepository.kt'),
    'utf8'
  );
  const otaSrc = readFileSync(
    resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot/ota/NitroOtaManager.kt'),
    'utf8'
  );
  const gradleSrc = readFileSync(resolve(process.cwd(), 'app/build.gradle.kts'), 'utf8');
  const rulesSrc = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

  // Neither Web direct reveal nor Android Kotlin reveal should write last_nitro_card_id on users/{uid}
  assert.equal(directSrc.includes('last_nitro_card_id:'), false);
  assert.ok(directSrc.includes('buildNitroUserAttemptDecrementPatch'));
  assert.ok(directSrc.includes('revealNitroCardDirect transaction failed:'));
  assert.equal(kotlinRepoSrc.includes('"last_nitro_card_id"'), false);

  // Android OTA manager must invalidate stale cached OTA bundles when APK updates
  assert.ok(gradleSrc.includes('NITRO_BUNDLED_WEB_EPOCH_SEC'));
  assert.ok(otaSrc.includes('shouldUseCachedOtaBundle'));
  assert.ok(otaSrc.includes('KEY_INSTALLED_FOR_APK_VERSION_CODE'));
  assert.ok(otaSrc.includes('BuildConfig.NITRO_BUNDLED_WEB_EPOCH_SEC'));

  // Firestore rules must allow resource == null get on nitro_card_records and single-hop admin_alerts win check
  assert.ok(rulesSrc.includes('(isEmailVerified() && (resource == null || existing().uid == request.auth.uid))'));
  assert.ok(
    rulesSrc.includes(
      'getAfter(/databases/$(database)/documents/nitro_card_records/$(incoming().triggered_by_card_id)).data.is_winner == true'
    )
  );

  // Android Kotlin initial reveal transaction must never write outcome WIN with null prize_code
  assert.equal(kotlinRepoSrc.includes('preAssignedPrize != null -> "WIN"'), false);
  assert.ok(kotlinRepoSrc.includes('val initialOutcome = if (!isWinner) "LOSS" else "PENDING_STOCK"'));
  assert.ok(kotlinRepoSrc.includes('"outcome" to initialOutcome'));
  assert.ok(kotlinRepoSrc.includes('"prize_id" to null'));

  // Direct Firestore reveal must validate pool candidates strictly and fall back to PENDING_STOCK on contention
  assert.ok(directSrc.includes('isValidGamePrizePoolCandidateData'));
  assert.ok(directSrc.includes('game_prize_pool candidate contention/permission fallback to PENDING_STOCK'));
});

test('mapNitroDirectFirestoreErrorAr maps unauthenticated, invalid-argument, not-found, internal, and message-based permission errors', () => {
  const base = { fallbackAr: 'fallback', hasCurrentUser: true, emailVerified: true };
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'unauthenticated' }, ...base }).includes('انتهت صلاحية جلسة الدخول')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'invalid-argument' }, ...base }).includes('تعذر قبول بيانات البطاقة')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'not-found' }, ...base }).includes('لم يتم العثور على بيانات الجولة')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'already-exists' }, ...base }).includes('مسبقاً')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'cancelled' }, ...base }).includes('إلغاء الطلب')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({ err: { code: 'internal' }, ...base }).includes('خطأ مؤقت')
  );
  assert.ok(
    mapNitroDirectFirestoreErrorAr({
      err: new Error('Missing or insufficient permissions.'),
      ...base,
    }).includes('صلاحيات الحساب')
  );
});

test('isValidGamePrizePoolCandidateData rejects malformed pool documents that would fail firestore.rules', async () => {
  const { isValidGamePrizePoolCandidateData } = await import('./nitroDirectErrorLogic');
  const valid = {
    id: 'prize_valid_01',
    code: 'CODE1234',
    masked_code: 'CO**34',
    code_hash: '0'.repeat(64),
    prize_profile: 'كرت 1 جيجا',
    status: 'AVAILABLE',
    assigned_to_uid: '',
    assigned_to_name: '',
    created_by_uid: 'admin_uid_1',
    created_at_millis: 1700000000000,
    delivered_at_millis: 0,
  };
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', valid), true);
  assert.equal(isValidGamePrizePoolCandidateData('other_id', valid), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, status: 'REWARDED' }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, code_hash: 'BAD' }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, masked_code: 'X' }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, created_at_millis: 123.45 }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, delivered_at_millis: -1 }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, created_by_uid: '' }), false);
  assert.equal(isValidGamePrizePoolCandidateData('prize_valid_01', { ...valid, prize_profile: '' }), false);
});
