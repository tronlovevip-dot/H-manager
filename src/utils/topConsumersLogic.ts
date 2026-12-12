import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
  DailyUsagePoint,
  TombstoneEvent,
  WeeklyArchiveCorrectionEntry,
  WeeklyConsumerDailyDetail,
  WeeklyConsumerRankEntry,
  WeeklyConsumerVoucherDetail,
  WeeklyTopConsumerArchiveRecord,
  WeeklyUsageProvenance,
  WeeklyWinnerEntry,
} from '../types/nitroFeatures';
import { normalizeCardInput } from './hotspotLogic';
import { maskUsedVoucherCode } from './usageReorgLogic';

export const ADEN_TZ_OFFSET_MS = 3 * 3600_000;
const DAY_MS = 86_400_000;
const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface AdenWeekWindow {
  weekId: string; // Saturday yyyy-MM-dd
  startYmd: string;
  endYmd: string;
  startAtMillis: number;
  endAtMillis: number;
}

export interface WeeklyTopConsumersComputationResult {
  window: AdenWeekWindow;
  totalWeeklyBytes: number;
  totalWeeklyDownloadBytes: number;
  totalWeeklyUploadBytes: number;
  hasSeparateDlUl: boolean;
  activeConsumersCount: number;
  top10: WeeklyConsumerRankEntry[];
  winners: WeeklyWinnerEntry[];
  isJointTie: boolean;
}

export interface WeeklyCorrectionCheckResult {
  hasDiscrepancy: boolean;
  previousTotalWeeklyBytes: number;
  liveTotalWeeklyBytes: number;
  previousWinnerUids: string[];
  liveWinnerUids: string[];
  previousTopBytes: number;
  liveTopBytes: number;
  deltaBytes: number;
}

export function formatDataVolumeMbGb(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
  if (safe === 0) return '0 MB';
  const mbExact = safe / (1024 * 1024);
  if (mbExact < 1024) {
    if (mbExact < 0.01) return '0.01 MB';
    return `${mbExact >= 100 ? mbExact.toFixed(1) : mbExact.toFixed(2)} MB`;
  }
  const gbExact = mbExact / 1024;
  return `${gbExact >= 100 ? gbExact.toFixed(1) : gbExact.toFixed(2)} GB`;
}

