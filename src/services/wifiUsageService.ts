import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  WIFI_USAGE_WEB_ONLY_MESSAGE_AR,
  normalizeWifiUsageStats,
  resolveWifiUsageTimeRange,
  type RawWifiAppUsageEntry,
  type WifiAppUsageRecord,
  type WifiUsageTimeFilter,
} from '../utils/wifiUsageLogic';

export interface WifiUsagePermissionResult {
  granted: boolean;
}

export interface WifiUsageRequestPermissionResult {
  opened: boolean;
}

export interface WifiUsageStatsRequest {
  startTime: number;
  endTime: number;
}

export interface WifiUsagePluginResponse {
  granted?: boolean;
  startTime?: number;
  endTime?: number;
  totalRxBytes?: number;
  totalTxBytes?: number;
  totalBytes?: number;
  fetchedAtMillis?: number;
  apps?: RawWifiAppUsageEntry[];
  errorMessage?: string;
}

export interface WifiUsagePluginInterface {
  checkPermission(): Promise<WifiUsagePermissionResult>;
  requestPermission(): Promise<WifiUsageRequestPermissionResult>;
  getWifiUsageStats(options: WifiUsageStatsRequest): Promise<WifiUsagePluginResponse>;
}

/**
 * Official Capacitor Native Plugin bridge for `WifiUsagePlugin.kt`.
 */
export const WifiUsage = registerPlugin<WifiUsagePluginInterface>('WifiUsage');

export interface WifiUsageServiceResult {
  isNativePlatform: boolean;
  hasPermission: boolean;
  filter: WifiUsageTimeFilter;
  startTime: number;
  endTime: number;
  fetchedAtMillis: number;
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  apps: WifiAppUsageRecord[];
  webOnlyNoticeAr: string | null;
  errorMessage: string | null;
}

export interface WifiUsageRuntimeAdapter {
  isNativePlatform: () => boolean;
  plugin: WifiUsagePluginInterface;
  now?: () => number;
}

const DEFAULT_ADAPTER: WifiUsageRuntimeAdapter = {
  isNativePlatform: () => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  },
  plugin: WifiUsage,
  now: () => Date.now(),
};

/**
 * Checks if the app is running inside a native Android/Capacitor runtime
 * and whether Android Usage Access (`OPSTR_GET_USAGE_STATS`) is granted.
 */
export async function checkWifiUsagePermission(
  adapter: WifiUsageRuntimeAdapter = DEFAULT_ADAPTER
): Promise<{ isNativePlatform: boolean; hasPermission: boolean }> {
  if (!adapter.isNativePlatform()) {
    return { isNativePlatform: false, hasPermission: false };
  }

  try {
    const res = await adapter.plugin.checkPermission();
    return {
      isNativePlatform: true,
      hasPermission: Boolean(res?.granted),
    };
  } catch {
    return {
      isNativePlatform: true,
      hasPermission: false,
    };
  }
}

/**
 * Opens Android's Usage Access system settings (`Settings.ACTION_USAGE_ACCESS_SETTINGS`)
 * on native devices. Safe no-op on Web / Preview browsers.
 */
export async function requestWifiUsagePermission(
  adapter: WifiUsageRuntimeAdapter = DEFAULT_ADAPTER
): Promise<{ isNativePlatform: boolean; opened: boolean; errorMessage: string | null }> {
  if (!adapter.isNativePlatform()) {
    return {
      isNativePlatform: false,
      opened: false,
      errorMessage: WIFI_USAGE_WEB_ONLY_MESSAGE_AR,
    };
  }

  try {
    const res = await adapter.plugin.requestPermission();
    return {
      isNativePlatform: true,
      opened: Boolean(res?.opened ?? true),
      errorMessage: null,
    };
  } catch (err) {
    return {
      isNativePlatform: true,
      opened: false,
      errorMessage:
        err instanceof Error && err.message
          ? err.message
          : 'تعذر فتح شاشة أذونات الوصول إلى بيانات الاستخدام في نظام أندرويد.',
    };
  }
}

