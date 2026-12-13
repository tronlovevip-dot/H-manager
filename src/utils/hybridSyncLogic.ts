import type {
  AggregatedHistoricalUsageSummary,
  DailyUsagePoint,
  LegacyMigrationCounts,
  SyncRelayEnvelope,
  SyncRelayLifecycleStatus,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
} from '../types/nitroFeatures';

export const LOCAL_DB_MAX_BYTES = 900 * 1024 * 1024; // 900 MB
export const CLEANUP_TARGET_FRACTION = 0.25; // Delete oldest 25% of DB bytes
export const DEFAULT_RELAY_TTL_HOURS = 24;
export const RESET_CONFIRMATION_PHRASE = 'RESET NITRO DATABASE';
export const NITRO_BACKUP_FORMAT_VERSION = 1;

export interface SyncStatusMeta {
  status: SyncRelayLifecycleStatus;
  labelAr: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
}

export function getSyncLifecycleMeta(
  status: SyncRelayLifecycleStatus
): SyncStatusMeta {
  switch (status) {
    case 'LOCAL_SAVED':
      return { status, labelAr: 'محفوظ محلياً', tone: 'neutral' };
    case 'SENDING':
      return { status, labelAr: 'جارٍ الإرسال', tone: 'info' };
    case 'SENT_TO_FIRESTORE':
      return { status, labelAr: 'تم الإرسال إلى Firestore', tone: 'info' };
    case 'RECEIVED_BY_TARGET':
      return { status, labelAr: 'وصل إلى الجهاز المستقبِل', tone: 'info' };
    case 'SAVED_LOCALLY_AT_TARGET':
      return { status, labelAr: 'تم حفظه محلياً لدى المستقبِل', tone: 'success' };
    case 'SYNCED':
      return { status, labelAr: 'تمت المزامنة', tone: 'success' };
    case 'FAILED':
      return { status, labelAr: 'فشلت المزامنة', tone: 'danger' };
  }
}

export function estimateJsonUtf8Bytes(value: unknown): number {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    if (!str) return 0;
    return new TextEncoder().encode(str).byteLength;
  } catch {
    return 0;
  }
}

export function computeDbCapEvaluation(
  totalBytes: number,
  maxBytes: number = LOCAL_DB_MAX_BYTES
): {
  totalBytes: number;
  maxBytes: number;
  percentUsed: number;
  nearLimit: boolean;
  overLimit: boolean;
  cleanupTargetBytes: number;
} {
  const safeTotal = Math.max(0, Math.floor(totalBytes));
  const safeMax = Math.max(1, Math.floor(maxBytes));
  const rawPct = (safeTotal / safeMax) * 100;
  const percentUsed = Math.min(100, Math.round(rawPct * 10) / 10);
  const overLimit = safeTotal >= safeMax;
  const nearLimit = safeTotal >= safeMax * 0.85;
  const cleanupTargetBytes = Math.ceil(safeTotal * CLEANUP_TARGET_FRACTION);

  return {
    totalBytes: safeTotal,
    maxBytes: safeMax,
    percentUsed,
    nearLimit,
    overLimit,
    cleanupTargetBytes,
  };
}

export interface EligibleCleanupPlan {
  dailyUsageIdsToDelete: string[];
  usedVoucherIdsToDelete: string[];
  sessionIdsToDelete: string[];
  estimatedFreedBytes: number;
  deletedRecordsCount: number;
  aggregatedSummary: AggregatedHistoricalUsageSummary | null;
}

/**
 * Selects the oldest records ONLY from historical daily usage, old detailed sessions,
 * and non-active old used vouchers up to 25% of current DB bytes (minimum 1 record when forced),
 * while aggregating usage totals so historical KPIs are preserved and protected records
 * (customers, active/available/assigned prizes, wheel winners, support chat, admin logs, outbox)
 * are NEVER touched.
 */
