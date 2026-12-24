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
  includeIcons?: boolean;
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

export const WIFI_USAGE_CACHE_TTL_MS = 12_000;

interface CachedWifiUsageEntry {
  expiresAtMillis: number;
  result: WifiUsageServiceResult;
}

interface AdapterWifiUsageCacheState {
  cache: Map<string, CachedWifiUsageEntry>;
  inFlight: Map<string, Promise<WifiUsageServiceResult>>;
}

const adapterUsageCaches = new WeakMap<
  WifiUsageRuntimeAdapter,
  AdapterWifiUsageCacheState
>();

function getAdapterCacheState(
  adapter: WifiUsageRuntimeAdapter
): AdapterWifiUsageCacheState {
  let state = adapterUsageCaches.get(adapter);
  if (!state) {
    state = {
      cache: new Map<string, CachedWifiUsageEntry>(),
      inFlight: new Map<string, Promise<WifiUsageServiceResult>>(),
    };
    adapterUsageCaches.set(adapter, state);
  }
  return state;
}

function buildWifiUsageCacheKey(
  filter: WifiUsageTimeFilter,
  sessionStartMillis: number | null | undefined,
  includeIcons: boolean
): string {
  const normalizedSessionStart =
    filter === 'session' &&
    typeof sessionStartMillis === 'number' &&
    Number.isFinite(sessionStartMillis) &&
    sessionStartMillis > 0
      ? Math.floor(sessionStartMillis)
      : 0;
  return `${filter}:${normalizedSessionStart}:${includeIcons ? 'icons' : 'noicons'}`;
}

export function clearWifiUsageStatsCache(
  adapter: WifiUsageRuntimeAdapter = DEFAULT_ADAPTER
): void {
  const state = adapterUsageCaches.get(adapter);
  if (!state) return;
  state.cache.clear();
  state.inFlight.clear();
}

function hasNativeWebViewWifiBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    (typeof window.AndroidBridge?.getAppIntelligenceJson === 'function' ||
      typeof window.AndroidBridge?.getAppIntelligenceJsonNoIcons === 'function')
  );
}

const nativeWebViewWifiPlugin: WifiUsagePluginInterface = {
  async checkPermission(): Promise<WifiUsagePermissionResult> {
    if (!hasNativeWebViewWifiBridge()) return { granted: false };

    if (typeof window.AndroidBridge?.getPermissionsStatusJson === 'function') {
      try {
        const raw = window.AndroidBridge.getPermissionsStatusJson();
        if (!raw) return { granted: false };
        const parsed = JSON.parse(raw) as { usageAccessGranted?: boolean };
        return { granted: Boolean(parsed.usageAccessGranted) };
      } catch (err) {
        console.warn('[WifiUsage] Failed to parse getPermissionsStatusJson', err);
        return { granted: false };
      }
    }

    // Legacy APK fallback when getPermissionsStatusJson is unavailable.
    try {
      const raw =
        typeof window.AndroidBridge?.getAppIntelligenceJsonNoIcons === 'function'
          ? window.AndroidBridge.getAppIntelligenceJsonNoIcons('today', 0, 0)
          : window.AndroidBridge?.getAppIntelligenceJson?.('today', 0, 0);
      if (!raw) return { granted: false };
      const parsed = JSON.parse(raw) as { permissionGranted?: boolean };
      return { granted: Boolean(parsed.permissionGranted) };
    } catch (err) {
      console.warn('[WifiUsage] Legacy checkPermission bridge failed', err);
      return { granted: false };
    }
  },
  async requestPermission(): Promise<WifiUsageRequestPermissionResult> {
    if (typeof window === 'undefined' || !window.AndroidBridge?.openUsageAccessSettings) {
      return { opened: false };
    }
    window.AndroidBridge.openUsageAccessSettings();
    return { opened: true };
  },
  async getWifiUsageStats(
    options: WifiUsageStatsRequest
  ): Promise<WifiUsagePluginResponse> {
    if (!hasNativeWebViewWifiBridge()) {
      return { granted: false, apps: [] };
    }
    const skipIcons = options.includeIcons === false;
    const raw =
      skipIcons && typeof window.AndroidBridge?.getAppIntelligenceJsonNoIcons === 'function'
        ? window.AndroidBridge.getAppIntelligenceJsonNoIcons(
            'custom',
            options.startTime,
            options.endTime
          )
        : window.AndroidBridge?.getAppIntelligenceJson?.(
            'custom',
            options.startTime,
            options.endTime
          );
    if (!raw) {
      return { granted: false, apps: [] };
    }
    const parsed = JSON.parse(raw) as {
      permissionGranted?: boolean;
      lastUpdatedMillis?: number;
      errorMessage?: string | null;
      apps?: Array<{
        uid?: number;
        appName?: string;
        packageName?: string;
        wifiRxBytes?: number;
        wifiTxBytes?: number;
        rxBytes?: number;
        txBytes?: number;
        iconBase64?: string | null;
      }>;
    };
    const mappedApps: RawWifiAppUsageEntry[] = Array.isArray(parsed.apps)
      ? parsed.apps.map((item) => ({
          uid: Number(item.uid) || 0,
          appName: String(item.appName || item.packageName || ''),
          packageName: String(item.packageName || ''),
          rxBytes:
            typeof item.wifiRxBytes === 'number'
              ? item.wifiRxBytes
              : Number(item.rxBytes) || 0,
          txBytes:
            typeof item.wifiTxBytes === 'number'
              ? item.wifiTxBytes
              : Number(item.txBytes) || 0,
          iconBase64: skipIcons ? null : (item.iconBase64 ?? null),
        }))
      : [];
    return {
      granted: Boolean(parsed.permissionGranted),
      startTime: options.startTime,
      endTime: options.endTime,
      fetchedAtMillis: parsed.lastUpdatedMillis ?? Date.now(),
      apps: mappedApps,
      errorMessage: parsed.errorMessage ?? undefined,
    };
  },
};

