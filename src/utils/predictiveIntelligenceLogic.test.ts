import test from 'node:test';
import assert from 'node:assert/strict';
import type { PackageItem, SavedCard } from '../types/hotspot';
import type {
  DailyUsagePoint,
  PrizeVoucherRecord,
  UserMyPrizeRecord,
} from '../types/nitroFeatures';
import type { AdminControlHubSummaryMetrics } from './adminControlHubLogic';
import {
  computeAdminPriorityAlerts,
  computeSessionRunwayIntelligence,
  computeUsageForecastAndPackageMatch,
  extractSmartVoucherCode,
  parsePackageSizeToMb,
  resolveQuickVoucherSuggestion,
} from './predictiveIntelligenceLogic';

function makeGift(overrides: Partial<UserMyPrizeRecord> = {}): UserMyPrizeRecord {
  return {
    prizeDeliveryId: 'del-1',
    uid: 'u-1',
    cardId: 'card-1',
    roundId: 'round-1',
    prizeId: 'prize-1',
    prizeProfile: 'كرت 500 ريال',
    prizeCode: '77889900',
    maskedCode: '****9900',
    sourceGame: 'NITRO_CARDS',
    status: 'DELIVERED',
    awardedAtMillis: 1_700_000_000_000,
    deliveredAtMillis: 1_700_000_000_000,
    acknowledgedAtMillis: null,
    fulfilledFromBackorder: false,
    ...overrides,
  };
}

function makePrizeVoucher(
  overrides: Partial<PrizeVoucherRecord>
): PrizeVoucherRecord {
  return {
    id: 'pv-1',
    encryptedCode: 'enc',
    codeHash: 'hash',
    maskedCode: '****1234',
    prizeProfile: 'كرت 500',
    status: 'AVAILABLE',
    createdAtMillis: 1_700_000_000_000,
    ...overrides,
  };
}

test('extractSmartVoucherCode cleans Arabic digits, dashed codes, and noisy SMS/WhatsApp messages', () => {
  assert.equal(
    extractSmartVoucherCode(
      'أهلاً بك! رقم الكرت: ٨٨٤٤-١١٢٢ فئة 500 ريال صالح 24 ساعة'
    ),
    '88441122'
  );
  assert.equal(
    extractSmartVoucherCode('Voucher code 5511 9922 expires in 48h'),
    '55119922'
  );
  assert.equal(extractSmartVoucherCode('  12345678  '), '12345678');
  assert.equal(extractSmartVoucherCode(''), '');
});

test('resolveQuickVoucherSuggestion prioritizes AVAILABLE gift over saved card and hides when input is non-empty', () => {
  const saved: SavedCard[] = [{ username: '99112233', password: '' }];

  // Hidden when user already started typing
  assert.equal(
    resolveQuickVoucherSuggestion({
      cardInput: '12',
      availableGifts: [makeGift()],
      savedCards: saved,
    }),
    null
  );

  // Prioritizes available gift over saved card
  const giftSuggestion = resolveQuickVoucherSuggestion({
    cardInput: '',
    availableGifts: [
      makeGift({
        prizeDeliveryId: 'used',
        status: 'REDEEMED',
        prizeCode: '11111111',
      }),
      makeGift({
        prizeDeliveryId: 'avail',
        status: 'DELIVERED',
        prizeCode: '77889900',
      }),
    ],
    savedCards: saved,
  });
  assert.equal(giftSuggestion?.source, 'gift');
  assert.equal(giftSuggestion?.code, '77889900');

  // Falls back to last saved card when no available gift exists
  const savedSuggestion = resolveQuickVoucherSuggestion({
    cardInput: '',
    availableGifts: [makeGift({ status: 'REDEEMED' })],
    savedCards: saved,
  });
  assert.equal(savedSuggestion?.source, 'saved');
  assert.equal(savedSuggestion?.code, '99112233');
});

test('computeSessionRunwayIntelligence calculates burn rate, runway duration, and recommends Data Saver on high burn or low quota', () => {
  const MB = 1024 * 1024;
  // 200 MB used in 30 minutes => 400 MB/hr; 200 MB remaining => ~30 mins runway (critical)
  const critical = computeSessionRunwayIntelligence({
    bytesIn: 20 * MB,
    bytesOut: 180 * MB,
    remainBytesTotal: 200 * MB,
    uptime: '30m',
    blockGoogleUpdates: false,
  });
  assert.equal(critical.tone, 'critical');
  assert.equal(critical.burnRateMbPerHour, 400);
  assert.equal(critical.estimatedRunwayMinutes, 30);
  assert.equal(critical.recommendDataSaver, true);

  // 100 MB used in 2 hours => 50 MB/hr; 900 MB remaining => 18 hours (healthy)
  const healthy = computeSessionRunwayIntelligence({
    bytesIn: 10 * MB,
    bytesOut: 90 * MB,
    remainBytesTotal: 900 * MB,
    uptime: '2h',
    blockGoogleUpdates: true,
  });
  assert.equal(healthy.tone, 'healthy');
  assert.equal(healthy.burnRateMbPerHour, 50);
  assert.equal(healthy.recommendDataSaver, false);
});

