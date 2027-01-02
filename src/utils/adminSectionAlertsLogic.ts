import type {
  AdCampaign,
  AdminCustomerRecord,
  AdminSupportThread,
  AdminTabSection,
  DbOperationLogEntry,
  GameWinnerRecord,
  PrizeVoucherRecord,
} from '../types/nitroFeatures';
import {
  getEffectiveThreadUnreadByAdmin,
  getTotalUnreadSupportCount,
} from './adminManagementLogic';
import { ADMIN_SECTION_META_MAP } from './adminControlHubLogic';

export type AdminSectionUnseenCounts = Record<AdminTabSection, number>;

export interface AdminSectionNotificationItem {
  id: string;
  sectionId: AdminTabSection;
  sectionTitle: string;
  headline: string;
  summary: string;
  deltaCount: number;
  createdAtMillis: number;
}

export interface AdminNotificationLogEntry extends AdminSectionNotificationItem {
  isRead: boolean;
}

export const MAX_ADMIN_NOTIFICATION_LOG_ENTRIES = 150;

export interface AdminSectionActivityBaseline {
  initialized: boolean;
  knownCustomerUids: Set<string>;
  knownArchivedWeekIds: Set<string>;
  knownWinnerIds: Set<string>;
  knownPrizeIds: Set<string>;
  knownAdIds: Set<string>;
  knownDbLogIds: Set<string>;
  lastPendingSyncCount: number;
  lastWheelUpdatedAtMillis: number;
  lastDropdownUpdatedAtMillis: number;
  threadStates: Record<string, { unreadByAdmin: number; updatedAtMillis: number }>;
}

export interface AdminSectionSnapshotInput {
  customers: AdminCustomerRecord[];
  archivedWeekIds?: string[];
  winners: GameWinnerRecord[];
  prizes: PrizeVoucherRecord[];
  threads: AdminSupportThread[];
  ads: AdCampaign[];
  wheelUpdatedAtMillis: number;
  dropdownUpdatedAtMillis: number;
  dbOpsLogs: DbOperationLogEntry[];
  pendingSyncCount: number;
}

export function createEmptyUnseenCounts(): AdminSectionUnseenCounts {
  return {
    notifications: 0,
    customers: 0,
    'device-locations': 0,
    'top-consumers': 0,
    'general-consumption': 0,
    'wheel-winners': 0,
    'wheel-control': 0,
    'prize-inventory': 0,
    inbox: 0,
    'ads-control': 0,
    'dropdown-content': 0,
    'speed-control': 0,
    'database-control': 0,
  };
}

export function sanitizeUnseenCounts(raw: unknown): AdminSectionUnseenCounts {
  const base = createEmptyUnseenCounts();
  if (!raw || typeof raw !== 'object') return base;
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(base) as AdminTabSection[]) {
    if (key === 'database-control') continue;
    const val = Number(record[key]);
    if (Number.isFinite(val) && val > 0) {
      base[key] = Math.min(9999, Math.floor(val));
    }
  }
  return base;
}

export function getTotalAdminUnseenCount(
  counts: AdminSectionUnseenCounts
): number {
  let sum = 0;
  for (const key of Object.keys(counts) as AdminTabSection[]) {
    if (key === 'notifications' || key === 'database-control') continue;
    sum += Math.max(0, counts[key] || 0);
  }
  return sum;
}

export function clearSectionUnseenCount(
  counts: AdminSectionUnseenCounts,
  sectionId: AdminTabSection
): AdminSectionUnseenCounts {
  if (sectionId === 'inbox') {
    return counts;
  }
  if (counts[sectionId] === 0) return counts;
  return {
    ...counts,
    [sectionId]: 0,
  };
}

export function resetAllAdminUnseenCounts(): AdminSectionUnseenCounts {
  return createEmptyUnseenCounts();
}

const VALID_LOG_SECTION_IDS = new Set<AdminTabSection>([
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
]);