export function formatAdenDateYmdFromMillis(timeMillis: number): string {
  const d = new Date(timeMillis + ADEN_TZ_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYmdToUtcDayStartMillis(ymd: string): number | null {
  if (!YMD_REGEX.test(ymd)) return null;
  const [yStr, mStr, dStr] = ymd.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const utcDayMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  const check = new Date(utcDayMs);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return utcDayMs;
}

/**
 * Computes canonical NITRO weekly boundaries in Asia/Aden (UTC+3):
 * Saturday 00:00:00.000 -> Friday 23:59:59.999
 */
export function getAdenWeekWindowForYmd(ymd: string): AdenWeekWindow {
  const shiftedDayMs = parseYmdToUtcDayStartMillis(ymd);
  if (shiftedDayMs === null) {
    return getAdenWeekWindowForMillis(Date.now());
  }
  const dayOfWeek = new Date(shiftedDayMs).getUTCDay(); // 0=Sun..6=Sat
  const daysSinceSaturday = (dayOfWeek + 1) % 7;
  const satShiftedMs = shiftedDayMs - daysSinceSaturday * DAY_MS;
  const friShiftedMs = satShiftedMs + 6 * DAY_MS;

  const satDate = new Date(satShiftedMs);
  const friDate = new Date(friShiftedMs);
  const startYmd = `${satDate.getUTCFullYear()}-${String(satDate.getUTCMonth() + 1).padStart(2, '0')}-${String(satDate.getUTCDate()).padStart(2, '0')}`;
  const endYmd = `${friDate.getUTCFullYear()}-${String(friDate.getUTCMonth() + 1).padStart(2, '0')}-${String(friDate.getUTCDate()).padStart(2, '0')}`;

  return {
    weekId: startYmd,
    startYmd,
    endYmd,
    startAtMillis: satShiftedMs - ADEN_TZ_OFFSET_MS,
    endAtMillis: friShiftedMs + (DAY_MS - 1) - ADEN_TZ_OFFSET_MS,
  };
}

export function getAdenWeekWindowForMillis(
  timeMillis: number = Date.now()
): AdenWeekWindow {
  return getAdenWeekWindowForYmd(formatAdenDateYmdFromMillis(timeMillis));
}

export function isWeekEnded(
  window: Pick<AdenWeekWindow, 'endAtMillis'>,
  nowMillis: number = Date.now()
): boolean {
  return window.endAtMillis < nowMillis;
}

export function listEndedWeekWindowsWithData(params: {
  customerVoucherUsages: ReadonlyArray<CustomerVoucherUsageRecord>;
  customers: ReadonlyArray<AdminCustomerRecord>;
  nowMillis?: number;
}): AdenWeekWindow[] {
  const nowMillis = params.nowMillis ?? Date.now();
  const currentWeek = getAdenWeekWindowForMillis(nowMillis);
  const windowsById = new Map<string, AdenWeekWindow>();

  const considerYmd = (rawYmd: string) => {
    const clean = (rawYmd || '').trim();
    if (!YMD_REGEX.test(clean)) return;
    const w = getAdenWeekWindowForYmd(clean);
    if (w.weekId < currentWeek.weekId && isWeekEnded(w, nowMillis)) {
      windowsById.set(w.weekId, w);
    }
  };

  for (const usage of params.customerVoucherUsages) {
    const bd = usage.dailyBreakdown;
    if (bd && Object.keys(bd).length > 0) {
      for (const dateKey of Object.keys(bd)) {
        considerYmd(dateKey);
      }
    } else if ((usage.bytesUsed || 0) > 0 && (usage.lastUsedAtMillis || 0) > 0) {
      considerYmd(formatAdenDateYmdFromMillis(usage.lastUsedAtMillis));
    }
  }

  for (const cust of params.customers) {
    if (Array.isArray(cust.dailyRecords)) {
      for (const pt of cust.dailyRecords) {
        if (pt?.date) {
          considerYmd(pt.date);
        }
      }
    }
  }

  return Array.from(windowsById.values()).sort((a, b) =>
    b.weekId.localeCompare(a.weekId)
  );
}

interface NormalizedDayAccumulator {
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  hasExplicitDlUl: boolean;
  secondsUsed: number;
  provenance: WeeklyUsageProvenance;
}

interface NormalizedVoucherWeekAccumulator {
  voucherCode: string;
  maskedCode: string;
  packageName: string;
  lastUsedAtMillis: number;
  days: Map<string, NormalizedDayAccumulator>;
}

function normalizeVoucherLookup(raw: string): string {
  const clean = normalizeCardInput(raw || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  })
    .trim()
    .toUpperCase();
  return clean;
}

function mergeDayAccumulator(
  existing: NormalizedDayAccumulator | undefined,
  incoming: NormalizedDayAccumulator
): NormalizedDayAccumulator {
  if (!existing) return incoming;
  const bytesUsed = Math.max(existing.bytesUsed, incoming.bytesUsed);
  const downloadBytes = Math.max(existing.downloadBytes, incoming.downloadBytes);
  const uploadBytes = Math.max(existing.uploadBytes, incoming.uploadBytes);
  const hasExplicitDlUl = existing.hasExplicitDlUl || incoming.hasExplicitDlUl;
  const secondsUsed = Math.max(existing.secondsUsed, incoming.secondsUsed);
  // Prefer authoritative dailyBreakdown provenance if either had it
  const provenance: WeeklyUsageProvenance =
    existing.provenance === 'DAILY_BREAKDOWN' || incoming.provenance === 'DAILY_BREAKDOWN'
      ? 'DAILY_BREAKDOWN'
      : existing.provenance === 'CUSTOMER_DAILY_RECORDS' ||
          incoming.provenance === 'CUSTOMER_DAILY_RECORDS'
        ? 'CUSTOMER_DAILY_RECORDS'
        : 'TIMESTAMP_FALLBACK';
  return {
    bytesUsed,
    downloadBytes,
    uploadBytes,
    hasExplicitDlUl,
    secondsUsed,
    provenance,
  };
}

function sanitizeFiniteNonNeg(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
  return Math.floor(val);
}

function resolveDailyPointTuple(
  bytesUsedRaw: number,
  dlRaw: number | undefined,
  ulRaw: number | undefined
): {
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  hasExplicitDlUl: boolean;
} {
  const baseBytes = sanitizeFiniteNonNeg(bytesUsedRaw);
  const hasDlField = typeof dlRaw === 'number' && Number.isFinite(dlRaw) && dlRaw > 0;
  const hasUlField = typeof ulRaw === 'number' && Number.isFinite(ulRaw) && ulRaw > 0;
  const dl = sanitizeFiniteNonNeg(dlRaw);
  const ul = sanitizeFiniteNonNeg(ulRaw);
  const hasExplicitDlUl = hasDlField || hasUlField;
  const totalBytes = Math.max(baseBytes, dl + ul);
  return {
    bytesUsed: totalBytes,
    downloadBytes: hasExplicitDlUl ? dl : 0,
    uploadBytes: hasExplicitDlUl ? ul : 0,
    hasExplicitDlUl,
  };
}

/**
 * Computes deterministic, deduplicated Top 10 consumers & exact winner(s) for any week window.
 *
 * Accuracy guarantees:
 * 1) Strict identity by `uid`: never merges distinct accounts sharing a similar display name.
 * 2) Multi-voucher aggregation: sums all verified cards linked to the same `uid`.
 * 3) Deduplication & monotonic high-water marks: `(uid, normalizedVoucherCode, dateYmd)` merges
 *    `customer_voucher_usages` and `customer.dailyRecords` via `Math.max(...)`, never double-counting.
 * 4) Cumulative counters never bleed across weeks because dated daily buckets `[startYmd..endYmd]`
 *    isolate usage strictly inside the target week.
 * 5) Exact #1 ties return all tied leaders cleanly in `winners` without random draw.
 */
export function computeWeeklyTopConsumers(params: {
  window: AdenWeekWindow;
  customers: ReadonlyArray<AdminCustomerRecord>;
  customerVoucherUsages: ReadonlyArray<CustomerVoucherUsageRecord>;
  tombstones?: ReadonlyArray<TombstoneEvent>;
  nowMillis?: number;
}): WeeklyTopConsumersComputationResult {
  const { window, customers, customerVoucherUsages } = params;
  const permanentDeletedUids = new Set<string>();
  for (const t of params.tombstones ?? []) {
    if (t.action === 'DELETE_PERMANENT' && t.uid) {
      permanentDeletedUids.add(t.uid.trim());
    }
  }

  const customersByUid = new Map<string, AdminCustomerRecord>();
  for (const c of customers) {
    const uid = (c.uid || '').trim();
    if (!uid) continue;
    customersByUid.set(uid, c);
  }

  const isEligibleUid = (uid: string): boolean => {
    if (!uid || permanentDeletedUids.has(uid)) return false;
    const cust = customersByUid.get(uid);
    if (cust) {
      if (cust.isDeleted) return false;
      if (cust.role === 'admin') return false;
    }
    return true;
  };

  // uid -> voucherCode -> NormalizedVoucherWeekAccumulator
  const perUidVouchers = new Map<string, Map<string, NormalizedVoucherWeekAccumulator>>();
  const perUidLatestActivity = new Map<string, number>();

  const ensureVoucherBucket = (
    uid: string,
    rawVoucher: string,
    packageName?: string,
    maskedCode?: string,
    lastUsedAtMillis?: number
  ): NormalizedVoucherWeekAccumulator | null => {
    const cleanVoucher = normalizeVoucherLookup(rawVoucher);
    if (!cleanVoucher || cleanVoucher === '—') return null;

    let vMap = perUidVouchers.get(uid);
    if (!vMap) {
      vMap = new Map();
      perUidVouchers.set(uid, vMap);
    }
    let acc = vMap.get(cleanVoucher);
    if (!acc) {
      acc = {
        voucherCode: cleanVoucher,
        maskedCode: maskedCode?.trim() || maskUsedVoucherCode(cleanVoucher),
        packageName: packageName?.trim() || 'غير محددة',
        lastUsedAtMillis: 0,
        days: new Map(),
      };
      vMap.set(cleanVoucher, acc);
    } else {
      if (packageName && packageName !== 'غير محددة' && acc.packageName === 'غير محددة') {
        acc.packageName = packageName.trim();
      }
      if (maskedCode && !acc.maskedCode) {
        acc.maskedCode = maskedCode.trim();
      }
    }
    if (typeof lastUsedAtMillis === 'number' && lastUsedAtMillis > acc.lastUsedAtMillis) {
      acc.lastUsedAtMillis = lastUsedAtMillis;
    }
    return acc;
  };

  // 1) Ingest authoritative per-customer-per-voucher usages
  for (const usage of customerVoucherUsages) {
    const uid = (usage.uid || '').trim();
    if (!isEligibleUid(uid)) continue;
    const bucket = ensureVoucherBucket(
      uid,
      usage.voucherCode,
      usage.packageName || usage.speedProfile,
      usage.maskedCode,
      usage.lastUsedAtMillis
    );
    if (!bucket) continue;

    const breakdown = usage.dailyBreakdown ?? {};
    const breakdownKeys = Object.keys(breakdown).filter((k) => YMD_REGEX.test(k));

    if (breakdownKeys.length > 0) {
      for (const dateKey of breakdownKeys) {
        if (dateKey < window.startYmd || dateKey > window.endYmd) continue;
        const entry = breakdown[dateKey];
        if (!entry) continue;
        const tuple = resolveDailyPointTuple(entry.bytesUsed, entry.dl, entry.ul);
        if (tuple.bytesUsed <= 0) continue;
        const prev = bucket.days.get(dateKey);
        bucket.days.set(
          dateKey,
          mergeDayAccumulator(prev, {
            ...tuple,
            secondsUsed: sanitizeFiniteNonNeg(entry.secondsUsed),
            provenance: 'DAILY_BREAKDOWN',
          })
        );
      }
    } else if (
      sanitizeFiniteNonNeg(usage.bytesUsed) > 0 &&
      (usage.lastUsedAtMillis || 0) >= window.startAtMillis &&
      (usage.lastUsedAtMillis || 0) <= window.endAtMillis
    ) {
      // Legacy fallback: only if record has no dailyBreakdown and lastUsedAtMillis falls inside this week
      const fallbackYmd = formatAdenDateYmdFromMillis(usage.lastUsedAtMillis);
      if (fallbackYmd >= window.startYmd && fallbackYmd <= window.endYmd) {
        const tuple = resolveDailyPointTuple(
          usage.bytesUsed,
          usage.downloadBytes,
          usage.uploadBytes
        );
        if (tuple.bytesUsed > 0) {
          const prev = bucket.days.get(fallbackYmd);
          bucket.days.set(
            fallbackYmd,
            mergeDayAccumulator(prev, {
              ...tuple,
              secondsUsed: sanitizeFiniteNonNeg(usage.secondsUsed),
              provenance: 'TIMESTAMP_FALLBACK',
            })
          );
        }
      }
    }

    if ((usage.lastUsedAtMillis || 0) >= window.startAtMillis &&
      (usage.lastUsedAtMillis || 0) <= window.endAtMillis
    ) {
      const prevTs = perUidLatestActivity.get(uid) ?? 0;
      if (usage.lastUsedAtMillis > prevTs) {
        perUidLatestActivity.set(uid, usage.lastUsedAtMillis);
      }
    }
  }

  // 2) Merge customer.dailyRecords (deduplicated against customer_voucher_usages via Math.max per voucher+date)
  for (const cust of customers) {
    const uid = (cust.uid || '').trim();
    if (!isEligibleUid(uid)) continue;

    if (Array.isArray(cust.dailyRecords) && cust.dailyRecords.length > 0) {
      for (const pt of cust.dailyRecords as DailyUsagePoint[]) {
        const dateKey = (pt?.date || '').trim();
        if (!YMD_REGEX.test(dateKey)) continue;
        if (dateKey < window.startYmd || dateKey > window.endYmd) continue;
        const voucherCode = normalizeVoucherLookup(
          pt.voucherCode || cust.activeVoucher || 'LEGACY_CARD'
        );
        if (!voucherCode || voucherCode === '—') continue;
        const tuple = resolveDailyPointTuple(pt.bytesUsed, pt.rxBytes, pt.txBytes);
        if (tuple.bytesUsed <= 0) continue;

        const fallbackTs =
          cust.lastConnectedAtMillis &&
          cust.lastConnectedAtMillis >= window.startAtMillis &&
          cust.lastConnectedAtMillis <= window.endAtMillis
            ? cust.lastConnectedAtMillis
            : window.startAtMillis;

        const bucket = ensureVoucherBucket(
          uid,
          voucherCode,
          undefined,
          undefined,
          fallbackTs
        );
        if (!bucket) continue;
        const prev = bucket.days.get(dateKey);
        bucket.days.set(
          dateKey,
          mergeDayAccumulator(prev, {
            ...tuple,
            secondsUsed: sanitizeFiniteNonNeg(pt.secondsUsed),
            provenance: 'CUSTOMER_DAILY_RECORDS',
          })
        );
      }
    }

    const connTs = cust.lastConnectedAtMillis ?? 0;
    if (connTs >= window.startAtMillis && connTs <= window.endAtMillis) {
      const prevTs = perUidLatestActivity.get(uid) ?? 0;
      if (connTs > prevTs) {
        perUidLatestActivity.set(uid, connTs);
      }
    }
  }

  // 3) Roll up per-uid weekly aggregates
  const aggregatedRows: Array<Omit<WeeklyConsumerRankEntry, 'rank' | 'percentOfTotal'>> = [];
  let totalWeeklyBytes = 0;
  let totalWeeklyDownloadBytes = 0;
  let totalWeeklyUploadBytes = 0;
  let globalHasSeparateDlUl = false;

  for (const [uid, vMap] of perUidVouchers.entries()) {
    const cust = customersByUid.get(uid);
    const vouchers: WeeklyConsumerVoucherDetail[] = [];
    const perDateMap = new Map<string, WeeklyConsumerDailyDetail>();

    let custTotal = 0;
    let custDl = 0;
    let custUl = 0;
    let custHasSeparateDlUl = false;
    let custLatestActivity = perUidLatestActivity.get(uid) ?? 0;
    let provenance: WeeklyUsageProvenance = 'TIMESTAMP_FALLBACK';

    for (const vAcc of vMap.values()) {
      let vBytes = 0;
      let vDl = 0;
      let vUl = 0;
      let vSecs = 0;
      let vHasDlUl = false;

      for (const [dateYmd, day] of vAcc.days.entries()) {
        if (day.bytesUsed <= 0) continue;
        vBytes += day.bytesUsed;
        vDl += day.downloadBytes;
        vUl += day.uploadBytes;
        vSecs += day.secondsUsed;
        if (day.hasExplicitDlUl) vHasDlUl = true;

        if (day.provenance === 'DAILY_BREAKDOWN') {
          provenance = 'DAILY_BREAKDOWN';
        } else if (
          day.provenance === 'CUSTOMER_DAILY_RECORDS' &&
          provenance !== 'DAILY_BREAKDOWN'
        ) {
          provenance = 'CUSTOMER_DAILY_RECORDS';
        }

        const existingDate = perDateMap.get(dateYmd);
        if (existingDate) {
          existingDate.bytesUsed += day.bytesUsed;
          existingDate.downloadBytes += day.downloadBytes;
          existingDate.uploadBytes += day.uploadBytes;
          existingDate.secondsUsed += day.secondsUsed;
        } else {
          perDateMap.set(dateYmd, {
            dateYmd,
            bytesUsed: day.bytesUsed,
            downloadBytes: day.downloadBytes,
            uploadBytes: day.uploadBytes,
            secondsUsed: day.secondsUsed,
          });
        }
      }

      if (vBytes <= 0) continue;

      custTotal += vBytes;
      custDl += vDl;
      custUl += vUl;
      if (vHasDlUl) custHasSeparateDlUl = true;
      if (vAcc.lastUsedAtMillis > custLatestActivity) {
        custLatestActivity = vAcc.lastUsedAtMillis;
      }

      vouchers.push({
        voucherCode: vAcc.voucherCode,
        maskedCode: vAcc.maskedCode,
        packageName: vAcc.packageName,
        bytesUsed: vBytes,
        downloadBytes: vDl,
        uploadBytes: vUl,
        hasSeparateDlUl: vHasDlUl,
        secondsUsed: vSecs,
        lastUsedAtMillis: vAcc.lastUsedAtMillis,
      });
    }

    if (custTotal <= 0 || vouchers.length === 0) continue;

    vouchers.sort((a, b) => b.bytesUsed - a.bytesUsed || b.lastUsedAtMillis - a.lastUsedAtMillis);
    const primary = vouchers[0];
    const dailyPoints = Array.from(perDateMap.values()).sort((a, b) =>
      a.dateYmd.localeCompare(b.dateYmd)
    );

    if (custLatestActivity <= 0) {
      const latestDay = dailyPoints[dailyPoints.length - 1]?.dateYmd;
      const latestDayMs = latestDay ? parseYmdToUtcDayStartMillis(latestDay) : null;
      custLatestActivity =
        latestDayMs !== null ? latestDayMs + (DAY_MS - 1) - ADEN_TZ_OFFSET_MS : window.startAtMillis;
    }

    const displayNameFromUsage = customerVoucherUsages.find(
      (u) => u.uid === uid && u.customerName?.trim()
    )?.customerName;
    const customerName =
      cust?.fullName?.trim() || displayNameFromUsage?.trim() || 'عميل نيترو';

    totalWeeklyBytes += custTotal;
    totalWeeklyDownloadBytes += custDl;
    totalWeeklyUploadBytes += custUl;
    if (custHasSeparateDlUl) globalHasSeparateDlUl = true;

    aggregatedRows.push({
      uid,
      customerName,
      avatarData: cust?.avatarData?.trim() || undefined,
      primaryVoucherCode: primary.voucherCode,
      primaryMaskedVoucher: primary.maskedCode,
      linkedVouchersCount: vouchers.length,
      vouchers,
      dailyPoints,
      totalBytes: custTotal,
      downloadBytes: custDl,
      uploadBytes: custUl,
      hasSeparateDlUl: custHasSeparateDlUl,
      lastActivityAtMillis: custLatestActivity,
      dataProvenance: provenance,
    });
  }

  // Deterministic descending sort: highest totalBytes -> latest activity -> uid
  aggregatedRows.sort((a, b) => {
    if (b.totalBytes !== a.totalBytes) return b.totalBytes - a.totalBytes;
    if (b.lastActivityAtMillis !== a.lastActivityAtMillis) {
      return b.lastActivityAtMillis - a.lastActivityAtMillis;
    }
    return a.uid.localeCompare(b.uid);
  });

  const rankedTop10: WeeklyConsumerRankEntry[] = aggregatedRows
    .slice(0, 10)
    .map((row, idx) => ({
      ...row,
      rank: idx + 1,
      percentOfTotal:
        totalWeeklyBytes > 0
          ? Math.round((row.totalBytes * 1000) / totalWeeklyBytes) / 10
          : 0,
    }));

  // Exact tie rule: all consumers tied exactly at topBytes are joint winners (zero random draw)
  const topBytes = rankedTop10[0]?.totalBytes ?? 0;
  const tiedTopEntries =
    topBytes > 0 ? rankedTop10.filter((entry) => entry.totalBytes === topBytes) : [];

  const winners: WeeklyWinnerEntry[] = tiedTopEntries.map((entry) => ({
    uid: entry.uid,
    customerName: entry.customerName,
    avatarData: entry.avatarData,
    primaryVoucherCode: entry.primaryVoucherCode,
    primaryMaskedVoucher: entry.primaryMaskedVoucher,
    totalBytes: entry.totalBytes,
    downloadBytes: entry.downloadBytes,
    uploadBytes: entry.uploadBytes,
    hasSeparateDlUl: entry.hasSeparateDlUl,
    percentOfTotal: entry.percentOfTotal,
    lastActivityAtMillis: entry.lastActivityAtMillis,
  }));

  return {
    window,
    totalWeeklyBytes,
    totalWeeklyDownloadBytes,
    totalWeeklyUploadBytes,
    hasSeparateDlUl: globalHasSeparateDlUl,
    activeConsumersCount: aggregatedRows.length,
    top10: rankedTop10,
    winners,
    isJointTie: winners.length > 1,
  };
}

export function buildWeeklyArchiveRecord(params: {
  computed: WeeklyTopConsumersComputationResult;
  status: 'PROVISIONAL' | 'FINALIZED';
  finalizedAtMillis: number | null;
  correctionLogs?: WeeklyArchiveCorrectionEntry[];
  updatedByUid?: string;
  updatedAtMillis?: number;
}): WeeklyTopConsumerArchiveRecord {
  const { computed, status, finalizedAtMillis } = params;
  return {
    weekId: computed.window.weekId,
    startYmd: computed.window.startYmd,
    endYmd: computed.window.endYmd,
    startAtMillis: computed.window.startAtMillis,
    endAtMillis: computed.window.endAtMillis,
    status,
    finalizedAtMillis,
    totalWeeklyBytes: computed.totalWeeklyBytes,
    totalWeeklyDownloadBytes: computed.totalWeeklyDownloadBytes,
    totalWeeklyUploadBytes: computed.totalWeeklyUploadBytes,
    hasSeparateDlUl: computed.hasSeparateDlUl,
    activeConsumersCount: computed.activeConsumersCount,
    winners: computed.winners,
    isJointTie: computed.isJointTie,
    top10: computed.top10,
    correctionLogs: params.correctionLogs ?? [],
    updatedByUid: params.updatedByUid,
    updatedAtMillis: params.updatedAtMillis,
  };
}

/**
 * Checks whether newly synced offline logs alter numbers relative to an already-finalized archive,
 * without silently mutating historical finalized records.
 */
export function detectFinalizedArchiveDiscrepancy(params: {
  archived: WeeklyTopConsumerArchiveRecord;
  recomputed: WeeklyTopConsumersComputationResult;
}): WeeklyCorrectionCheckResult {
  const { archived, recomputed } = params;
  const prevWinnerUids = archived.winners.map((w) => w.uid).sort();
  const liveWinnerUids = recomputed.winners.map((w) => w.uid).sort();
  const prevTopBytes = archived.winners[0]?.totalBytes ?? 0;
  const liveTopBytes = recomputed.winners[0]?.totalBytes ?? 0;

  const winnersDiffer =
    prevWinnerUids.length !== liveWinnerUids.length ||
    prevWinnerUids.some((u, i) => u !== liveWinnerUids[i]);

  const bytesDiffer =
    archived.totalWeeklyBytes !== recomputed.totalWeeklyBytes ||
    prevTopBytes !== liveTopBytes ||
    archived.top10.length !== recomputed.top10.length ||
    archived.top10.some(
      (item, idx) =>
        item.uid !== recomputed.top10[idx]?.uid ||
        item.totalBytes !== recomputed.top10[idx]?.totalBytes
    );

  return {
    hasDiscrepancy: archived.status === 'FINALIZED' && (winnersDiffer || bytesDiffer),
    previousTotalWeeklyBytes: archived.totalWeeklyBytes,
    liveTotalWeeklyBytes: recomputed.totalWeeklyBytes,
    previousWinnerUids: prevWinnerUids,
    liveWinnerUids,
    previousTopBytes: prevTopBytes,
    liveTopBytes,
    deltaBytes: recomputed.totalWeeklyBytes - archived.totalWeeklyBytes,
  };
}

/**
 * Applies an explicit, audited correction to a finalized archive record when late offline
 * telemetry arrives, recording full before/after audit metadata in `correctionLogs`.
 */
export function applyAuditedArchiveCorrection(params: {
  archived: WeeklyTopConsumerArchiveRecord;
  recomputed: WeeklyTopConsumersComputationResult;
  actorUid: string;
  reason: string;
  correctedAtMillis?: number;
}): WeeklyTopConsumerArchiveRecord {
  const { archived, recomputed, actorUid, reason } = params;
  const now = params.correctedAtMillis ?? Date.now();
  const cleanReason = reason.trim();
  if (archived.status !== 'FINALIZED') {
    throw new Error('لا يمكن تسجيل تصحيح موثق إلا لأسبوع منتهٍ ومعتمد.');
  }
  if (!cleanReason) {
    throw new Error('يجب إدخال سبب واضح لتوثيق التصحيح في السجل التاريخي.');
  }

  const prevWinnerUids = archived.winners.map((w) => w.uid);
  const prevWinnerNames = archived.winners.map((w) => w.customerName);
  const newWinnerUids = recomputed.winners.map((w) => w.uid);
  const newWinnerNames = recomputed.winners.map((w) => w.customerName);

  const entry: WeeklyArchiveCorrectionEntry = {
    id: `corr_${archived.weekId}_${now}_${archived.correctionLogs.length + 1}`,
    correctedAtMillis: now,
    actorUid,
    reason: cleanReason,
    previousWinnerUids: prevWinnerUids,
    previousWinnerNames: prevWinnerNames,
    previousTopBytes: archived.winners[0]?.totalBytes ?? 0,
    newWinnerUids,
    newWinnerNames,
    newTopBytes: recomputed.winners[0]?.totalBytes ?? 0,
    previousTotalWeeklyBytes: archived.totalWeeklyBytes,
    newTotalWeeklyBytes: recomputed.totalWeeklyBytes,
  };

  return buildWeeklyArchiveRecord({
    computed: recomputed,
    status: 'FINALIZED',
    finalizedAtMillis: archived.finalizedAtMillis ?? now,
    correctionLogs: [...archived.correctionLogs, entry],
    updatedByUid: actorUid,
    updatedAtMillis: now,
  });
}

/**
 * Deterministic cross-device merge for synced finalized weekly archives:
 * Preserves whichever finalized record is locked, keeping the more complete correction audit trail
 * without allowing an older or empty record to wipe a finalized winner.
 */
export function mergeWeeklyArchives(params: {
  localArchives: ReadonlyArray<WeeklyTopConsumerArchiveRecord>;
  remoteArchives: ReadonlyArray<WeeklyTopConsumerArchiveRecord>;
}): WeeklyTopConsumerArchiveRecord[] {
  const map = new Map<string, WeeklyTopConsumerArchiveRecord>();

  const consider = (rec: WeeklyTopConsumerArchiveRecord) => {
    if (!rec?.weekId || rec.status !== 'FINALIZED') return;
    const prev = map.get(rec.weekId);
    if (!prev) {
      map.set(rec.weekId, rec);
      return;
    }

    // Merge correction logs by unique ID
    const mergedLogsMap = new Map<string, WeeklyArchiveCorrectionEntry>();
    for (const l of prev.correctionLogs ?? []) mergedLogsMap.set(l.id, l);
    for (const l of rec.correctionLogs ?? []) mergedLogsMap.set(l.id, l);
    const mergedLogs = Array.from(mergedLogsMap.values()).sort(
      (a, b) => a.correctedAtMillis - b.correctedAtMillis
    );

    const prevCorrCount = prev.correctionLogs?.length ?? 0;
    const recCorrCount = rec.correctionLogs?.length ?? 0;

    // Choose authoritative base: higher correction count, then earlier finalizedAtMillis (immutable first lock)
    const preferIncoming =
      recCorrCount > prevCorrCount ||
      (recCorrCount === prevCorrCount &&
        (prev.winners.length === 0 && rec.winners.length > 0));

    const chosen = preferIncoming ? rec : prev;
    map.set(rec.weekId, {
      ...chosen,
      finalizedAtMillis:
        prev.finalizedAtMillis && rec.finalizedAtMillis
          ? Math.min(prev.finalizedAtMillis, rec.finalizedAtMillis)
          : prev.finalizedAtMillis ?? rec.finalizedAtMillis,
      correctionLogs: mergedLogs,
    });
  };

  for (const r of params.localArchives) consider(r);
  for (const r of params.remoteArchives) consider(r);

  return Array.from(map.values()).sort((a, b) => b.weekId.localeCompare(a.weekId));
}
