import type { UsagePeriodFilter } from '../types/nitroFeatures';
import type { WifiAppUsageRecord, WifiUsageTimeFilter } from './wifiUsageLogic';
import { formatWifiUsageBytes } from './wifiUsageLogic';
import { parseDurationToSeconds, toArabicTime } from './hotspotLogic';

export interface TimeGaugeDisplayStats {
  isOpenUnlimited: boolean;
  remainingSeconds: number;
  elapsedSeconds: number;
  totalSeconds: number;
  percentage: number;
  primaryValue: string;
  primaryUnit: string;
  compactDetailAr: string;
  fullFormattedAr: string;
  tone: 'healthy' | 'watch' | 'critical' | 'unlimited';
}

export interface ConsumingAppChartSlice {
  id: string;
  appName: string;
  packageName: string;
  iconDataUrl: string | null;
  totalBytes: number;
  rxBytes: number;
  txBytes: number;
  formattedTotal: string;
  formattedRx: string;
  formattedTx: string;
  sharePercent: number;
  barPercent: number;
  color: string;
  strokeDasharray: string;
  strokeDashoffset: number;
  isOtherBucket: boolean;
}

export interface ConsumingAppsChartModel {
  totalBytes: number;
  totalFormatted: string;
  appCount: number;
  ringCircumference: number;
  slices: ConsumingAppChartSlice[];
}

export const CONSUMING_APP_CHART_PALETTE: ReadonlyArray<string> = [
  '#00E5FF',
  '#8B5CF6',
  '#38BDF8',
  '#34D399',
  '#F59E0B',
  '#94A3B8',
];

export function mapUsagePeriodToWifiFilter(
  period: UsagePeriodFilter
): WifiUsageTimeFilter {
  switch (period) {
    case 'daily':
      return 'today';
    case 'weekly':
      return '7d';
    case 'monthly':
      return '30d';
  }
}

export function getUsagePeriodChartLabelAr(period: UsagePeriodFilter): string {
  switch (period) {
    case 'daily':
      return 'اليوم';
    case 'weekly':
      return 'آخر 7 أيام';
    case 'monthly':
      return 'آخر 30 يوماً';
  }
}

export function splitCompactRemainingTime(seconds: number): {
  primaryValue: string;
  primaryUnit: string;
  compactDetailAr: string;
} {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe === 0) {
    return {
      primaryValue: '0',
      primaryUnit: 'دقيقة',
      compactDetailAr: 'انتهى الوقت',
    };
  }

  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (days > 0) {
    return {
      primaryValue: String(days),
      primaryUnit: days === 1 ? 'يوم' : 'أيام',
      compactDetailAr:
        hours > 0
          ? `و ${hours} ساعة`
          : minutes > 0
            ? `و ${minutes} دقيقة`
            : 'مدة متبقية',
    };
  }

  if (hours > 0) {
    return {
      primaryValue: String(hours),
      primaryUnit: 'ساعة',
      compactDetailAr: minutes > 0 ? `و ${minutes} دقيقة` : 'مدة متبقية',
    };
  }

  if (minutes > 0) {
    return {
      primaryValue: String(minutes),
      primaryUnit: 'دقيقة',
      compactDetailAr: secs > 0 ? `و ${secs} ثانية` : 'مدة متبقية',
    };
  }

  return {
    primaryValue: String(secs),
    primaryUnit: 'ثانية',
    compactDetailAr: 'وشك الانتهاء',
  };
}

export function calculateRemainingTimeGaugeStats(
  sessionTimeLeft: string,
  uptime: string
): TimeGaugeDisplayStats {
  const trimmedLeft = (sessionTimeLeft || '').trim();
  const elapsedSeconds = Math.max(0, parseDurationToSeconds(uptime || ''));

  if (!trimmedLeft) {
    return {
      isOpenUnlimited: true,
      remainingSeconds: 0,
      elapsedSeconds,
      totalSeconds: elapsedSeconds,
      percentage: 100,
      primaryValue: 'مفتوح',
      primaryUnit: '',
      compactDetailAr: 'بدون حد زمني',
      fullFormattedAr: 'مفتوح',
      tone: 'unlimited',
    };
  }

  const remainingSeconds = Math.max(0, parseDurationToSeconds(trimmedLeft));
  const totalSeconds = Math.max(remainingSeconds, remainingSeconds + elapsedSeconds);
  const percentage =
    totalSeconds <= 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((remainingSeconds / totalSeconds) * 100)));

  const split = splitCompactRemainingTime(remainingSeconds);
  const fullFormattedAr = toArabicTime(trimmedLeft) || `${split.primaryValue} ${split.primaryUnit}`.trim();

  let tone: TimeGaugeDisplayStats['tone'] = 'healthy';
  if (remainingSeconds <= 0 || percentage <= 15) {
    tone = 'critical';
  } else if (percentage <= 35) {
    tone = 'watch';
  }

  return {
    isOpenUnlimited: false,
    remainingSeconds,
    elapsedSeconds,
    totalSeconds,
    percentage,
    primaryValue: split.primaryValue,
    primaryUnit: split.primaryUnit,
    compactDetailAr: split.compactDetailAr,
    fullFormattedAr,
    tone,
  };
}

