import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  DeviceRegistryRecord,
  PrizeVoucherRecord,
  WelcomePrizePoolRecord,
} from '../types/nitroFeatures';
import {
  buildReleasedDeviceRegistryPatch,
  buildWelcomeSupportMessageText,
  countAvailableByPrizeCategory,
  evaluateDeviceRegistrationGate,
  filterPrizesByCategory,
  normalizePrizeCategory,
  selectNextAvailableWelcomePrize,
} from './welcomeGiftAndDeviceGuardLogic';
import { allocateWheelPrizeAtomically } from './adminHubLogic';

test('normalizePrizeCategory defaults legacy records to GAME_PRIZE and isolates pools', () => {
  assert.equal(normalizePrizeCategory(undefined), 'GAME_PRIZE');
  assert.equal(normalizePrizeCategory('GAME_PRIZE'), 'GAME_PRIZE');
  assert.equal(normalizePrizeCategory('NEW_USER_WELCOME'), 'NEW_USER_WELCOME');
  assert.equal(normalizePrizeCategory('PREDICTION_PRIZE'), 'PREDICTION_PRIZE');

  const inventory: PrizeVoucherRecord[] = [
    {
      id: 'welcome_1',
      encryptedCode: 'enc_w1',
      codeHash: 'h_w1',
      maskedCode: '11****99',
      prizeProfile: 'هدية ترحيب',
      prizeCategory: 'NEW_USER_WELCOME',
      status: 'AVAILABLE',
      createdAtMillis: 1000,
    },
    {
      id: 'prediction_1',
      encryptedCode: 'enc_p1',
      codeHash: 'h_p1',
      maskedCode: '44****66',
      prizeProfile: 'جائزة توقعات',
      prizeCategory: 'PREDICTION_PRIZE',
      status: 'AVAILABLE',
      createdAtMillis: 1500,
    },
    {
      id: 'game_1',
      encryptedCode: 'enc_g1',
      codeHash: 'h_g1',
      maskedCode: '22****88',
      prizeProfile: 'جائزة لعبة',
      prizeCategory: 'GAME_PRIZE',
      status: 'AVAILABLE',
      createdAtMillis: 2000,
    },
    {
      id: 'legacy_game',
      encryptedCode: 'enc_lg',
      codeHash: 'h_lg',
      maskedCode: '33****77',
      prizeProfile: 'جائزة قديمة',
      status: 'AVAILABLE',
      createdAtMillis: 3000,
    },
  ];

  const counts = countAvailableByPrizeCategory(inventory);
  assert.deepEqual(counts, {
    gameAvailable: 2,
    welcomeAvailable: 1,
    predictionAvailable: 1,
    totalAvailable: 4,
  });
  assert.equal(filterPrizesByCategory(inventory, 'NEW_USER_WELCOME').length, 1);
  assert.equal(filterPrizesByCategory(inventory, 'PREDICTION_PRIZE').length, 1);
  assert.equal(filterPrizesByCategory(inventory, 'GAME_PRIZE').length, 2);

  // Critical invariant: Scratch Cards game allocation NEVER pulls from NEW_USER_WELCOME or PREDICTION_PRIZE
  const onlyNonGame = [inventory[0], inventory[1]];
  const blockedAlloc = allocateWheelPrizeAtomically({
    inventory: onlyNonGame,
    winnerUid: 'u1',
    winnerName: 'أحمد',
    winRecordId: 'card_1',
  });
  assert.equal(blockedAlloc.allocated, null);

  const mixedAlloc = allocateWheelPrizeAtomically({
    inventory,
    winnerUid: 'u1',
    winnerName: 'أحمد',
    winRecordId: 'card_2',
  });
  assert.equal(mixedAlloc.allocated?.id, 'game_1');
});

test('evaluateDeviceRegistrationGate blocks active duplicate device and allows re-registration after permanent delete', () => {
  // 1. Fresh device
  const fresh = evaluateDeviceRegistrationGate(null);
  assert.equal(fresh.allowed, true);
  assert.equal(fresh.isMultiAccount, false);
  assert.equal(fresh.eligibleForWelcomeGift, true);

  // 2. Active account already exists on this device -> BLOCKED as multi-account
  const activeRegistry: DeviceRegistryRecord = {
    deviceHash: 'a'.repeat(64),
    activeUid: 'uid_original',
    status: 'ACTIVE',
    welcomeGiftClaimed: true,
    updatedAtMillis: 5000,
  };
  const secondAttempt = evaluateDeviceRegistrationGate(activeRegistry);
  assert.equal(secondAttempt.allowed, false);
  assert.equal(secondAttempt.isMultiAccount, true);
  assert.equal(secondAttempt.eligibleForWelcomeGift, false);
  assert.ok(secondAttempt.reasonAr && secondAttempt.reasonAr.length > 10);

  // 3. Admin permanently deletes uid_original -> device is RELEASED
  const released = buildReleasedDeviceRegistryPatch(
    activeRegistry,
    'uid_original',
    9000
  );
  assert.equal(released.status, 'RELEASED');
  assert.equal(released.activeUid, null);
  assert.equal(released.lastDeletedUid, 'uid_original');

  // 4. Customer re-registers from the SAME device -> ALLOWED and NOT flagged as multi-account!
  const reRegister = evaluateDeviceRegistrationGate(released, 'uid_new');
  assert.equal(reRegister.allowed, true);
  assert.equal(reRegister.isMultiAccount, false);
  // Welcome gift remains once-per-device to prevent delete+register farming
  assert.equal(reRegister.eligibleForWelcomeGift, false);

  // Deleting an unrelated UID must NOT release an active device
  const untouched = buildReleasedDeviceRegistryPatch(
    activeRegistry,
    'uid_other',
    9500
  );
  assert.equal(untouched.status, 'ACTIVE');
  assert.equal(untouched.activeUid, 'uid_original');
});