export function sanitizeNotificationLog(
  raw: unknown,
  maxEntries: number = MAX_ADMIN_NOTIFICATION_LOG_ENTRIES
): AdminNotificationLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const cap = Math.max(1, Math.min(500, maxEntries));
  const seen = new Set<string>();
  const out: AdminNotificationLogEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const sectionId =
      typeof rec.sectionId === 'string' &&
      VALID_LOG_SECTION_IDS.has(rec.sectionId as AdminTabSection)
        ? (rec.sectionId as AdminTabSection)
        : null;
    const headline = typeof rec.headline === 'string' ? rec.headline.trim() : '';
    if (
      !id ||
      !sectionId ||
      sectionId === 'database-control' ||
      !headline ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);

    const meta = ADMIN_SECTION_META_MAP[sectionId];
    const summary = typeof rec.summary === 'string' ? rec.summary.trim() : '';
    const rawDelta = Number(rec.deltaCount);
    const deltaCount =
      Number.isFinite(rawDelta) && rawDelta > 0 ? Math.floor(rawDelta) : 1;
    const rawCreated = Number(rec.createdAtMillis);
    const createdAtMillis =
      Number.isFinite(rawCreated) && rawCreated > 0 ? rawCreated : 0;

    out.push({
      id,
      sectionId,
      sectionTitle:
        typeof rec.sectionTitle === 'string' && rec.sectionTitle.trim()
          ? rec.sectionTitle.trim()
          : meta?.shortTitle ?? sectionId,
      headline,
      summary,
      deltaCount,
      createdAtMillis,
      isRead: Boolean(rec.isRead),
    });
  }

  return out
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
    .slice(0, cap);
}

export function appendNotificationLogEntries(
  existing: ReadonlyArray<AdminNotificationLogEntry>,
  incoming: ReadonlyArray<AdminSectionNotificationItem>,
  maxEntries: number = MAX_ADMIN_NOTIFICATION_LOG_ENTRIES
): AdminNotificationLogEntry[] {
  const filteredExisting = existing.filter(
    (entry) => entry.sectionId !== 'database-control'
  );
  const filteredIncoming = incoming.filter(
    (item) => item.sectionId !== 'database-control'
  );
  if (filteredIncoming.length === 0) return filteredExisting;
  const cap = Math.max(1, Math.min(500, maxEntries));
  const incomingEntries: AdminNotificationLogEntry[] = filteredIncoming.map(
    (item) => ({
      ...item,
      isRead: false,
    })
  );
  const seen = new Set<string>();
  const merged: AdminNotificationLogEntry[] = [];

  for (const entry of [...incomingEntries, ...filteredExisting]) {
    if (!entry.id || seen.has(entry.id)) continue;
    seen.add(entry.id);
    merged.push(entry);
  }

  return merged
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
    .slice(0, cap);
}

export function countUnreadNotificationLog(
  entries: ReadonlyArray<AdminNotificationLogEntry>
): number {
  let count = 0;
  for (const entry of entries) {
    if (!entry.isRead) count += 1;
  }
  return count;
}

export function markNotificationEntryRead(
  entries: ReadonlyArray<AdminNotificationLogEntry>,
  entryId: string
): AdminNotificationLogEntry[] {
  let changed = false;
  const next = entries.map((item) => {
    if (item.id === entryId && !item.isRead) {
      changed = true;
      return { ...item, isRead: true };
    }
    return item;
  });
  return changed ? next : [...entries];
}

export function markSectionNotificationsRead(
  entries: ReadonlyArray<AdminNotificationLogEntry>,
  sectionId: AdminTabSection
): AdminNotificationLogEntry[] {
  let changed = false;
  const next = entries.map((item) => {
    if (item.sectionId === sectionId && !item.isRead) {
      changed = true;
      return { ...item, isRead: true };
    }
    return item;
  });
  return changed ? next : [...entries];
}

export function markAllNotificationsRead(
  entries: ReadonlyArray<AdminNotificationLogEntry>
): AdminNotificationLogEntry[] {
  let changed = false;
  const next = entries.map((item) => {
    if (!item.isRead) {
      changed = true;
      return { ...item, isRead: true };
    }
    return item;
  });
  return changed ? next : [...entries];
}