export function buildConsumingAppsChartModel(
  apps: ReadonlyArray<WifiAppUsageRecord>,
  options?: { maxVisibleApps?: number; ringRadius?: number }
): ConsumingAppsChartModel {
  const maxVisibleApps = Math.max(2, Math.min(8, options?.maxVisibleApps ?? 5));
  const ringRadius = options?.ringRadius ?? 58;
  const ringCircumference = Number((2 * Math.PI * ringRadius).toFixed(2));

  const positiveApps = apps
    .filter((app) => Number.isFinite(app.totalBytes) && app.totalBytes > 0)
    .slice()
    .sort((a, b) => b.totalBytes - a.totalBytes);

  const totalBytes = positiveApps.reduce((acc, app) => acc + app.totalBytes, 0);
  if (positiveApps.length === 0 || totalBytes <= 0) {
    return {
      totalBytes: 0,
      totalFormatted: formatWifiUsageBytes(0),
      appCount: 0,
      ringCircumference,
      slices: [],
    };
  }

  type Bucket = {
    id: string;
    appName: string;
    packageName: string;
    iconDataUrl: string | null;
    totalBytes: number;
    rxBytes: number;
    txBytes: number;
    isOtherBucket: boolean;
  };

  const buckets: Bucket[] = [];
  const head = positiveApps.slice(0, maxVisibleApps);
  for (const app of head) {
    buckets.push({
      id: `${app.uid}-${app.packageName}`,
      appName: app.appName || app.packageName,
      packageName: app.packageName,
      iconDataUrl: app.iconDataUrl ?? null,
      totalBytes: app.totalBytes,
      rxBytes: app.rxBytes,
      txBytes: app.txBytes,
      isOtherBucket: false,
    });
  }

  if (positiveApps.length > maxVisibleApps) {
    const rest = positiveApps.slice(maxVisibleApps);
    const otherTotal = rest.reduce((acc, app) => acc + app.totalBytes, 0);
    const otherRx = rest.reduce((acc, app) => acc + app.rxBytes, 0);
    const otherTx = rest.reduce((acc, app) => acc + app.txBytes, 0);
    if (otherTotal > 0) {
      buckets.push({
        id: 'other-apps-bucket',
        appName: `تطبيقات أخرى (${rest.length})`,
        packageName: 'other.apps',
        iconDataUrl: null,
        totalBytes: otherTotal,
        rxBytes: otherRx,
        txBytes: otherTx,
        isOtherBucket: true,
      });
    }
  }

  const maxBucketBytes = Math.max(1, ...buckets.map((b) => b.totalBytes));
  const gapPx = buckets.length > 1 ? 3 : 0;

  let cumulativeLength = 0;
  const slices: ConsumingAppChartSlice[] = buckets.map((bucket, idx) => {
    const rawShare = bucket.totalBytes / totalBytes;
    const sharePercent = Number((rawShare * 100).toFixed(1));
    const barPercent = Math.max(
      4,
      Math.min(100, Math.round((bucket.totalBytes / maxBucketBytes) * 100))
    );
    const rawSegLen = rawShare * ringCircumference;
    const segLen = Math.max(2, Number((rawSegLen - gapPx).toFixed(2)));
    const dashOffset = Number((-cumulativeLength).toFixed(2));
    cumulativeLength += rawSegLen;

    const color = bucket.isOtherBucket
      ? CONSUMING_APP_CHART_PALETTE[CONSUMING_APP_CHART_PALETTE.length - 1]
      : CONSUMING_APP_CHART_PALETTE[idx % (CONSUMING_APP_CHART_PALETTE.length - 1)];

    return {
      id: bucket.id,
      appName: bucket.appName,
      packageName: bucket.packageName,
      iconDataUrl: bucket.iconDataUrl,
      totalBytes: bucket.totalBytes,
      rxBytes: bucket.rxBytes,
      txBytes: bucket.txBytes,
      formattedTotal: formatWifiUsageBytes(bucket.totalBytes),
      formattedRx: formatWifiUsageBytes(bucket.rxBytes),
      formattedTx: formatWifiUsageBytes(bucket.txBytes),
      sharePercent,
      barPercent,
      color,
      strokeDasharray: `${segLen} ${Number((ringCircumference - segLen).toFixed(2))}`,
      strokeDashoffset: dashOffset,
      isOtherBucket: bucket.isOtherBucket,
    };
  });

  return {
    totalBytes,
    totalFormatted: formatWifiUsageBytes(totalBytes),
    appCount: positiveApps.length,
    ringCircumference,
    slices,
  };
}
