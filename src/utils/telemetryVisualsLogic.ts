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

export interface ConsumingAppWavePoint {
  slice: ConsumingAppChartSlice;
  rank: number;
  x: number;
  y: number;
  xPercent: number;
  calloutTopOffsetPx: number;
}

export interface ConsumingAppYAxisTick {
  bytes: number;
  label: string;
  y: number;
}

export interface ConsumingAppsWaveChartGeometry {
  viewWidth: number;
  viewHeight: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  yAxisMaxBytes: number;
  yTicks: ConsumingAppYAxisTick[];
  points: ConsumingAppWavePoint[];
  linePath: string;
  areaPath: string;
  gradientStops: Array<{ offset: string; color: string }>;
  dailyAverageBytes: number;
  dailyAverageFormatted: string;
  topAppName: string;
}

export const CONSUMING_APP_CHART_PALETTE: ReadonlyArray<string> = [
  '#FF3B6B',
  '#00E5FF',
  '#A855F7',
  '#FF9F1C',
  '#22E584',
  '#3B82F6',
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

export function getUsagePeriodDays(period: UsagePeriodFilter): number {
  switch (period) {
    case 'daily':
      return 1;
    case 'weekly':
      return 7;
    case 'monthly':
      return 30;
  }
}

const BYTES_KB = 1024;
const BYTES_MB = 1024 * 1024;
const BYTES_GB = 1024 * 1024 * 1024;

export function computeNiceUsageAxisCeiling(maxBytes: number): number {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    return 4 * BYTES_GB;
  }
  const padded = maxBytes * 1.12;
  if (padded >= BYTES_GB) {
    const gb = padded / BYTES_GB;
    const niceGbSteps = [1, 2, 4, 6, 8, 10, 12, 16, 20, 30, 40, 50, 80, 100, 200, 500];
    const matched = niceGbSteps.find((step) => step >= gb);
    const chosenGb = matched ?? Math.ceil(gb / 50) * 50;
    return chosenGb * BYTES_GB;
  }
  if (padded >= BYTES_MB) {
    const mb = padded / BYTES_MB;
    const niceMbSteps = [2, 4, 10, 20, 40, 50, 100, 200, 400, 500, 800, 1024];
    const matched = niceMbSteps.find((step) => step >= mb);
    const chosenMb = matched ?? 1024;
    return chosenMb * BYTES_MB;
  }
  const kb = padded / BYTES_KB;
  const niceKbSteps = [100, 200, 500, 1024];
  const matched = niceKbSteps.find((step) => step >= kb);
  return (matched ?? 1024) * BYTES_KB;
}

export function formatAxisTickBytes(bytes: number, ceilingBytes: number): string {
  if (ceilingBytes >= BYTES_GB) {
    const gb = bytes / BYTES_GB;
    const formatted = Number.isInteger(gb) ? String(gb) : gb.toFixed(1).replace(/\.0$/, '');
    return `${formatted} GB`;
  }
  if (ceilingBytes >= BYTES_MB) {
    const mb = bytes / BYTES_MB;
    const formatted = Number.isInteger(mb) ? String(mb) : mb.toFixed(1).replace(/\.0$/, '');
    return `${formatted} MB`;
  }
  const kb = Math.round(bytes / BYTES_KB);
  return `${kb} KB`;
}

