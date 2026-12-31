import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
  DailyUsagePoint,
  RejectedVoucherAnalysisReport,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  VoucherAccountUsageShare,
  VoucherDailyUsageHistoryRow,
  VoucherExpirationReason,
  VoucherGuardAccountUsageRecord,
  VoucherGuardRecord,
} from '../types/nitroFeatures';
import {
  computeDeterministicVoucherHashHex16,
  isLocalPlaceholderUid,
  normalizeVoucherCodeForGuard,
} from './multiUseProtectionLogic';
import { maskUsedVoucherCode } from './usageReorgLogic';

export interface ExpirationClassificationInput {
  mikrotikRawError?: string | null;
  usedVoucher?: UsedVoucherRecord | null;
  customerVoucherUsage?: CustomerVoucherUsageRecord | null;
  sessions?: UsedVoucherSessionRecord[];
  dailyHistory?: VoucherDailyUsageHistoryRow[];
}

export interface ExpirationClassificationResult {
  reason: VoucherExpirationReason;
  titleAr: string;
  detailAr: string;
}

export function classifyVoucherExpirationReason(
  input: ExpirationClassificationInput
): ExpirationClassificationResult {
  const errLower = (input.mikrotikRawError || '').trim().toLowerCase();

  if (
    errLower.includes('traffic limit') ||
    errLower.includes('transfer limit') ||
    errLower.includes('انتهى رصيد') ||
    errLower.includes('نفد رصيد') ||
    errLower.includes('نفاد الرصيد')
  ) {
    return {
      reason: 'QUOTA_EXHAUSTED',
      titleAr: 'انتهى رصيده',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وانتهى رصيد البيانات المتاح فيه بالكامل.',
    };
  }

  if (
    errLower.includes('uptime limit') ||
    errLower.includes('no more online time') ||
    errLower.includes('انتهى الوقت') ||
    errLower.includes('انتهت مدته') ||
    errLower.includes('انتهت المدة')
  ) {
    return {
      reason: 'TIME_EXPIRED',
      titleAr: 'انتهت مدته',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وانتهت مدة الاتصال المخصصة له.',
    };
  }

  if (
    errLower.includes('no valid profile') ||
    errLower.includes('validity') ||
    errLower.includes('expired') ||
    errLower.includes('انتهت صلاحيت') ||
    errLower.includes('انتهى صلاحية')
  ) {
    return {
      reason: 'VALIDITY_EXPIRED',
      titleAr: 'انتهت صلاحيته',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وانتهت فترة صلاحيته الزمنية.',
    };
  }

  // Fallback to real recorded local/cloud telemetry for this voucher
  const used = input.usedVoucher;
  const cUsage = input.customerVoucherUsage;
  const totalBytesFromDaily = (input.dailyHistory ?? []).reduce(
    (s, r) => s + Math.max(0, r.bytesUsed),
    0
  );
  const totalBytes = Math.max(
    used?.totalBytesUsed ?? 0,
    cUsage?.bytesUsed ?? 0,
    totalBytesFromDaily
  );
  const remainBytes =
    used?.remainBytes ?? cUsage?.remainBytes ?? (totalBytes > 0 ? 0 : -1);
  const explicitlyUnlimited =
    used?.hasDataQuota === false || cUsage?.hasDataQuota === false;
  const hasFiniteQuota =
    !explicitlyUnlimited &&
    (used?.hasDataQuota === true ||
      cUsage?.hasDataQuota === true ||
      remainBytes > 0 ||
      used?.status === 'EXHAUSTED');

  if (
    !explicitlyUnlimited &&
    (used?.status === 'EXHAUSTED' ||
      (hasFiniteQuota && remainBytes === 0 && totalBytes > 0))
  ) {
    return {
      reason: 'QUOTA_EXHAUSTED',
      titleAr: 'انتهى رصيده',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وقد استُنفد رصيد الميجابايت المسجل له.',
    };
  }

  const endedDueToTime = (input.sessions ?? []).some(
    (s) => s.durationSeconds > 0 && s.endedAtMillis !== null
  );
  if (used?.status === 'ENDED' && endedDueToTime) {
    return {
      reason: 'VALIDITY_EXPIRED',
      titleAr: 'انتهت صلاحيته أو مدته',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وانتهت صلاحيته أو مدة استخدامه.',
    };
  }

  if (used?.status === 'ENDED' || cUsage?.status === 'ENDED') {
    return {
      reason: 'VALIDITY_EXPIRED',
      titleAr: 'انتهت صلاحيته',
      detailAr: 'لقد استخدمت هذا الكود مسبقاً وانتهت صلاحيته لدى الشبكة.',
    };
  }

  return {
    reason: 'UNKNOWN_REJECTED',
    titleAr: 'كرت مرفوض (مستخدم سابقاً)',
    detailAr:
      'تم تسجيل استخدام سابق لهذا الكود على حسابك، ورفض النظام إعادة تفعيله الآن.',
  };
}

