import type {
  AdminCustomerFilter,
  AdminCustomerRecord,
  AdminDashboardKpis,
  AdminSupportThread,
  ChatMessage,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  MultiUseVoucherGroup,
  MultiUseVoucherParticipant,
  PrizeDeleteSummary,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
  SupportMessageDeliveryStatus,
  ThreadStatusFilter,
  TombstoneEvent,
  WheelDeliveryStatus,
  WheelWinnerStatusCounts,
  WheelWinnerStatusFilter,
  WinnerDualDeleteOutcome,
  WinnerDualDeleteResult,
  WinnerTombstoneRecord,
} from '../types/nitroFeatures';
import { normalizeCardInput, validateCardCode } from './hotspotLogic';
import { SUPER_ADMIN_EMAIL } from './adminAuthLogic';
import {
  getEffectiveThreadUnreadByAdmin,
  getTotalUnreadSupportCount,
} from './adminManagementLogic';

export function isAdminAccountRecord(rec: {
  role?: string | null;
  email?: string | null;
}): boolean {
  if (rec.role === 'admin') return true;
  const email = (rec.email || '').trim().toLowerCase();
  return email.length > 0 && email === SUPER_ADMIN_EMAIL;
}

export function maskPrizeCode(code: string): string {
  const clean = (code || '').trim();
  if (!clean) return '••••';
  if (clean.length <= 4) return `•••• ${clean}`;
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

export function prizeStatusArabicLabel(status: PrizeVoucherStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'متاح';
    case 'RESERVED':
      return 'محجوز';
    case 'ASSIGNED':
      return 'مخصص لفائز';
    case 'DELIVERED':
      return 'تم التسليم';
    case 'REDEEMED':
      return 'تم التفعيل';
  }
}

export function supportDeliveryStatusLabelAr(
  status?: SupportMessageDeliveryStatus
): string {
  switch (status) {
    case 'PENDING_SEND':
      return 'في انتظار الإرسال';
    case 'SENT':
      return 'تم الإرسال إلى مركز الإدارة';
    case 'DELIVERED':
      return 'تم الاستلام';
    case 'READ':
      return 'تمت القراءة';
    default:
      return 'محفوظ محلياً';
  }
}

export interface BulkImportPreviewLine {
  lineNumber: number;
  raw: string;
  normalizedCode: string;
  reason?: string;
}

export interface BulkPrizeImportPreview {
  totalNonEmptyLines: number;
  validCodes: string[];
  duplicateInBatch: BulkImportPreviewLine[];
  duplicateInInventory: BulkImportPreviewLine[];
  invalidLines: BulkImportPreviewLine[];
}

/**
 * Parses hundreds of multi-line pasted voucher codes, strips blank lines, validates with existing
 * `validateCardCode` (without inventing custom code formats), and flags intra-batch + existing inventory duplicates.
 */
export function buildBulkPrizeImportPreview(params: {
  rawText: string;
  existingCodeHashes: Set<string>;
  hashSyncFn: (normalizedCode: string) => string;
}): BulkPrizeImportPreview {
  const lines = (params.rawText || '').split(/\r?\n/);
  const seenBatch = new Set<string>();
  const validCodes: string[] = [];
  const duplicateInBatch: BulkImportPreviewLine[] = [];
  const duplicateInInventory: BulkImportPreviewLine[] = [];
  const invalidLines: BulkImportPreviewLine[] = [];
  let totalNonEmptyLines = 0;

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    totalNonEmptyLines += 1;
    const lineNumber = idx + 1;

    const normalized = normalizeCardInput(trimmed, {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    }).trim();

    const check = validateCardCode(normalized);
    if (!check.valid) {
      invalidLines.push({
        lineNumber,
        raw: trimmed,
        normalizedCode: normalized,
        reason: check.error ?? 'صيغة كرت غير صالحة',
      });
      return;
    }

    const dedupeKey = normalized.toUpperCase();
    if (seenBatch.has(dedupeKey)) {
      duplicateInBatch.push({
        lineNumber,
        raw: trimmed,
        normalizedCode: normalized,
        reason: 'مكرر داخل نفس الدفعة',
      });
      return;
    }
    seenBatch.add(dedupeKey);

    const hash = params.hashSyncFn(dedupeKey);
    if (params.existingCodeHashes.has(hash)) {
      duplicateInInventory.push({
        lineNumber,
        raw: trimmed,
        normalizedCode: normalized,
        reason: 'موجود مسبقاً في مخزون الجوائز',
      });
      return;
    }

    validCodes.push(normalized);
  });

  return {
    totalNonEmptyLines,
    validCodes,
    duplicateInBatch,
    duplicateInInventory,
    invalidLines,
  };
}

/**
 * Synchronous deterministic FNV/SHA-like fingerprint helper for pure unit tests and preview dedupe.
 * Real storage layer also computes WebCrypto SHA-256 asynchronously.
 */
