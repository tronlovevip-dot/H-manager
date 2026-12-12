import type { AppUsagePeriod } from '../types/nitroFeatures';

export type WifiUsageTimeFilter = 'session' | 'today' | '7d' | '30d';

export interface WifiUsageTimeRange {
  filter: WifiUsageTimeFilter;
  startTime: number;
  endTime: number;
  labelAr: string;
}

export interface RawWifiAppUsageEntry {
  uid?: number;
  appName?: string;
  packageName?: string;
  iconBase64?: string | null;
  rxBytes?: number;
  txBytes?: number;
  totalBytes?: number;
  percentOfTotal?: number;
}

export interface WifiAppUsageRecord {
  uid: number;
  appName: string;
  packageName: string;
  iconDataUrl: string | null;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  percentOfTotal: number;
}

export interface WifiUsageSummary {
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  apps: WifiAppUsageRecord[];
}

export const WIFI_USAGE_WEB_ONLY_MESSAGE_AR =
  'قياس استهلاك التطبيقات الفعلي للواي فاي يعمل داخل تطبيق الأندرويد المثبت على الهاتف فقط';

export const WIFI_USAGE_FILTER_OPTIONS: ReadonlyArray<{
  id: WifiUsageTimeFilter;
  labelAr: string;
}> = [
  { id: 'session', labelAr: 'منذ بدء الجلسة' },
  { id: 'today', labelAr: 'اليوم' },
  { id: '7d', labelAr: 'آخر 7 أيام' },
  { id: '30d', labelAr: 'آخر 30 يوماً' },
];

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const BASE64_REGEX = /^[A-Za-z0-9+/=]+$/;

/**
 * Maps legacy AppUsagePeriod values to our Wi-Fi usage time filter cleanly.
 */
export function fromAppUsagePeriod(period: AppUsagePeriod): WifiUsageTimeFilter {
  switch (period) {
    case 'current-session':
      return 'session';
    case 'week':
      return '7d';
    case 'month':
      return '30d';
    case 'today':
    default:
      return 'today';
  }
}

/**
 * Maps WifiUsageTimeFilter back to AppUsagePeriod so parent state stays synchronized.
 */
export function toAppUsagePeriod(filter: WifiUsageTimeFilter): AppUsagePeriod {
  switch (filter) {
    case 'session':
      return 'current-session';
    case '7d':
      return 'week';
    case '30d':
      return 'month';
    case 'today':
    default:
      return 'today';
  }
}

/**
 * Computes exact `[startTime, endTime]` epoch milliseconds for the chosen time filter.
 */
export function resolveWifiUsageTimeRange(
  filter: WifiUsageTimeFilter,
  nowMillis: number,
  sessionStartMillis?: number | null
): WifiUsageTimeRange {
  const safeNow = Number.isFinite(nowMillis) && nowMillis > 0 ? Math.floor(nowMillis) : Date.now();

  if (filter === 'session') {
    const validSessionStart =
      typeof sessionStartMillis === 'number' &&
      Number.isFinite(sessionStartMillis) &&
      sessionStartMillis > 0 &&
      sessionStartMillis < safeNow
        ? Math.floor(sessionStartMillis)
        : Math.max(0, safeNow - ONE_HOUR_MS);

    return {
      filter,
      startTime: validSessionStart,
      endTime: safeNow,
      labelAr: 'منذ بدء الجلسة',
    };
  }

  if (filter === 'today') {
    const startOfDay = new Date(safeNow);
    startOfDay.setHours(0, 0, 0, 0);
    return {
      filter,
      startTime: startOfDay.getTime(),
      endTime: safeNow,
      labelAr: 'اليوم',
    };
  }

  if (filter === '7d') {
    return {
      filter,
      startTime: Math.max(0, safeNow - 7 * ONE_DAY_MS),
      endTime: safeNow,
      labelAr: 'آخر 7 أيام',
    };
  }

  return {
    filter: '30d',
    startTime: Math.max(0, safeNow - 30 * ONE_DAY_MS),
    endTime: safeNow,
    labelAr: 'آخر 30 يوماً',
  };
}

/**
 * Validates and converts a raw Base64 PNG string from Android into a safe data URL.
 * Rejects malformed or non-Base64 payloads so no unsafe URI can be rendered.
 */