test('selectNextAvailableWelcomePrize picks FIFO and builds official welcome support message', () => {
  const pool: WelcomePrizePoolRecord[] = [
    {
      id: 'wp_2',
      code: '99887766',
      maskedCode: '99****66',
      codeHash: 'h2',
      prizeProfile: 'ترحيب 1 جيجا',
      status: 'AVAILABLE',
      createdAtMillis: 2000,
    },
    {
      id: 'wp_0',
      code: '11223344',
      maskedCode: '11****44',
      codeHash: 'h0',
      prizeProfile: 'ترحيب 1 جيجا',
      status: 'DELIVERED',
      createdAtMillis: 500,
    },
    {
      id: 'wp_1',
      code: '55443322',
      maskedCode: '55****22',
      codeHash: 'h1',
      prizeProfile: 'ترحيب 1 جيجا',
      status: 'AVAILABLE',
      createdAtMillis: 1000,
    },
  ];

  const picked = selectNextAvailableWelcomePrize(pool);
  assert.equal(picked?.id, 'wp_1');
  assert.equal(picked?.code, '55443322');

  const msgWithCode = buildWelcomeSupportMessageText({
    fullName: 'سالم',
    prizeCode: '55443322',
    prizeProfile: 'ترحيب 1 جيجا',
  });
  assert.ok(msgWithCode.includes('سالم'));
  assert.ok(msgWithCode.includes('55443322'));
  assert.ok(msgWithCode.includes('ترحيب 1 جيجا'));

  const msgEmpty = buildWelcomeSupportMessageText({
    fullName: 'سالم',
    prizeCode: null,
  });
  assert.ok(msgEmpty.includes('سالم'));
  assert.ok(!msgEmpty.includes('كود الجائزة:'));
});

test('Web and Android account flows align with firestore.rules welcome_prize_deliveries, token refresh, soft-delete gate, and native logout', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = process.cwd();

  const welcomeSvcTs = fs.readFileSync(
    path.join(root, 'src/services/welcomePrizeAndDeviceService.ts'),
    'utf8'
  );
  const firebaseSvcTs = fs.readFileSync(
    path.join(root, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  const authDomainTs = fs.readFileSync(
    path.join(root, 'src/state/useAuthDomain.ts'),
    'utf8'
  );
  const authRepoKt = fs.readFileSync(
    path.join(
      root,
      'app/src/main/java/com/nitro/hotspot/data/repository/AuthRepository.kt'
    ),
    'utf8'
  );
  const adminRepoKt = fs.readFileSync(
    path.join(
      root,
      'app/src/main/java/com/nitro/hotspot/data/repository/AdminRepository.kt'
    ),
    'utf8'
  );
  const bridgeKt = fs.readFileSync(
    path.join(
      root,
      'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'
    ),
    'utf8'
  );

  // 1. Web welcome_prize_deliveries matches firestore.rules (prize_pool_id + status, never code_id/prize_code)
  assert.ok(welcomeSvcTs.includes('prize_pool_id: picked.id'));
  assert.ok(welcomeSvcTs.includes("status: 'DELIVERED'"));
  assert.ok(!welcomeSvcTs.includes('code_id:'));
  assert.ok(!welcomeSvcTs.includes('prize_code:'));
  assert.ok(welcomeSvcTs.includes("'support_inbox'"));

  // 2. Web auth blocks soft-deleted users immediately, normalizes name whitespace, sets Arabic email, and syncs native logout
  assert.ok(firebaseSvcTs.includes("normalizedValue.replace(/\\s+/g, ' ').trim()"));
  assert.ok(firebaseSvcTs.includes('AndroidBridge.signOutNativeAccount()'));
  assert.ok(firebaseSvcTs.includes("Boolean(snap.data()?.is_deleted)"));
  assert.ok(firebaseSvcTs.includes("Boolean(d?.is_deleted)"));
  assert.ok(authDomainTs.includes('deviceHash:'));
  assert.ok(authDomainTs.includes('uniquenessBackfilledUidRef.current = null'));

  // 3. Android AuthRepository sets remaining_game_attempts=3, refreshes ID token on verification, and preserves last_deleted_uid
  assert.ok(authRepoKt.includes('"remaining_game_attempts" to 3'));
  assert.ok(authRepoKt.includes('refreshed.getIdToken(true).await()'));
  assert.ok(authRepoKt.includes('hybridSyncRepository?.startLiveRelayListeners()'));
  assert.ok(authRepoKt.includes('deviceSnap.getBoolean("welcome_gift_claimed") == true'));
  assert.ok(!authRepoKt.includes('"last_deleted_uid" to ""'));
  assert.ok(authRepoKt.includes('replace(Regex("\\\\s+"), " ")'));

  // 4. Android AdminRepository purges all user subcollections and normalizes whitespace in name uniqueness cleanup
  assert.ok(adminRepoKt.includes('"wifi_devices"'));
  assert.ok(adminRepoKt.includes('"app_usage_inbox"'));
  assert.ok(adminRepoKt.includes('"support_inbox"'));
  assert.ok(adminRepoKt.includes('replace(Regex("\\\\s+"), " ")'));

  // 5. Android NitroWebBridge exposes signOutNativeAccount
  assert.ok(bridgeKt.includes('fun signOutNativeAccount()'));
});