export function buildVoucherDailyUsageHistory(params: {
  voucherCode: string;
  dailyUsageRecords: DailyUsagePoint[];
  voucherSessions: UsedVoucherSessionRecord[];
  customerVoucherUsage?: CustomerVoucherUsageRecord | null;
}): VoucherDailyUsageHistoryRow[] {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  if (!normCode) return [];

  const byDate = new Map<string, VoucherDailyUsageHistoryRow>();

  for (const pt of params.dailyUsageRecords) {
    if (normalizeVoucherCodeForGuard(pt.voucherCode) !== normCode) continue;
    const prev = byDate.get(pt.date);
    const dl = Math.max(0, Math.floor(pt.rxBytes ?? pt.bytesUsed));
    const ul = Math.max(0, Math.floor(pt.txBytes ?? 0));
    const total = Math.max(0, Math.floor(pt.bytesUsed), dl + ul);
    const secs = Math.max(0, Math.floor(pt.secondsUsed));
    if (!prev) {
      byDate.set(pt.date, {
        dateYmd: pt.date,
        bytesUsed: total,
        downloadBytes: dl,
        uploadBytes: ul,
        secondsUsed: secs,
        sessionsCount: 0,
      });
    } else {
      byDate.set(pt.date, {
        dateYmd: pt.date,
        bytesUsed: Math.max(prev.bytesUsed, total),
        downloadBytes: Math.max(prev.downloadBytes, dl),
        uploadBytes: Math.max(prev.uploadBytes, ul),
        secondsUsed: Math.max(prev.secondsUsed, secs),
        sessionsCount: prev.sessionsCount,
      });
    }
  }

  if (params.customerVoucherUsage?.dailyBreakdown) {
    for (const [dateYmd, dayData] of Object.entries(
      params.customerVoucherUsage.dailyBreakdown
    )) {
      const prev = byDate.get(dateYmd);
      const dl = Math.max(0, Math.floor(dayData.dl ?? 0));
      const ul = Math.max(0, Math.floor(dayData.ul ?? 0));
      const total = Math.max(0, Math.floor(dayData.bytesUsed), dl + ul);
      const secs = Math.max(0, Math.floor(dayData.secondsUsed));
      if (!prev) {
        byDate.set(dateYmd, {
          dateYmd,
          bytesUsed: total,
          downloadBytes: dl,
          uploadBytes: ul,
          secondsUsed: secs,
          sessionsCount: 0,
        });
      } else {
        byDate.set(dateYmd, {
          dateYmd,
          bytesUsed: Math.max(prev.bytesUsed, total),
          downloadBytes: Math.max(prev.downloadBytes, dl),
          uploadBytes: Math.max(prev.uploadBytes, ul),
          secondsUsed: Math.max(prev.secondsUsed, secs),
          sessionsCount: prev.sessionsCount,
        });
      }
    }
  }

  for (const sess of params.voucherSessions) {
    if (normalizeVoucherCodeForGuard(sess.voucherCode) !== normCode) continue;
    const d = new Date(sess.loginAtMillis);
    const dateYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const prev = byDate.get(dateYmd);
    const sessBytes = Math.max(0, Math.floor(sess.bytesUsed));
    const sessDl = Math.max(0, Math.floor(sess.downloadBytes));
    const sessUl = Math.max(0, Math.floor(sess.uploadBytes));
    const sessSecs = Math.max(0, Math.floor(sess.durationSeconds));
    if (!prev) {
      byDate.set(dateYmd, {
        dateYmd,
        bytesUsed: sessBytes,
        downloadBytes: sessDl,
        uploadBytes: sessUl,
        secondsUsed: sessSecs,
        sessionsCount: 1,
      });
    } else {
      byDate.set(dateYmd, {
        ...prev,
        bytesUsed: Math.max(prev.bytesUsed, sessBytes),
        downloadBytes: Math.max(prev.downloadBytes, sessDl),
        uploadBytes: Math.max(prev.uploadBytes, sessUl),
        secondsUsed: Math.max(prev.secondsUsed, sessSecs),
        sessionsCount: prev.sessionsCount + 1,
      });
    }
  }

  return Array.from(byDate.values()).sort((a, b) =>
    b.dateYmd.localeCompare(a.dateYmd)
  );
}

