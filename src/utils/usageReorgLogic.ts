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

export function usedVoucherStatusArabicLabel(status: UsedVoucherStatus): string {
  if (status === 'ACTIVE') return 'نشط';
  if (status === 'EXHAUSTED') return 'مستنفد';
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
    remain === 0 && totalSessionBytes > 0 ? 'EXHAUSTED' : 'ACTIVE';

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