export function buildOldest25PercentCleanupPlan(params: {
  totalDbBytes: number;
  activeVoucherCode?: string;
  dailyUsage: Array<DailyUsagePoint & { id: string }>;
  usedVouchers: UsedVoucherRecord[];
  voucherSessions: UsedVoucherSessionRecord[];
  nowMillis?: number;
  forceAtLeastOneIfEligible?: boolean;
}): EligibleCleanupPlan {
  const now = params.nowMillis ?? Date.now();
  const targetFreedBytes = Math.ceil(
    Math.max(0, params.totalDbBytes) * CLEANUP_TARGET_FRACTION
  );
  const protectedVoucherCodes = new Set<string>();
  const activeCodeClean = (params.activeVoucherCode ?? '').trim().toUpperCase();
  if (activeCodeClean) protectedVoucherCodes.add(activeCodeClean);
  for (const v of params.usedVouchers) {
    if (v.status === 'ACTIVE') {
      const codeUpper = v.voucherCode.trim().toUpperCase();
      if (codeUpper) protectedVoucherCodes.add(codeUpper);
    }
  }
  for (const sess of params.voucherSessions) {
    if (sess.endedAtMillis === null) {
      const codeUpper = sess.voucherCode.trim().toUpperCase();
      if (codeUpper) protectedVoucherCodes.add(codeUpper);
    }
  }

  type Candidate = {
    bucket: 'daily' | 'voucher' | 'session';
    id: string;
    sortMillis: number;
    bytes: number;
    usageBytes: number;
    usageSeconds: number;
    dateLabel: string;
    voucherCode: string;
  };

  const candidates: Candidate[] = [];

  for (const row of params.dailyUsage) {
    const codeUpper = row.voucherCode.trim().toUpperCase();
    if (codeUpper && protectedVoucherCodes.has(codeUpper)) {
      continue; // Never delete daily usage of active voucher / open session
    }
    const parsedTime = Date.parse(`${row.date}T00:00:00Z`);
    const sortMillis = Number.isFinite(parsedTime) ? parsedTime : 0;
    candidates.push({
      bucket: 'daily',
      id: row.id,
      sortMillis,
      bytes: estimateJsonUtf8Bytes(row) + 64,
      usageBytes: Math.max(0, row.bytesUsed),
      usageSeconds: Math.max(0, row.secondsUsed),
      dateLabel: row.date,
      voucherCode: codeUpper,
    });
  }

  for (const sess of params.voucherSessions) {
    const codeUpper = sess.voucherCode.trim().toUpperCase();
    if (sess.endedAtMillis === null || (codeUpper && protectedVoucherCodes.has(codeUpper))) {
      continue; // Never delete active session or sessions of active voucher
    }
    candidates.push({
      bucket: 'session',
      id: sess.sessionId,
      sortMillis: sess.loginAtMillis,
      bytes: estimateJsonUtf8Bytes(sess) + 64,
      usageBytes: Math.max(0, sess.bytesUsed),
      usageSeconds: Math.max(0, sess.durationSeconds),
      dateLabel: new Date(sess.loginAtMillis).toISOString().slice(0, 10),
      voucherCode: codeUpper,
    });
  }

  for (const v of params.usedVouchers) {
    const codeUpper = v.voucherCode.trim().toUpperCase();
    if (v.status === 'ACTIVE' || (codeUpper && protectedVoucherCodes.has(codeUpper))) {
      continue; // Never delete currently active voucher
    }
    candidates.push({
      bucket: 'voucher',
      id: v.id,
      sortMillis: v.lastUsedAtMillis || v.firstLoginAtMillis,
      bytes: estimateJsonUtf8Bytes(v) + 64,
      usageBytes: Math.max(0, v.totalBytesUsed),
      usageSeconds: 0,
      dateLabel: new Date(v.lastUsedAtMillis || v.firstLoginAtMillis)
        .toISOString()
        .slice(0, 10),
      voucherCode: codeUpper,
    });
  }

  candidates.sort((a, b) => a.sortMillis - b.sortMillis);

  const dailyUsageIdsToDelete: string[] = [];
  const usedVoucherIdsToDelete: string[] = [];
  const sessionIdsToDelete: string[] = [];
  let estimatedFreedBytes = 0;
  let vouchersPrunedCount = 0;
  let oldestDate = '';
  let newestDate = '';

  const dailyBytesByVoucher = new Map<string, number>();
  const voucherBytesByVoucher = new Map<string, number>();
  const sessionBytesByVoucher = new Map<string, number>();
  const dailySecondsByVoucher = new Map<string, number>();
  const sessionSecondsByVoucher = new Map<string, number>();
  const affectedVoucherKeys = new Set<string>();

  for (const item of candidates) {
    const alreadyReached = estimatedFreedBytes >= targetFreedBytes;
    if (alreadyReached) {
      if (
        !params.forceAtLeastOneIfEligible ||
        dailyUsageIdsToDelete.length +
          usedVoucherIdsToDelete.length +
          sessionIdsToDelete.length >
          0
      ) {
        break;
      }
    }

    const groupKey = item.voucherCode || `__anon_${item.bucket}_${item.id}`;
    affectedVoucherKeys.add(groupKey);

    if (item.bucket === 'daily') {
      dailyUsageIdsToDelete.push(item.id);
      dailyBytesByVoucher.set(groupKey, (dailyBytesByVoucher.get(groupKey) ?? 0) + item.usageBytes);
      dailySecondsByVoucher.set(
        groupKey,
        (dailySecondsByVoucher.get(groupKey) ?? 0) + item.usageSeconds
      );
    } else if (item.bucket === 'session') {
      sessionIdsToDelete.push(item.id);
      sessionBytesByVoucher.set(
        groupKey,
        (sessionBytesByVoucher.get(groupKey) ?? 0) + item.usageBytes
      );
      sessionSecondsByVoucher.set(
        groupKey,
        (sessionSecondsByVoucher.get(groupKey) ?? 0) + item.usageSeconds
      );
    } else {
      usedVoucherIdsToDelete.push(item.id);
      vouchersPrunedCount += 1;
      voucherBytesByVoucher.set(
        groupKey,
        Math.max(voucherBytesByVoucher.get(groupKey) ?? 0, item.usageBytes)
      );
    }
    estimatedFreedBytes += item.bytes;
    if (!oldestDate) oldestDate = item.dateLabel;
    newestDate = item.dateLabel;
  }

  let aggregatedTotalBytes = 0;
  let aggregatedTotalSeconds = 0;
  for (const key of affectedVoucherKeys) {
    aggregatedTotalBytes += Math.max(
      dailyBytesByVoucher.get(key) ?? 0,
      voucherBytesByVoucher.get(key) ?? 0,
      sessionBytesByVoucher.get(key) ?? 0
    );
    aggregatedTotalSeconds += Math.max(
      dailySecondsByVoucher.get(key) ?? 0,
      sessionSecondsByVoucher.get(key) ?? 0
    );
  }

  const deletedRecordsCount =
    dailyUsageIdsToDelete.length +
    usedVoucherIdsToDelete.length +
    sessionIdsToDelete.length;

  const aggregatedSummary: AggregatedHistoricalUsageSummary | null =
    deletedRecordsCount > 0
      ? {
          id: `agg_${now}`,
          periodLabel: oldestDate && newestDate ? `${oldestDate} → ${newestDate}` : 'ملخص تاريخي',
          totalBytes: aggregatedTotalBytes,
          totalSeconds: aggregatedTotalSeconds,
          vouchersCount: vouchersPrunedCount,
          prunedAtMillis: now,
        }
      : null;

  return {
    dailyUsageIdsToDelete,
    usedVoucherIdsToDelete,
    sessionIdsToDelete,
    estimatedFreedBytes,
    deletedRecordsCount,
    aggregatedSummary,
  };
}

