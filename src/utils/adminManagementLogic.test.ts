import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  GameWinnerRecord,
  VaultVoucher,
} from '../types/nitroFeatures';
import {
  appendMessageToAdminThread,
  countUnreadAdminSupportMessages,
  extractVaultAccountChips,
  filterAdminCustomers,
  filterVaultVouchers,
  getLatestAdminReplyMillis,
  getLatestTenWinners,
  getSpeedSmartTooltipSimulation,
  getTotalUnreadSupportCount,
  mergeCustomerGameWinners,
  summarizeCustomerConsumption,
  validateAdminCustomerEdit,
} from './adminManagementLogic';

const SAMPLE_CUSTOMERS: AdminCustomerRecord[] = [
  {
    uid: 'cust-1',
    fullName: 'أحمد صالح المقطري',
    email: 'ahmed@example.com',
    phone: '771234567',
    role: 'user',
    isDeleted: false,
    remainingAttempts: 2,
    totalAttempts: 3,
    activeVoucher: '77410293',
    bytesUsedTotal: 1024 * 1024 * 500,
    remainBytesTotal: 1024 * 1024 * 500,
    sessionTimeLeft: '4d12h',
    dailyRecords: [
      {
        date: '2026-11-17',
        voucherCode: '77410293',
        bytesUsed: 1024 * 1024 * 200,
        secondsUsed: 1800,
      },
      {
        date: '2026-11-18',
        voucherCode: '77410293',
        bytesUsed: 1024 * 1024 * 300,
        secondsUsed: 2400,
      },
    ],
    createdAtMillis: 1000,
  },
  {
    uid: 'cust-2',
    fullName: 'سارة محمد الشرعبي',
    email: 'sara@example.com',
    phone: '779876543',
    role: 'user',
    isDeleted: true,
    remainingAttempts: 0,
    totalAttempts: 3,
    activeVoucher: '77395120',
    bytesUsedTotal: 0,
    remainBytesTotal: 1000,
    sessionTimeLeft: '1d',
    dailyRecords: [],
    createdAtMillis: 2000,
  },
];

test('filterAdminCustomers hides deleted records and matches name, email, phone, and voucher', () => {
  assert.equal(filterAdminCustomers(SAMPLE_CUSTOMERS, '').length, 1);
  assert.equal(filterAdminCustomers(SAMPLE_CUSTOMERS, '771234').length, 1);
  assert.equal(filterAdminCustomers(SAMPLE_CUSTOMERS, 'ahmed@').length, 1);
  assert.equal(filterAdminCustomers(SAMPLE_CUSTOMERS, 'سارة').length, 0);
});

test('validateAdminCustomerEdit normalizes valid Yemen Mobile and rejects invalid inputs', () => {
  const ok = validateAdminCustomerEdit({
    fullName: '  طارق   علي ',
    email: ' TARIQ@Example.Com ',
    phone: '+967 771 234 567',
    role: 'user',
    remainingAttempts: 5,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized.fullName, 'طارق علي');
  assert.equal(ok.normalized.email, 'tariq@example.com');
  assert.equal(ok.normalized.phone, '771234567');

  const badPhone = validateAdminCustomerEdit({
    fullName: 'طارق علي',
    email: 'tariq@example.com',
    phone: '731234567',
    role: 'user',
    remainingAttempts: 3,
  });
  assert.equal(badPhone.valid, false);
});

test('summarizeCustomerConsumption computes byte totals, seconds, peak, and percentage accurately', () => {
  const summary = summarizeCustomerConsumption(SAMPLE_CUSTOMERS[0]);
  assert.equal(summary.totalBytesUsed, 1024 * 1024 * 500);
  assert.equal(summary.totalSecondsUsed, 4200);
  assert.equal(summary.peakDayBytes, 1024 * 1024 * 300);
  assert.equal(summary.usagePercentage, 50);
});

test('mergeCustomerGameWinners links won vouchers and tracks remaining attempts per customer', () => {
  const winners: GameWinnerRecord[] = [
    {
      id: 'w1',
      uid: 'cust-1',
      userName: 'أحمد صالح المقطري',
      userPhone: '771234567',
      sourceVoucher: '77410293',
      sourceProfile: '2M',
      freeVoucher: 'WIN991122',
      prizeProfile: '4M',
      gameType: 'WHEEL',
      wonAtMillis: 5000,
    },
  ];
  const merged = mergeCustomerGameWinners(SAMPLE_CUSTOMERS, winners);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].remainingAttempts, 2);
  assert.equal(merged[0].wonVouchers.length, 1);
  assert.equal(merged[0].wonVouchers[0].freeVoucher, 'WIN991122');
});

test('appendMessageToAdminThread increments unread for user messages and clears on admin reply', () => {
  const initial: AdminSupportThread[] = [
    {
      uid: 'cust-1',
      userName: 'أحمد',
      userPhone: '771234567',
      lastMessage: 'مرحباً',
      updatedAtMillis: 1000,
      unreadByAdmin: 1,
      messages: [
        {
          id: 'm1',
          senderId: 'cust-1',
          isAdmin: false,
          text: 'مرحباً',
          timestampMillis: 1000,
        },
      ],
    },
  ];
  assert.equal(getTotalUnreadSupportCount(initial), 1);

  const afterReply = appendMessageToAdminThread(initial, {
    uid: 'cust-1',
    userName: 'أحمد',
    userPhone: '771234567',
    message: {
      id: 'm2',
      senderId: 'admin',
      isAdmin: true,
      text: 'أهلاً بك، تم التنفيذ',
      timestampMillis: 2000,
    },
  });
  assert.equal(getTotalUnreadSupportCount(afterReply), 0);
  assert.equal(afterReply[0].messages.length, 2);
  assert.equal(afterReply[0].lastMessage, 'أهلاً بك، تم التنفيذ');
});