export function sanitizeAppIconDataUrl(iconBase64?: string | null): string | null {
  if (typeof iconBase64 !== 'string') return null;
  const trimmed = iconBase64.trim();
  if (!trimmed) return null;

  const stripped = trimmed.startsWith('data:image/png;base64,')
    ? trimmed.slice('data:image/png;base64,'.length)
    : trimmed;

  if (stripped.length < 16 || stripped.length > 262_144) return null;
  if (!BASE64_REGEX.test(stripped)) return null;
  return `data:image/png;base64,${stripped}`;
}

/**
 * Normalizes raw Wi-Fi usage rows returned by `WifiUsagePlugin.getWifiUsageStats`:
 * - Clamps negative/non-finite bytes to 0
 * - Drops zero-consumption rows
 * - Merges duplicate packageName/uid rows safely
 * - Sorts strictly descending by totalBytes
 * - Recomputes accurate percentage of total Wi-Fi usage
 */
export function normalizeWifiUsageStats(
  rawApps: ReadonlyArray<RawWifiAppUsageEntry>
): WifiUsageSummary {
  const merged = new Map<
    string,
    {
      uid: number;
      appName: string;
      packageName: string;
      iconDataUrl: string | null;
      rxBytes: number;
      txBytes: number;
    }
  >();

  for (const raw of rawApps) {
    if (!raw || typeof raw !== 'object') continue;
    const rx =
      typeof raw.rxBytes === 'number' && Number.isFinite(raw.rxBytes) && raw.rxBytes > 0
        ? Math.floor(raw.rxBytes)
        : 0;
    const tx =
      typeof raw.txBytes === 'number' && Number.isFinite(raw.txBytes) && raw.txBytes > 0
        ? Math.floor(raw.txBytes)
        : 0;

    if (rx + tx <= 0) continue;

    const uid =
      typeof raw.uid === 'number' && Number.isFinite(raw.uid) ? Math.floor(raw.uid) : -1;
    const packageName =
      typeof raw.packageName === 'string' && raw.packageName.trim().length > 0
        ? raw.packageName.trim()
        : uid >= 0
        ? `android.uid.${uid}`
        : 'unknown.package';
    const appName =
      typeof raw.appName === 'string' && raw.appName.trim().length > 0
        ? raw.appName.trim()
        : packageName;
    const iconDataUrl = sanitizeAppIconDataUrl(raw.iconBase64);

    const key = `${uid}:${packageName}`;
    const existing = merged.get(key);
    if (existing) {
      existing.rxBytes += rx;
      existing.txBytes += tx;
      if (!existing.iconDataUrl && iconDataUrl) {
        existing.iconDataUrl = iconDataUrl;
      }
    } else {
      merged.set(key, {
        uid,
        appName,
        packageName,
        iconDataUrl,
        rxBytes: rx,
        txBytes: tx,
      });
    }
  }

  const rows = Array.from(merged.values())
    .map((item) => ({
      ...item,
      totalBytes: item.rxBytes + item.txBytes,
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes || a.appName.localeCompare(b.appName));

  let totalRxBytes = 0;
  let totalTxBytes = 0;
  for (const row of rows) {
    totalRxBytes += row.rxBytes;
    totalTxBytes += row.txBytes;
  }
  const totalBytes = totalRxBytes + totalTxBytes;

  const apps: WifiAppUsageRecord[] = rows.map((row) => ({
    ...row,
    percentOfTotal:
      totalBytes > 0 ? Math.round((row.totalBytes / totalBytes) * 1000) / 10 : 0,
  }));

  return {
    totalRxBytes,
    totalTxBytes,
    totalBytes,
    apps,
  };
}

/**
 * Formats byte counts cleanly into MB / GB / KB for Arabic Wi-Fi telemetry display.
 */
export function formatWifiUsageBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const KB = 1024;
  const MB = 1024 * KB;
  const GB = 1024 * MB;

  if (safe >= GB) {
    return `${(safe / GB).toFixed(2)} GB`;
  }
  if (safe >= MB) {
    return `${(safe / MB).toFixed(safe >= 100 * MB ? 1 : 2)} MB`;
  }
  if (safe >= KB) {
    return `${Math.round(safe / KB)} KB`;
  }
  return `${Math.floor(safe)} B`;
}

/**
 * Filters normalized apps by app name or package name.
 */
export function filterWifiUsageApps(
  apps: ReadonlyArray<WifiAppUsageRecord>,
  query: string
): WifiAppUsageRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...apps];
  return apps.filter(
    (app) =>
      app.appName.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q)
  );
}