export function shouldAcceptIncomingRelayEvent(params: {
  event: Pick<SyncRelayEnvelope, 'eventId' | 'resetEpoch' | 'expiresAtMillis'>;
  activeResetEpoch: number;
  processedEventIds: Set<string> | string[];
  nowMillis?: number;
}): { accept: boolean; reason?: 'duplicate' | 'stale_epoch' | 'expired' } {
  const now = params.nowMillis ?? Date.now();
  const seen =
    params.processedEventIds instanceof Set
      ? params.processedEventIds
      : new Set(params.processedEventIds);

  if (seen.has(params.event.eventId)) {
    return { accept: false, reason: 'duplicate' };
  }
  if (params.event.resetEpoch < params.activeResetEpoch) {
    return { accept: false, reason: 'stale_epoch' };
  }
  if (params.event.expiresAtMillis > 0 && params.event.expiresAtMillis <= now) {
    return { accept: false, reason: 'expired' };
  }
  return { accept: true };
}

export function validateResetConfirmation(params: {
  typedPhrase: string;
  reauthVerified: boolean;
  warningAcknowledged: boolean;
}): { valid: boolean; error?: string } {
  if (!params.warningAcknowledged) {
    return { valid: false, error: 'يجب الإقرار بفهم مخاطر تصفير قاعدة البيانات أولاً.' };
  }
  if (!params.reauthVerified) {
    return { valid: false, error: 'يجب إعادة التحقق من حساب المدير MT قبل التصفير.' };
  }
  if (params.typedPhrase.trim() !== RESET_CONFIRMATION_PHRASE) {
    return {
      valid: false,
      error: `اكتب عبارة التأكيد الدقيقة (${RESET_CONFIRMATION_PHRASE}) للمتابعة.`,
    };
  }
  return { valid: true };
}