test('computeUsageForecastAndPackageMatch aggregates per day, forecasts 7-day usage, and picks best-fit catalog package', () => {
  assert.equal(parsePackageSizeToMb('2 جيجا'), 2048);
  assert.equal(parsePackageSizeToMb('500 ميجا'), 500);
  assert.equal(parsePackageSizeToMb('1.5 GB'), 1536);

  const MB = 1024 * 1024;
  const records: DailyUsagePoint[] = [
    {
      date: '2026-12-09',
      voucherCode: '11112222',
      bytesUsed: 150 * MB,
      secondsUsed: 1800,
    },
    {
      date: '2026-12-09',
      voucherCode: '33334444',
      bytesUsed: 150 * MB,
      secondsUsed: 1800,
    },
    {
      date: '2026-12-10',
      voucherCode: '11112222',
      bytesUsed: 400 * MB,
      secondsUsed: 3600,
    },
  ];
  const packages: PackageItem[] = [
    { title: 'فئة 100 ريال', time: 'يوم', size: '500 ميجا', price: '100', speed: '2M' },
    { title: 'فئة 500 ريال', time: 'أسبوع', size: '3 جيجا', price: '500', speed: '4M' },
    { title: 'فئة 1000 ريال', time: 'شهر', size: '8 جيجا', price: '1000', speed: '8M' },
  ];

  // Day 1 = 300 MB, Day 2 = 400 MB => avg daily = 350 MB => weekly = 2450 MB => fits 3 GB (3072 MB)
  const forecast = computeUsageForecastAndPackageMatch({ records, packages });
  assert.equal(forecast.hasData, true);
  assert.equal(forecast.activeDaysCount, 2);
  assert.equal(forecast.avgDailyMb, 350);
  assert.equal(forecast.projectedWeeklyMb, 2450);
  assert.equal(forecast.peakDayDate, '2026-12-10');
  assert.equal(forecast.recommendedPackage?.title, 'فئة 500 ريال');
});

test('computeAdminPriorityAlerts flags depleted prize tiers and unread support chats without database alerts', () => {
  const baseMetrics: AdminControlHubSummaryMetrics = {
    customersCount: 12,
    topConsumersCount: 10,
    weeklyArchivesCount: 2,
    winnersCount: 5,
    activeTiersCount: 3,
    availablePrizesCount: 2,
    unreadThreadsCount: 3,
    totalAdsCount: 2,
    dropdownItemsCount: 14,
    pendingSyncCount: 4,
  };

  const prizes: PrizeVoucherRecord[] = [
    makePrizeVoucher({ id: '1', prizeProfile: 'كرت 200', status: 'DELIVERED' }),
    makePrizeVoucher({ id: '2', prizeProfile: 'كرت 500', status: 'AVAILABLE' }),
    makePrizeVoucher({ id: '3', prizeProfile: 'كرت 500', status: 'AVAILABLE' }),
  ];

  const alerts = computeAdminPriorityAlerts({ metrics: baseMetrics, prizes });
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].targetSection, 'prize-inventory');
  assert.equal(alerts[0].severity, 'critical');
  assert.equal(alerts[1].targetSection, 'inbox');
  assert.equal(
    alerts.some((a) => a.targetSection === 'database-control'),
    false
  );

  const welcomeDepletedAlerts = computeAdminPriorityAlerts({
    metrics: { ...baseMetrics, unreadThreadsCount: 0, pendingSyncCount: 0, availablePrizesCount: 5 },
    prizes: [
      makePrizeVoucher({ id: 'g1', prizeProfile: 'كرت 500', prizeCategory: 'GAME_PRIZE', status: 'AVAILABLE' }),
      makePrizeVoucher({ id: 'g2', prizeProfile: 'كرت 500', prizeCategory: 'GAME_PRIZE', status: 'AVAILABLE' }),
      makePrizeVoucher({ id: 'g3', prizeProfile: 'كرت 500', prizeCategory: 'GAME_PRIZE', status: 'AVAILABLE' }),
      makePrizeVoucher({ id: 'g4', prizeProfile: 'كرت 500', prizeCategory: 'GAME_PRIZE', status: 'AVAILABLE' }),
      makePrizeVoucher({ id: 'w1', prizeProfile: 'هدية ترحيب', prizeCategory: 'NEW_USER_WELCOME', status: 'DELIVERED' }),
    ],
  });
  assert.equal(welcomeDepletedAlerts.some((a) => a.id === 'welcome-prize-stock-empty'), true);
});

test('computeSessionRunwayIntelligence treats open unlimited balance (hasDataQuota=false) as healthy even when remainBytesTotal is 0', () => {
  const MB = 1024 * 1024;
  const openInsight = computeSessionRunwayIntelligence({
    bytesIn: 25 * MB,
    bytesOut: 175 * MB,
    remainBytesTotal: 0,
    uptime: '30m',
    blockGoogleUpdates: false,
    hasDataQuota: false,
  });

  assert.equal(openInsight.tone, 'healthy');
  assert.equal(openInsight.estimatedRunwayMinutes, null);
  assert.equal(openInsight.burnRateMbPerHour, 400);
  assert.equal(openInsight.recommendDataSaver, false);
  assert.ok(openInsight.headlineAr.includes('مفتوح'));
  assert.ok(!openInsight.headlineAr.includes('النفاد'));
});