function buildBaseline(
  input: AdminSectionSnapshotInput
): AdminSectionActivityBaseline {
  const threadStates: Record<
    string,
    { unreadByAdmin: number; updatedAtMillis: number }
  > = {};
  for (const t of input.threads) {
    threadStates[t.uid] = {
      unreadByAdmin: getEffectiveThreadUnreadByAdmin(t),
      updatedAtMillis: Math.max(0, t.updatedAtMillis || 0),
    };
  }
  return {
    initialized: true,
    knownCustomerUids: new Set(input.customers.map((c) => c.uid)),
    knownArchivedWeekIds: new Set(input.archivedWeekIds ?? []),
    knownWinnerIds: new Set(input.winners.map((w) => w.id)),
    knownPrizeIds: new Set(input.prizes.map((p) => p.id)),
    knownAdIds: new Set(input.ads.map((a) => a.id)),
    knownDbLogIds: new Set(input.dbOpsLogs.map((l) => l.id)),
    lastPendingSyncCount: Math.max(0, input.pendingSyncCount || 0),
    lastWheelUpdatedAtMillis: Math.max(0, input.wheelUpdatedAtMillis || 0),
    lastDropdownUpdatedAtMillis: Math.max(0, input.dropdownUpdatedAtMillis || 0),
    threadStates,
  };
}