test('getLatestTenWinners sorts newest-first, preserves account names, and caps strictly at 10', () => {
  const twelveEntries: GameWinnerRecord[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `w-${idx + 1}`,
    uid: `u-${idx + 1}`,
    userName: idx === 0 ? '   ' : `حساب فائز ${idx + 1}`,
    userPhone: '771234567',
    sourceVoucher: '77410293',
    sourceProfile: '2M',
    freeVoucher: `WIN100${idx}`,
    prizeProfile: 'نيترو هدية 1 جيجا',
    gameType: idx % 2 === 0 ? 'WHEEL' : 'ARROW',
    wonAtMillis: (idx + 1) * 1000,
  }));

  const topTen = getLatestTenWinners(twelveEntries);
  assert.equal(topTen.length, 10);
  assert.equal(topTen[0].accountName, 'حساب فائز 12');
  assert.equal(topTen[9].accountName, 'حساب فائز 3');
  assert.equal('freeVoucher' in topTen[0], false);

  const fallbackResult = getLatestTenWinners([twelveEntries[0]]);
  assert.equal(fallbackResult[0].accountName, 'مشترك نيترو');
});

test('getSpeedSmartTooltipSimulation returns distinct indicative guidance per speed tier', () => {
  const eco = getSpeedSmartTooltipSimulation('اقتصادي/Eco Speed/512k-M1', '512K/1M');
  const normal = getSpeedSmartTooltipSimulation('متوسط/Normal Speed/2M-4M', '2M/4M');
  const nitro = getSpeedSmartTooltipSimulation('بلا حدود/Nitro Speed', '0M/0M');

  assert.equal(eco.tierKey, 'ECO');
  assert.equal(normal.tierKey, 'NORMAL');
  assert.equal(nitro.tierKey, 'NITRO');
  assert.ok(nitro.simulatedPingMs < normal.simulatedPingMs);
  assert.ok(normal.simulatedPingMs < eco.simulatedPingMs);
  assert.ok(normal.performanceDeltaAr.length > 5);
  assert.ok(normal.badgeText.includes('قيم استرشادية'));
  assert.ok(eco.simulationAdviceAr.includes('استرشادية'));
});

test('getLatestAdminReplyMillis and countUnreadAdminSupportMessages track subscriber unread admin replies accurately', () => {
  const messages = [
    { isAdmin: false, timestampMillis: 1000 },
    { isAdmin: true, timestampMillis: 2000 },
    { isAdmin: false, timestampMillis: 2500 },
    { isAdmin: true, timestampMillis: 3000 },
    { isAdmin: true, timestampMillis: 4000 },
  ];

  assert.equal(getLatestAdminReplyMillis([]), 0);
  assert.equal(getLatestAdminReplyMillis(messages), 4000);
  assert.equal(countUnreadAdminSupportMessages(messages, 0), 3);
  assert.equal(countUnreadAdminSupportMessages(messages, 2000), 2);
  assert.equal(countUnreadAdminSupportMessages(messages, 4000), 0);
  assert.equal(countUnreadAdminSupportMessages(messages, 5000), 0);
});

test('extractVaultAccountChips and filterVaultVouchers filter by account, status, and search query', () => {
  const sampleVouchers: VaultVoucher[] = [
    {
      id: 'WIN842910',
      voucherCode: 'WIN842910',
      source: 'GIFT_WIN',
      status: 'ACTIVE',
      isGiftWin: true,
      speedProfile: 'NITRO 4G-8M',
      remainBytes: 1000,
      timeLeft: '24h',
      notes: 'هدية',
      savedAtMillis: 100,
      accountName: 'ياسين علي السامعي',
      accountPhone: '774102930',
    },
    {
      id: '88210455',
      voucherCode: '88210455',
      source: 'CONNECTED',
      status: 'SAVED',
      isGiftWin: false,
      speedProfile: 'متوسط 4M',
      remainBytes: 2000,
      timeLeft: '48h',
      notes: 'باقة',
      savedAtMillis: 200,
      accountName: 'أحمد صالح المقطري',
      accountPhone: '771582409',
    },
  ];

  const chips = extractVaultAccountChips(sampleVouchers, SAMPLE_CUSTOMERS);
  assert.ok(chips.some((c) => c.accountName === 'أحمد صالح المقطري' && c.count === 1));
  assert.ok(chips.some((c) => c.accountName === 'ياسين علي السامعي' && c.count === 1));

  const byAccount = filterVaultVouchers(sampleVouchers, {
    searchQuery: '',
    statusFilter: 'ALL',
    accountFilter: 'أحمد صالح المقطري',
  });
  assert.equal(byAccount.length, 1);
  assert.equal(byAccount[0].voucherCode, '88210455');

  const byGift = filterVaultVouchers(sampleVouchers, {
    searchQuery: '',
    statusFilter: 'GIFT_WIN',
    accountFilter: 'ALL',
  });
  assert.equal(byGift.length, 1);
  assert.equal(byGift[0].voucherCode, 'WIN842910');

  const byPhoneSearch = filterVaultVouchers(sampleVouchers, {
    searchQuery: '771582',
    statusFilter: 'ALL',
    accountFilter: 'ALL',
  });
  assert.equal(byPhoneSearch.length, 1);
  assert.equal(byPhoneSearch[0].accountName, 'أحمد صالح المقطري');
});