const DEFAULT_ADAPTER: WifiUsageRuntimeAdapter = {
  isNativePlatform: () => {
    try {
      if (hasNativeWebViewWifiBridge()) return true;
      return Capacitor.isNativePlatform();
    } catch {
      return hasNativeWebViewWifiBridge();
    }
  },
  plugin: {
    checkPermission: () =>
      hasNativeWebViewWifiBridge()
        ? nativeWebViewWifiPlugin.checkPermission()
        : WifiUsage.checkPermission(),
    requestPermission: () =>
      hasNativeWebViewWifiBridge()
        ? nativeWebViewWifiPlugin.requestPermission()
        : WifiUsage.requestPermission(),
    getWifiUsageStats: (options) =>
      hasNativeWebViewWifiBridge()
        ? nativeWebViewWifiPlugin.getWifiUsageStats(options)
        : WifiUsage.getWifiUsageStats(options),
  },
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
  } catch (err) {
    console.warn('[WifiUsage] checkWifiUsagePermission failed', err);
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
 * via the native bridge / `WifiUsage` Capacitor plugin.
 *
 * Includes per-window in-flight promise deduplication and a short 12-second TTL cache
 * so simultaneous UI widgets and background inbox sync never scan `NetworkStatsManager`
 * repeatedly back-to-back.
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
    includeIcons?: boolean;
    forceRefresh?: boolean;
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

  const includeIcons = params.includeIcons !== false;
  const cacheState = getAdapterCacheState(adapter);
  const exactKey = buildWifiUsageCacheKey(
    range.filter,
    params.sessionStartMillis,
    includeIcons
  );
  const withIconsKey = buildWifiUsageCacheKey(
    range.filter,
    params.sessionStartMillis,
    true
  );

  if (!params.forceRefresh) {
    // 1. Fresh TTL cache hit (a cached icons-enabled snapshot also satisfies no-icons callers)
    const exactCached = cacheState.cache.get(exactKey);
    if (exactCached && nowMillis < exactCached.expiresAtMillis) {
      return exactCached.result;
    }
    if (!includeIcons) {
      const iconsCached = cacheState.cache.get(withIconsKey);
      if (iconsCached && nowMillis < iconsCached.expiresAtMillis) {
        return iconsCached.result;
      }
    }

    // 2. In-flight deduplication (avoid 4 concurrent NetworkStatsManager scans)
    const exactInFlight = cacheState.inFlight.get(exactKey);
    if (exactInFlight) {
      return exactInFlight;
    }
    if (!includeIcons) {
      const iconsInFlight = cacheState.inFlight.get(withIconsKey);
      if (iconsInFlight) {
        return iconsInFlight;
      }
    }
  }

  const requestPromise = (async (): Promise<WifiUsageServiceResult> => {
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
        includeIcons,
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

      const resolvedResult: WifiUsageServiceResult = {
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

      if (!resolvedResult.errorMessage) {
        const completedAtMillis = adapter.now ? adapter.now() : Date.now();
        cacheState.cache.set(exactKey, {
          expiresAtMillis: completedAtMillis + WIFI_USAGE_CACHE_TTL_MS,
          result: resolvedResult,
        });
      }

      return resolvedResult;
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
  })();

  cacheState.inFlight.set(exactKey, requestPromise);
  void requestPromise.finally(() => {
    if (cacheState.inFlight.get(exactKey) === requestPromise) {
      cacheState.inFlight.delete(exactKey);
    }
  });
  return requestPromise;
}