/**
 * Computes exact integer percentage shares summing to 100% across measurable accounts
 * (largest remainder / Hamilton apportionment), while preserving hasMeasuredUsage=false
 * honestly if an account only logged in without recorded byte deltas.
 */
export function computeVoucherAccountShares(params: {
  voucherCode: string;
  currentUid: string;
  currentAccountName: string;
  currentUserBytes: number;
  currentUserSeconds: number;
  currentUserLastUsedAtMillis: number;
  guard?: VoucherGuardRecord | null;
  cloudAccountUsages?: VoucherGuardAccountUsageRecord[];
  localCustomerVoucherUsages?: CustomerVoucherUsageRecord[];
  adminCustomers?: AdminCustomerRecord[];
}): VoucherAccountUsageShare[] {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  const byUid = new Map<
    string,
    {
      uid: string;
      accountName: string;
      bytesUsed: number;
      secondsUsed: number;
      lastUsedAtMillis: number;
    }
  >();

  const cleanCurrentUid = (params.currentUid || '').trim();
  const ignorePlaceholderUid =
    cleanCurrentUid.length > 0 && !isLocalPlaceholderUid(cleanCurrentUid);

  const upsert = (entry: {
    uid: string;
    accountName: string;
    bytesUsed: number;
    secondsUsed: number;
    lastUsedAtMillis: number;
  }) => {
    const cleanUid = (entry.uid || '').trim();
    if (!cleanUid) return;
    if (ignorePlaceholderUid && isLocalPlaceholderUid(cleanUid)) return;
    const prev = byUid.get(cleanUid);
    const cleanName = (entry.accountName || '').trim() || 'حساب مشترك';
    if (!prev) {
      byUid.set(cleanUid, {
        uid: cleanUid,
        accountName: cleanName,
        bytesUsed: Math.max(0, Math.floor(entry.bytesUsed)),
        secondsUsed: Math.max(0, Math.floor(entry.secondsUsed)),
        lastUsedAtMillis: Math.max(0, Math.floor(entry.lastUsedAtMillis)),
      });
    } else {
      byUid.set(cleanUid, {
        uid: cleanUid,
        accountName: prev.accountName !== 'حساب مشترك' ? prev.accountName : cleanName,
        bytesUsed: Math.max(prev.bytesUsed, Math.floor(entry.bytesUsed)),
        secondsUsed: Math.max(prev.secondsUsed, Math.floor(entry.secondsUsed)),
        lastUsedAtMillis: Math.max(
          prev.lastUsedAtMillis,
          Math.floor(entry.lastUsedAtMillis)
        ),
      });
    }
  };

  if (
    params.currentUid &&
    (params.currentUserBytes > 0 ||
      params.currentUserSeconds > 0 ||
      params.currentUserLastUsedAtMillis > 0)
  ) {
    upsert({
      uid: params.currentUid,
      accountName: params.currentAccountName || 'حسابك الحالي',
      bytesUsed: params.currentUserBytes,
      secondsUsed: params.currentUserSeconds,
      lastUsedAtMillis: params.currentUserLastUsedAtMillis,
    });
  }

  for (const cu of params.cloudAccountUsages ?? []) {
    upsert({
      uid: cu.uid,
      accountName: cu.accountName,
      bytesUsed: cu.bytesUsed,
      secondsUsed: cu.secondsUsed,
      lastUsedAtMillis: cu.lastUsedAtMillis,
    });
  }

  for (const lcu of params.localCustomerVoucherUsages ?? []) {
    if (normalizeVoucherCodeForGuard(lcu.voucherCode) !== normCode) continue;
    upsert({
      uid: lcu.uid,
      accountName: lcu.customerName || 'حساب مشترك',
      bytesUsed: lcu.bytesUsed,
      secondsUsed: lcu.secondsUsed,
      lastUsedAtMillis: lcu.lastUsedAtMillis,
    });
  }

  for (const cust of params.adminCustomers ?? []) {
    if (cust.isDeleted) continue;
    const custDailyForCode = (cust.dailyRecords ?? []).filter(
      (r) => normalizeVoucherCodeForGuard(r.voucherCode) === normCode
    );
    const activeMatch =
      normalizeVoucherCodeForGuard(cust.activeVoucher) === normCode;
    if (!activeMatch && custDailyForCode.length === 0) continue;
    const dailyBytes = custDailyForCode.reduce((s, r) => s + Math.max(0, r.bytesUsed), 0);
    const dailySecs = custDailyForCode.reduce((s, r) => s + Math.max(0, r.secondsUsed), 0);
    upsert({
      uid: cust.uid,
      accountName: cust.fullName || 'حساب مشترك',
      bytesUsed: Math.max(dailyBytes, activeMatch ? cust.bytesUsedTotal || 0 : 0),
      secondsUsed: dailySecs,
      lastUsedAtMillis: cust.lastConnectedAtMillis || cust.createdAtMillis || 0,
    });
  }

  // Include owner/active actor metadata from VoucherGuard if not already added
  const guardOwnerUid = (params.guard?.ownerUid || '').trim();
  if (guardOwnerUid) {
    const existing = byUid.get(guardOwnerUid);
    if (existing && (!existing.accountName || existing.accountName === 'حساب مشترك')) {
      existing.accountName = params.guard?.ownerName || existing.accountName;
    } else if (!existing && guardOwnerUid !== cleanCurrentUid) {
      upsert({
        uid: guardOwnerUid,
        accountName: params.guard?.ownerName || 'صاحب البطاقة',
        bytesUsed: 0,
        secondsUsed: 0,
        lastUsedAtMillis: params.guard?.firstClaimedAtMillis || 0,
      });
    }
  }
  const guardActiveActorUid = (params.guard?.activeActorUid || '').trim();
  if (
    guardActiveActorUid &&
    guardActiveActorUid !== cleanCurrentUid &&
    !byUid.has(guardActiveActorUid)
  ) {
    upsert({
      uid: guardActiveActorUid,
      accountName: params.guard?.activeActorName || 'مستخدم آخر',
      bytesUsed: 0,
      secondsUsed: 0,
      lastUsedAtMillis: params.guard?.updatedAtMillis || 0,
    });
  }

  const rawList = Array.from(byUid.values());
  const totalBytes = rawList.reduce((s, x) => s + x.bytesUsed, 0);
  const totalSeconds = rawList.reduce((s, x) => s + x.secondsUsed, 0);

  const metricBase = totalBytes > 0 ? totalBytes : totalSeconds;
  const rawShares = rawList.map((item) => {
    const val = totalBytes > 0 ? item.bytesUsed : item.secondsUsed;
    const exactPct = metricBase > 0 ? (val / metricBase) * 100 : 0;
    return {
      ...item,
      exactPct,
      floorPct: Math.floor(exactPct),
      remainder: exactPct - Math.floor(exactPct),
    };
  });

  if (metricBase > 0) {
    const assigned = rawShares.reduce((s, x) => s + x.floorPct, 0);
    let diff = Math.max(0, 100 - assigned);
    const sortedByRemainder = [...rawShares]
      .filter((x) => x.exactPct > 0)
      .sort((a, b) => b.remainder - a.remainder);
    for (let i = 0; i < sortedByRemainder.length && diff > 0; i++) {
      sortedByRemainder[i].floorPct += 1;
      diff -= 1;
    }
  }

  return rawShares
    .map((item) => ({
      uid: item.uid,
      accountName:
        item.uid === params.currentUid
          ? params.currentAccountName || item.accountName
          : item.accountName,
      bytesUsed: item.bytesUsed,
      secondsUsed: item.secondsUsed,
      percentOfTotal: metricBase > 0 ? item.floorPct : 0,
      hasMeasuredUsage: item.bytesUsed > 0 || item.secondsUsed > 0,
      isCurrentUser: item.uid === params.currentUid,
      lastUsedAtMillis: item.lastUsedAtMillis,
    }))
    .sort((a, b) => {
      if (b.bytesUsed !== a.bytesUsed) return b.bytesUsed - a.bytesUsed;
      if (a.isCurrentUser !== b.isCurrentUser) return a.isCurrentUser ? -1 : 1;
      return b.lastUsedAtMillis - a.lastUsedAtMillis;
    });
}