export function computeDeterministicCodeFingerprint(code: string): string {
  const clean = code.trim().toUpperCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fp_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export const PRIZE_TRANSITIONS: Record<PrizeVoucherStatus, PrizeVoucherStatus[]> = {
  AVAILABLE: ['RESERVED', 'ASSIGNED'],
  RESERVED: ['ASSIGNED'],
  ASSIGNED: ['DELIVERED', 'REDEEMED'],
  DELIVERED: ['REDEEMED'],
  REDEEMED: [],
};

export function canTransitionPrizeStatus(
  from: PrizeVoucherStatus,
  to: PrizeVoucherStatus
): boolean {
  if (from === to) return true;
  return PRIZE_TRANSITIONS[from].includes(to);
}

/**
 * Atomically picks one AVAILABLE prize voucher for a Luck Wheel win.
 * Never reverts ASSIGNED/DELIVERED/REDEEMED back to AVAILABLE, and returns null cleanly if out of stock.
 */
export function allocateWheelPrizeAtomically(params: {
  inventory: PrizeVoucherRecord[];
  winnerUid: string;
  winnerName: string;
  winRecordId: string;
  preferredPrizeProfile?: string;
  nowMillis?: number;
}): {
  allocated: PrizeVoucherRecord | null;
  inventory: PrizeVoucherRecord[];
} {
  const now = params.nowMillis ?? Date.now();
  const normalizedWinId = params.winRecordId.trim();

  // Idempotency guard: if a prize code is already bound to this winRecordId/cardId,
  // return it without allocating a second code from stock.
  if (normalizedWinId) {
    const alreadyBound = params.inventory.find(
      (p) =>
        p.winRecordId === normalizedWinId &&
        p.status !== 'AVAILABLE' &&
        (!p.assignedToUid || p.assignedToUid === params.winnerUid)
    );
    if (alreadyBound) {
      return {
        allocated: alreadyBound,
        inventory: params.inventory,
      };
    }
  }

  const isGamePoolAvailable = (p: PrizeVoucherRecord) =>
    p.status === 'AVAILABLE' &&
    (p.prizeCategory ?? 'GAME_PRIZE') === 'GAME_PRIZE';

  const preferred = params.preferredPrizeProfile?.trim();
  const matchedIdx = preferred
    ? params.inventory.findIndex(
        (p) => isGamePoolAvailable(p) && p.prizeProfile.trim() === preferred
      )
    : -1;
  const availableIdx =
    matchedIdx !== -1
      ? matchedIdx
      : params.inventory.findIndex(isGamePoolAvailable);
  if (availableIdx === -1) {
    return {
      allocated: null,
      inventory: params.inventory,
    };
  }

  const target = params.inventory[availableIdx];
  const updated: PrizeVoucherRecord = {
    ...target,
    status: 'ASSIGNED',
    assignedAtMillis: now,
    assignedToUid: params.winnerUid,
    assignedToName: params.winnerName,
    winRecordId: normalizedWinId || params.winRecordId,
  };

  const nextInventory = params.inventory.map((item, idx) =>
    idx === availableIdx ? updated : item
  );

  return {
    allocated: updated,
    inventory: nextInventory,
  };
}

/**
 * Enforces Tombstone non-resurrection when syncing or merging remote/queued customer snapshots.
 */
export function mergeCustomersWithTombstones(params: {
  existing: AdminCustomerRecord[];
  incoming: AdminCustomerRecord[];
  tombstones: TombstoneEvent[];
}): AdminCustomerRecord[] {
  const tombstoneMap = new Map<string, TombstoneEvent>();
  for (const t of params.tombstones) {
    const prev = tombstoneMap.get(t.uid);
    if (!prev || t.timestampMillis >= prev.timestampMillis) {
      tombstoneMap.set(t.uid, t);
    }
  }

  const byUid = new Map<string, AdminCustomerRecord>();
  for (const c of params.existing) {
    if (isAdminAccountRecord(c)) continue;
    byUid.set(c.uid, c);
  }
  for (const inc of params.incoming) {
    if (isAdminAccountRecord(inc)) continue;
    const cur = byUid.get(inc.uid);
    if (!cur || (inc.lastConnectedAtMillis ?? 0) >= (cur.lastConnectedAtMillis ?? 0)) {
      byUid.set(inc.uid, inc);
    }
  }

  const merged: AdminCustomerRecord[] = [];
  for (const c of byUid.values()) {
    if (isAdminAccountRecord(c)) continue;
    const tomb = tombstoneMap.get(c.uid);
    if (tomb?.action === 'DELETE_PERMANENT') {
      continue;
    }
    if (tomb?.action === 'DISABLE') {
      merged.push({ ...c, isDisabled: true });
      continue;
    }
    if (!c.isDeleted) {
      merged.push(c);
    }
  }

  return merged.sort(
    (a, b) =>
      (b.lastConnectedAtMillis ?? b.createdAtMillis) -
      (a.lastConnectedAtMillis ?? a.createdAtMillis)
  );
}

export const CUSTOMER_ONLINE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const DISCONNECTED_SESSION_LABELS = new Set([
  '',
  '—',
  '-',
  'غير متصل',
  'منقطع',
  'انتهت الجلسة',
  'غير محدد',
  'مرحّل للمركز المحلي',
  'offline',
  'disconnected',
]);

/**
 * Determines whether a customer is currently connected (online) based on recent
 * session heartbeat (`lastConnectedAtMillis`) or an active voucher with live time left.
 */
export function isCustomerConnected(
  customer: Pick<
    AdminCustomerRecord,
    'isDeleted' | 'isDisabled' | 'activeVoucher' | 'sessionTimeLeft' | 'lastConnectedAtMillis'
  >,
  nowMs: number = Date.now()
): boolean {
  if (customer.isDeleted || customer.isDisabled) return false;
  const lastConn =
    typeof customer.lastConnectedAtMillis === 'number' &&
    Number.isFinite(customer.lastConnectedAtMillis) &&
    customer.lastConnectedAtMillis > 0
      ? customer.lastConnectedAtMillis
      : null;

  if (lastConn !== null && nowMs - lastConn >= 0 && nowMs - lastConn <= CUSTOMER_ONLINE_WINDOW_MS) {
    return true;
  }

  const voucher = (customer.activeVoucher || '').trim();
  const timeLeft = (customer.sessionTimeLeft || '').trim().toLowerCase();
  if (
    voucher.length > 0 &&
    voucher !== '—' &&
    timeLeft.length > 0 &&
    !DISCONNECTED_SESSION_LABELS.has(timeLeft) &&
    (lastConn === null || nowMs - lastConn <= 24 * 60 * 60 * 1000)
  ) {
    return true;
  }

  return false;
}

export function filterAdminHubCustomers(params: {
  customers: AdminCustomerRecord[];
  searchQuery: string;
  filter: AdminCustomerFilter;
  nowMs?: number;
}): AdminCustomerRecord[] {
  const nowMs = params.nowMs ?? Date.now();
  const q = params.searchQuery.trim().toLowerCase();
  const sevenDaysMs = 7 * 86_400_000;
  const topConsumerThresholdBytes = 100 * 1024 * 1024; // 100 MB+

  const filtered = params.customers.filter((c) => {
    if (c.isDeleted || isAdminAccountRecord(c)) return false;
    if (params.filter === 'DISABLED' && !c.isDisabled) return false;
    if (params.filter !== 'DISABLED' && c.isDisabled) return false;

    if (params.filter === 'ONLINE' && !isCustomerConnected(c, nowMs)) {
      return false;
    }
    if (params.filter === 'OFFLINE' && isCustomerConnected(c, nowMs)) {
      return false;
    }
    if (params.filter === 'NEW' && nowMs - c.createdAtMillis > sevenDaysMs) {
      return false;
    }
    if (
      params.filter === 'ACTIVE' &&
      (!c.activeVoucher || c.activeVoucher === '—') &&
      c.bytesUsedTotal <= 0
    ) {
      return false;
    }
    if (params.filter === 'INACTIVE_7D') {
      const lastActivity = c.lastConnectedAtMillis ?? c.createdAtMillis;
      if (nowMs - lastActivity < sevenDaysMs) {
        return false;
      }
    }
    if (
      params.filter === 'TOP_CONSUMERS' &&
      c.bytesUsedTotal < topConsumerThresholdBytes
    ) {
      return false;
    }
    if (
      params.filter === 'UNSYNCED' &&
      c.syncStatus !== 'PENDING_SYNC' &&
      c.syncStatus !== 'LOCAL_ONLY'
    ) {
      return false;
    }

    if (!q) return true;
    return (
      c.fullName.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.uid.toLowerCase().includes(q) ||
      c.activeVoucher.toLowerCase().includes(q)
    );
  });

  if (params.filter === 'TOP_CONSUMERS') {
    return filtered.sort((a, b) => b.bytesUsedTotal - a.bytesUsedTotal);
  }
  return filtered;
}

export interface WheelWinnerSummaryItem {
  winner: GameWinnerRecord;
  priorWinsCount: number;
}

export function normalizeWinnerDeliveryStatus(
  w: GameWinnerRecord
): WheelDeliveryStatus {
  return w.deliveryStatus ?? (w.freeVoucher ? 'ASSIGNED' : 'OUT_OF_STOCK');
}

export function wheelDeliveryStatusArabicLabel(
  status: WheelDeliveryStatus
): string {
  switch (status) {
    case 'ASSIGNED':
      return 'مخصص';
    case 'DELIVERED':
      return 'تم التسليم';
    case 'REDEEMED':
      return 'تم التفعيل';
    case 'OUT_OF_STOCK':
      return 'نفذ المخزون';
    case 'PENDING_ASSIGNMENT':
      return 'قيد التخصيص';
  }
}

export function parseLocalYmdStartMillis(
  ymd: string,
  tzOffsetMinutes?: number
): number | null {
  const clean = (ymd || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const utcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
    const check = new Date(utcMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utcMs - tzOffsetMinutes * 60_000;
  }

  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d.getTime();
}

export function parseLocalYmdEndMillis(
  ymd: string,
  tzOffsetMinutes?: number
): number | null {
  const start = parseLocalYmdStartMillis(ymd, tzOffsetMinutes);
  if (start === null) return null;
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    return start + 86_400_000 - 1;
  }
  const clean = ymd.trim();
  const [yStr, mStr, dStr] = clean.split('-');
  return new Date(
    Number(yStr),
    Number(mStr) - 1,
    Number(dStr),
    23,
    59,
    59,
    999
  ).getTime();
}

export function mergeWinnerTombstones(params: {
  existing: WinnerTombstoneRecord[];
  incoming: WinnerTombstoneRecord[];
}): WinnerTombstoneRecord[] {
  const map = new Map<string, WinnerTombstoneRecord>();
  const ingest = (list: WinnerTombstoneRecord[]) => {
    for (const item of list) {
      const winId = (item.winId || '').trim();
      if (!winId) continue;
      const prev = map.get(winId);
      if (!prev) {
        map.set(winId, { ...item, winId });
        continue;
      }
      const nextStatus =
        prev.cloudDeleteStatus === 'DONE' || item.cloudDeleteStatus === 'DONE'
          ? 'DONE'
          : item.cloudDeleteStatus === 'FAILED' && prev.cloudDeleteStatus === 'PENDING'
          ? 'FAILED'
          : item.cloudDeleteStatus;
      map.set(winId, {
        winId,
        deletedAtMillis: Math.max(prev.deletedAtMillis, item.deletedAtMillis),
        deletedByUid: item.deletedByUid || prev.deletedByUid,
        cloudDeleteStatus: nextStatus,
        attempts: Math.max(prev.attempts ?? 0, item.attempts ?? 0),
        lastAttemptMillis:
          Math.max(prev.lastAttemptMillis ?? 0, item.lastAttemptMillis ?? 0) || null,
        lastError: nextStatus === 'DONE' ? null : (item.lastError ?? prev.lastError ?? null),
      });
    }
  };
  ingest(params.existing);
  ingest(params.incoming);
  return Array.from(map.values()).sort((a, b) => b.deletedAtMillis - a.deletedAtMillis);
}

export function dedupeWinnersById(
  winners: GameWinnerRecord[],
  tombstones?: WinnerTombstoneRecord[] | Set<string>
): GameWinnerRecord[] {
  const deadIds =
    tombstones instanceof Set
      ? tombstones
      : new Set((tombstones ?? []).map((t) => t.winId.trim()).filter(Boolean));

  const map = new Map<string, GameWinnerRecord>();
  for (const w of winners) {
    const id = (w.id || '').trim();
    if (!id || deadIds.has(id)) continue;
    const prev = map.get(id);
    if (!prev) {
      map.set(id, { ...w, id });
      continue;
    }
    map.set(id, {
      ...prev,
      ...w,
      id,
      uid: w.uid || prev.uid,
      userName: w.userName || prev.userName,
      userPhone: w.userPhone || prev.userPhone,
      freeVoucher: w.freeVoucher || prev.freeVoucher,
      prizeVoucherId: w.prizeVoucherId ?? prev.prizeVoucherId,
      maskedPrizeCode:
        w.maskedPrizeCode && w.maskedPrizeCode !== '••••'
          ? w.maskedPrizeCode
          : prev.maskedPrizeCode || w.maskedPrizeCode,
      wonAtMillis: Math.max(prev.wonAtMillis, w.wonAtMillis),
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.wonAtMillis !== a.wonAtMillis) return b.wonAtMillis - a.wonAtMillis;
    return a.id.localeCompare(b.id);
  });
}

export function filterWinnersAgainstTombstones(
  winners: GameWinnerRecord[],
  tombstones: WinnerTombstoneRecord[] | Set<string>
): GameWinnerRecord[] {
  return dedupeWinnersById(winners, tombstones);
}

export function filterWheelOnlyWinners(params: {
  winners: GameWinnerRecord[];
  searchQuery: string;
  fromDateYmd?: string;
  toDateYmd?: string;
  deliveryStatusFilter?: WheelWinnerStatusFilter;
  tombstones?: WinnerTombstoneRecord[] | Set<string>;
  tzOffsetMinutes?: number;
}): WheelWinnerSummaryItem[] {
  const wheelOnly = dedupeWinnersById(params.winners, params.tombstones).filter(
    (w) => w.gameType === 'NITRO_CARDS' || w.gameType === 'WHEEL'
  );

  // Compute prior wins count per UID/name
  const totalByIdentity = new Map<string, number>();
  for (const w of wheelOnly) {
    const key = w.uid || w.userName || w.id;
    totalByIdentity.set(key, (totalByIdentity.get(key) ?? 0) + 1);
  }

  const q = params.searchQuery.trim().toLowerCase();
  const statusFilter = params.deliveryStatusFilter ?? 'ALL';
  const fromStartMs = params.fromDateYmd
    ? parseLocalYmdStartMillis(params.fromDateYmd, params.tzOffsetMinutes)
    : null;
  const toEndMs = params.toDateYmd
    ? parseLocalYmdEndMillis(params.toDateYmd, params.tzOffsetMinutes)
    : null;

  return wheelOnly
    .filter((w) => {
      if (fromStartMs !== null && w.wonAtMillis < fromStartMs) return false;
      if (toEndMs !== null && w.wonAtMillis > toEndMs) return false;
      if (
        statusFilter !== 'ALL' &&
        normalizeWinnerDeliveryStatus(w) !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (w.userName ?? '').toLowerCase().includes(q) ||
        (w.uid ?? '').toLowerCase().includes(q) ||
        (w.userPhone ?? '').toLowerCase().includes(q) ||
        (w.maskedPrizeCode ?? '').toLowerCase().includes(q) ||
        (w.freeVoucher ?? '').toLowerCase().includes(q) ||
        (w.prizeProfile ?? '').toLowerCase().includes(q)
      );
    })
    .map((w) => {
      const key = w.uid || w.userName || w.id;
      const total = totalByIdentity.get(key) ?? 1;
      return {
        winner: w,
        priorWinsCount: Math.max(0, total - 1),
      };
    });
}

export function computeWheelWinnerStatusCounts(params: {
  winners: GameWinnerRecord[];
  searchQuery: string;
  fromDateYmd?: string;
  toDateYmd?: string;
  tombstones?: WinnerTombstoneRecord[] | Set<string>;
  tzOffsetMinutes?: number;
}): WheelWinnerStatusCounts {
  const baseMatched = filterWheelOnlyWinners({
    winners: params.winners,
    searchQuery: params.searchQuery,
    fromDateYmd: params.fromDateYmd,
    toDateYmd: params.toDateYmd,
    deliveryStatusFilter: 'ALL',
    tombstones: params.tombstones,
    tzOffsetMinutes: params.tzOffsetMinutes,
  });

  const counts: WheelWinnerStatusCounts = {
    ALL: baseMatched.length,
    ASSIGNED: 0,
    DELIVERED: 0,
    REDEEMED: 0,
    OUT_OF_STOCK: 0,
    PENDING_ASSIGNMENT: 0,
  };

  for (const { winner } of baseMatched) {
    const status = normalizeWinnerDeliveryStatus(winner);
    counts[status] += 1;
  }

  return counts;
}

export function reconcileVisibleWinnerSelection(
  selectedIds: Iterable<string>,
  visibleIds: Iterable<string>
): string[] {
  const visibleSet = new Set(visibleIds);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedIds) {
    if (visibleSet.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function evaluateWinnerDualDeleteResult(params: {
  requestedCount: number;
  localDeletedOk: boolean;
  localDeletedCount: number;
  isOnline: boolean;
  cloudConfirmedIdsCount: number;
  cloudPendingIdsCount: number;
  cloudFailedIdsCount: number;
}): WinnerDualDeleteResult {
  const requested = Math.max(0, params.requestedCount);
  const pendingOrFailed =
    Math.max(0, params.cloudPendingIdsCount) + Math.max(0, params.cloudFailedIdsCount);

  let outcome: WinnerDualDeleteOutcome;
  let messageAr: string;

  if (!params.localDeletedOk && params.cloudConfirmedIdsCount > 0) {
    outcome = 'CLOUD_DONE_LOCAL_FAILED';
    messageAr =
      `تم حذف ${params.cloudConfirmedIdsCount} سجل من السحابة، لكن تعذر تحديث القاعدة المحلية حالياً. أعد المحاولة لإتمام الحذف محلياً.`;
  } else if (!params.localDeletedOk) {
    outcome = 'FAILED';
    messageAr = 'تعذر إتمام حذف السجلات المحددة محلياً وسحابياً. لم يتم تأكيد الحذف النهائي.';
  } else if (
    params.isOnline &&
    pendingOrFailed === 0 &&
    params.cloudConfirmedIdsCount >= requested
  ) {
    outcome = 'BOTH_CONFIRMED';
    messageAr =
      `تم حذف ${requested} سجل فائز نهائياً من القاعدة المحلية والسحابة معاً.`;
  } else {
    outcome = 'LOCAL_DONE_CLOUD_PENDING';
    const pendingTotal = Math.max(pendingOrFailed, Math.max(0, requested - params.cloudConfirmedIdsCount));
    messageAr = params.isOnline
      ? `تم حذف ${requested} سجل محلياً مع وضع Tombstone لمنع عودتها، وبقي ${pendingTotal} سجل بانتظار تأكيد الحذف السحابي وستُعاد محاولته تلقائياً.`
      : `تم حذف ${requested} سجل محلياً (غير متصل بالإنترنت). تم إدراج الحذف السحابي لإعادة المحاولة تلقائياً فور عودة الاتصال.`;
  }

  return {
    outcome,
    requestedCount: requested,
    localDeletedCount: params.localDeletedCount,
    cloudConfirmedIdsCount: params.cloudConfirmedIdsCount,
    cloudPendingIdsCount: params.cloudPendingIdsCount,
    cloudFailedIdsCount: params.cloudFailedIdsCount,
    messageAr,
  };
}

export function filterAdminSupportThreads(params: {
  threads: AdminSupportThread[];
  searchQuery: string;
  statusFilter: ThreadStatusFilter;
  includeHidden?: boolean;
}): AdminSupportThread[] {
  const q = params.searchQuery.trim().toLowerCase();
  return params.threads
    .filter((t) => {
      if (!params.includeHidden && t.isHidden) return false;
      if (
        params.statusFilter === 'UNREAD' &&
        getEffectiveThreadUnreadByAdmin(t, {
          includeHidden: params.includeHidden,
        }) <= 0
      ) {
        return false;
      }
      if (params.statusFilter === 'RESOLVED' && t.status !== 'RESOLVED') return false;
      if (
        params.statusFilter === 'PENDING' &&
        t.status !== 'PENDING_SYNC' &&
        !t.messages.some((m) => m.deliveryStatus === 'PENDING_SEND')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.userName.toLowerCase().includes(q) ||
        t.uid.toLowerCase().includes(q) ||
        t.userPhone.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aUnread =
        getEffectiveThreadUnreadByAdmin(a, {
          includeHidden: params.includeHidden,
        }) > 0
          ? 1
          : 0;
      const bUnread =
        getEffectiveThreadUnreadByAdmin(b, {
          includeHidden: params.includeHidden,
        }) > 0
          ? 1
          : 0;
      if (aUnread !== bUnread) return bUnread - aUnread;
      return b.updatedAtMillis - a.updatedAtMillis;
    });
}

export function computeAdminDashboardKpis(params: {
  customers: AdminCustomerRecord[];
  prizes: PrizeVoucherRecord[];
  winners: GameWinnerRecord[];
  threads: AdminSupportThread[];
}): AdminDashboardKpis {
  const activeCustomers = params.customers.filter(
    (c) => !c.isDeleted && !isAdminAccountRecord(c)
  );
  const syncedCustomers = activeCustomers.filter(
    (c) => c.syncStatus === 'SYNCED' || (!c.syncStatus && c.lastSyncedAtMillis)
  ).length;
  const pendingSyncCustomers = activeCustomers.filter(
    (c) => c.syncStatus === 'PENDING_SYNC' || c.syncStatus === 'LOCAL_ONLY'
  ).length;

  const availablePrizes = params.prizes.filter(
    (p) => p.status === 'AVAILABLE'
  ).length;
  const distributedPrizes = params.prizes.filter(
    (p) =>
      p.status === 'ASSIGNED' ||
      p.status === 'DELIVERED' ||
      p.status === 'REDEEMED'
  ).length;

  const wheelWinnersCount = params.winners.filter(
    (w) => w.gameType === 'NITRO_CARDS' || w.gameType === 'WHEEL'
  ).length;
  const unreadMessagesCount = getTotalUnreadSupportCount(params.threads);

  return {
    totalCustomers: activeCustomers.length,
    syncedCustomers,
    pendingSyncCustomers,
    availablePrizes,
    distributedPrizes,
    wheelWinnersCount,
    unreadMessagesCount,
  };
}

export function markThreadMessagesStatus(
  messages: ChatMessage[],
  status: SupportMessageDeliveryStatus,
  onlyCustomerMessages = true
): ChatMessage[] {
  return messages.map((m) => {
    if (onlyCustomerMessages && m.isAdmin) return m;
    return { ...m, deliveryStatus: status };
  });
}

function normalizeVoucherLookupKey(rawCode: string): string {
  return normalizeCardInput(rawCode || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  })
    .trim()
    .toUpperCase();
}

export function formatSecondsToArabicDuration(secondsInput: number): string {
  const totalSec = Math.max(0, Math.floor(secondsInput || 0));
  if (totalSec === 0) return '0 د';
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ي`);
  if (hours > 0) parts.push(`${hours} س`);
  if (mins > 0) parts.push(`${mins} د`);
  if (parts.length === 0 && secs > 0) parts.push(`${secs} ث`);
  return parts.join(' ');
}

function roundToOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Fuses dedicated `customer_voucher_usages` records with historical `customer.dailyRecords`
 * and `customer.activeVoucher` so every customer's entered cards appear accurately without duplicates.
 */
export function buildCustomerVouchersSummary(params: {
  customer: AdminCustomerRecord;
  customerVouchers: CustomerVoucherUsageRecord[];
}): CustomerVoucherUsageRecord[] {
  const { customer, customerVouchers } = params;
  const byCode = new Map<string, CustomerVoucherUsageRecord>();

  // 1. Seed from persisted per-customer voucher usage records
  for (const item of customerVouchers) {
    if (item.uid !== customer.uid) continue;
    const code = normalizeVoucherLookupKey(item.voucherCode);
    if (!code || code === '—') continue;
    const prev = byCode.get(code);
    if (!prev) {
      byCode.set(code, {
        ...item,
        voucherCode: code,
        maskedCode: item.maskedCode || maskPrizeCode(code),
      });
    } else {
      byCode.set(code, {
        ...prev,
        ...item,
        voucherCode: code,
        bytesUsed: Math.max(prev.bytesUsed, item.bytesUsed),
        downloadBytes: Math.max(prev.downloadBytes, item.downloadBytes),
        uploadBytes: Math.max(prev.uploadBytes, item.uploadBytes),
        secondsUsed: Math.max(prev.secondsUsed, item.secondsUsed),
        sessionsCount: Math.max(prev.sessionsCount, item.sessionsCount),
        firstLoginAtMillis:
          prev.firstLoginAtMillis && item.firstLoginAtMillis
            ? Math.min(prev.firstLoginAtMillis, item.firstLoginAtMillis)
            : prev.firstLoginAtMillis || item.firstLoginAtMillis,
        lastUsedAtMillis: Math.max(prev.lastUsedAtMillis, item.lastUsedAtMillis),
      });
    }
  }

  // 2. Fold in `customer.dailyRecords` (per-day voucher telemetry) without double-counting
  const dailyAggregate = new Map<
    string,
    { bytes: number; seconds: number; dl: number; ul: number; days: number }
  >();
  for (const rec of customer.dailyRecords ?? []) {
    const code = normalizeVoucherLookupKey(rec.voucherCode);
    if (!code || code === '—') continue;
    const prev = dailyAggregate.get(code) ?? {
      bytes: 0,
      seconds: 0,
      dl: 0,
      ul: 0,
      days: 0,
    };
    const b = Math.max(0, rec.bytesUsed || 0);
    const s = Math.max(0, rec.secondsUsed || 0);
    const dl = Math.max(0, rec.rxBytes || 0);
    const ul = Math.max(0, rec.txBytes || 0);
    dailyAggregate.set(code, {
      bytes: prev.bytes + b,
      seconds: prev.seconds + s,
      dl: prev.dl + dl,
      ul: prev.ul + ul,
      days: prev.days + 1,
    });
  }

  for (const [code, agg] of dailyAggregate.entries()) {
    const existing = byCode.get(code);
    if (!existing) {
      const ts = customer.lastConnectedAtMillis ?? customer.createdAtMillis ?? 0;
      byCode.set(code, {
        id: `${customer.uid}__${code}`,
        uid: customer.uid,
        customerName: customer.fullName,
        voucherCode: code,
        maskedCode: maskPrizeCode(code),
        packageName: 'غير محددة',
        speedProfile: '—',
        status:
          normalizeVoucherLookupKey(customer.activeVoucher) === code
            ? 'ACTIVE'
            : 'ENDED',
        bytesUsed: agg.bytes,
        downloadBytes: agg.dl,
        uploadBytes: agg.ul,
        secondsUsed: agg.seconds,
        remainBytes:
          normalizeVoucherLookupKey(customer.activeVoucher) === code
            ? Math.max(0, customer.remainBytesTotal || 0)
            : 0,
        sessionsCount: Math.max(1, agg.days),
        firstLoginAtMillis: customer.createdAtMillis || ts,
        lastUsedAtMillis: ts,
      });
    } else {
      byCode.set(code, {
        ...existing,
        bytesUsed: Math.max(existing.bytesUsed, agg.bytes),
        secondsUsed: Math.max(existing.secondsUsed, agg.seconds),
        downloadBytes: Math.max(existing.downloadBytes, agg.dl),
        uploadBytes: Math.max(existing.uploadBytes, agg.ul),
      });
    }
  }

  // 3. Ensure activeVoucher appears if recorded cleanly on the customer profile
  const activeCode = normalizeVoucherLookupKey(customer.activeVoucher);
  if (activeCode && activeCode !== '—' && !byCode.has(activeCode)) {
    const ts = customer.lastConnectedAtMillis ?? customer.createdAtMillis ?? 0;
    byCode.set(activeCode, {
      id: `${customer.uid}__${activeCode}`,
      uid: customer.uid,
      customerName: customer.fullName,
      voucherCode: activeCode,
      maskedCode: maskPrizeCode(activeCode),
      packageName: 'الكرت النشط',
      speedProfile: '—',
      status: 'ACTIVE',
      bytesUsed: Math.max(0, customer.bytesUsedTotal || 0),
      downloadBytes: 0,
      uploadBytes: 0,
      secondsUsed: 0,
      remainBytes: Math.max(0, customer.remainBytesTotal || 0),
      sessionsCount: Math.max(1, customer.sessionsCount || 1),
      firstLoginAtMillis: customer.createdAtMillis || ts,
      lastUsedAtMillis: ts,
    });
  }

  return Array.from(byCode.values()).sort((a, b) => {
    if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
    if (b.status === 'ACTIVE' && a.status !== 'ACTIVE') return 1;
    return b.lastUsedAtMillis - a.lastUsedAtMillis;
  });
}

/**
 * Identifies voucher codes shared by >= 2 distinct non-deleted customers and computes
 * each participant's percentage share of both MB usage and connection time.
 */
export function computeMultiUseVouchers(params: {
  customers: AdminCustomerRecord[];
  customerVouchers: CustomerVoucherUsageRecord[];
  searchQuery?: string;
}): MultiUseVoucherGroup[] {
  const activeCustomers = params.customers.filter((c) => {
    const cleanUid = (c.uid || '').trim();
    return (
      !c.isDeleted &&
      !isAdminAccountRecord(c) &&
      cleanUid.length > 0 &&
      cleanUid !== 'local-device-subscriber'
    );
  });

  // Deduplicate duplicate local records representing the SAME account
  // (same normalized UID, email, or phone with >= 7 digits) so one customer
  // can never be reported as multi-use with themselves.
  const canonicalUidByEmail = new Map<string, string>();
  const canonicalUidByPhone = new Map<string, string>();
  const canonicalUidByRawUid = new Map<string, string>();
  for (const cust of activeCustomers) {
    const rawUid = (cust.uid || '').trim();
    const normEmail = (cust.email || '').trim().toLowerCase();
    const normPhone = (cust.phone || '').replace(/\D+/g, '');
    const existingCanonical =
      canonicalUidByRawUid.get(rawUid) ??
      (normEmail ? canonicalUidByEmail.get(normEmail) : undefined) ??
      (normPhone.length >= 7 ? canonicalUidByPhone.get(normPhone) : undefined);
    const canonicalUid = existingCanonical ?? rawUid;
    canonicalUidByRawUid.set(rawUid, canonicalUid);
    if (normEmail && !canonicalUidByEmail.has(normEmail)) {
      canonicalUidByEmail.set(normEmail, canonicalUid);
    }
    if (normPhone.length >= 7 && !canonicalUidByPhone.has(normPhone)) {
      canonicalUidByPhone.set(normPhone, canonicalUid);
    }
  }

  const byVoucher = new Map<
    string,
    {
      packageName: string;
      maskedCode: string;
      byUid: Map<string, MultiUseVoucherParticipant>;
    }
  >();

  for (const cust of activeCustomers) {
    const canonicalUid = canonicalUidByRawUid.get((cust.uid || '').trim()) ?? (cust.uid || '').trim();
    const vouchers = buildCustomerVouchersSummary({
      customer: cust,
      customerVouchers: params.customerVouchers,
    });
    for (const v of vouchers) {
      const code = normalizeVoucherLookupKey(v.voucherCode);
      if (!code || code === '—') continue;
      let group = byVoucher.get(code);
      if (!group) {
        group = {
          packageName:
            v.packageName && v.packageName !== 'غير محددة'
              ? v.packageName
              : v.speedProfile && v.speedProfile !== '—'
                ? v.speedProfile
                : 'غير محددة',
          maskedCode: v.maskedCode || maskPrizeCode(code),
          byUid: new Map(),
        };
        byVoucher.set(code, group);
      } else if (
        (group.packageName === 'غير محددة' || group.packageName === 'الكرت النشط') &&
        v.packageName &&
        v.packageName !== 'غير محددة'
      ) {
        group.packageName = v.packageName;
      }

      const prevPart = group.byUid.get(canonicalUid);
      group.byUid.set(canonicalUid, {
        uid: canonicalUid,
        customerName: cust.fullName || prevPart?.customerName || v.customerName || 'مشترك',
        phone: cust.phone || prevPart?.phone || '',
        bytesUsed: Math.max(prevPart?.bytesUsed ?? 0, Math.max(0, v.bytesUsed || 0)),
        secondsUsed: Math.max(
          prevPart?.secondsUsed ?? 0,
          Math.max(0, v.secondsUsed || 0)
        ),
        bytesPercent: 0,
        secondsPercent: 0,
        sessionsCount: Math.max(
          prevPart?.sessionsCount ?? 0,
          Math.max(0, v.sessionsCount || 0)
        ),
        lastUsedAtMillis: Math.max(
          prevPart?.lastUsedAtMillis ?? 0,
          v.lastUsedAtMillis || 0
        ),
      });
    }
  }

  const q = (params.searchQuery ?? '').trim().toLowerCase();
  const result: MultiUseVoucherGroup[] = [];

  for (const [voucherCode, group] of byVoucher.entries()) {
    if (group.byUid.size < 2) continue;
    const rawParticipants = Array.from(group.byUid.values());
    const totalBytesUsed = rawParticipants.reduce((s, p) => s + p.bytesUsed, 0);
    const totalSecondsUsed = rawParticipants.reduce((s, p) => s + p.secondsUsed, 0);

    const participants: MultiUseVoucherParticipant[] = rawParticipants
      .map((p) => ({
        ...p,
        bytesPercent:
          totalBytesUsed > 0
            ? roundToOneDecimal((p.bytesUsed / totalBytesUsed) * 100)
            : 0,
        secondsPercent:
          totalSecondsUsed > 0
            ? roundToOneDecimal((p.secondsUsed / totalSecondsUsed) * 100)
            : 0,
      }))
      .sort((a, b) => {
        if (b.bytesUsed !== a.bytesUsed) return b.bytesUsed - a.bytesUsed;
        return b.secondsUsed - a.secondsUsed;
      });

    if (q) {
      const matchesVoucher =
        voucherCode.toLowerCase().includes(q) ||
        group.maskedCode.toLowerCase().includes(q) ||
        group.packageName.toLowerCase().includes(q);
      const matchesParticipant = participants.some(
        (p) =>
          p.customerName.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.uid.toLowerCase().includes(q)
      );
      if (!matchesVoucher && !matchesParticipant) continue;
    }

    result.push({
      voucherCode,
      maskedCode: group.maskedCode,
      packageName: group.packageName,
      totalBytesUsed,
      totalSecondsUsed,
      participantsCount: participants.length,
      participants,
    });
  }

  return result.sort((a, b) => {
    if (b.participantsCount !== a.participantsCount) {
      return b.participantsCount - a.participantsCount;
    }
    return b.totalBytesUsed - a.totalBytesUsed;
  });
}

export function summarizePrizeDeletionTargets(
  prizes: PrizeVoucherRecord[],
  targetIds: string[]
): PrizeDeleteSummary {
  const idSet = new Set(targetIds);
  const matched = prizes.filter((p) => idSet.has(p.id));
  let availableOrReserved = 0;
  let distributed = 0;

  for (const p of matched) {
    if (p.status === 'AVAILABLE' || p.status === 'RESERVED') {
      availableOrReserved += 1;
    } else {
      distributed += 1;
    }
  }

  return {
    total: matched.length,
    availableOrReserved,
    distributed,
    ids: matched.map((p) => p.id),
  };
}

export function resolveAdminInboxTargetThread(
  threads: AdminSupportThread[],
  target: { uid: string; userName: string; userPhone: string }
): AdminSupportThread {
  const existing = threads.find((t) => t.uid === target.uid);
  if (existing) return existing;
  return {
    uid: target.uid,
    userName: target.userName || 'مشترك',
    userPhone: target.userPhone || '',
    lastMessage: '',
    updatedAtMillis: Date.now(),
    unreadByAdmin: 0,
    status: 'OPEN',
    messages: [],
  };
}

export interface CloudUserProfileDocInput {
  docId: string;
  uid?: unknown;
  full_name?: unknown;
  email?: unknown;
  phone?: unknown;
  role?: unknown;
  is_deleted?: unknown;
  remaining_game_attempts?: unknown;
  createdAtMillis?: number | null;
}

/**
 * Pure merge helper that converts a Cloud Firestore `/users/{uid}` profile document into
 * an `AdminCustomerRecord`, preserving richer local hotspot telemetry (voucher, usage, daily records)
 * while excluding operator/admin accounts (`strangerperson621@gmail.com` or `role === 'admin'`).
 */
export function mergeCloudUserDocIntoAdminCustomer(params: {
  cloudDoc: CloudUserProfileDocInput;
  existingLocal?: AdminCustomerRecord | null;
  nowMillis?: number;
}): AdminCustomerRecord | null {
  const { cloudDoc, existingLocal } = params;
  const nowMillis = params.nowMillis ?? Date.now();
  const uid = String(cloudDoc.uid ?? cloudDoc.docId ?? '').trim();
  if (!uid) return null;

  const role: 'user' | 'admin' = cloudDoc.role === 'admin' ? 'admin' : 'user';
  const email = String(cloudDoc.email ?? existingLocal?.email ?? '').trim();

  if (isAdminAccountRecord({ role, email })) {
    return null;
  }

  const fullName =
    String(cloudDoc.full_name ?? '').trim() ||
    existingLocal?.fullName?.trim() ||
    'مشترك نيترو';
  const phone = String(cloudDoc.phone ?? existingLocal?.phone ?? '').trim();
  const isDeleted = Boolean(cloudDoc.is_deleted);
  const rawAttempts = Number(cloudDoc.remaining_game_attempts);
  const remainingAttempts = Number.isFinite(rawAttempts)
    ? Math.max(0, Math.min(999, Math.floor(rawAttempts)))
    : (existingLocal?.remainingAttempts ?? 3);

  const createdAtMillis =
    typeof cloudDoc.createdAtMillis === 'number' &&
    Number.isFinite(cloudDoc.createdAtMillis) &&
    cloudDoc.createdAtMillis > 0
      ? cloudDoc.createdAtMillis
      : existingLocal?.createdAtMillis || nowMillis;

  return {
    uid,
    fullName,
    email,
    phone,
    role,
    isDeleted,
    isDisabled: isDeleted || Boolean(existingLocal?.isDisabled),
    remainingAttempts,
    totalAttempts: Math.max(existingLocal?.totalAttempts ?? 3, remainingAttempts),
    activeVoucher: existingLocal?.activeVoucher || '—',
    bytesUsedTotal: existingLocal?.bytesUsedTotal ?? 0,
    remainBytesTotal: existingLocal?.remainBytesTotal ?? 0,
    sessionTimeLeft: existingLocal?.sessionTimeLeft || 'غير متصل',
    dailyRecords: existingLocal?.dailyRecords ?? [],
    createdAtMillis,
    ...(existingLocal?.lastConnectedAtMillis !== undefined
      ? { lastConnectedAtMillis: existingLocal.lastConnectedAtMillis }
      : {}),
    lastSyncedAtMillis: nowMillis,
    usedVouchersCount: existingLocal?.usedVouchersCount ?? 0,
    syncStatus: 'SYNCED',
  };
}


