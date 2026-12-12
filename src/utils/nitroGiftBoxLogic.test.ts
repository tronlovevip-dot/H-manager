import test from 'node:test';
import assert from 'node:assert/strict';
import type { UserMyPrizeRecord } from '../types/nitroFeatures';
import {
  countVisibleCustomerGifts,
  dedupeCustomerGifts,
  filterVisibleCustomerGifts,
  GIFT_BOX_SOFT_DELETE_NOTICE_AR,
  resolveGiftBoxStatus,
  softDeleteCustomerGiftInList,
} from './nitroGiftBoxLogic';

function makeGift(overrides: Partial<UserMyPrizeRecord> = {}): UserMyPrizeRecord {
  return {
    prizeDeliveryId: 'deliv_1',
    uid: 'cust_1',
    cardId: 'card_1',
    roundId: 'round_1',
    prizeId: 'prize_1',
    prizeProfile: 'باقة نيترو 1 جيجا',
    prizeCode: 'WIN-884422',
    maskedCode: 'WIN-••••22',
    sourceGame: 'NITRO_CARDS',
    status: 'DELIVERED',
    awardedAtMillis: 1_700_000_000_000,
    deliveredAtMillis: 1_700_000_005_000,
    acknowledgedAtMillis: null,
    expiresAtMillis: null,
    fulfilledFromBackorder: false,
    hiddenByCustomer: false,
    hiddenAtMillis: null,
    ...overrides,
  };
}

test('resolveGiftBoxStatus differentiates AVAILABLE, USED (REDEEMED), and EXPIRED accurately', () => {
  const now = 1_750_000_000_000;

  const available = resolveGiftBoxStatus(makeGift({ status: 'DELIVERED', expiresAtMillis: null }), now);
  assert.equal(available.codeStatus, 'AVAILABLE');
  assert.equal(available.canCopyNormally, true);

  const used = resolveGiftBoxStatus(makeGift({ status: 'REDEEMED' }), now);
  assert.equal(used.codeStatus, 'USED');
  assert.equal(used.canCopyNormally, false);

  const expired = resolveGiftBoxStatus(makeGift({ status: 'DELIVERED', expiresAtMillis: now - 1000 }), now);
  assert.equal(expired.codeStatus, 'EXPIRED');
  assert.equal(expired.canCopyNormally, false);
});

test('dedupeCustomerGifts isolates by uid and prevents duplicate codes for same cardId while preserving hidden flag', () => {
  const dupDelivered = makeGift({
    prizeDeliveryId: 'deliv_1',
    uid: 'cust_1',
    cardId: 'card_1',
    status: 'DELIVERED',
    hiddenByCustomer: false,
  });
  const dupAcknowledgedHidden = makeGift({
    prizeDeliveryId: 'deliv_1',
    uid: 'cust_1',
    cardId: 'card_1',
    status: 'ACKNOWLEDGED',
    hiddenByCustomer: true,
    hiddenAtMillis: 1_700_001_000_000,
  });
  const otherCustomerGift = makeGift({
    prizeDeliveryId: 'deliv_2',
    uid: 'cust_2',
    cardId: 'card_2',
    prizeCode: 'WIN-999111',
  });

  const cust1Gifts = dedupeCustomerGifts(
    [dupDelivered, dupAcknowledgedHidden, otherCustomerGift],
    'cust_1'
  );
  assert.equal(cust1Gifts.length, 1);
  assert.equal(cust1Gifts[0].status, 'ACKNOWLEDGED');
  assert.equal(cust1Gifts[0].hiddenByCustomer, true);
  assert.equal(countVisibleCustomerGifts(cust1Gifts, 'cust_1'), 0);

  const cust2Gifts = filterVisibleCustomerGifts(
    [dupDelivered, otherCustomerGift],
    'cust_2'
  );
  assert.equal(cust2Gifts.length, 1);
  assert.equal(cust2Gifts[0].prizeDeliveryId, 'deliv_2');
});

test('softDeleteCustomerGiftInList hides gift only for owner without deleting record or code', () => {
  const g1 = makeGift({ prizeDeliveryId: 'deliv_1', uid: 'cust_1', cardId: 'card_1' });
  const g2 = makeGift({
    prizeDeliveryId: 'deliv_2',
    uid: 'cust_1',
    cardId: 'card_2',
    prizeCode: 'WIN-777333',
    awardedAtMillis: 1_700_000_010_000,
  });

  const initialCount = countVisibleCustomerGifts([g1, g2], 'cust_1');
  assert.equal(initialCount, 2);

  const { updatedRecord, nextRecords } = softDeleteCustomerGiftInList({
    records: [g1, g2],
    uid: 'cust_1',
    prizeDeliveryId: 'deliv_1',
    nowMillis: 1_700_000_500_000,
  });

  assert.ok(updatedRecord);
  assert.equal(updatedRecord?.hiddenByCustomer, true);
  assert.equal(updatedRecord?.prizeCode, 'WIN-884422'); // Underlying code never erased
  assert.equal(nextRecords.length, 2); // Record retained in store
  assert.equal(countVisibleCustomerGifts(nextRecords, 'cust_1'), 1);
  assert.ok(GIFT_BOX_SOFT_DELETE_NOTICE_AR.includes('لن يتم إلغاء كود الجائزة الأصلي'));
});
