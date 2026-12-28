import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decideWelcomeFallbackOutcome,
  extractWelcomeGiftCodeFromMessage,
  isWelcomeSystemMessage,
  planWelcomePrizeAdminReconciliation,
  resolvePreservedChatUnreadCount,
  sanitizeWelcomePrizeCloudPayload,
  shouldRetryWelcomeGiftClaim,
} from './welcomePrizeDeliveryLogic';
import { buildWelcomeSupportMessageText } from './welcomeGiftAndDeviceGuardLogic';
import type { PrizeVoucherRecord } from '../types/nitroFeatures';

function makePrize(overrides: Partial<PrizeVoucherRecord> = {}): PrizeVoucherRecord {
  return {
    id: 'pv_1',
    encryptedCode: 'enc_1',
    codeHash: 'hash_1',
    maskedCode: '12****89',
    prizeProfile: 'هدية ترحيب مستخدم جديد · نيترو',
    prizeCategory: 'NEW_USER_WELCOME',
    status: 'AVAILABLE',
    createdAtMillis: 1_700_000_000_000,
    assignedAtMillis: null,
    assignedToUid: null,
    assignedToName: null,
    deliveredAtMillis: null,
    redeemedAtMillis: null,
    winRecordId: null,
    ...overrides,
  };
}

test('sanitizeWelcomePrizeCloudPayload enforces code bounds and field length caps', () => {
  assert.equal(
    sanitizeWelcomePrizeCloudPayload({
      id: 'pv_short',
      code: '123',
      createdAtMillis: 1000,
      adminUid: 'admin_1',
    }),
    null
  );

  assert.equal(
    sanitizeWelcomePrizeCloudPayload({
      id: 'pv_long',
      code: 'A'.repeat(65),
      createdAtMillis: 1000,
      adminUid: 'admin_1',
    }),
    null
  );

  const valid = sanitizeWelcomePrizeCloudPayload({
    id: ' pv_ok ',
    code: '  NITRO-998877  ',
    prizeProfile: 'ب'.repeat(160),
    createdAtMillis: 0,
    adminUid: 'admin_mt',
    nowMillis: 1_750_000_000_000,
  });

  assert.ok(valid);
  assert.equal(valid.id, 'pv_ok');
  assert.equal(valid.code, 'NITRO-998877');
  assert.equal(valid.prize_profile.length, 120);
  assert.ok(valid.masked_code.length <= 64);
  assert.equal(valid.created_at_millis, 1_750_000_000_000);
  assert.equal(valid.status, 'AVAILABLE');
});

test('resolvePreservedChatUnreadCount preserves positive existing counts and clamps invalid values', () => {
  assert.equal(resolvePreservedChatUnreadCount(null), 0);
  assert.equal(resolvePreservedChatUnreadCount({}), 0);
  assert.equal(resolvePreservedChatUnreadCount({ unread_by_admin: -2 }), 0);
  assert.equal(resolvePreservedChatUnreadCount({ unread_by_admin: Number.NaN }), 0);
  assert.equal(resolvePreservedChatUnreadCount({ unread_by_admin: 3 }), 3);
  assert.equal(resolvePreservedChatUnreadCount({ unread_by_admin: 2.9 }), 2);
});

test('decideWelcomeFallbackOutcome distinguishes empty stock from contention or transient error', () => {
  assert.equal(
    decideWelcomeFallbackOutcome({ candidatesCount: 0, hadCandidateError: false }),
    'OUT_OF_STOCK'
  );
  assert.equal(
    decideWelcomeFallbackOutcome({ candidatesCount: 3, hadCandidateError: true }),
    'ERROR'
  );
  assert.equal(
    decideWelcomeFallbackOutcome({ candidatesCount: 2, hadCandidateError: false }),
    'ERROR'
  );
});

test('shouldRetryWelcomeGiftClaim only retries eligible verified non-admin customers without delivery doc', () => {
  assert.equal(
    shouldRetryWelcomeGiftClaim({
      isAdmin: false,
      authState: 'verified',
      hasProfile: true,
      needsProfileCompletion: false,
      hasExistingDeliveryDoc: false,
      eligibleForWelcomeGift: true,
    }),
    true
  );

  assert.equal(
    shouldRetryWelcomeGiftClaim({
      isAdmin: true,
      authState: 'verified',
      hasProfile: true,
      needsProfileCompletion: false,
      hasExistingDeliveryDoc: false,
      eligibleForWelcomeGift: true,
    }),
    false
  );

  assert.equal(
    shouldRetryWelcomeGiftClaim({
      isAdmin: false,
      authState: 'unverified',
      hasProfile: true,
      needsProfileCompletion: false,
      hasExistingDeliveryDoc: false,
      eligibleForWelcomeGift: true,
    }),
    false
  );

  assert.equal(
    shouldRetryWelcomeGiftClaim({
      isAdmin: false,
      authState: 'verified',
      hasProfile: true,
      needsProfileCompletion: false,
      hasExistingDeliveryDoc: true,
      eligibleForWelcomeGift: true,
    }),
    false
  );

  assert.equal(
    shouldRetryWelcomeGiftClaim({
      isAdmin: false,
      authState: 'verified',
      hasProfile: true,
      needsProfileCompletion: true,
      hasExistingDeliveryDoc: false,
      eligibleForWelcomeGift: true,
    }),
    false
  );
});