export function verifyLegacyMigrationIntegrity(
  pre: LegacyMigrationCounts,
  postLocal: LegacyMigrationCounts
): { matched: boolean; mismatches: string[] } {
  const mismatches: string[] = [];
  if (postLocal.users < pre.users) {
    mismatches.push(`عدد العملاء (${postLocal.users} < ${pre.users})`);
  }
  if (postLocal.gameWinners < pre.gameWinners) {
    mismatches.push(`الفائزون (${postLocal.gameWinners} < ${pre.gameWinners})`);
  }
  if (postLocal.chatThreads < pre.chatThreads) {
    mismatches.push(`محادثات الدعم (${postLocal.chatThreads} < ${pre.chatThreads})`);
  }
  if (postLocal.chatMessages < pre.chatMessages) {
    mismatches.push(`رسائل الدعم (${postLocal.chatMessages} < ${pre.chatMessages})`);
  }
  return {
    matched: mismatches.length === 0,
    mismatches,
  };
}

export function formatBytesCompact(bytes: number): string {
  const b = Math.max(0, bytes);
  if (b < 1024) return `${b} B`;
  const kb = b / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export const MAX_RELAY_PAYLOAD_BYTES = 32_000;

/**
 * Strips secrets and safely compacts a relay payload so the serialized output is
 * ALWAYS valid JSON strictly within `maxBytes` UTF-8 bytes (never slicing mid-JSON).
 */
export function compactRelayPayloadJson(
  raw: unknown,
  options?: {
    keepFreeVoucher?: boolean;
    maxBytes?: number;
  }
): string {
  const maxBytes = Math.max(512, options?.maxBytes ?? MAX_RELAY_PAYLOAD_BYTES);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    const wrapped = JSON.stringify({ value: raw ?? null });
    if (estimateJsonUtf8Bytes(wrapped) <= maxBytes) return wrapped;
    return JSON.stringify({ value: String(raw ?? '').slice(0, 512), _truncated: true });
  }

  const clone: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  delete clone.password;
  if (!options?.keepFreeVoucher) {
    delete clone.freeVoucher;
  }
  delete clone.encryptedCode;
  delete clone.codeEncrypted;

  let json = JSON.stringify(clone);
  if (estimateJsonUtf8Bytes(json) <= maxBytes) return json;

  // Step 1: Drop heavy inline base64 avatarData & trim historical dailyRecords
  if (typeof clone.avatarData === 'string' && clone.avatarData.length > 256) {
    delete clone.avatarData;
  }
  if (Array.isArray(clone.dailyRecords) && clone.dailyRecords.length > 14) {
    clone.dailyRecords = clone.dailyRecords.slice(-14);
  }
  clone._truncated = true;
  json = JSON.stringify(clone);
  if (estimateJsonUtf8Bytes(json) <= maxBytes) return json;

  // Step 2: Drop dailyRecords completely and shrink large string properties
  delete clone.dailyRecords;
  for (const [k, v] of Object.entries(clone)) {
    if (typeof v === 'string' && v.length > 1024) {
      clone[k] = v.slice(0, 1024);
    } else if (
      k === 'message' &&
      v &&
      typeof v === 'object' &&
      !Array.isArray(v)
    ) {
      const msgClone = { ...(v as Record<string, unknown>) };
      if (typeof msgClone.text === 'string' && msgClone.text.length > 2048) {
        msgClone.text = msgClone.text.slice(0, 2048);
      }
      clone[k] = msgClone;
    }
  }
  json = JSON.stringify(clone);
  if (estimateJsonUtf8Bytes(json) <= maxBytes) return json;

  // Step 3: Minimal valid envelope fallback retaining identity keys
  const minimal: Record<string, unknown> = { _truncated: true };
  for (const idKey of ['uid', 'id', 'threadUid', 'winId', 'action', 'date', 'voucherCode']) {
    if (clone[idKey] !== undefined) {
      minimal[idKey] =
        typeof clone[idKey] === 'string'
          ? (clone[idKey] as string).slice(0, 128)
          : clone[idKey];
    }
  }
  return JSON.stringify(minimal);
}

