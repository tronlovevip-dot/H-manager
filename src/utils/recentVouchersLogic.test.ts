import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatArabicRelativeTime,
  buildRecentVoucherDisplayItems,
} from './recentVouchersLogic';
import {
  MAX_RECENT_VOUCHERS,
  loadRecentVouchers,
  saveRecentVoucher,
  type StorageLike,
} from './androidBridge';
import type { SavedCard } from '../types/hotspot';
import type { UsedVoucherRecord } from '../types/nitroFeatures';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test('formatArabicRelativeTime renders natural Arabic labels across seconds, minutes, hours, days, and months', () => {
  const now = 1_760_000_000_000;
  assert.equal(formatArabicRelativeTime(undefined, now), null);
  assert.equal(formatArabicRelativeTime(now - 20_000, now), 'الآن');
  assert.equal(formatArabicRelativeTime(now - 1 * MINUTE, now), 'قبل دقيقة');
  assert.equal(formatArabicRelativeTime(now - 2 * MINUTE, now), 'قبل دقيقتين');
  assert.equal(formatArabicRelativeTime(now - 5 * MINUTE, now), 'قبل 5 دقائق');
  assert.equal(formatArabicRelativeTime(now - 15 * MINUTE, now), 'قبل 15 دقيقة');
  assert.equal(formatArabicRelativeTime(now - 1 * HOUR, now), 'قبل ساعة');
  assert.equal(formatArabicRelativeTime(now - 2 * HOUR, now), 'قبل ساعتين');
  assert.equal(formatArabicRelativeTime(now - 6 * HOUR, now), 'قبل 6 ساعات');
  assert.equal(formatArabicRelativeTime(now - 1 * DAY, now), 'قبل يوم');
  assert.equal(formatArabicRelativeTime(now - 2 * DAY, now), 'قبل يومين');
  assert.equal(formatArabicRelativeTime(now - 5 * DAY, now), 'قبل 5 أيام');
  assert.equal(formatArabicRelativeTime(now - 14 * DAY, now), 'قبل 14 يوم');
  assert.equal(formatArabicRelativeTime(now - 35 * DAY, now), 'قبل شهر');
});

test('saveRecentVoucher stores up to 10 unique cards with savedAtMillis and status metadata', () => {
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
  };

  assert.equal(MAX_RECENT_VOUCHERS, 10);

  for (let i = 1; i <= 12; i += 1) {
    saveRecentVoucher(`100000${String(i).padStart(2, '0')}`, storage, {
      savedAtMillis: 1_700_000_000_000 + i * 1000,
      status: i === 12 ? 'ACTIVE' : 'ENDED',
    });
  }

  const saved = loadRecentVouchers(storage);
  assert.equal(saved.length, 10);
  assert.equal(saved[0].username, '10000012');
  assert.equal(saved[0].status, 'ACTIVE');
  assert.equal(saved[9].username, '10000003');
  assert.equal(saved[9].savedAtMillis, 1_700_000_003_000);
});

test('buildRecentVoucherDisplayItems ranks latest as 1, resolves Arabic time and matches voucher status from usedVouchers', () => {
  const now = 1_760_000_000_000;
  const savedCards: SavedCard[] = [
    { username: '11112222', password: '', savedAtMillis: now - 2 * HOUR },
    { username: '33334444', password: '' },
    { username: '55556666', password: '', savedAtMillis: now - 5 * DAY, status: 'ENDED' },
    { username: '77778888', password: '' },
  ];

  const usedVouchers: UsedVoucherRecord[] = [
    {
      id: 'u1',
      voucherCode: '11112222',
      maskedCode: '****2222',
      packageName: '1GB',
      speedProfile: '2M',
      status: 'ACTIVE',
      firstLoginAtMillis: now - 3 * HOUR,
      lastUsedAtMillis: now - 2 * HOUR,
      totalBytesUsed: 100,
      downloadBytesUsed: 80,
      uploadBytesUsed: 20,
      remainBytes: 900,
      hasDataQuota: true,
      sessionsCount: 1,
    },
    {
      id: 'u2',
      voucherCode: '33334444',
      maskedCode: '****4444',
      packageName: '2GB',
      speedProfile: '4M',
      status: 'EXHAUSTED',
      firstLoginAtMillis: now - 2 * DAY,
      lastUsedAtMillis: now - 1 * DAY,
      totalBytesUsed: 2000,
      downloadBytesUsed: 1800,
      uploadBytesUsed: 200,
      remainBytes: 0,
      hasDataQuota: true,
      sessionsCount: 2,
    },
  ];

  const items = buildRecentVoucherDisplayItems(savedCards, usedVouchers, now, 10);
  assert.equal(items.length, 4);

  assert.equal(items[0].rank, 1);
  assert.equal(items[0].relativeTimeAr, 'قبل ساعتين');
  assert.equal(items[0].statusLabelAr, 'نشط');
  assert.equal(items[0].statusTone, 'active');

  assert.equal(items[1].rank, 2);
  assert.equal(items[1].relativeTimeAr, 'قبل يوم');
  assert.equal(items[1].statusLabelAr, 'مستنفد');
  assert.equal(items[1].statusTone, 'exhausted');

  assert.equal(items[2].rank, 3);
  assert.equal(items[2].relativeTimeAr, 'قبل 5 أيام');
  assert.equal(items[2].statusLabelAr, 'منتهي');
  assert.equal(items[2].statusTone, 'ended');

  assert.equal(items[3].rank, 4);
  assert.equal(items[3].relativeTimeAr, null);
  assert.equal(items[3].statusLabelAr, null);
});
