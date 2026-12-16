import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendNotificationLogEntries,
  clearSectionUnseenCount,
  countUnreadNotificationLog,
  createEmptyUnseenCounts,
  diffAdminSectionActivity,
  getTotalAdminUnseenCount,
  markAllNotificationsRead,
  markNotificationEntryRead,
  markSectionNotificationsRead,
  resetAllAdminUnseenCounts,
  sanitizeNotificationLog,
  sanitizeUnseenCounts,
  type AdminSectionSnapshotInput,
} from './adminSectionAlertsLogic';
import type {
  AdCampaign,
  AdminCustomerRecord,
  AdminSupportThread,
  DbOperationLogEntry,
  GameWinnerRecord,
  PrizeVoucherRecord,
} from '../types/nitroFeatures';

function baseSnapshot(): AdminSectionSnapshotInput {
  return {
    customers: [{ uid: 'c1', fullName: 'أحمد' } as AdminCustomerRecord],
    archivedWeekIds: ['2026-11-28'],
    winners: [{ id: 'w1', userName: 'سالم', prizeProfile: '1GB', wonAtMillis: 1000 } as GameWinnerRecord],
    prizes: [{ id: 'p1', prizeProfile: '1GB', createdAtMillis: 1000 } as PrizeVoucherRecord],
    threads: [
      {
        uid: 't1',
        userName: 'أحمد',
        userPhone: '771111111',
        lastMessage: 'مرحباً',
        updatedAtMillis: 1000,
        unreadByAdmin: 1,
        messages: [],
      } as AdminSupportThread,
    ],
    ads: [{ id: 'a1', title: 'إعلان 1', updatedAtMillis: 1000 } as AdCampaign],
    wheelUpdatedAtMillis: 1000,
    dropdownUpdatedAtMillis: 1000,
    dbOpsLogs: [{ id: 'd1', details: 'تنظيف', executedAtMillis: 1000 } as DbOperationLogEntry],
    pendingSyncCount: 0,
  };
}

test('initial hydration stays silent on popups while preserving persistent inbox unread badge', () => {
  const first = diffAdminSectionActivity({
    prevBaseline: null,
    prevUnseenCounts: createEmptyUnseenCounts(),
    input: baseSnapshot(),
    activeSection: null,
    isAdminDashboardActive: false,
    nowMillis: 5000,
  });

  assert.equal(first.nextBaseline.initialized, true);
  assert.equal(first.notifications.length, 0);
  assert.equal(first.nextUnseenCounts.inbox, 1);
  assert.equal(first.nextUnseenCounts.customers, 0);
  assert.equal(getTotalAdminUnseenCount(first.nextUnseenCounts), 1);
});

test('live incoming items across sections increment unseen counters and emit screen notifications', () => {
  const boot = diffAdminSectionActivity({
    prevBaseline: null,
    prevUnseenCounts: createEmptyUnseenCounts(),
    input: baseSnapshot(),
    activeSection: null,
    isAdminDashboardActive: false,
    nowMillis: 5000,
  });

  const nextInput: AdminSectionSnapshotInput = {
    ...baseSnapshot(),
    archivedWeekIds: ['2026-12-05', '2026-11-28'],
    customers: [
      ...baseSnapshot().customers,
      { uid: 'c2', fullName: 'محمد' } as AdminCustomerRecord,
    ],
    winners: [
      ...baseSnapshot().winners,
      { id: 'w2', userName: 'فهد', prizeProfile: '5GB', wonAtMillis: 7000 } as GameWinnerRecord,
    ],
    prizes: [
      ...baseSnapshot().prizes,
      { id: 'p2', prizeProfile: '5GB', createdAtMillis: 7000 } as PrizeVoucherRecord,
      { id: 'p3', prizeProfile: '5GB', createdAtMillis: 7100 } as PrizeVoucherRecord,
    ],
    threads: [
      {
        uid: 't1',
        userName: 'أحمد',
        userPhone: '771111111',
        lastMessage: 'مشكلة في الكرت',
        updatedAtMillis: 7500,
        unreadByAdmin: 2,
        messages: [],
      } as AdminSupportThread,
    ],
    ads: [
      ...baseSnapshot().ads,
      { id: 'a2', title: 'عرض رمضان', updatedAtMillis: 7600 } as AdCampaign,
    ],
    wheelUpdatedAtMillis: 7700,
    dropdownUpdatedAtMillis: 7800,
    dbOpsLogs: [
      ...baseSnapshot().dbOpsLogs,
      { id: 'd2', details: 'نسخ احتياطي', executedAtMillis: 7900 } as DbOperationLogEntry,
    ],
    pendingSyncCount: 2,
  };

  const step2 = diffAdminSectionActivity({
    prevBaseline: boot.nextBaseline,
    prevUnseenCounts: boot.nextUnseenCounts,
    input: nextInput,
    activeSection: null,
    isAdminDashboardActive: false,
    nowMillis: 8000,
  });

  assert.equal(step2.notifications.length, 8);
  assert.equal(
    step2.notifications.some((n) => n.sectionId === 'database-control'),
    false
  );
  assert.equal(step2.nextUnseenCounts.inbox, 2);
  assert.equal(step2.nextUnseenCounts.customers, 1);
  assert.equal(step2.nextUnseenCounts['top-consumers'], 1);
  assert.equal(step2.nextUnseenCounts['wheel-winners'], 1);
  assert.equal(step2.nextUnseenCounts['prize-inventory'], 2);
  assert.equal(step2.nextUnseenCounts['ads-control'], 1);
  assert.equal(step2.nextUnseenCounts['wheel-control'], 1);
  assert.equal(step2.nextUnseenCounts['dropdown-content'], 1);
  assert.equal(step2.nextUnseenCounts['database-control'], 0);
  assert.equal(getTotalAdminUnseenCount(step2.nextUnseenCounts), 10);

  // Opening a non-inbox section resets its badge automatically; inbox resets when read
  const afterOpenCustomers = clearSectionUnseenCount(step2.nextUnseenCounts, 'customers');
  assert.equal(afterOpenCustomers.customers, 0);
  assert.equal(afterOpenCustomers['prize-inventory'], 2);

  // Actively viewing 'wheel-winners' suppresses accumulating new badge while open
  const whileViewingWinners = diffAdminSectionActivity({
    prevBaseline: step2.nextBaseline,
    prevUnseenCounts: afterOpenCustomers,
    input: {
      ...nextInput,
      winners: [
        ...nextInput.winners,
        { id: 'w3', userName: 'علي', prizeProfile: '10GB', wonAtMillis: 9000 } as GameWinnerRecord,
      ],
    },
    activeSection: 'wheel-winners',
    isAdminDashboardActive: true,
    nowMillis: 9100,
  });
  assert.equal(whileViewingWinners.nextUnseenCounts['wheel-winners'], 0);
  assert.equal(whileViewingWinners.notifications.length, 0);
});

