import test from 'node:test';
import assert from 'node:assert/strict';
import type { UserMyPrizeRecord } from '../types/nitroFeatures';
import {
  filterGiftBoxByTab,
  mapVoucherKeyEventToAction,
} from './hudMotionAndUxLogic';

function makeGift(overrides: Partial<UserMyPrizeRecord>): UserMyPrizeRecord {
  return {
    prizeDeliveryId: 'del-1',
    uid: 'u1',
    cardId: 'card-1',
    roundId: 'round-1',
    prizeId: 'prize-1',
    prizeCode: 'NITRO-7777',
    maskedCode: 'NITRO-****',
    prizeProfile: 'كرت 500 ريال',
    deliveredAtMillis: 1_700_000_000_000,
    awardedAtMillis: 1_700_000_000_000,
    acknowledgedAtMillis: null,
    fulfilledFromBackorder: false,
    sourceGame: 'NITRO_CARDS',
    status: 'DELIVERED',
    ...overrides,
  };
}

test('filterGiftBoxByTab accurately partitions AVAILABLE vs USED/EXPIRED gifts', () => {
  const gifts: UserMyPrizeRecord[] = [
    makeGift({ prizeDeliveryId: 'g1', status: 'DELIVERED' }),
    makeGift({ prizeDeliveryId: 'g2', status: 'REDEEMED' }),
    makeGift({ prizeDeliveryId: 'g3', status: 'DELIVERED', expiresAtMillis: 1_000_000_000_000 }),
    makeGift({ prizeDeliveryId: 'g4', status: 'ACKNOWLEDGED' }),
  ];

  const all = filterGiftBoxByTab(gifts, 'ALL');
  assert.equal(all.allCount, 4);
  assert.equal(all.availableCount, 2);
  assert.equal(all.archiveCount, 2);
  assert.equal(all.filtered.length, 4);

  const avail = filterGiftBoxByTab(gifts, 'AVAILABLE');
  assert.deepEqual(
    avail.filtered.map((g) => g.prizeDeliveryId),
    ['g1', 'g4']
  );

  const archive = filterGiftBoxByTab(gifts, 'ARCHIVE');
  assert.deepEqual(
    archive.filtered.map((g) => g.prizeDeliveryId),
    ['g2', 'g3']
  );
});

test('mapVoucherKeyEventToAction handles Latin digits, Arabic digits, Backspace, Enter, and ignores shortcuts/inputs', () => {
  assert.deepEqual(mapVoucherKeyEventToAction({ key: '7' }), {
    type: 'digit',
    digit: '7',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: '٥' }), {
    type: 'digit',
    digit: '5',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'Backspace' }), {
    type: 'backspace',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'Escape' }), {
    type: 'clear',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'Enter' }), {
    type: 'submit',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'a' }), {
    type: 'ignore',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'v', ctrlKey: true }), {
    type: 'ignore',
  });
  assert.deepEqual(
    mapVoucherKeyEventToAction({
      key: '4',
      targetTagName: 'INPUT',
      targetInputId: 'other-email-field',
    }),
    { type: 'ignore' }
  );
  assert.deepEqual(
    mapVoucherKeyEventToAction({
      key: '4',
      targetTagName: 'INPUT',
      targetInputId: 'card-code-input',
    }),
    { type: 'digit', digit: '4' }
  );
});
