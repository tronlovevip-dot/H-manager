import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_CONTROL_CENTER_SECTIONS,
  MAX_PINNED_ADMIN_SECTIONS,
  computeAdminControlHubMetrics,
  getControlSectionMetricLabel,
  resolveAdminBackStep,
  sanitizePinnedSections,
  togglePinnedSection,
} from './adminControlHubLogic';
import { resolveAuthorizedPortalRoute } from './adminAuthLogic';
import { createDefaultWheelGovernanceConfig } from './wheelControlLogic';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  GameWinnerRecord,
  PrizeVoucherRecord,
} from '../types/nitroFeatures';

test('ADMIN_CONTROL_CENTER_SECTIONS covers all 13 Admin sections without duplicates or Home', () => {
  const ids = ADMIN_CONTROL_CENTER_SECTIONS.map((s) => s.id);
  assert.equal(ids.length, 13);
  assert.equal(new Set(ids).size, 13);
  for (const expected of [
    'notifications',
    'customers',
    'device-locations',
    'top-consumers',
    'general-consumption',
    'wheel-winners',
    'wheel-control',
    'prize-inventory',
    'inbox',
    'ads-control',
    'dropdown-content',
    'speed-control',
    'database-control',
  ] as const) {
    assert.ok(ids.includes(expected), `Missing ${expected} in Control Hub`);
  }
  for (const sec of ADMIN_CONTROL_CENTER_SECTIONS) {
    assert.ok(sec.title.trim().length > 0);
    assert.ok(sec.shortTitle.trim().length > 0);
    assert.ok(sec.subtitle.trim().length > 8);
  }
});

test('computeAdminControlHubMetrics and getControlSectionMetricLabel return accurate live labels', () => {
  const gov = createDefaultWheelGovernanceConfig({ packages: [] });
  gov.cardTierRules = [
    {
      tierId: 't1',
      label: '100',
      priceLabel: '100',
      sizeLabel: '1GB',
      estimatedBytes: 1024,
      enabled: true,
      initialAttempts: 1,
    },
    {
      tierId: 't2',
      label: '200',
      priceLabel: '200',
      sizeLabel: '2GB',
      estimatedBytes: 2048,
      enabled: false,
      initialAttempts: 2,
    },
  ];
  const metrics = computeAdminControlHubMetrics({
    unreadNotificationsCount: 2,
    totalNotificationsCount: 7,
    customers: [{ uid: 'u1' } as AdminCustomerRecord, { uid: 'u2' } as AdminCustomerRecord],
    topConsumersCount: 6,
    weeklyArchivesCount: 3,
    generalConsumptionAppsCount: 10,
    generalConsumptionCustomersCount: 4,
    winners: [{ id: 'w1' } as GameWinnerRecord],
    wheelGovernance: gov,
    prizes: [
      { id: 'p1', status: 'AVAILABLE' } as PrizeVoucherRecord,
      { id: 'p2', status: 'DELIVERED' } as PrizeVoucherRecord,
    ],
    threads: [{ uid: 'u1', unreadByAdmin: 3 } as AdminSupportThread],
    adsCount: 4,
    dropdownItemsCount: 27,
    speedOptionsCount: 6,
    visibleSpeedOptionsCount: 5,
    pendingSyncCount: 2,
  });

  assert.equal(getControlSectionMetricLabel('notifications', metrics), '2 تنبيه جديد');
  assert.equal(
    getControlSectionMetricLabel('notifications', {
      ...metrics,
      unreadNotificationsCount: 0,
      totalNotificationsCount: 5,
    }),
    '5 سجل محفوظ'
  );
  assert.equal(
    getControlSectionMetricLabel('notifications', {
      ...metrics,
      unreadNotificationsCount: 0,
      totalNotificationsCount: 0,
    }),
    'لا توجد تنبيهات'
  );
  assert.equal(getControlSectionMetricLabel('customers', metrics), '2 عميل');
  assert.equal(getControlSectionMetricLabel('top-consumers', metrics), '6 متصدر · 3 أسبوع');
  assert.equal(
    getControlSectionMetricLabel('general-consumption', metrics),
    '10 تطبيق · 4 عميل'
  );
  assert.equal(
    getControlSectionMetricLabel('general-consumption', {
      ...metrics,
      generalConsumptionAppsCount: 0,
      generalConsumptionCustomersCount: 0,
    }),
    'أعلى 10 تطبيقات'
  );
  assert.equal(getControlSectionMetricLabel('wheel-winners', metrics), '1 فائز');
  assert.equal(getControlSectionMetricLabel('wheel-control', metrics), '1 شرائح مفعّلة');
  assert.equal(getControlSectionMetricLabel('prize-inventory', metrics), '1 كرت متاح');
  assert.equal(getControlSectionMetricLabel('inbox', metrics), '3 غير مقروءة');
  assert.equal(getControlSectionMetricLabel('ads-control', metrics), '4 حملة');
  assert.equal(getControlSectionMetricLabel('dropdown-content', metrics), '27 عنصر');
  assert.equal(getControlSectionMetricLabel('speed-control', metrics), '5 ظاهرة · 6 سرعات');
  assert.equal(
    getControlSectionMetricLabel('speed-control', {
      ...metrics,
      speedOptionsCount: 6,
      visibleSpeedOptionsCount: 6,
    }),
    '6 سرعات'
  );
  assert.equal(getControlSectionMetricLabel('database-control', metrics), '2 معلق');
});