/**
 * Queries 100% REAL Wi-Fi-only per-app data usage from Android's `NetworkStatsManager`
 * via the `WifiUsage` Capacitor plugin.
 *
 * ZERO mock data is ever returned:
 * - On Web/Preview (`!Capacitor.isNativePlatform()`), returns an empty list with the official notice.
 * - On Android without Usage Access permission, returns `hasPermission: false` and an empty list.
 * - On Android with permission, returns real sorted per-app Wi-Fi stats for `[startTime, endTime]`.
 */
export async function fetchRealWifiUsageStats(
  params: {
    filter: WifiUsageTimeFilter;
    sessionStartMillis?: number | null;
  },
  adapter: WifiUsageRuntimeAdapter = DEFAULT_ADAPTER
): Promise<WifiUsageServiceResult> {
  const nowMillis = adapter.now ? adapter.now() : Date.now();
  const range = resolveWifiUsageTimeRange(
    params.filter,
    nowMillis,
    params.sessionStartMillis
  );

  if (!adapter.isNativePlatform()) {
    return {
      isNativePlatform: false,
      hasPermission: false,
      filter: range.filter,
      startTime: range.startTime,
      endTime: range.endTime,
      fetchedAtMillis: nowMillis,
      totalRxBytes: 0,
      totalTxBytes: 0,
      totalBytes: 0,
      apps: [],
      webOnlyNoticeAr: WIFI_USAGE_WEB_ONLY_MESSAGE_AR,
      errorMessage: null,
    };
  }

  try {
    const permission = await adapter.plugin.checkPermission();
    if (!permission?.granted) {
      return {
        isNativePlatform: true,
        hasPermission: false,
        filter: range.filter,
        startTime: range.startTime,
        endTime: range.endTime,
        fetchedAtMillis: nowMillis,
        totalRxBytes: 0,
        totalTxBytes: 0,
        totalBytes: 0,
        apps: [],
        webOnlyNoticeAr: null,
        errorMessage: null,
      };
    }

    const rawResponse = await adapter.plugin.getWifiUsageStats({
      startTime: range.startTime,
      endTime: range.endTime,
    });

    if (rawResponse?.granted === false) {
      return {
        isNativePlatform: true,
        hasPermission: false,
        filter: range.filter,
        startTime: range.startTime,
        endTime: range.endTime,
        fetchedAtMillis: rawResponse.fetchedAtMillis ?? nowMillis,
        totalRxBytes: 0,
        totalTxBytes: 0,
        totalBytes: 0,
        apps: [],
        webOnlyNoticeAr: null,
        errorMessage: rawResponse.errorMessage ?? null,
      };
    }

    const normalized = normalizeWifiUsageStats(
      Array.isArray(rawResponse?.apps) ? rawResponse.apps : []
    );

    return {
      isNativePlatform: true,
      hasPermission: true,
      filter: range.filter,
      startTime: rawResponse?.startTime ?? range.startTime,
      endTime: rawResponse?.endTime ?? range.endTime,
      fetchedAtMillis: rawResponse?.fetchedAtMillis ?? nowMillis,
      totalRxBytes: normalized.totalRxBytes,
      totalTxBytes: normalized.totalTxBytes,
      totalBytes: normalized.totalBytes,
      apps: normalized.apps,
      webOnlyNoticeAr: null,
      errorMessage: rawResponse?.errorMessage ?? null,
    };
  } catch (err) {
    return {
      isNativePlatform: true,
      hasPermission: true,
      filter: range.filter,
      startTime: range.startTime,
      endTime: range.endTime,
      fetchedAtMillis: nowMillis,
      totalRxBytes: 0,
      totalTxBytes: 0,
      totalBytes: 0,
      apps: [],
      webOnlyNoticeAr: null,
      errorMessage:
        err instanceof Error && err.message
          ? err.message
          : 'تعذر قراءة استهلاك الواي فاي من نظام أندرويد حالياً.',
    };
  }
}
