import type {
  DailyUsagePoint,
  UsageComparisonMode,
  UsagePeriodFilter,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  UsedVoucherSortMode,
  UsedVoucherStatus,
} from '../types/nitroFeatures';
import { normalizeCardInput } from './hotspotLogic';
import { dateYmdDaysAgo, formatDateYmd } from './nitroFeaturesLogic';

export interface UsageSummaryStats {
  period: UsagePeriodFilter;
  totalBytes: number;
  downloadBytes: number;
  uploadBytes: number;
  totalSeconds: number;
  vouchersCount: number;
  activeDaysCount: number;
  averageDailyBytes: number;
  previousPeriodBytes: number;
  deltaBytes: number;
  deltaPercent: number | null;
  points: DailyUsagePoint[];
}

export interface ComparisonModeResult {
  mode: UsageComparisonMode;
  labelA: string;
  labelB: string;
  bytesA: number;
  bytesB: number;
  downloadBytesA: number;
  downloadBytesB: number;
  uploadBytesA: number;
  uploadBytesB: number;
  secondsA: number;
  secondsB: number;
  deltaBytes: number;
  deltaPercent: number | null;
  deltaSeconds: number;
  ratioBarA: number;
  ratioBarB: number;
  isSavingBytes: boolean;
  summaryTextAr: string;
}

export interface LoginSuccessRecordOutcome {
  voucher: UsedVoucherRecord;
  session: UsedVoucherSessionRecord;
  isDuplicateSession: boolean;
}

/**
 * Masks voucher code by default leaving only last 4 chars visible (`•••• 4812`).
 */
export function maskUsedVoucherCode(code: string): string {
  const clean = (code || '').trim();
  if (!clean) return '••••';
  if (clean.length <= 4) return `•••• ${clean}`;
  return `•••• ${clean.slice(-4)}`;
}

export function formatUsedVoucherDisplay(
  code: string,
  revealed: boolean
): string {
  return revealed ? (code || '').trim() : maskUsedVoucherCode(code);
}

export function usedVoucherStatusArabicLabel(
  status: UsedVoucherStatus,
  hasDataQuota?: boolean
): string {
  if (status === 'ACTIVE') return 'نشط';
  if (status === 'EXHAUSTED') {
    return hasDataQuota === false ? 'نشط' : 'مستنفد';
  }
  if (hasDataQuota === false) return 'مكتمل';
  return 'منتهي';
}

function resolveRxTxForPoint(pt: DailyUsagePoint): { rx: number; tx: number } {
  const total = Math.max(0, Math.floor(pt.bytesUsed));
  const hasExplicitRx = typeof pt.rxBytes === 'number' && Number.isFinite(pt.rxBytes);
  const hasExplicitTx = typeof pt.txBytes === 'number' && Number.isFinite(pt.txBytes);

  if (hasExplicitRx && hasExplicitTx) {
    return {
      rx: Math.max(0, Math.floor(pt.rxBytes!)),
      tx: Math.max(0, Math.floor(pt.txBytes!)),
    };
  }
  if (hasExplicitRx) {
    const rx = Math.min(total, Math.max(0, Math.floor(pt.rxBytes!)));
    return { rx, tx: Math.max(0, total - rx) };
  }
  if (hasExplicitTx) {
    const tx = Math.min(total, Math.max(0, Math.floor(pt.txBytes!)));
    return { rx: Math.max(0, total - tx), tx };
  }
  // If gateway snapshot did not split rx/tx for an older record, attribute total to download and 0 upload
  return { rx: total, tx: 0 };
}

/**
 * Summarizes real consumption points for daily / weekly / monthly windows alongside previous period comparison.
 */
