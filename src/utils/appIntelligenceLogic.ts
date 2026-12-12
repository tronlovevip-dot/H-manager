import type {
  AppNetworkStatsRecord,
  AppUsagePeriod,
  CustomDateRange,
  UsageSessionAppDelta,
  UsageSessionRecord,
} from '../types/nitroFeatures';

export const APP_STATS_ESTIMATE_NOTICE_AR =
  'يعتمد نظام أندرويد على تجميع إحصائيات الشبكة دورياً، لذا قد تتأخر القراءة المعروضة عدة دقائق وتمثل تقدير النظام الرسمي.';

export interface PeriodWindowBounds {
  startMillis: number;
  endMillis: number;
  prevStartMillis: number;
  prevEndMillis: number;
}

export function resolvePeriodWindowBounds(
  period: AppUsagePeriod,
  nowMillis: number,
  options?: {
    sessionStartMillis?: number | null;
    customRange?: CustomDateRange | null;
  }
): PeriodWindowBounds {
  const safeNow = Math.max(0, Math.floor(nowMillis));

  if (period === 'custom' && options?.customRange) {
    const start = Math.max(0, Math.min(options.customRange.startMillis, options.customRange.endMillis));
    const end = Math.max(start + 60_000, options.customRange.endMillis);
    const span = end - start;
    return {
      startMillis: start,
      endMillis: end,
      prevStartMillis: Math.max(0, start - span),
      prevEndMillis: start,
    };
  }

  if (period === 'current-session') {
    const start =
      options?.sessionStartMillis && options.sessionStartMillis > 0
        ? Math.min(options.sessionStartMillis, safeNow)
        : Math.max(0, safeNow - 3600_000);
    const span = Math.max(60_000, safeNow - start);
    return {
      startMillis: start,
      endMillis: safeNow,
      prevStartMillis: Math.max(0, start - span),
      prevEndMillis: start,
    };
  }

  if (period === 'today') {
    const d = new Date(safeNow);
    d.setHours(0, 0, 0, 0);
    const start = d.getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    return {
      startMillis: start,
      endMillis: safeNow,
      prevStartMillis: Math.max(0, start - dayMs),
      prevEndMillis: start,
    };
  }

  const days = period === 'month' ? 30 : 7;
  const span = days * 24 * 60 * 60 * 1000;
  const start = Math.max(0, safeNow - span);
  return {
    startMillis: start,
    endMillis: safeNow,
    prevStartMillis: Math.max(0, start - span),
    prevEndMillis: start,
  };
}

export function computeGrowthPercent(
  currentBytes: number,
  previousBytes: number
): number | null {
  if (previousBytes <= 0) {
    return currentBytes > 0 ? 100 : null;
  }
  return Math.round(((currentBytes - previousBytes) / previousBytes) * 100);
}

export function normalizeAndSortAppRecords(
  rawRecords: AppNetworkStatsRecord[],
  blockedPackages: string[] = []
): AppNetworkStatsRecord[] {
  const blockedSet = new Set(blockedPackages);
  const cleaned = rawRecords
    .map((item) => {
      const wifiRx = Math.max(0, Math.floor(item.wifiRxBytes));
      const wifiTx = Math.max(0, Math.floor(item.wifiTxBytes));
      const mobRx = Math.max(0, Math.floor(item.mobileRxBytes));
      const mobTx = Math.max(0, Math.floor(item.mobileTxBytes));
      const rxBytes = wifiRx + mobRx;
      const txBytes = wifiTx + mobTx;
      const totalBytes = rxBytes + txBytes;
      const prev = Math.max(0, Math.floor(item.previousPeriodBytes));
      return {
        ...item,
        wifiRxBytes: wifiRx,
        wifiTxBytes: wifiTx,
        mobileRxBytes: mobRx,
        mobileTxBytes: mobTx,
        rxBytes,
        txBytes,
        totalBytes,
        previousPeriodBytes: prev,
        growthPercent: computeGrowthPercent(totalBytes, prev),
        isBlocked: item.isBlocked || blockedSet.has(item.packageName),
      };
    })
    .filter((item) => item.totalBytes > 0)
    .sort((a, b) => b.totalBytes - a.totalBytes);

  const grandTotal = cleaned.reduce((sum, item) => sum + item.totalBytes, 0);
  return cleaned.map((item) => ({
    ...item,
    percentOfTotal:
      grandTotal > 0 ? Math.round((item.totalBytes / grandTotal) * 1000) / 10 : 0,
  }));
}