export function diffAdminSectionActivity(params: {
  prevBaseline: AdminSectionActivityBaseline | null;
  prevUnseenCounts: AdminSectionUnseenCounts;
  input: AdminSectionSnapshotInput;
  activeSection: AdminTabSection | null;
  isAdminDashboardActive: boolean;
  nowMillis?: number;
}): {
  nextBaseline: AdminSectionActivityBaseline;
  nextUnseenCounts: AdminSectionUnseenCounts;
  notifications: AdminScreenNotificationQueueItem[];
} {
  const now = params.nowMillis ?? Date.now();
  const nextBaseline = buildBaseline(params.input);
  const unreadInboxTotal = getTotalUnreadSupportCount(params.input.threads);
  const nextUnseenCounts: AdminSectionUnseenCounts = {
    ...params.prevUnseenCounts,
    inbox: unreadInboxTotal,
    'database-control': 0,
  };

  if (
    params.isAdminDashboardActive &&
    params.activeSection &&
    params.activeSection !== 'inbox'
  ) {
    nextUnseenCounts[params.activeSection] = 0;
  }

  // Silent hydration on first mount so initial snapshot never spams popups
  if (!params.prevBaseline || !params.prevBaseline.initialized) {
    return {
      nextBaseline,
      nextUnseenCounts,
      notifications: [],
    };
  }

  const prev = params.prevBaseline;
  const notifications: AdminScreenNotificationQueueItem[] = [];
  const isViewing = (sec: AdminTabSection) =>
    params.isAdminDashboardActive && params.activeSection === sec;

  const pushNotification = (
    sectionId: AdminTabSection,
    headline: string,
    summary: string,
    deltaCount: number
  ) => {
    const meta = ADMIN_SECTION_META_MAP[sectionId];
    notifications.push({
      id: `${sectionId}_${now}_${deltaCount}`,
      sectionId,
      sectionTitle: meta?.shortTitle ?? sectionId,
      headline,
      summary,
      deltaCount,
      createdAtMillis: now,
    });
  };

  // 1. Inbox (Support Messages)
  const incomingThreads = params.input.threads.filter((t) => {
    const unread = getEffectiveThreadUnreadByAdmin(t);
    if (unread <= 0) return false;
    const oldState = prev.threadStates[t.uid];
    if (!oldState) return true;
    return (
      unread > oldState.unreadByAdmin ||
      (t.updatedAtMillis || 0) > oldState.updatedAtMillis
    );
  });
  if (incomingThreads.length > 0 && !isViewing('inbox')) {
    const newest = [...incomingThreads].sort(
      (a, b) => (b.updatedAtMillis || 0) - (a.updatedAtMillis || 0)
    )[0];
    const extraSuffix =
      incomingThreads.length > 1
        ? ` (+${incomingThreads.length - 1} محادثات أخرى)`
        : '';
    pushNotification(
      'inbox',
      'رسالة جديدة في صندوق الدعم',
      `${newest.userName || 'عميل'}: ${(newest.lastMessage || 'رسالة دعم جديدة').slice(0, 56)}${extraSuffix}`,
      incomingThreads.length
    );
  }

  // 2. Customers
  const newCustomers = params.input.customers.filter(
    (c) => !prev.knownCustomerUids.has(c.uid)
  );
  if (newCustomers.length > 0 && !isViewing('customers')) {
    nextUnseenCounts.customers =
      (nextUnseenCounts.customers || 0) + newCustomers.length;
    const latest = newCustomers[0];
    pushNotification(
      'customers',
      newCustomers.length > 1
        ? `${newCustomers.length} عملاء جدد`
        : 'عميل جديد مسجّل',
      latest.fullName || latest.phone || 'انضمام عميل جديد للشبكة',
      newCustomers.length
    );
  }

  // 3. Nitro Cards Winners
  const newWinners = params.input.winners.filter(
    (w) => !prev.knownWinnerIds.has(w.id)
  );
  if (newWinners.length > 0 && !isViewing('wheel-winners')) {
    nextUnseenCounts['wheel-winners'] =
      (nextUnseenCounts['wheel-winners'] || 0) + newWinners.length;
    const latest = newWinners[0];
    pushNotification(
      'wheel-winners',
      newWinners.length > 1
        ? `${newWinners.length} فائزين جدد في بطائق نيترو`
        : 'فائز جديد في بطائق نيترو',
      `${latest.userName || 'مشترك'} • ${latest.prizeProfile}`,
      newWinners.length
    );
  }

  // 4. Nitro Cards Governance Control
  if (
    params.input.wheelUpdatedAtMillis > 0 &&
    params.input.wheelUpdatedAtMillis > prev.lastWheelUpdatedAtMillis &&
    !isViewing('wheel-control')
  ) {
    nextUnseenCounts['wheel-control'] =
      (nextUnseenCounts['wheel-control'] || 0) + 1;
    pushNotification(
      'wheel-control',
      'تحديث في إعدادات بطائق نيترو',
      'تم تعديل حالة اللعبة أو نسبة الكشط أو نسب الفوز',
      1
    );
  }

  // 5. Prize Inventory
  const newPrizes = params.input.prizes.filter(
    (p) => !prev.knownPrizeIds.has(p.id)
  );
  if (newPrizes.length > 0 && !isViewing('prize-inventory')) {
    nextUnseenCounts['prize-inventory'] =
      (nextUnseenCounts['prize-inventory'] || 0) + newPrizes.length;
    pushNotification(
      'prize-inventory',
      'تحديث في مخزون الجوائز',
      `تمت إضافة ${newPrizes.length} كرت جائزة جديد`,
      newPrizes.length
    );
  }

  // 6. Ads Control
  const newAds = params.input.ads.filter((a) => !prev.knownAdIds.has(a.id));
  if (newAds.length > 0 && !isViewing('ads-control')) {
    nextUnseenCounts['ads-control'] =
      (nextUnseenCounts['ads-control'] || 0) + newAds.length;
    pushNotification(
      'ads-control',
      'حملة جديدة في الإعلانات',
      newAds[0].title || 'تمت إضافة حملة إعلانية جديدة',
      newAds.length
    );
  }

  // 7. Dropdown Content
  if (
    params.input.dropdownUpdatedAtMillis > 0 &&
    params.input.dropdownUpdatedAtMillis > prev.lastDropdownUpdatedAtMillis &&
    !isViewing('dropdown-content')
  ) {
    nextUnseenCounts['dropdown-content'] =
      (nextUnseenCounts['dropdown-content'] || 0) + 1;
    pushNotification(
      'dropdown-content',
      'تحديث بيانات القائمة المنسدلة',
      'تم تحديث الأسعار أو أماكن البيع أو معلومات الشبكة',
      1
    );
  }

  // 8. Database & Sync Control alerts intentionally disabled per admin preference
  nextUnseenCounts['database-control'] = 0;

  // 9. Top Consumers Weekly Winner Finalized
  const newArchivedWeeks = (params.input.archivedWeekIds ?? []).filter(
    (wId) => !prev.knownArchivedWeekIds.has(wId)
  );
  if (newArchivedWeeks.length > 0 && !isViewing('top-consumers')) {
    nextUnseenCounts['top-consumers'] =
      (nextUnseenCounts['top-consumers'] || 0) + newArchivedWeeks.length;
    pushNotification(
      'top-consumers',
      'تم اعتماد الفائز الأسبوعي',
      `تم تثبيت ترتيب أفضل 10 عملاء لأسبوع ${newArchivedWeeks[0]}`,
      newArchivedWeeks.length
    );
  }

  return {
    nextBaseline,
    nextUnseenCounts,
    notifications,
  };
}

export type AdminScreenNotificationQueueItem = AdminSectionNotificationItem;