export function computeUsageSummaryStats(params: {
  records: DailyUsagePoint[];
  period: UsagePeriodFilter;
  nowMs?: number;
  usedVouchers?: UsedVoucherRecord[];
}): UsageSummaryStats {
  const nowMs = params.nowMs ?? Date.now();
  const days = params.period === 'daily' ? 1 : params.period === 'weekly' ? 7 : 30;
  const minDate = dateYmdDaysAgo(days - 1, nowMs);
  const maxDate = formatDateYmd(nowMs);
  const prevMinDate = dateYmdDaysAgo(days * 2 - 1, nowMs);
  const prevMaxDate = dateYmdDaysAgo(days, nowMs);

  const currentPoints = params.records
    .filter((r) => r.date >= minDate && r.date <= maxDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const prevPoints = params.records.filter(
    (r) => r.date >= prevMinDate && r.date <= prevMaxDate
  );

  let totalBytes = 0;
  let downloadBytes = 0;
  let uploadBytes = 0;
  let totalSeconds = 0;
  const daySet = new Set<string>();
  const voucherSet = new Set<string>();

  for (const pt of currentPoints) {
    const b = Math.max(0, Math.floor(pt.bytesUsed));
    const { rx, tx } = resolveRxTxForPoint(pt);
    totalBytes += b;
    downloadBytes += rx;
    uploadBytes += tx;
    totalSeconds += Math.max(0, Math.floor(pt.secondsUsed));
    if (b > 0 || pt.secondsUsed > 0) {
      daySet.add(pt.date);
    }
    if (pt.voucherCode && pt.voucherCode.trim()) {
      voucherSet.add(pt.voucherCode.trim());
    }
  }

  // Also include vouchers from verified usedVouchers whose activity window overlaps period
  const minMs = nowMs - (days - 1) * 86_400_000;
  for (const uv of params.usedVouchers ?? []) {
    if (uv.lastUsedAtMillis >= minMs || uv.firstLoginAtMillis >= minMs) {
      voucherSet.add(uv.voucherCode.trim());
    }
  }

  const previousPeriodBytes = prevPoints.reduce(
    (sum, pt) => sum + Math.max(0, Math.floor(pt.bytesUsed)),
    0
  );
  const deltaBytes = totalBytes - previousPeriodBytes;
  const deltaPercent =
    previousPeriodBytes > 0
      ? Math.round((deltaBytes / previousPeriodBytes) * 100)
      : totalBytes > 0
      ? 100
      : null;

  const activeDaysCount = daySet.size;
  const divisor = activeDaysCount > 0 ? activeDaysCount : days;
  const averageDailyBytes = totalBytes > 0 ? Math.round(totalBytes / divisor) : 0;

  return {
    period: params.period,
    totalBytes,
    downloadBytes,
    uploadBytes,
    totalSeconds,
    vouchersCount: voucherSet.size,
    activeDaysCount,
    averageDailyBytes,
    previousPeriodBytes,
    deltaBytes,
    deltaPercent,
    points: currentPoints,
  };
}

/**
 * Supports all 4 comparison modes requested in PROMPT 1:
 * day-vs-day, week-vs-week, month-vs-month, and custom ranges.
 */
export function computeUnifiedUsageComparison(params: {
  records: DailyUsagePoint[];
  mode: UsageComparisonMode;
  dayA?: string;
  dayB?: string;
  weekStartA?: string;
  weekStartB?: string;
  monthA?: string; // yyyy-MM
  monthB?: string; // yyyy-MM
  rangeA?: { start: string; end: string };
  rangeB?: { start: string; end: string };
  nowMs?: number;
}): ComparisonModeResult {
  const nowMs = params.nowMs ?? Date.now();
  const { records, mode } = params;

  let groupA: DailyUsagePoint[] = [];
  let groupB: DailyUsagePoint[] = [];
  let labelA = '';
  let labelB = '';

  if (mode === 'day-vs-day') {
    const dA = params.dayA || formatDateYmd(nowMs);
    const dB = params.dayB || dateYmdDaysAgo(1, nowMs);
    groupA = records.filter((r) => r.date === dA);
    groupB = records.filter((r) => r.date === dB);
    labelA = dA;
    labelB = dB;
  } else if (mode === 'week-vs-week') {
    const endA = formatDateYmd(nowMs);
    const startA = params.weekStartA || dateYmdDaysAgo(6, nowMs);
    const endAResolved = params.weekStartA
      ? dateYmdDaysAgo(-6, Date.parse(`${params.weekStartA}T00:00:00Z`))
      : endA;
    const startB = params.weekStartB || dateYmdDaysAgo(13, nowMs);
    const endBResolved = params.weekStartB
      ? dateYmdDaysAgo(-6, Date.parse(`${params.weekStartB}T00:00:00Z`))
      : dateYmdDaysAgo(7, nowMs);

    groupA = records.filter((r) => r.date >= startA && r.date <= endAResolved);
    groupB = records.filter((r) => r.date >= startB && r.date <= endBResolved);
    labelA = `${startA} ← ${endAResolved}`;
    labelB = `${startB} ← ${endBResolved}`;
  } else if (mode === 'month-vs-month') {
    const nowDate = new Date(nowMs);
    const curYm = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - 1, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const mA = params.monthA || curYm;
    const mB = params.monthB || prevYm;
    groupA = records.filter((r) => r.date.startsWith(mA));
    groupB = records.filter((r) => r.date.startsWith(mB));
    labelA = `شهر ${mA}`;
    labelB = `شهر ${mB}`;
  } else {
    const sA = params.rangeA?.start || dateYmdDaysAgo(6, nowMs);
    const eA = params.rangeA?.end || formatDateYmd(nowMs);
    const sB = params.rangeB?.start || dateYmdDaysAgo(13, nowMs);
    const eB = params.rangeB?.end || dateYmdDaysAgo(7, nowMs);

    const minA = sA <= eA ? sA : eA;
    const maxA = sA <= eA ? eA : sA;
    const minB = sB <= eB ? sB : eB;
    const maxB = sB <= eB ? eB : sB;

    groupA = records.filter((r) => r.date >= minA && r.date <= maxA);
    groupB = records.filter((r) => r.date >= minB && r.date <= maxB);
    labelA = `${minA} → ${maxA}`;
    labelB = `${minB} → ${maxB}`;
  }

  let bytesA = 0;
  let downloadBytesA = 0;
  let uploadBytesA = 0;
  let secondsA = 0;
  for (const r of groupA) {
    bytesA += Math.max(0, Math.floor(r.bytesUsed));
    const { rx, tx } = resolveRxTxForPoint(r);
    downloadBytesA += rx;
    uploadBytesA += tx;
    secondsA += Math.max(0, Math.floor(r.secondsUsed));
  }

  let bytesB = 0;
  let downloadBytesB = 0;
  let uploadBytesB = 0;
  let secondsB = 0;
  for (const r of groupB) {
    bytesB += Math.max(0, Math.floor(r.bytesUsed));
    const { rx, tx } = resolveRxTxForPoint(r);
    downloadBytesB += rx;
    uploadBytesB += tx;
    secondsB += Math.max(0, Math.floor(r.secondsUsed));
  }

  const deltaBytes = bytesA - bytesB;
  const deltaPercent =
    bytesB > 0
      ? Math.round((deltaBytes / bytesB) * 100)
      : bytesA > 0
      ? 100
      : null;
  const deltaSeconds = secondsA - secondsB;
  const maxBytes = Math.max(1, bytesA, bytesB);
  const ratioBarA = bytesA === 0 ? 4 : Math.max(8, Math.round((bytesA / maxBytes) * 100));
  const ratioBarB = bytesB === 0 ? 4 : Math.max(8, Math.round((bytesB / maxBytes) * 100));

  const isSavingBytes = deltaBytes <= 0;
  const summaryTextAr =
    bytesA === 0 && bytesB === 0
      ? 'لا توجد بيانات استهلاك مسجلة في الفترتين المختارتين'
      : deltaBytes === 0
      ? 'استهلاك متطابق في البيانات بين الفترتين'
      : deltaBytes < 0
      ? `انخفاض الاستهلاك بنسبة ${Math.abs(deltaPercent ?? 0)}% مقارنة بالفترة الثانية`
      : `ارتفاع الاستهلاك بنسبة +${deltaPercent ?? 0}% مقارنة بالفترة الثانية`;

  return {
    mode,
    labelA,
    labelB,
    bytesA,
    bytesB,
    downloadBytesA,
    downloadBytesB,
    uploadBytesA,
    uploadBytesB,
    secondsA,
    secondsB,
    deltaBytes,
    deltaPercent,
    deltaSeconds,
    ratioBarA,
    ratioBarB,
    isSavingBytes,
    summaryTextAr,
  };
}

export function filterAndSortUsedVouchers(
  vouchers: UsedVoucherRecord[],
  options: {
    searchQuery: string;
    sortMode: UsedVoucherSortMode;
  }
): UsedVoucherRecord[] {
  const q = options.searchQuery.trim().toLowerCase();
  const filtered = q
    ? vouchers.filter(
        (v) =>
          v.voucherCode.toLowerCase().includes(q) ||
          v.maskedCode.toLowerCase().includes(q) ||
          v.packageName.toLowerCase().includes(q) ||
          v.speedProfile.toLowerCase().includes(q)
      )
    : vouchers;

  return [...filtered].sort((a, b) => {
    if (options.sortMode === 'highest-usage') {
      return b.totalBytesUsed - a.totalBytesUsed || b.lastUsedAtMillis - a.lastUsedAtMillis;
    }
    return b.lastUsedAtMillis - a.lastUsedAtMillis;
  });
}

export function filterVoucherUsageBreakdown(params: {
  voucherCode: string;
  records: DailyUsagePoint[];
  sessions: UsedVoucherSessionRecord[];
  period: UsagePeriodFilter;
  nowMs?: number;
}): {
  summary: UsageSummaryStats;
  sessions: UsedVoucherSessionRecord[];
} {
  const cleanCode = params.voucherCode.trim();
  const voucherRecords = params.records.filter(
    (r) => r.voucherCode.trim() === cleanCode
  );
  const summary = computeUsageSummaryStats({
    records: voucherRecords,
    period: params.period,
    nowMs: params.nowMs,
  });

  const nowMs = params.nowMs ?? Date.now();
  const days = params.period === 'daily' ? 1 : params.period === 'weekly' ? 7 : 30;
  const minMs = nowMs - days * 86_400_000;
  const sessions = params.sessions
    .filter(
      (s) =>
        s.voucherCode.trim() === cleanCode &&
        (s.loginAtMillis >= minMs || (s.endedAtMillis ?? nowMs) >= minMs)
    )
    .sort((a, b) => b.loginAtMillis - a.loginAtMillis);

  return { summary, sessions };
}

/**
 * Records a used voucher ONLY on verified login success.
 * Deduplicates repeat calls for the exact same sessionId so reloads/retries never double-count.
 */
export function recordVerifiedLoginVoucher(params: {
  existingVouchers: UsedVoucherRecord[];
  existingSessions: UsedVoucherSessionRecord[];
  voucherCode: string;
  speedProfile: string;
  packageName?: string;
  sessionId: string;
  bytesIn?: number;
  bytesOut?: number;
  remainBytes?: number;
  hasDataQuota?: boolean;
  nowMillis?: number;
}): {
  vouchers: UsedVoucherRecord[];
  sessions: UsedVoucherSessionRecord[];
  outcome: LoginSuccessRecordOutcome;
} {
  const cleanCode = normalizeCardInput(params.voucherCode, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  const now = params.nowMillis ?? Date.now();
  const dl = Math.max(0, Math.floor(params.bytesOut ?? 0));
  const ul = Math.max(0, Math.floor(params.bytesIn ?? 0));
  const totalSessionBytes = dl + ul;
  const remain = Math.max(0, Math.floor(params.remainBytes ?? 0));

  const dupSession = params.existingSessions.find(
    (s) => s.sessionId === params.sessionId
  );
  const existingVoucher = params.existingVouchers.find(
    (v) => v.voucherCode === cleanCode
  );
  const resolvedHasDataQuota =
    remain > 0
      ? true
      : params.hasDataQuota ?? existingVoucher?.hasDataQuota ?? false;

  if (dupSession && existingVoucher) {
    return {
      vouchers: params.existingVouchers,
      sessions: params.existingSessions,
      outcome: {
        voucher: existingVoucher,
        session: dupSession,
        isDuplicateSession: true,
      },
    };
  }

  const nextSession: UsedVoucherSessionRecord = {
    sessionId: params.sessionId,
    voucherCode: cleanCode,
    speedProfile: params.speedProfile || 'افتراضي',
    loginAtMillis: now,
    endedAtMillis: null,
    bytesUsed: totalSessionBytes,
    downloadBytes: dl,
    uploadBytes: ul,
    durationSeconds: 0,
  };

  const nextStatus: UsedVoucherStatus =
    resolvedHasDataQuota && remain === 0 && totalSessionBytes > 0
      ? 'EXHAUSTED'
      : 'ACTIVE';

  const existingInitialTotal = Math.max(
    0,
    Math.floor(existingVoucher?.initialTotalBytes ?? 0)
  );
  const computedInitialTotal = resolvedHasDataQuota
    ? Math.max(
        existingInitialTotal,
        (existingVoucher?.totalBytesUsed ?? 0) + (existingVoucher?.remainBytes ?? 0),
        totalSessionBytes + remain
      )
    : existingInitialTotal;

  const updatedVoucher: UsedVoucherRecord = existingVoucher
    ? {
        ...existingVoucher,
        speedProfile: params.speedProfile || existingVoucher.speedProfile,
        packageName: params.packageName || existingVoucher.packageName,
        status: nextStatus,
        lastUsedAtMillis: Math.max(existingVoucher.lastUsedAtMillis, now),
        totalBytesUsed: Math.max(existingVoucher.totalBytesUsed, totalSessionBytes),
        downloadBytesUsed: Math.max(existingVoucher.downloadBytesUsed, dl),
        uploadBytesUsed: Math.max(existingVoucher.uploadBytesUsed, ul),
        remainBytes: remain,
        ...(computedInitialTotal > 0 ? { initialTotalBytes: computedInitialTotal } : {}),
        hasDataQuota: resolvedHasDataQuota,
        sessionsCount: existingVoucher.sessionsCount + (dupSession ? 0 : 1),
      }
    : {
        id: `uv_${cleanCode}`,
        voucherCode: cleanCode,
        maskedCode: maskUsedVoucherCode(cleanCode),
        packageName: params.packageName || params.speedProfile || 'باقة نيترو',
        speedProfile: params.speedProfile || 'افتراضي',
        status: nextStatus,
        firstLoginAtMillis: now,
        lastUsedAtMillis: now,
        totalBytesUsed: totalSessionBytes,
        downloadBytesUsed: dl,
        uploadBytesUsed: ul,
        remainBytes: remain,
        ...(computedInitialTotal > 0 ? { initialTotalBytes: computedInitialTotal } : {}),
        hasDataQuota: resolvedHasDataQuota,
        sessionsCount: 1,
      };

  // Mark any previously ACTIVE vouchers (different code) as ENDED unless EXHAUSTED
  const vouchers = [
    updatedVoucher,
    ...params.existingVouchers
      .filter((v) => v.voucherCode !== cleanCode)
      .map((v) =>
        v.status === 'ACTIVE' ? { ...v, status: 'ENDED' as const } : v
      ),
  ];

  const sessions = dupSession
    ? params.existingSessions
    : [nextSession, ...params.existingSessions];

  return {
    vouchers,
    sessions,
    outcome: {
      voucher: updatedVoucher,
      session: nextSession,
      isDuplicateSession: Boolean(dupSession),
    },
  };
}

export interface PriorVoucherUsageBaseline {
  priorBytesIn: number;
  priorBytesOut: number;
  initialTotalBytes: number;
}

/**
 * Computes prior historical consumption for a voucher before the current MikroTik session started,
 * so re-logging into a previously used card resumes its real consumption instead of showing 0%.
 */
export function resolvePriorVoucherUsageBaseline(params: {
  voucherCode: string;
  existingVouchers: UsedVoucherRecord[];
  dailyRecords: DailyUsagePoint[];
  currentBytesIn?: number;
  currentBytesOut?: number;
  currentRemainBytes?: number;
}): PriorVoucherUsageBaseline {
  const cleanCode = normalizeCardInput(params.voucherCode || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  if (!cleanCode) {
    return { priorBytesIn: 0, priorBytesOut: 0, initialTotalBytes: 0 };
  }

  const curIn = Math.max(0, Math.floor(params.currentBytesIn ?? 0));
  const curOut = Math.max(0, Math.floor(params.currentBytesOut ?? 0));
  const curRemain = Math.max(0, Math.floor(params.currentRemainBytes ?? 0));

  const matchedVoucher = params.existingVouchers.find(
    (v) =>
      normalizeCardInput(v.voucherCode || '', {
        removeWhiteSpaces: true,
        toArabicNumbers: true,
      }).trim() === cleanCode
  );

  let dailyRxSum = 0;
  let dailyTxSum = 0;
  let dailyTotalSum = 0;
  for (const pt of params.dailyRecords) {
    const ptCode = normalizeCardInput(pt.voucherCode || '', {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    }).trim();
    if (ptCode !== cleanCode) continue;
    const { rx, tx } = resolveRxTxForPoint(pt);
    dailyRxSum += rx;
    dailyTxSum += tx;
    dailyTotalSum += Math.max(0, Math.floor(pt.bytesUsed));
  }

  const storedUpload = Math.max(
    Math.floor(matchedVoucher?.uploadBytesUsed ?? 0),
    dailyTxSum
  );
  const storedDownload = Math.max(
    Math.floor(matchedVoucher?.downloadBytesUsed ?? 0),
    dailyRxSum
  );
  const storedTotal = Math.max(
    Math.floor(matchedVoucher?.totalBytesUsed ?? 0),
    dailyTotalSum,
    storedUpload + storedDownload
  );

  // Subtract current router counters if the voucher record already included part of the active session
  const priorBytesIn = Math.max(0, storedUpload - curIn);
  const priorBytesOut = Math.max(
    0,
    Math.max(storedDownload, storedTotal - storedUpload) - curOut
  );

  const recordedInitialTotal = Math.max(
    0,
    Math.floor(matchedVoucher?.initialTotalBytes ?? 0)
  );
  const inferredInitialTotal =
    curRemain > 0 || (matchedVoucher?.remainBytes ?? 0) > 0
      ? Math.max(
          recordedInitialTotal,
          (matchedVoucher?.totalBytesUsed ?? 0) + (matchedVoucher?.remainBytes ?? 0),
          priorBytesIn + priorBytesOut + curIn + curOut + curRemain
        )
      : recordedInitialTotal;

  return {
    priorBytesIn,
    priorBytesOut,
    initialTotalBytes: inferredInitialTotal,
  };
}

export interface CumulativeVoucherUsage {
  effectiveBytesIn: number;
  effectiveBytesOut: number;
  effectiveUsedBytes: number;
  effectiveTotalBytes: number;
}

/**
 * Combines prior voucher consumption with the live MikroTik session counters without double-counting,
 * and reconciles against initialTotalBytes when quota decreased on another device.
 */
export function resolveCumulativeVoucherUsage(params: {
  currentBytesIn: number;
  currentBytesOut: number;
  remainBytesTotal: number;
  hasDataQuota: boolean;
  priorBytesIn?: number;
  priorBytesOut?: number;
  initialTotalBytes?: number;
}): CumulativeVoucherUsage {
  const curIn = Math.max(0, Math.floor(params.currentBytesIn || 0));
  const curOut = Math.max(0, Math.floor(params.currentBytesOut || 0));
  const priorIn = Math.max(0, Math.floor(params.priorBytesIn || 0));
  const priorOut = Math.max(0, Math.floor(params.priorBytesOut || 0));
  const remain = Math.max(0, Math.floor(params.remainBytesTotal || 0));
  const initialTotal = Math.max(0, Math.floor(params.initialTotalBytes || 0));

  const effectiveBytesIn = priorIn + curIn;
  let effectiveBytesOut = priorOut + curOut;
  let effectiveUsedBytes = effectiveBytesIn + effectiveBytesOut;

  if (params.hasDataQuota && initialTotal > 0) {
    const inferredFromQuota = Math.max(0, initialTotal - remain);
    if (inferredFromQuota > effectiveUsedBytes) {
      const gap = inferredFromQuota - effectiveUsedBytes;
      effectiveBytesOut += gap;
      effectiveUsedBytes = inferredFromQuota;
    }
  }

  const effectiveTotalBytes = params.hasDataQuota
    ? Math.max(initialTotal, effectiveUsedBytes + remain)
    : effectiveUsedBytes;

  return {
    effectiveBytesIn,
    effectiveBytesOut,
    effectiveUsedBytes,
    effectiveTotalBytes,
  };
}

export interface LiveSessionCounterWatermark {
  sessionId: string;
  voucherCode: string;
  rxBytes: number;
  txBytes: number;
  secondsUsed: number;
}

export interface MergeLiveTelemetryParams {
  currentSession: {
    loggedIn: boolean;
    username: string;
    ip: string;
    speedValue: string;
    blockGoogleUpdates: boolean;
    bytesIn: number;
    bytesOut: number;
    priorBytesIn?: number;
    priorBytesOut?: number;
    initialTotalBytes?: number;
    remainBytesTotal: number;
    sessionTimeLeft: string;
    uptime: string;
    validity?: string;
    hasDataQuota?: boolean;
    remainBytesKnown?: boolean;
    timeLeftKnown?: boolean;
  };
  snapshot: {
    username?: string;
    ip?: string;
    bytesIn?: number;
    bytesOut?: number;
    remainBytesTotal?: number;
    sessionTimeLeft?: string;
    uptime?: string;
    validity?: string;
    hasUnlimitedData?: boolean;
    hasUnlimitedTime?: boolean;
    hasTelemetryMetrics?: boolean;
  };
  todayKey: string;
  activeSessionId: string;
  lastWatermark: LiveSessionCounterWatermark | null;
  existingDailyRecords: DailyUsagePoint[];
  existingVouchers: UsedVoucherRecord[];
  existingSessions: UsedVoucherSessionRecord[];
  uptimeSeconds: number;
  nowMillis?: number;
}

export interface MergeLiveTelemetryResult {
  activeVoucher: string;
  nextSession: MergeLiveTelemetryParams['currentSession'];
  nextDailyPoint: DailyUsagePoint;
  nextVouchers: UsedVoucherRecord[];
  nextSessions: UsedVoucherSessionRecord[];
  nextWatermark: LiveSessionCounterWatermark;
  hasUsageChanged: boolean;
}

/**
 * Pure monotonic merger for live MikroTik gateway telemetry snapshots.
 * Updates live session counters, today's daily usage point, used vouchers,
 * and active session records without ever regressing same-day usage on reconnect.
 */
export function mergeLiveSessionTelemetry(
  params: MergeLiveTelemetryParams
): MergeLiveTelemetryResult {
  const now = params.nowMillis ?? Date.now();
  const { currentSession, snapshot } = params;

  const rawVoucher = snapshot.username ?? currentSession.username;
  const activeVoucher = normalizeCardInput(rawVoucher || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  const normalizedCurrentVoucher = normalizeCardInput(currentSession.username || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  const sameVoucherSession =
    !activeVoucher ||
    !normalizedCurrentVoucher ||
    normalizedCurrentVoucher === activeVoucher;

  const snapshotHasQuota =
    typeof snapshot.remainBytesTotal === 'number' ||
    Boolean(snapshot.hasUnlimitedData);
  const nextRemainKnown =
    snapshotHasQuota ||
    (sameVoucherSession && Boolean(currentSession.remainBytesKnown));

  const snapshotHasTimeInfo =
    Boolean(snapshot.sessionTimeLeft?.trim()) ||
    Boolean(snapshot.hasUnlimitedTime);
  const nextTimeLeftKnown =
    snapshotHasTimeInfo ||
    (sameVoucherSession && Boolean(currentSession.timeLeftKnown));

  const nextRemain =
    snapshot.remainBytesTotal !== undefined
      ? Math.max(0, Math.floor(snapshot.remainBytesTotal))
      : snapshot.hasUnlimitedData
      ? 0
      : sameVoucherSession
      ? Math.max(0, Math.floor(currentSession.remainBytesTotal))
      : 0;

  const nextSessionTimeLeft = snapshot.hasUnlimitedTime
    ? ''
    : snapshot.sessionTimeLeft ??
      (sameVoucherSession ? currentSession.sessionTimeLeft : '');

  const nextHasDataQuota = snapshot.hasUnlimitedData
    ? false
    : snapshot.remainBytesTotal !== undefined
    ? snapshot.remainBytesTotal > 0 ||
      (sameVoucherSession && Boolean(currentSession.hasDataQuota))
    : sameVoucherSession && Boolean(currentSession.hasDataQuota);

  let liveRx =
    snapshot.bytesOut !== undefined
      ? Math.max(0, Math.floor(snapshot.bytesOut))
      : sameVoucherSession
      ? Math.max(0, Math.floor(currentSession.bytesOut))
      : 0;
  const liveTx =
    snapshot.bytesIn !== undefined
      ? Math.max(0, Math.floor(snapshot.bytesIn))
      : sameVoucherSession
      ? Math.max(0, Math.floor(currentSession.bytesIn))
      : 0;

  // If a minimal router only returns decreasing remainBytesTotal without bytes_in/bytes_out,
  // reflect the real quota consumption delta into download bytes so telemetry never freezes.
  if (
    sameVoucherSession &&
    snapshot.bytesOut === undefined &&
    snapshot.bytesIn === undefined &&
    snapshot.remainBytesTotal !== undefined &&
    currentSession.remainBytesTotal > 0 &&
    nextRemain < currentSession.remainBytesTotal
  ) {
    liveRx += currentSession.remainBytesTotal - nextRemain;
  }

  const liveSeconds = Math.max(0, Math.floor(params.uptimeSeconds));

  const nextSession = {
    ...currentSession,
    loggedIn: true,
    username: activeVoucher || currentSession.username,
    ip: snapshot.ip ?? currentSession.ip,
    bytesIn: liveTx,
    bytesOut: liveRx,
    priorBytesIn: sameVoucherSession ? currentSession.priorBytesIn : undefined,
    priorBytesOut: sameVoucherSession ? currentSession.priorBytesOut : undefined,
    initialTotalBytes: sameVoucherSession
      ? currentSession.initialTotalBytes
      : undefined,
    remainBytesTotal: nextRemain,
    sessionTimeLeft: nextSessionTimeLeft,
    uptime: snapshot.uptime ?? (sameVoucherSession ? currentSession.uptime : '0h0m1s'),
    validity: snapshot.validity ?? (sameVoucherSession ? currentSession.validity : undefined),
    hasDataQuota: nextHasDataQuota,
    remainBytesKnown: nextRemainKnown,
    timeLeftKnown: nextTimeLeftKnown,
  };

  const sameSessionWatermark =
    params.lastWatermark &&
    params.lastWatermark.sessionId === params.activeSessionId &&
    params.lastWatermark.voucherCode === activeVoucher
      ? params.lastWatermark
      : null;

  const deltaRx = sameSessionWatermark
    ? Math.max(0, liveRx - sameSessionWatermark.rxBytes)
    : 0;
  const deltaTx = sameSessionWatermark
    ? Math.max(0, liveTx - sameSessionWatermark.txBytes)
    : 0;
  const deltaSeconds = sameSessionWatermark
    ? Math.max(0, liveSeconds - sameSessionWatermark.secondsUsed)
    : 0;

  const existingTodayPoint = params.existingDailyRecords.find(
    (pt) => pt.date === params.todayKey && pt.voucherCode.trim() === activeVoucher
  );
  const hasPriorDayRecordForVoucher = params.existingDailyRecords.some(
    (pt) => pt.date < params.todayKey && pt.voucherCode.trim() === activeVoucher
  );

  const prevDailyRx = existingTodayPoint
    ? resolveRxTxForPoint(existingTodayPoint).rx
    : 0;
  const prevDailyTx = existingTodayPoint
    ? resolveRxTxForPoint(existingTodayPoint).tx
    : 0;
  const prevDailySeconds = existingTodayPoint
    ? Math.max(0, Math.floor(existingTodayPoint.secondsUsed))
    : 0;

  // Guard against midnight / week-boundary carryover: if the same active session already
  // recorded usage on an earlier day (< todayKey), only accumulate the new day's delta
  // instead of taking Math.max with the cumulative multi-day session counter.
  const useStrictCrossDayDelta =
    Boolean(sameSessionWatermark) && hasPriorDayRecordForVoucher;
  const nextDailyRx = useStrictCrossDayDelta
    ? prevDailyRx + deltaRx
    : Math.max(prevDailyRx + deltaRx, liveRx);
  const nextDailyTx = useStrictCrossDayDelta
    ? prevDailyTx + deltaTx
    : Math.max(prevDailyTx + deltaTx, liveTx);
  const nextDailyBytes = nextDailyRx + nextDailyTx;
  const nextDailySeconds = useStrictCrossDayDelta
    ? prevDailySeconds + deltaSeconds
    : Math.max(prevDailySeconds + deltaSeconds, liveSeconds);

  const nextDailyPoint: DailyUsagePoint = {
    date: params.todayKey,
    voucherCode: activeVoucher,
    bytesUsed: nextDailyBytes,
    rxBytes: nextDailyRx,
    txBytes: nextDailyTx,
    secondsUsed: nextDailySeconds,
  };

  let voucherChanged = false;
  const nextVouchers = params.existingVouchers.map((v) => {
    if (v.voucherCode.trim() !== activeVoucher) return v;
    const nextVoucherDl = Math.max(v.downloadBytesUsed + deltaRx, liveRx);
    const nextVoucherUl = Math.max(v.uploadBytesUsed + deltaTx, liveTx);
    const nextVoucherTotal = Math.max(
      v.totalBytesUsed + deltaRx + deltaTx,
      nextVoucherDl + nextVoucherUl
    );
    const voucherHasQuota = snapshot.hasUnlimitedData
      ? false
      : nextRemain > 0
      ? true
      : nextHasDataQuota || Boolean(v.hasDataQuota);
    const nextStatus: UsedVoucherStatus =
      voucherHasQuota && nextRemain === 0 && nextVoucherTotal > 0
        ? 'EXHAUSTED'
        : 'ACTIVE';

    if (
      nextVoucherDl !== v.downloadBytesUsed ||
      nextVoucherUl !== v.uploadBytesUsed ||
      nextVoucherTotal !== v.totalBytesUsed ||
      nextRemain !== v.remainBytes ||
      nextStatus !== v.status ||
      v.hasDataQuota !== voucherHasQuota
    ) {
      voucherChanged = true;
    }

    const nextInitialTotal = voucherHasQuota
      ? Math.max(
          Math.floor(v.initialTotalBytes ?? 0),
          nextVoucherTotal + nextRemain
        )
      : Math.floor(v.initialTotalBytes ?? 0);

    return {
      ...v,
      status: nextStatus,
      lastUsedAtMillis: Math.max(v.lastUsedAtMillis, now),
      downloadBytesUsed: nextVoucherDl,
      uploadBytesUsed: nextVoucherUl,
      totalBytesUsed: nextVoucherTotal,
      remainBytes: nextRemain,
      ...(nextInitialTotal > 0 ? { initialTotalBytes: nextInitialTotal } : {}),
      hasDataQuota: voucherHasQuota,
    };
  });

  let sessionRecordChanged = false;
  let updatedSessionIdx = params.existingSessions.findIndex(
    (s) => s.sessionId === params.activeSessionId
  );
  if (updatedSessionIdx === -1 && activeVoucher) {
    updatedSessionIdx = params.existingSessions.findIndex(
      (s) => s.voucherCode.trim() === activeVoucher && s.endedAtMillis === null
    );
  }

  const nextSessions = params.existingSessions.map((s, idx) => {
    if (idx !== updatedSessionIdx) return s;
    const nextSessDl = Math.max(s.downloadBytes, liveRx);
    const nextSessUl = Math.max(s.uploadBytes, liveTx);
    const nextSessTotal = nextSessDl + nextSessUl;
    const nextSessDuration = Math.max(s.durationSeconds, liveSeconds);
    if (
      nextSessDl !== s.downloadBytes ||
      nextSessUl !== s.uploadBytes ||
      nextSessTotal !== s.bytesUsed ||
      nextSessDuration !== s.durationSeconds
    ) {
      sessionRecordChanged = true;
    }
    return {
      ...s,
      downloadBytes: nextSessDl,
      uploadBytes: nextSessUl,
      bytesUsed: nextSessTotal,
      durationSeconds: nextSessDuration,
    };
  });

  const dailyChanged =
    !existingTodayPoint ||
    existingTodayPoint.bytesUsed !== nextDailyPoint.bytesUsed ||
    existingTodayPoint.rxBytes !== nextDailyPoint.rxBytes ||
    existingTodayPoint.txBytes !== nextDailyPoint.txBytes ||
    existingTodayPoint.secondsUsed !== nextDailyPoint.secondsUsed;

  const sessionTelemetryChanged =
    currentSession.bytesIn !== nextSession.bytesIn ||
    currentSession.bytesOut !== nextSession.bytesOut ||
    currentSession.remainBytesTotal !== nextSession.remainBytesTotal ||
    currentSession.uptime !== nextSession.uptime ||
    currentSession.sessionTimeLeft !== nextSession.sessionTimeLeft;

  const nextWatermark: LiveSessionCounterWatermark = {
    sessionId: params.activeSessionId,
    voucherCode: activeVoucher,
    rxBytes: liveRx,
    txBytes: liveTx,
    secondsUsed: liveSeconds,
  };

  return {
    activeVoucher,
    nextSession,
    nextDailyPoint,
    nextVouchers,
    nextSessions,
    nextWatermark,
    hasUsageChanged:
      dailyChanged || voucherChanged || sessionRecordChanged || sessionTelemetryChanged,
  };
}

export interface ResolveGatewaySessionTransitionParams {
  currentSession: MergeLiveTelemetryParams['currentSession'];
  snapshot: MergeLiveTelemetryParams['snapshot'] & { loggedIn?: boolean };
  existingVouchers: UsedVoucherRecord[];
  existingSessions: UsedVoucherSessionRecord[];
  activeSessionId: string;
  nowMillis?: number;
}

export interface ResolveGatewaySessionTransitionResult {
  resolvedVoucher: string;
  becameLoggedIn: boolean;
  voucherChanged: boolean;
  shouldTransitionToStatus: boolean;
  shouldSaveRecentVoucher: boolean;
  nextSessionId: string;
  nextVouchers: UsedVoucherRecord[];
  nextSessions: UsedVoucherSessionRecord[];
}

/**
 * Pure state-transition resolver for live gateway polling & external/isolated login detection.
 * Transitions logged-out users to the live status view whenever the router verifies an active
 * session (even if the router omits username or returns minimal telemetry), while preserving
 * manual login-form peeks when the session was already active on the same voucher.
 */
export function resolveGatewaySessionTransition(
  params: ResolveGatewaySessionTransitionParams
): ResolveGatewaySessionTransitionResult {
  const now = params.nowMillis ?? Date.now();
  const snapshotVoucher = normalizeCardInput(params.snapshot.username ?? '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  const currentVoucher = normalizeCardInput(params.currentSession.username ?? '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  const resolvedVoucher = snapshotVoucher || currentVoucher;

  const becameLoggedIn = !params.currentSession.loggedIn;
  const voucherChanged = Boolean(
    params.currentSession.loggedIn &&
      snapshotVoucher &&
      snapshotVoucher !== currentVoucher
  );
  const shouldTransitionToStatus = becameLoggedIn || voucherChanged;
  const shouldSaveRecentVoucher = Boolean(
    resolvedVoucher && (becameLoggedIn || voucherChanged)
  );

  let nextSessionId = params.activeSessionId;
  let nextVouchers = params.existingVouchers;
  let nextSessions = params.existingSessions;

  if (becameLoggedIn || voucherChanged) {
    if (resolvedVoucher) {
      nextSessionId = `sess_${resolvedVoucher}_${now}`;
      const recorded = recordVerifiedLoginVoucher({
        existingVouchers: params.existingVouchers,
        existingSessions: params.existingSessions,
        voucherCode: resolvedVoucher,
        speedProfile: params.currentSession.speedValue || 'افتراضي',
        packageName: params.currentSession.speedValue || 'باقة نيترو',
        sessionId: nextSessionId,
        bytesIn: params.snapshot.bytesIn ?? 0,
        bytesOut: params.snapshot.bytesOut ?? 0,
        remainBytes: params.snapshot.remainBytesTotal ?? 0,
        hasDataQuota:
          !params.snapshot.hasUnlimitedData &&
          (params.snapshot.remainBytesTotal ?? 0) > 0,
        nowMillis: now,
      });
      nextVouchers = recorded.vouchers;
      nextSessions = recorded.sessions;
    } else {
      nextSessionId = params.activeSessionId || `sess_gateway_${now}`;
    }
  } else if (!nextSessionId && resolvedVoucher) {
    const openSess = params.existingSessions.find(
      (s) =>
        s.voucherCode.trim() === resolvedVoucher && s.endedAtMillis === null
    );
    nextSessionId = openSess?.sessionId ?? `sess_${resolvedVoucher}`;
  }

  return {
    resolvedVoucher,
    becameLoggedIn,
    voucherChanged,
    shouldTransitionToStatus,
    shouldSaveRecentVoucher,
    nextSessionId,
    nextVouchers,
    nextSessions,
  };
}