test('persistent notification log appends newest-first, marks read, sanitizes corrupt data, and resets cleanly', () => {
  const appended = appendNotificationLogEntries(
    [],
    [
      {
        id: 'n1',
        sectionId: 'customers',
        sectionTitle: 'العملاء',
        headline: 'عميل جديد مسجّل',
        summary: 'محمد علي',
        deltaCount: 1,
        createdAtMillis: 1000,
      },
      {
        id: 'n2',
        sectionId: 'inbox',
        sectionTitle: 'الدعم',
        headline: 'رسالة جديدة في صندوق الدعم',
        summary: 'أحمد: أحتاج مساعدة',
        deltaCount: 1,
        createdAtMillis: 2000,
      },
    ]
  );

  assert.equal(appended.length, 2);
  assert.equal(appended[0].id, 'n2');
  assert.equal(countUnreadNotificationLog(appended), 2);

  // Deduplication keeps newest without duplicating same ID
  const deduped = appendNotificationLogEntries(appended, [
    {
      id: 'n2',
      sectionId: 'inbox',
      sectionTitle: 'الدعم',
      headline: 'رسالة جديدة في صندوق الدعم',
      summary: 'أحمد: أحتاج مساعدة',
      deltaCount: 1,
      createdAtMillis: 2000,
    },
  ]);
  assert.equal(deduped.length, 2);

  // Mark individual entry read
  const afterOneRead = markNotificationEntryRead(deduped, 'n2');
  assert.equal(countUnreadNotificationLog(afterOneRead), 1);

  // Mark section read
  const afterSecRead = markSectionNotificationsRead(afterOneRead, 'customers');
  assert.equal(countUnreadNotificationLog(afterSecRead), 0);

  // Mark all read
  const withUnread = appendNotificationLogEntries(afterSecRead, [
    {
      id: 'n3',
      sectionId: 'prize-inventory',
      sectionTitle: 'الجوائز',
      headline: 'تحديث في مخزون الجوائز',
      summary: 'تمت إضافة 5 كروت',
      deltaCount: 5,
      createdAtMillis: 3000,
    },
  ]);
  assert.equal(countUnreadNotificationLog(withUnread), 1);
  const allRead = markAllNotificationsRead(withUnread);
  assert.equal(countUnreadNotificationLog(allRead), 0);

  // Sanitize drops corrupt, unknown-section, and disabled database-control records and respects cap
  const sanitized = sanitizeNotificationLog(
    [
      { id: 'ok1', sectionId: 'customers', headline: 'عميل', createdAtMillis: 100 },
      { id: 'bad1', sectionId: 'unknown', headline: 'تالف', createdAtMillis: 200 },
      { id: 'db1', sectionId: 'database-control', headline: 'نشاط قاعدة البيانات', createdAtMillis: 400 },
      null,
      { id: 'ok2', sectionId: 'inbox', headline: 'رسالة', createdAtMillis: 300, isRead: true },
    ],
    1
  );
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'ok2');
  assert.equal(sanitized[0].isRead, true);

  // Sanitize unseen counts strips cached database-control badges
  const sanitizedCounts = sanitizeUnseenCounts({
    'database-control': 7,
    customers: 2,
  });
  assert.equal(sanitizedCounts['database-control'], 0);
  assert.equal(sanitizedCounts.customers, 2);
  assert.equal(getTotalAdminUnseenCount(sanitizedCounts), 2);

  // Appending a database-control notification is ignored
  const afterDbAttempt = appendNotificationLogEntries(sanitized, [
    {
      id: 'db_new',
      sectionId: 'database-control',
      sectionTitle: 'القاعدة والمزامنة',
      headline: 'نشاط جديد في القاعدة والمزامنة',
      summary: 'تنظيف',
      deltaCount: 1,
      createdAtMillis: 5000,
    },
  ]);
  assert.equal(
    afterDbAttempt.some((item) => item.sectionId === 'database-control'),
    false
  );

  // Full reset zeroes all section badges cleanly
  const zeroed = resetAllAdminUnseenCounts();
  assert.equal(getTotalAdminUnseenCount(zeroed), 0);
  assert.equal(zeroed.customers, 0);
  assert.equal(zeroed.notifications, 0);
});