export type AppSortMode = 'total' | 'wifi' | 'mobile' | 'growth';
export type AppFilterMode = 'all' | 'blocked' | 'allowed' | 'high-growth';

export function filterAndSortAppIntelligence(
  apps: AppNetworkStatsRecord[],
  options: {
    searchQuery: string;
    filterMode: AppFilterMode;
    sortMode: AppSortMode;
  }
): AppNetworkStatsRecord[] {
  const q = options.searchQuery.trim().toLowerCase();
  const filtered = apps.filter((app) => {
    if (options.filterMode === 'blocked' && !app.isBlocked) return false;
    if (options.filterMode === 'allowed' && app.isBlocked) return false;
    if (
      options.filterMode === 'high-growth' &&
      (app.growthPercent === null || app.growthPercent < 20)
    ) {
      return false;
    }
    if (!q) return true;
    return (
      app.appName.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    switch (options.sortMode) {
      case 'wifi':
        return (
          b.wifiRxBytes + b.wifiTxBytes - (a.wifiRxBytes + a.wifiTxBytes)
        );
      case 'mobile':
        return (
          b.mobileRxBytes +
          b.mobileTxBytes -
          (a.mobileRxBytes + a.mobileTxBytes)
        );
      case 'growth':
        return (b.growthPercent ?? -999) - (a.growthPercent ?? -999);
      case 'total':
      default:
        return b.totalBytes - a.totalBytes;
    }
  });
}

export function computeUsageSessionDeltas(params: {
  sessionId: string;
  voucherCode: string;
  speedProfile: string;
  startMillis: number;
  endMillis: number | null;
  baselineApps: Array<{
    packageName: string;
    appName: string;
    wifiBytes: number;
    mobileBytes: number;
  }>;
  currentApps: Array<{
    packageName: string;
    appName: string;
    wifiBytes: number;
    mobileBytes: number;
  }>;
}): UsageSessionRecord {
  const baseMap = new Map(
    params.baselineApps.map((b) => [b.packageName, b])
  );
  const deltas: UsageSessionAppDelta[] = [];

  for (const curr of params.currentApps) {
    const base = baseMap.get(curr.packageName);
    const wifiDelta = Math.max(0, curr.wifiBytes - (base?.wifiBytes ?? 0));
    const mobileDelta = Math.max(
      0,
      curr.mobileBytes - (base?.mobileBytes ?? 0)
    );
    const bytesDelta = wifiDelta + mobileDelta;
    if (bytesDelta > 0) {
      deltas.push({
        packageName: curr.packageName,
        appName: curr.appName,
        bytesDelta,
        wifiBytesDelta: wifiDelta,
        mobileBytesDelta: mobileDelta,
      });
    }
  }

  deltas.sort((a, b) => b.bytesDelta - a.bytesDelta);
  const wifiBytesDelta = deltas.reduce((s, d) => s + d.wifiBytesDelta, 0);
  const mobileBytesDelta = deltas.reduce((s, d) => s + d.mobileBytesDelta, 0);

  return {
    sessionId: params.sessionId,
    voucherCode: params.voucherCode,
    speedProfile: params.speedProfile,
    startMillis: params.startMillis,
    endMillis: params.endMillis,
    isActive: params.endMillis === null,
    totalBytesDelta: wifiBytesDelta + mobileBytesDelta,
    wifiBytesDelta,
    mobileBytesDelta,
    topApps: deltas.slice(0, 8),
  };
}