test('resolveAdminBackStep unwinds chat -> hub -> home cleanly and route permissions stay restricted', () => {
  assert.equal(
    resolveAdminBackStep({ hubViewMode: 'section', hasSelectedChatThread: true }),
    'clear-thread'
  );
  assert.equal(
    resolveAdminBackStep({ hubViewMode: 'section', hasSelectedChatThread: false }),
    'return-to-hub'
  );
  assert.equal(
    resolveAdminBackStep({ hubViewMode: 'hub', hasSelectedChatThread: false }),
    'exit-to-home'
  );

  // Guests & non-admin subscribers still blocked from 'admin'
  assert.equal(resolveAuthorizedPortalRoute('admin', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('admin', false, true), 'home');
  assert.equal(resolveAuthorizedPortalRoute('admin', true, true), 'admin');
});

test('pinned favorite shortcuts sanitize duplicates/invalid IDs and enforce max 3 cap', () => {
  const cleaned = sanitizePinnedSections([
    'inbox',
    'unknown-tab',
    'inbox',
    'customers',
    'wheel-winners',
    'ads-control',
  ]);
  assert.deepEqual(cleaned, ['inbox', 'customers', 'wheel-winners']);
  assert.equal(MAX_PINNED_ADMIN_SECTIONS, 3);

  const r1 = togglePinnedSection([], 'inbox');
  assert.equal(r1.action, 'pinned');
  assert.deepEqual(r1.next, ['inbox']);

  const r2 = togglePinnedSection(r1.next, 'customers');
  const r3 = togglePinnedSection(r2.next, 'wheel-winners');
  assert.deepEqual(r3.next, ['inbox', 'customers', 'wheel-winners']);

  // Attempting 4th shortcut returns limit-reached cleanly
  const r4 = togglePinnedSection(r3.next, 'ads-control');
  assert.equal(r4.changed, false);
  assert.equal(r4.action, 'limit-reached');
  assert.deepEqual(r4.next, ['inbox', 'customers', 'wheel-winners']);

  // Unpinning frees slot
  const r5 = togglePinnedSection(r3.next, 'customers');
  assert.equal(r5.changed, true);
  assert.equal(r5.action, 'unpinned');
  assert.deepEqual(r5.next, ['inbox', 'wheel-winners']);
});

test('computeAdminControlHubMetrics excludes deleted/admin customers and reflects zero unread support after reading', () => {
  const gov = createDefaultWheelGovernanceConfig({ packages: [] });
  const metrics = computeAdminControlHubMetrics({
    unreadNotificationsCount: 0,
    totalNotificationsCount: 0,
    customers: [
      {
        uid: 'c-active',
        email: 'user1@example.com',
        role: 'user',
        isDeleted: false,
      } as AdminCustomerRecord,
      {
        uid: 'c-deleted',
        email: 'user2@example.com',
        role: 'user',
        isDeleted: true,
      } as AdminCustomerRecord,
      {
        uid: 'c-super-admin',
        email: 'strangerperson621@gmail.com',
        role: 'user',
        isDeleted: false,
      } as AdminCustomerRecord,
      {
        uid: 'c-role-admin',
        email: 'admin2@example.com',
        role: 'admin',
        isDeleted: false,
      } as AdminCustomerRecord,
    ],
    topConsumersCount: 1,
    weeklyArchivesCount: 0,
    winners: [],
    wheelGovernance: gov,
    prizes: [],
    threads: [{ uid: 'c-active', unreadByAdmin: 0 } as AdminSupportThread],
    adsCount: 0,
    dropdownItemsCount: 0,
    pendingSyncCount: 0,
  });

  assert.equal(metrics.customersCount, 1);
  assert.equal(getControlSectionMetricLabel('customers', metrics), '1 عميل');
  assert.equal(metrics.unreadThreadsCount, 0);
  assert.equal(getControlSectionMetricLabel('inbox', metrics), 'محدّث');
});