export interface AnalyzeRejectedVoucherParams {
  voucherCode: string;
  voucherHash?: string;
  mikrotikRawError?: string | null;
  currentUid: string;
  currentAccountName: string;
  usedVouchers: UsedVoucherRecord[];
  voucherSessions: UsedVoucherSessionRecord[];
  dailyUsageRecords: DailyUsagePoint[];
  localCustomerVoucherUsages?: CustomerVoucherUsageRecord[];
  adminCustomers?: AdminCustomerRecord[];
  guard?: VoucherGuardRecord | null;
  cloudAccountUsages?: VoucherGuardAccountUsageRecord[];
  nowMillis?: number;
}

/**
 * Evaluates a rejected voucher against local phone storage + cloud guard/usage records.
 * Returns null only if neither the current user nor any other account has ever recorded this code.
 */
export function analyzeRejectedVoucherUsage(
  params: AnalyzeRejectedVoucherParams
): RejectedVoucherAnalysisReport | null {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  if (!normCode) return null;

  const now = params.nowMillis ?? Date.now();
  const voucherHash =
    params.voucherHash || computeDeterministicVoucherHashHex16(normCode);

  const matchingUsedVoucher =
    params.usedVouchers.find(
      (v) => normalizeVoucherCodeForGuard(v.voucherCode) === normCode
    ) ?? null;

  const matchingSessions = params.voucherSessions.filter(
    (s) => normalizeVoucherCodeForGuard(s.voucherCode) === normCode
  );

  const currentCustomerUsage =
    (params.localCustomerVoucherUsages ?? []).find(
      (u) =>
        u.uid === params.currentUid &&
        normalizeVoucherCodeForGuard(u.voucherCode) === normCode
    ) ?? null;

  const dailyUsageHistory = buildVoucherDailyUsageHistory({
    voucherCode: normCode,
    dailyUsageRecords: params.dailyUsageRecords,
    voucherSessions: matchingSessions,
    customerVoucherUsage: currentCustomerUsage,
  });

  const previouslyUsedByCurrentUser = Boolean(
    matchingUsedVoucher ||
      matchingSessions.length > 0 ||
      dailyUsageHistory.length > 0 ||
      currentCustomerUsage ||
      params.guard?.ownerUid === params.currentUid
  );

  const currentUserBytesFromDaily = dailyUsageHistory.reduce(
    (s, r) => s + Math.max(0, r.bytesUsed),
    0
  );
  const currentUserSecondsFromDaily = dailyUsageHistory.reduce(
    (s, r) => s + Math.max(0, r.secondsUsed),
    0
  );
  const currentUserBytes = Math.max(
    matchingUsedVoucher?.totalBytesUsed ?? 0,
    currentCustomerUsage?.bytesUsed ?? 0,
    currentUserBytesFromDaily
  );
  const currentUserSeconds = Math.max(
    matchingSessions.reduce((s, x) => s + Math.max(0, x.durationSeconds), 0),
    currentCustomerUsage?.secondsUsed ?? 0,
    currentUserSecondsFromDaily
  );
  const currentUserLastUsedAtMillis = Math.max(
    matchingUsedVoucher?.lastUsedAtMillis ?? 0,
    currentCustomerUsage?.lastUsedAtMillis ?? 0,
    ...matchingSessions.map((s) => s.endedAtMillis ?? s.loginAtMillis)
  );

  const accountShares = computeVoucherAccountShares({
    voucherCode: normCode,
    currentUid: params.currentUid,
    currentAccountName: params.currentAccountName,
    currentUserBytes,
    currentUserSeconds,
    currentUserLastUsedAtMillis,
    guard: params.guard,
    cloudAccountUsages: params.cloudAccountUsages,
    localCustomerVoucherUsages: params.localCustomerVoucherUsages,
    adminCustomers: params.adminCustomers,
  });

  const otherAccountsUsed = accountShares.some((s) => !s.isCurrentUser);

  if (!previouslyUsedByCurrentUser && !otherAccountsUsed) {
    return null;
  }

  const classification = classifyVoucherExpirationReason({
    mikrotikRawError: params.mikrotikRawError,
    usedVoucher: matchingUsedVoucher,
    customerVoucherUsage: currentCustomerUsage,
    sessions: matchingSessions,
    dailyHistory: dailyUsageHistory,
  });

  const firstUsedAtMillis = Math.min(
    ...[
      matchingUsedVoucher?.firstLoginAtMillis || Infinity,
      currentCustomerUsage?.firstLoginAtMillis || Infinity,
      ...matchingSessions.map((s) => s.loginAtMillis || Infinity),
    ].filter((x) => Number.isFinite(x) && x > 0)
  );

  const totalCombinedBytesAcrossAccounts = accountShares.reduce(
    (s, a) => s + Math.max(0, a.bytesUsed),
    0
  );

  return {
    id: `rej_${voucherHash}_${now}`,
    voucherCode: normCode,
    maskedCode: maskUsedVoucherCode(normCode),
    voucherHash,
    previouslyUsedByCurrentUser,
    expirationReason: classification.reason,
    expirationReasonTitleAr: classification.titleAr,
    expirationReasonDetailAr: previouslyUsedByCurrentUser
      ? classification.detailAr
      : 'تم رفض هذا الكود من النظام، وسُجّل استخدام سابق له على حساب آخر في الشبكة.',
    mikrotikRawError: (params.mikrotikRawError || '').trim(),
    totalBytesUsed: currentUserBytes,
    remainBytes: matchingUsedVoucher?.remainBytes ?? currentCustomerUsage?.remainBytes ?? 0,
    hasDataQuota:
      matchingUsedVoucher?.hasDataQuota ?? currentCustomerUsage?.hasDataQuota,
    sessionTimeLeft: '',
    firstUsedAtMillis: Number.isFinite(firstUsedAtMillis) ? firstUsedAtMillis : 0,
    lastUsedAtMillis: currentUserLastUsedAtMillis,
    sessionsCount: Math.max(
      matchingSessions.length,
      matchingUsedVoucher?.sessionsCount ?? 0,
      currentCustomerUsage?.sessionsCount ?? 0
    ),
    dailyUsageHistory,
    accountShares,
    otherAccountsUsed,
    totalCombinedBytesAcrossAccounts,
    analyzedAtMillis: now,
    archivedToMultiUseAtMillis: null,
    source: 'REJECTED_LOGIN',
  };
}

export function archiveRejectedReportCopy(
  report: RejectedVoucherAnalysisReport,
  nowMillis: number = Date.now()
): RejectedVoucherAnalysisReport {
  return {
    ...report,
    archivedToMultiUseAtMillis: report.archivedToMultiUseAtMillis ?? nowMillis,
  };
}