test('extractWelcomeGiftCodeFromMessage parses generated welcome support message and rejects plain greetings', () => {
  const withCode = buildWelcomeSupportMessageText({
    fullName: 'سالم اليماني',
    prizeCode: '88442211',
    prizeProfile: 'باقة ترحيب 500 ميجا',
  });
  assert.equal(
    extractWelcomeGiftCodeFromMessage(withCode, {
      id: 'welcome_u1',
      senderId: 'system_welcome',
      isAdmin: true,
    }),
    '88442211'
  );
  assert.equal(
    isWelcomeSystemMessage({
      id: 'welcome_u1',
      senderId: 'system_welcome',
      isAdmin: true,
    }),
    true
  );

  const withoutCode = buildWelcomeSupportMessageText({
    fullName: 'سالم اليماني',
    prizeCode: null,
  });
  assert.equal(
    extractWelcomeGiftCodeFromMessage(withoutCode, {
      id: 'welcome_u1',
      senderId: 'system_welcome',
      isAdmin: true,
    }),
    null
  );

  // Customer messages should never render as an admin welcome gift card
  assert.equal(
    extractWelcomeGiftCodeFromMessage(withCode, {
      id: 'm_user_1',
      senderId: 'uid_customer',
      isAdmin: false,
    }),
    null
  );
});

test('planWelcomePrizeAdminReconciliation syncs cloud DELIVERED/DISABLED to local and flags missing offline codes', () => {
  const localPrizes: PrizeVoucherRecord[] = [
    makePrize({ id: 'pv_delivered_cloud', status: 'AVAILABLE' }),
    makePrize({ id: 'pv_offline_only', status: 'AVAILABLE' }),
    makePrize({ id: 'pv_disabled_cloud', status: 'AVAILABLE' }),
    makePrize({ id: 'pv_game_only', prizeCategory: 'GAME_PRIZE', status: 'AVAILABLE' }),
    makePrize({
      id: 'pv_already_redeemed',
      status: 'REDEEMED',
      assignedToUid: 'u_old',
      assignedToName: 'عميل قديم',
      deliveredAtMillis: 1_700_000_000_100,
    }),
  ];

  const plan = planWelcomePrizeAdminReconciliation({
    localPrizes,
    cloudDocs: [
      {
        id: 'pv_delivered_cloud',
        status: 'DELIVERED',
        assignedToUid: 'uid_new_1',
        assignedToName: 'أحمد العولقي',
        deliveredAtMillis: 1_760_000_000_000,
      },
      {
        id: 'pv_disabled_cloud',
        status: 'DISABLED',
        assignedToUid: null,
        assignedToName: null,
        deliveredAtMillis: null,
      },
      {
        id: 'pv_already_redeemed',
        status: 'DELIVERED',
        assignedToUid: 'u_old',
        assignedToName: 'عميل قديم',
        deliveredAtMillis: 1_700_000_000_100,
      },
    ],
  });

  assert.deepEqual(plan.missingLocalIdsToUpload, ['pv_offline_only']);
  assert.equal(plan.localUpdatesToApply.length, 2);

  const deliveredUpdate = plan.localUpdatesToApply.find(
    (item) => item.id === 'pv_delivered_cloud'
  );
  assert.ok(deliveredUpdate);
  assert.equal(deliveredUpdate.status, 'DELIVERED');
  assert.equal(deliveredUpdate.assignedToUid, 'uid_new_1');
  assert.equal(deliveredUpdate.assignedToName, 'أحمد العولقي');
  assert.equal(deliveredUpdate.deliveredAtMillis, 1_760_000_000_000);

  const disabledUpdate = plan.localUpdatesToApply.find(
    (item) => item.id === 'pv_disabled_cloud'
  );
  assert.ok(disabledUpdate);
  assert.equal(disabledUpdate.status, 'RESERVED');
});