export function buildConsumingAppsWaveChart(
  model: ConsumingAppsChartModel,
  period: UsagePeriodFilter,
  options?: {
    viewWidth?: number;
    viewHeight?: number;
    plotLeft?: number;
    plotRight?: number;
    plotTop?: number;
    plotBottom?: number;
  }
): ConsumingAppsWaveChartGeometry {
  const viewWidth = options?.viewWidth ?? 640;
  const viewHeight = options?.viewHeight ?? 186;
  const plotLeft = options?.plotLeft ?? 56;
  const plotRight = options?.plotRight ?? viewWidth - 28;
  const plotTop = options?.plotTop ?? 24;
  const plotBottom = options?.plotBottom ?? viewHeight - 16;

  const slices = model.slices;
  const maxSliceBytes = slices.reduce((acc, s) => Math.max(acc, s.totalBytes), 0);
  const yAxisMaxBytes = computeNiceUsageAxisCeiling(maxSliceBytes);
  const plotHeight = Math.max(1, plotBottom - plotTop);

  const yTicks: ConsumingAppYAxisTick[] = [
    {
      bytes: yAxisMaxBytes,
      label: formatAxisTickBytes(yAxisMaxBytes, yAxisMaxBytes),
      y: Number(plotTop.toFixed(2)),
    },
    {
      bytes: yAxisMaxBytes / 2,
      label: formatAxisTickBytes(yAxisMaxBytes / 2, yAxisMaxBytes),
      y: Number((plotTop + plotHeight / 2).toFixed(2)),
    },
    {
      bytes: 0,
      label: formatAxisTickBytes(0, yAxisMaxBytes),
      y: Number(plotBottom.toFixed(2)),
    },
  ];

  const periodDays = getUsagePeriodDays(period);
  const dailyAverageBytes = model.totalBytes > 0 ? Math.round(model.totalBytes / periodDays) : 0;
  const dailyAverageFormatted = formatWifiUsageBytes(dailyAverageBytes);
  const topAppName = slices[0]?.appName ?? '—';

  if (slices.length === 0) {
    return {
      viewWidth,
      viewHeight,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      yAxisMaxBytes,
      yTicks,
      points: [],
      linePath: '',
      areaPath: '',
      gradientStops: [],
      dailyAverageBytes,
      dailyAverageFormatted,
      topAppName,
    };
  }

  const count = slices.length;
  const usableWidth = Math.max(1, plotRight - plotLeft);
  // Add subtle horizontal inset on left/right so edge callouts & glow orbs breathe cleanly
  const edgePad = count === 1 ? usableWidth / 2 : Math.min(34, usableWidth / (count * 2.2));
  const innerSpan = Math.max(1, usableWidth - edgePad * 2);

  // Subtle vertical cascade for floating callouts matching the reference silhouette
  const points: ConsumingAppWavePoint[] = slices.map((slice, idx) => {
    const ratioX = count === 1 ? 0.5 : idx / (count - 1);
    const x = Number((plotLeft + edgePad + ratioX * innerSpan).toFixed(2));
    const ratioY = Math.max(0.06, Math.min(0.96, slice.totalBytes / yAxisMaxBytes));
    const y = Number((plotBottom - ratioY * plotHeight).toFixed(2));
    const xPercent = Number(((x / viewWidth) * 100).toFixed(2));
    const calloutTopOffsetPx = Math.round((1 - ratioY) * 28);
    return {
      slice,
      rank: idx + 1,
      x,
      y,
      xPercent,
      calloutTopOffsetPx,
    };
  });

  // Smooth horizontal-tension cubic Bezier spline bounded strictly inside [plotTop, plotBottom]
  let linePath = `M ${points[0].x} ${points[0].y}`;
  if (points.length === 1) {
    const p = points[0];
    const xL = Number(Math.max(plotLeft + 8, p.x - 42).toFixed(2));
    const xR = Number(Math.min(plotRight - 8, p.x + 42).toFixed(2));
    linePath = `M ${xL} ${p.y} C ${Number(((xL + p.x) / 2).toFixed(2))} ${p.y}, ${Number(((xL + p.x) / 2).toFixed(2))} ${p.y}, ${p.x} ${p.y} C ${Number(((p.x + xR) / 2).toFixed(2))} ${p.y}, ${Number(((p.x + xR) / 2).toFixed(2))} ${p.y}, ${xR} ${p.y}`;
  } else {
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const dx = (p1.x - p0.x) * 0.48;
      const cx1 = Number((p0.x + dx).toFixed(2));
      const cy1 = p0.y;
      const cx2 = Number((p1.x - dx).toFixed(2));
      const cy2 = p1.y;
      linePath += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${p1.x} ${p1.y}`;
    }
  }

  const firstX = points.length === 1 ? Number(Math.max(plotLeft + 8, points[0].x - 42).toFixed(2)) : points[0].x;
  const lastX = points.length === 1 ? Number(Math.min(plotRight - 8, points[0].x + 42).toFixed(2)) : points[points.length - 1].x;
  const areaPath = `${linePath} L ${lastX} ${plotBottom} L ${firstX} ${plotBottom} Z`;

  const spanX = Math.max(1, lastX - firstX);
  const gradientStops = points.map((pt, idx) => {
    const pct =
      points.length === 1
        ? 50
        : idx === 0
          ? 0
          : idx === points.length - 1
            ? 100
            : Math.round(((pt.x - firstX) / spanX) * 100);
    return {
      offset: `${pct}%`,
      color: pt.slice.color,
    };
  });

  return {
    viewWidth,
    viewHeight,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    yAxisMaxBytes,
    yTicks,
    points,
    linePath,
    areaPath,
    gradientStops,
    dailyAverageBytes,
    dailyAverageFormatted,
    topAppName,
  };
}
