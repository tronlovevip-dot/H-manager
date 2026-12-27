import type { SavedCard } from '../types/hotspot';
import type {
  AppIntelligenceSnapshot,
  AppUsagePeriod,
  CustomDateRange,
  FirewallStateSnapshot,
  NativeWifiConnectionSnapshot,
  SmartAlertEvent,
  SmartAlertSettings,
  UsageSessionRecord,
} from '../types/nitroFeatures';
import { APP_STATS_ESTIMATE_NOTICE_AR } from './appIntelligenceLogic';
import {
  sanitizeCapturedAtUtc,
  sanitizeGeoAccuracy,
  sanitizeGeoCoordinatePair,
} from './customerWifiDevicesLogic';
import { DEFAULT_SMART_ALERT_SETTINGS } from './smartAlertsEngine';
import { normalizeCardInput, validateCardCode } from './hotspotLogic';
import type { HudToastItem } from './hudThemeLogic';
import { HudAudio } from './hudAudioEngine';
import {
  buildSessionSystemNotificationPayload,
  resolveNotificationChannelDiagnostics,
  type NotificationChannelDiagnostics,
} from './sessionAlertsLogic';
import {
  clearWebNotificationSnooze,
  computeNotificationSnoozeUntil,
  isNotificationsSnoozed,
  NITRO_NOTIFICATION_BRAND_TITLE_AR,
  NOTIFICATION_SNOOZE_EVENT_NAME,
  NOTIFICATION_SNOOZE_HOURS,
  normalizeSnoozeUntilMillis,
  readWebNotificationSnoozeUntil,
  writeWebNotificationSnoozeUntil,
} from './notificationSnoozeLogic';
import {
  DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS,
  LIVE_NOTIFICATION_SETTINGS_STORAGE_KEY,
  LIVE_NOTIFICATION_STATE_EVENT_NAME,
  normalizeSmartLiveNotificationSettings,
  resolveLiveMonitorRuntimeState,
  type LiveConnectionHealth,
  type LiveMonitorRuntimeState,
  type LiveNotificationRuntimeSnapshot,
  type SmartLiveNotificationSettings,
} from './liveNotificationLogic';
import {
  evaluateNetworkGuardSnapshot,
  type NetworkGuardMatchedKeyword,
  type NetworkGuardSnapshot,
  type NetworkGuardStatus,
} from './networkGuardLogic';

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'success' | 'error';

export interface NativeAndroidBridge {
  vibrate?: (durationMs: number) => void;
  hapticFeedback?: (style: HapticStyle) => void;
  setDataSaverEnabled?: (enabled: boolean) => void;
  setLocalVpnDataSaver?: (enabled: boolean) => void;
  isDataSaverVpnEnforced?: () => boolean;
  onLoginSuccess?: (username: string, speedValue: string) => void;
  onLogout?: () => void;
  hotspotHttpGet?: (url: string, callbackId: string) => void;
  triggerHybridSync?: () => boolean;
  getNetworkStatusJson?: () => string;
  getNativeAppInfoJson?: () => string;
  getOtaVersion?: () => string;
  getOtaProgressJson?: () => string;
  triggerOtaCheckNow?: () => boolean;
  applyReadyOtaUpdateNow?: () => boolean;
  getConnectedWifiInfoJson?: () => string;
  requestWifiLocationPermission?: () => boolean;
  getNetworkGuardStateJson?: () => string;
  recheckNetworkGuard?: () => string;
  isNetworkGuardAuthorized?: () => boolean;
  setAdminNetworkBypass?: (enabled: boolean) => boolean;
  openWifiSettings?: () => boolean;
  openLocationSettings?: () => boolean;
  closeCaptivePortal?: () => void;
  getCaptivePortalStateJson?: () => string;
  recheckCaptivePortal?: () => boolean;
  cancelCaptivePortalSession?: (ignoreNetwork: boolean) => boolean;
  readClipboardText?: () => string;
  openExternalUrl?: (url: string) => void;
  saveAndShareTextFile?: (
    fileName: string,
    content: string,
    mimeType: string
  ) => boolean;
  getAppIntelligenceJson?: (
    period: string,
    customStartMillis: number,
    customEndMillis: number
  ) => string;
  getAppIntelligenceJsonNoIcons?: (
    period: string,
    customStartMillis: number,
    customEndMillis: number
  ) => string;
  getUsageSessionsJson?: () => string;
  getSmartAlertSettingsJson?: () => string;
  saveSmartAlertSettingsJson?: (json: string) => boolean;
  getSmartAlertHistoryJson?: () => string;
  getFirewallStateJson?: () => string;
  setPackageInternetBlocked?: (packageName: string, blocked: boolean) => boolean;
  requestFirewallVpnPermission?: () => void;
  stopFirewallVpnService?: () => boolean;
  openAppBackgroundDataSettings?: (packageName: string) => void;
  openUsageAccessSettings?: () => void;
  requestNotificationsPermission?: () => void;
  openAppNotificationSettings?: () => void;
  getPermissionsStatusJson?: () => string;
  requestBatteryOptimizationExemption?: () => boolean;
  requestCameraPermission?: () => boolean;
  openAppSystemSettings?: () => boolean;
  getFcmToken?: () => string;
  requestFcmTokenRefresh?: () => boolean;
  setPushDeviceRole?: (role: 'admin' | 'client') => boolean;
  getNotificationSnoozeUntilMillis?: () => number;
  snoozeNotificationsForHours?: (hours: number) => number;
  clearNotificationSnooze?: () => boolean;
  showBroadcastNotification?: (
    broadcastId: string,
    title: string,
    body: string,
    targetRoute: string
  ) => boolean;
  showSupportMessageNotification?: (
    messageId: string,
    title: string,
    body: string,
    actorName: string
  ) => boolean;
  clearSupportNotifications?: () => boolean;
  showSessionAlertNotification?: (
    alertType: string,
    title: string,
    message: string,
    severity: string,
    soundEnabled: boolean
  ) => boolean;
  syncLiveHotspotTelemetryJson?: (json: string) => boolean;
  getLiveNotificationSettingsJson?: () => string;
  saveLiveNotificationSettingsJson?: (json: string) => boolean;
  getLiveNotificationStateJson?: () => string;
  refreshLiveNotificationNow?: () => boolean;
  getApiBaseUrl?: () => string;
  setSystemBarTheme?: (themeMode: 'light' | 'dark') => void;
  startGoogleSignIn?: (state: string, authBaseUrl: string) => boolean;
  syncGoogleCredential?: (idToken: string, accessToken: string) => void;
  signOutNativeAccount?: () => void;
  getLocalVoucherBlocksJson?: () => string;
  clearExpiredLocalVoucherBlocks?: () => number;
}

export interface NativeLocalVoucherBlock {
  voucherHash: string;
  blockedByName: string;
  blockedUid: string;
  blockedDeviceHash: string;
  blockedAtMillis: number;
}

export interface NativePermissionsStatus {
  supported: boolean;
  sdkInt: number;
  notificationsGranted: boolean;
  batteryOptimizationDisabled: boolean;
  usageAccessGranted: boolean;
  cameraGranted: boolean;
  allCriticalGranted: boolean;
  allGranted: boolean;
}

export interface CaptivePortalStateSnapshot {
  supported: boolean;
  wifiConnected: boolean;
  captivePortalActive: boolean;
  launchedFromSystemPortal: boolean;
  hasSystemToken: boolean;
  validatedByOs: boolean;
  gatewayIp: string | null;
  ssid: string | null;
  lastValidationFailedReason: string | null;
  timestampMillis: number;
}

export interface NativeMikrotikResponse {
  ok: boolean;
  wifiConnected: boolean;
  statusCode: number;
  body: string;
  finalUrl?: string;
  redirectedExternal?: boolean;
  errorCode?: string;
  errorMessage?: string;
  requestId?: string;
  loggedIn?: boolean;
  rejectedByRouter?: boolean;
  routerError?: string;
  statusBody?: string;
  loginStatusCode?: number;
  authMode?: 'CHAP' | 'PAP' | 'ALREADY_LOGGED_IN' | string;
  gatewayIp?: string;
}

export interface NativeMikrotikBridge {
  isWifiConnected?: () => boolean;
  getWifiGatewayIp?: () => string;
  login?: (
    loginUrl: string,
    username: string,
    password: string,
    domain: string,
    timeoutMs: number
  ) => string;
  status?: (statusUrl: string, timeoutMs: number) => string;
  logout?: (logoutUrl: string, timeoutMs: number) => string;
  executeAsync?: (requestId: string, action: string, payloadJson: string) => void;
}

declare global {
  interface Window {
    AndroidBridge?: NativeAndroidBridge;
    MikrotikBridge?: NativeMikrotikBridge;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        Haptics?: {
          impact?: (opts: { style: string }) => void;
        };
        MikrotikBridge?: NativeMikrotikBridge;
      };
    };
  }
}

export const RECENT_VOUCHERS_STORAGE_KEY = 'nitro_hotspot_recent_vouchers_v1';
export const DATA_SAVER_STORAGE_KEY = 'nitro_hotspot_data_saver_v1';
export const SMART_ALERT_SETTINGS_KEY = 'nitro_hotspot_smart_alert_settings_v1';

const DEFAULT_RECENT_VOUCHERS: SavedCard[] = [];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MAX_RECENT_VOUCHERS = 10;

export function loadRecentVouchers(storage?: StorageLike | null): SavedCard[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return DEFAULT_RECENT_VOUCHERS;

  try {
    const raw = target.getItem(RECENT_VOUCHERS_STORAGE_KEY);
    if (!raw) return DEFAULT_RECENT_VOUCHERS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_RECENT_VOUCHERS;

    const validItems = parsed.filter(
      (item): item is SavedCard =>
        Boolean(item) &&
        typeof (item as SavedCard).username === 'string' &&
        (item as SavedCard).username.trim().length > 0
    );
    return validItems.length > 0
      ? validItems.slice(0, MAX_RECENT_VOUCHERS)
      : DEFAULT_RECENT_VOUCHERS;
  } catch {
    return DEFAULT_RECENT_VOUCHERS;
  }
}

export function saveRecentVoucher(
  code: string,
  storage?: StorageLike | null,
  meta?: {
    savedAtMillis?: number;
    status?: SavedCard['status'];
  }
): SavedCard[] {
  const clean = normalizeCardInput(code, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  });
  const current = loadRecentVouchers(storage);
  if (!validateCardCode(clean).valid) return current;

  const existing = current.find((item) => item.username === clean);
  const resolvedSavedAt =
    typeof meta?.savedAtMillis === 'number' && Number.isFinite(meta.savedAtMillis)
      ? meta.savedAtMillis
      : Date.now();
  const resolvedStatus = meta?.status ?? existing?.status;

  const entry: SavedCard = {
    username: clean,
    password: clean,
    savedAtMillis: resolvedSavedAt,
    ...(resolvedStatus ? { status: resolvedStatus } : {}),
  };

  const next: SavedCard[] = [
    entry,
    ...current.filter((item) => item.username !== clean),
  ].slice(0, MAX_RECENT_VOUCHERS);

  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (target) {
    try {
      target.setItem(RECENT_VOUCHERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      return next;
    }
  }
  return next;
}

export function removeRecentVoucher(
  code: string,
  storage?: StorageLike | null
): SavedCard[] {
  const current = loadRecentVouchers(storage);
  const next = current.filter((item) => item.username !== code);
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (target) {
    try {
      target.setItem(RECENT_VOUCHERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      return next;
    }
  }
  return next;
}

export function loadDataSaverState(storage?: StorageLike | null): boolean {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return false;
  try {
    return target.getItem(DATA_SAVER_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistDataSaverState(
  enabled: boolean,
  storage?: StorageLike | null
): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(DATA_SAVER_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    return;
  }
}

export function loadSmartAlertSettings(
  storage?: StorageLike | null
): SmartAlertSettings {
  if (typeof window !== 'undefined' && window.AndroidBridge?.getSmartAlertSettingsJson) {
    try {
      const raw = window.AndroidBridge.getSmartAlertSettingsJson();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SmartAlertSettings>;
        return { ...DEFAULT_SMART_ALERT_SETTINGS, ...parsed };
      }
    } catch {
      // Fallback to storage
    }
  }
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return DEFAULT_SMART_ALERT_SETTINGS;
  try {
    const raw = target.getItem(SMART_ALERT_SETTINGS_KEY);
    if (!raw) return DEFAULT_SMART_ALERT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SmartAlertSettings>;
    return { ...DEFAULT_SMART_ALERT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SMART_ALERT_SETTINGS;
  }
}

export function saveSmartAlertSettings(
  settings: SmartAlertSettings,
  storage?: StorageLike | null
): void {
  if (typeof window !== 'undefined' && window.AndroidBridge?.saveSmartAlertSettingsJson) {
    try {
      window.AndroidBridge.saveSmartAlertSettingsJson(JSON.stringify(settings));
    } catch {
      // Ignore native write error
    }
  }
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(SMART_ALERT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
}

export function loadSmartLiveNotificationSettings(
  storage?: StorageLike | null
): SmartLiveNotificationSettings {
  if (
    typeof window !== 'undefined' &&
    window.AndroidBridge?.getLiveNotificationSettingsJson
  ) {
    try {
      const raw = window.AndroidBridge.getLiveNotificationSettingsJson();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SmartLiveNotificationSettings>;
        return normalizeSmartLiveNotificationSettings(parsed);
      }
    } catch {
      // Fallback to localStorage
    }
  }
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return { ...DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS };
  try {
    const raw = target.getItem(LIVE_NOTIFICATION_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SmartLiveNotificationSettings>;
    return normalizeSmartLiveNotificationSettings(parsed);
  } catch {
    return { ...DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS };
  }
}

export function saveSmartLiveNotificationSettings(
  settings: SmartLiveNotificationSettings,
  storage?: StorageLike | null
): SmartLiveNotificationSettings {
  const normalized = normalizeSmartLiveNotificationSettings(settings);
  if (
    typeof window !== 'undefined' &&
    window.AndroidBridge?.saveLiveNotificationSettingsJson
  ) {
    try {
      window.AndroidBridge.saveLiveNotificationSettingsJson(
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore native write error
    }
  }
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (target) {
    try {
      target.setItem(
        LIVE_NOTIFICATION_SETTINGS_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore storage quota error
    }
  }
  if (typeof window !== 'undefined' && !window.AndroidBridge?.getLiveNotificationStateJson) {
    window.dispatchEvent(
      new CustomEvent(LIVE_NOTIFICATION_STATE_EVENT_NAME, {
        detail: null,
      })
    );
  }
  return normalized;
}

export const AndroidBridge = {
  isNativeAndroid(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.AndroidBridge ||
        window.Capacitor?.isNativePlatform?.() ||
        /wv|Android/i.test(navigator.userAgent || '')
    );
  },

  hasNativeInterface(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AndroidBridge || window.Capacitor?.isNativePlatform?.());
  },

  hasAppIntelligenceSupport(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AndroidBridge?.getAppIntelligenceJson);
  },

  hasWifiConnectionInfoSupport(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AndroidBridge?.getConnectedWifiInfoJson);
  },

  getConnectedWifiInfo(): NativeWifiConnectionSnapshot {
    const now = Date.now();
    const fallback: NativeWifiConnectionSnapshot = {
      supported: false,
      wifiConnected: false,
      ssid: null,
      bssid: null,
      permissionGranted: false,
      timestampMillis: now,
      lat: null,
      lng: null,
      accuracy: null,
      capturedAt: new Date(now).toISOString(),
    };
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.getConnectedWifiInfoJson
    ) {
      return fallback;
    }
    try {
      const raw = window.AndroidBridge.getConnectedWifiInfoJson();
      if (!raw) return { ...fallback, supported: true };
      const parsed = JSON.parse(raw) as Partial<NativeWifiConnectionSnapshot>;
      const timestampMillis =
        typeof parsed.timestampMillis === 'number' &&
        Number.isFinite(parsed.timestampMillis)
          ? parsed.timestampMillis
          : Date.now();
      const coords = sanitizeGeoCoordinatePair(parsed.lat, parsed.lng);
      const accuracy = coords ? sanitizeGeoAccuracy(parsed.accuracy) : null;
      const capturedAt = sanitizeCapturedAtUtc(
        parsed.capturedAt,
        timestampMillis
      );
      return {
        supported: Boolean(parsed.supported ?? true),
        wifiConnected: Boolean(parsed.wifiConnected),
        ssid: typeof parsed.ssid === 'string' && parsed.ssid.trim() ? parsed.ssid : null,
        bssid:
          typeof parsed.bssid === 'string' && parsed.bssid.trim()
            ? parsed.bssid
            : null,
        permissionGranted: Boolean(parsed.permissionGranted),
        timestampMillis,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        accuracy,
        capturedAt,
      };
    } catch {
      return { ...fallback, supported: true };
    }
  },

  requestWifiLocationPermission(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.requestWifiLocationPermission
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.requestWifiLocationPermission());
    } catch {
      return false;
    }
  },

  parseNetworkGuardSnapshotJson(
    rawJson: string | null | undefined
  ): NetworkGuardSnapshot {
    const validStatuses = new Set<NetworkGuardStatus>([
      'VERIFYING',
      'AUTHORIZED',
      'UNAUTHORIZED_NETWORK',
      'WIFI_DISCONNECTED',
      'LOCATION_PERMISSION_REQUIRED',
      'LOCATION_SERVICES_DISABLED',
      'SSID_HIDDEN_OR_UNAVAILABLE',
      'UNSUPPORTED_BROWSER',
    ]);

    const fallbackBrowser = evaluateNetworkGuardSnapshot({
      supported: false,
      wifiConnected: false,
      locationPermissionGranted: false,
      locationServicesEnabled: false,
    });

    if (!rawJson || !rawJson.trim()) {
      return typeof window !== 'undefined' &&
        window.AndroidBridge?.getNetworkGuardStateJson
        ? evaluateNetworkGuardSnapshot({
            supported: true,
            wifiConnected: false,
            locationPermissionGranted: false,
            locationServicesEnabled: false,
          })
        : fallbackBrowser;
    }

    try {
      const parsed = JSON.parse(rawJson) as Partial<NetworkGuardSnapshot>;
      const supported = Boolean(parsed.supported ?? true);
      if (!supported) {
        return {
          ...fallbackBrowser,
          checkedAtMillis:
            typeof parsed.checkedAtMillis === 'number' &&
            Number.isFinite(parsed.checkedAtMillis)
              ? parsed.checkedAtMillis
              : Date.now(),
        };
      }

      const rawStatus = parsed.status;
      const status: NetworkGuardStatus =
        typeof rawStatus === 'string' &&
        validStatuses.has(rawStatus as NetworkGuardStatus)
          ? (rawStatus as NetworkGuardStatus)
          : 'WIFI_DISCONNECTED';

      const matchedKeyword: NetworkGuardMatchedKeyword =
        parsed.matchedKeyword === 'nitro' || parsed.matchedKeyword === 'نيترو'
          ? parsed.matchedKeyword
          : null;

      return {
        supported: true,
        status,
        authorized: status === 'AUTHORIZED' && Boolean(parsed.authorized),
        wifiConnected: Boolean(parsed.wifiConnected),
        wifiEnabled: Boolean(parsed.wifiEnabled ?? parsed.wifiConnected),
        ssid:
          typeof parsed.ssid === 'string' && parsed.ssid.trim()
            ? parsed.ssid
            : null,
        normalizedSsid:
          typeof parsed.normalizedSsid === 'string' ? parsed.normalizedSsid : '',
        matchedKeyword,
        hiddenSsid: Boolean(parsed.hiddenSsid),
        locationPermissionGranted: Boolean(parsed.locationPermissionGranted),
        approximateLocationOnly: Boolean(parsed.approximateLocationOnly),
        locationServicesEnabled: Boolean(parsed.locationServicesEnabled),
        gatewayIp:
          typeof parsed.gatewayIp === 'string' && parsed.gatewayIp.trim()
            ? parsed.gatewayIp.trim()
            : null,
        gatewayIsNitroSubnet: Boolean(parsed.gatewayIsNitroSubnet),
        mikrotikGatewayConfirmed: Boolean(parsed.mikrotikGatewayConfirmed),
        sdkInt:
          typeof parsed.sdkInt === 'number' && Number.isFinite(parsed.sdkInt)
            ? parsed.sdkInt
            : 0,
        checkedAtMillis:
          typeof parsed.checkedAtMillis === 'number' &&
          Number.isFinite(parsed.checkedAtMillis)
            ? parsed.checkedAtMillis
            : Date.now(),
      };
    } catch {
      return evaluateNetworkGuardSnapshot({
        supported: true,
        wifiConnected: false,
        locationPermissionGranted: false,
        locationServicesEnabled: false,
      });
    }
  },

  getNetworkGuardState(): NetworkGuardSnapshot {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.getNetworkGuardStateJson
    ) {
      return evaluateNetworkGuardSnapshot({
        supported: false,
        wifiConnected: false,
        locationPermissionGranted: false,
        locationServicesEnabled: false,
      });
    }
    try {
      const raw = window.AndroidBridge.getNetworkGuardStateJson();
      return this.parseNetworkGuardSnapshotJson(raw);
    } catch {
      return evaluateNetworkGuardSnapshot({
        supported: true,
        wifiConnected: false,
        locationPermissionGranted: true,
        locationServicesEnabled: true,
      });
    }
  },

  recheckNetworkGuard(): NetworkGuardSnapshot {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.recheckNetworkGuard
    ) {
      return this.getNetworkGuardState();
    }
    try {
      const raw = window.AndroidBridge.recheckNetworkGuard();
      return this.parseNetworkGuardSnapshotJson(raw);
    } catch {
      return this.getNetworkGuardState();
    }
  },

  setAdminNetworkBypass(enabled: boolean): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.setAdminNetworkBypass
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.setAdminNetworkBypass(Boolean(enabled)));
    } catch {
      return false;
    }
  },

  openWifiSettings(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.openWifiSettings
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.openWifiSettings());
    } catch {
      return false;
    }
  },

  openLocationSettings(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.openLocationSettings
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.openLocationSettings());
    } catch {
      return false;
    }
  },

  getAppIntelligenceSnapshot(
    period: AppUsagePeriod,
    customRange?: CustomDateRange | null
  ): AppIntelligenceSnapshot {
    const fallback: AppIntelligenceSnapshot = {
      supported: false,
      permissionGranted: false,
      period,
      periodStartMillis: 0,
      periodEndMillis: 0,
      lastUpdatedMillis: Date.now(),
      isSystemEstimate: true,
      estimateNoticeAr: APP_STATS_ESTIMATE_NOTICE_AR,
      totalWifiBytes: 0,
      totalMobileBytes: 0,
      totalBytes: 0,
      apps: [],
      errorMessage: null,
    };

    if (typeof window === 'undefined' || !window.AndroidBridge?.getAppIntelligenceJson) {
      return fallback;
    }

    try {
      const raw = window.AndroidBridge.getAppIntelligenceJson(
        period,
        customRange?.startMillis ?? 0,
        customRange?.endMillis ?? 0
      );
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<AppIntelligenceSnapshot>;
      return {
        ...fallback,
        ...parsed,
        supported: Boolean(parsed.supported ?? true),
        apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      };
    } catch {
      return {
        ...fallback,
        supported: true,
        errorMessage: 'تعذر قراءة إحصائيات التطبيقات من نظام أندرويد حالياً.',
      };
    }
  },

  getUsageSessions(): UsageSessionRecord[] {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getUsageSessionsJson) {
      return [];
    }
    try {
      const raw = window.AndroidBridge.getUsageSessionsJson();
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as UsageSessionRecord[]) : [];
    } catch {
      return [];
    }
  },

  getSmartAlertHistory(): SmartAlertEvent[] {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getSmartAlertHistoryJson) {
      return [];
    }
    try {
      const raw = window.AndroidBridge.getSmartAlertHistoryJson();
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as SmartAlertEvent[]) : [];
    } catch {
      return [];
    }
  },

  getFirewallState(): FirewallStateSnapshot {
    const fallback: FirewallStateSnapshot = {
      supported: false,
      vpnPermissionGranted: false,
      vpnActive: false,
      anotherVpnActive: false,
      blockedPackages: [],
      blockedCount: 0,
      lastUpdatedMillis: Date.now(),
      osBackgroundRestrictionSupported: false,
      consentCancelled: false,
    };
    if (typeof window === 'undefined' || !window.AndroidBridge?.getFirewallStateJson) {
      return fallback;
    }
    try {
      const raw = window.AndroidBridge.getFirewallStateJson();
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<FirewallStateSnapshot>;
      const blocked = Array.isArray(parsed.blockedPackages)
        ? parsed.blockedPackages.filter((pkg): pkg is string => typeof pkg === 'string' && pkg.trim().length > 0)
        : [];
      return {
        ...fallback,
        ...parsed,
        supported: Boolean(parsed.supported ?? false),
        vpnPermissionGranted: Boolean(parsed.vpnPermissionGranted),
        vpnActive: Boolean(parsed.vpnActive),
        anotherVpnActive: Boolean(parsed.anotherVpnActive),
        blockedPackages: blocked,
        blockedCount: typeof parsed.blockedCount === 'number' ? parsed.blockedCount : blocked.length,
        consentCancelled: Boolean(parsed.consentCancelled),
      };
    } catch {
      return fallback;
    }
  },

  setPackageInternetBlocked(packageName: string, blocked: boolean): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.setPackageInternetBlocked) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.setPackageInternetBlocked(packageName, blocked));
    } catch {
      return false;
    }
  },

  requestFirewallVpnPermission(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.requestFirewallVpnPermission) {
      return false;
    }
    try {
      window.AndroidBridge.requestFirewallVpnPermission();
      return true;
    } catch {
      return false;
    }
  },

  stopFirewallVpnService(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.stopFirewallVpnService) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.stopFirewallVpnService());
    } catch {
      return false;
    }
  },

  openAppBackgroundDataSettings(packageName: string): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.openAppBackgroundDataSettings) {
      return false;
    }
    try {
      window.AndroidBridge.openAppBackgroundDataSettings(packageName);
      return true;
    } catch {
      return false;
    }
  },

  openUsageAccessSettings(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.openUsageAccessSettings) {
      return false;
    }
    try {
      window.AndroidBridge.openUsageAccessSettings();
      return true;
    } catch {
      return false;
    }
  },

  requestNotificationsPermission(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.requestNotificationsPermission) {
      return false;
    }
    try {
      window.AndroidBridge.requestNotificationsPermission();
      return true;
    } catch {
      return false;
    }
  },

  openAppNotificationSettings(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.openAppNotificationSettings) {
      return false;
    }
    try {
      window.AndroidBridge.openAppNotificationSettings();
      return true;
    } catch {
      return false;
    }
  },

  getPermissionsStatus(): NativePermissionsStatus {
    const fallback: NativePermissionsStatus = {
      supported: false,
      sdkInt: 0,
      notificationsGranted: false,
      batteryOptimizationDisabled: false,
      usageAccessGranted: false,
      cameraGranted: false,
      allCriticalGranted: false,
      allGranted: false,
    };
    if (typeof window === 'undefined' || !window.AndroidBridge?.getPermissionsStatusJson) {
      return fallback;
    }
    try {
      const raw = window.AndroidBridge.getPermissionsStatusJson();
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<NativePermissionsStatus>;
      const notificationsGranted = Boolean(parsed.notificationsGranted);
      const batteryOptimizationDisabled = Boolean(parsed.batteryOptimizationDisabled);
      const usageAccessGranted = Boolean(parsed.usageAccessGranted);
      const cameraGranted = Boolean(parsed.cameraGranted);
      return {
        supported: Boolean(parsed.supported ?? true),
        sdkInt: typeof parsed.sdkInt === 'number' ? parsed.sdkInt : 0,
        notificationsGranted,
        batteryOptimizationDisabled,
        usageAccessGranted,
        cameraGranted,
        allCriticalGranted:
          notificationsGranted && batteryOptimizationDisabled && usageAccessGranted,
        allGranted:
          notificationsGranted &&
          batteryOptimizationDisabled &&
          usageAccessGranted &&
          cameraGranted,
      };
    } catch {
      return fallback;
    }
  },

  requestBatteryOptimizationExemption(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.requestBatteryOptimizationExemption
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.requestBatteryOptimizationExemption());
    } catch {
      return false;
    }
  },

  requestCameraPermission(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.requestCameraPermission) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.requestCameraPermission());
    } catch {
      return false;
    }
  },

  openAppSystemSettings(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.openAppSystemSettings) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.openAppSystemSettings());
    } catch {
      return false;
    }
  },

  getFcmToken(): string {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getFcmToken) {
      return '';
    }
    try {
      return String(window.AndroidBridge.getFcmToken() || '').trim();
    } catch {
      return '';
    }
  },

  requestFcmTokenRefresh(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.requestFcmTokenRefresh) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.requestFcmTokenRefresh());
    } catch {
      return false;
    }
  },

  getNotificationSnoozeUntilMillis(): number {
    if (typeof window === 'undefined') return 0;
    const now = Date.now();
    let nativeUntil = 0;
    if (typeof window.AndroidBridge?.getNotificationSnoozeUntilMillis === 'function') {
      try {
        nativeUntil = normalizeSnoozeUntilMillis(
          window.AndroidBridge.getNotificationSnoozeUntilMillis()
        );
      } catch {
        nativeUntil = 0;
      }
    }
    const webUntil = readWebNotificationSnoozeUntil();
    const resolved = Math.max(nativeUntil, webUntil);
    if (resolved <= now) {
      if (webUntil > 0) clearWebNotificationSnooze();
      return 0;
    }
    if (nativeUntil > webUntil) {
      writeWebNotificationSnoozeUntil(nativeUntil);
    }
    return resolved;
  },

  isNotificationsSnoozed(): boolean {
    return isNotificationsSnoozed(this.getNotificationSnoozeUntilMillis());
  },

  snoozeNotificationsForHours(hours: number = NOTIFICATION_SNOOZE_HOURS): number {
    const safeHours = Number.isFinite(hours) && hours > 0 ? Math.round(hours) : NOTIFICATION_SNOOZE_HOURS;
    let untilMillis = computeNotificationSnoozeUntil(Date.now(), safeHours);
    if (
      typeof window !== 'undefined' &&
      typeof window.AndroidBridge?.snoozeNotificationsForHours === 'function'
    ) {
      try {
        const nativeUntil = normalizeSnoozeUntilMillis(
          window.AndroidBridge.snoozeNotificationsForHours(safeHours)
        );
        if (nativeUntil > Date.now()) {
          untilMillis = nativeUntil;
        }
      } catch {
        // Fallback to web persistence
      }
    }
    writeWebNotificationSnoozeUntil(untilMillis);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(NOTIFICATION_SNOOZE_EVENT_NAME, {
          detail: { snoozeUntilMillis: untilMillis },
        })
      );
    }
    return untilMillis;
  },

  clearNotificationSnooze(): boolean {
    if (
      typeof window !== 'undefined' &&
      typeof window.AndroidBridge?.clearNotificationSnooze === 'function'
    ) {
      try {
        window.AndroidBridge.clearNotificationSnooze();
      } catch {
        // Ignore native clear error
      }
    }
    clearWebNotificationSnooze();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(NOTIFICATION_SNOOZE_EVENT_NAME, {
          detail: { snoozeUntilMillis: 0 },
        })
      );
    }
    return true;
  },

  showBroadcastNotification(
    broadcastId: string,
    title: string,
    body: string,
    targetRoute: string = 'home'
  ): boolean {
    if (this.isNotificationsSnoozed()) return false;
    if (typeof window === 'undefined' || !window.AndroidBridge?.showBroadcastNotification) {
      return false;
    }
    try {
      return Boolean(
        window.AndroidBridge.showBroadcastNotification(
          broadcastId,
          title,
          body,
          targetRoute
        )
      );
    } catch {
      return false;
    }
  },

  showSupportMessageNotification(
    messageId: string,
    title: string,
    body: string,
    actorName = ''
  ): boolean {
    if (typeof window === 'undefined') return false;
    if (this.isNotificationsSnoozed()) return false;
    const cleanId = (messageId || '').trim();
    const cleanBody = (body || '').trim();
    if (!cleanId || !cleanBody) return false;
    const cleanTitle = (title || 'رسالة جديدة من الدعم الفني').trim();
    const cleanActor = (actorName || '').trim();

    if (window.AndroidBridge?.showSupportMessageNotification) {
      try {
        return Boolean(
          window.AndroidBridge.showSupportMessageNotification(
            cleanId,
            cleanTitle,
            cleanBody,
            cleanActor
          )
        );
      } catch {
        return false;
      }
    }

    // Fallback to native Broadcast bridge on older APKs that don't expose showSupportMessageNotification yet
    if (window.AndroidBridge?.showBroadcastNotification) {
      try {
        return Boolean(
          window.AndroidBridge.showBroadcastNotification(
            `support_${cleanId}`,
            cleanTitle,
            cleanBody,
            'chat'
          )
        );
      } catch {
        return false;
      }
    }

    if (
      typeof window.Notification === 'function' &&
      window.Notification.permission === 'granted'
    ) {
      const formattedBody =
        cleanTitle && cleanTitle !== NITRO_NOTIFICATION_BRAND_TITLE_AR
          ? `${cleanTitle}\n${cleanBody}`
          : cleanBody;
      const options: NotificationOptions = {
        body: formattedBody,
        tag: `nitro_support_${cleanId}`,
        icon: './assets/aistudio/Picsart_26-12-21_09-25-05-899_e9e4125c.webp',
        data: {
          route: 'chat',
          type: 'support_message',
          messageId: cleanId,
        },
      };
      try {
        const notif = new window.Notification(
          NITRO_NOTIFICATION_BRAND_TITLE_AR,
          options
        );
        notif.onclick = () => {
          try {
            window.focus();
            window.dispatchEvent(
              new CustomEvent('nitro:deep-link', {
                detail: {
                  route: 'chat',
                  type: 'support_message',
                  messageId: cleanId,
                },
              })
            );
            notif.close();
          } catch {
            // Ignore notification click error
          }
        };
        return true;
      } catch {
        if (
          typeof navigator !== 'undefined' &&
          'serviceWorker' in navigator &&
          navigator.serviceWorker.controller
        ) {
          void navigator.serviceWorker.ready
            .then((reg) => {
              if (reg && typeof reg.showNotification === 'function') {
                return reg.showNotification(
                  NITRO_NOTIFICATION_BRAND_TITLE_AR,
                  options
                );
              }
              return undefined;
            })
            .catch(() => undefined);
          return true;
        }
        return false;
      }
    }

    return false;
  },

  clearSupportNotifications(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.clearSupportNotifications
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.clearSupportNotifications());
    } catch {
      return false;
    }
  },

  syncLiveHotspotTelemetry(telemetry: {
    loggedIn: boolean;
    username: string;
    bytesIn: number;
    bytesOut: number;
    remainBytes: number | null;
    uptime: string;
    timeLeft: string;
    validity?: string;
    hasDataQuota?: boolean;
    hasTimeLimit?: boolean;
    telemetryKnown?: boolean;
    expiresAtMillis?: number;
    speedProfile?: string;
  }): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.syncLiveHotspotTelemetryJson
    ) {
      return false;
    }
    try {
      return Boolean(
        window.AndroidBridge.syncLiveHotspotTelemetryJson(JSON.stringify(telemetry))
      );
    } catch {
      return false;
    }
  },

  getLiveNotificationState(
    fallbackSettings?: SmartLiveNotificationSettings
  ): LiveNotificationRuntimeSnapshot {
    const settings = fallbackSettings ?? loadSmartLiveNotificationSettings();
    const fallback: LiveNotificationRuntimeSnapshot = {
      supported: false,
      permissionGranted: false,
      serviceRunning: false,
      runtimeState: resolveLiveMonitorRuntimeState({
        supported: false,
        enabled: settings.enabled,
        permissionGranted: false,
        wifiConnected: false,
        hotspotLoggedIn: false,
      }),
      connectionHealth: 'DISCONNECTED',
      gatewayHost: settings.gatewayHost,
      pingMs: null,
      consecutivePingFailures: 0,
      wifiConnected: false,
      hotspotLoggedIn: false,
      voucherCode: '',
      remainBytes: null,
      usedBytes: null,
      consumedPercent: null,
      consumedPercentLabelAr: null,
      speedProfile: '',
      speedProfileLabelAr: null,
      hasDataQuota: false,
      timeLeftSeconds: null,
      hasTimeLimit: false,
      telemetryKnown: false,
      validityLabelAr: null,
      lastPingAtMillis: null,
      lastUpdatedAtMillis: Date.now(),
    };

    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.getLiveNotificationStateJson
    ) {
      return fallback;
    }

    try {
      const raw = window.AndroidBridge.getLiveNotificationStateJson();
      if (!raw) return { ...fallback, supported: true };
      const parsed = JSON.parse(raw) as Partial<LiveNotificationRuntimeSnapshot>;
      const permGranted = Boolean(parsed.permissionGranted);
      const wifiConnected = Boolean(parsed.wifiConnected);
      const hotspotLoggedIn = Boolean(parsed.hotspotLoggedIn);
      const supported = Boolean(parsed.supported ?? true);
      const validRuntimeStates: LiveMonitorRuntimeState[] = [
        'ACTIVE',
        'PAUSED_NO_WIFI',
        'WAITING_LOGIN',
        'PERMISSION_DENIED',
        'DISABLED',
        'UNSUPPORTED_WEB',
      ];
      const validHealthStates: LiveConnectionHealth[] = [
        'CONNECTED',
        'UNSTABLE',
        'GATEWAY_UNREACHABLE',
        'CHECKING',
        'DISCONNECTED',
      ];
      const resolvedRuntime: LiveMonitorRuntimeState =
        parsed.runtimeState && validRuntimeStates.includes(parsed.runtimeState)
          ? parsed.runtimeState
          : resolveLiveMonitorRuntimeState({
              supported,
              enabled: settings.enabled,
              permissionGranted: permGranted,
              wifiConnected,
              hotspotLoggedIn,
            });
      const resolvedHealth: LiveConnectionHealth =
        parsed.connectionHealth &&
        validHealthStates.includes(parsed.connectionHealth)
          ? parsed.connectionHealth
          : 'DISCONNECTED';

      const parsedRemainBytes =
        typeof parsed.remainBytes === 'number' &&
        Number.isFinite(parsed.remainBytes)
          ? Math.max(0, parsed.remainBytes)
          : null;
      const parsedUsedBytes =
        typeof parsed.usedBytes === 'number' && Number.isFinite(parsed.usedBytes)
          ? Math.max(0, parsed.usedBytes)
          : null;
      const parsedConsumedPercent =
        typeof parsed.consumedPercent === 'number' &&
        Number.isFinite(parsed.consumedPercent)
          ? Math.min(100, Math.max(0, Math.round(parsed.consumedPercent)))
          : null;
      const parsedHasDataQuota = Boolean(parsed.hasDataQuota);
      const parsedTimeLeftSec =
        typeof parsed.timeLeftSeconds === 'number' &&
        Number.isFinite(parsed.timeLeftSeconds)
          ? Math.max(0, parsed.timeLeftSeconds)
          : null;
      const parsedHasTimeLimit = Boolean(parsed.hasTimeLimit);
      const parsedTelemetryKnown =
        typeof parsed.telemetryKnown === 'boolean'
          ? parsed.telemetryKnown
          : parsedRemainBytes !== null ||
            parsedHasDataQuota ||
            parsedTimeLeftSec !== null ||
            parsedHasTimeLimit;

      return {
        supported,
        permissionGranted: permGranted,
        serviceRunning: Boolean(parsed.serviceRunning && permGranted && settings.enabled),
        runtimeState: resolvedRuntime,
        connectionHealth: resolvedHealth,
        gatewayHost:
          typeof parsed.gatewayHost === 'string' && parsed.gatewayHost.trim()
            ? parsed.gatewayHost.trim()
            : settings.gatewayHost,
        pingMs:
          typeof parsed.pingMs === 'number' && Number.isFinite(parsed.pingMs)
            ? parsed.pingMs
            : null,
        consecutivePingFailures:
          typeof parsed.consecutivePingFailures === 'number' &&
          Number.isFinite(parsed.consecutivePingFailures)
            ? Math.max(0, Math.floor(parsed.consecutivePingFailures))
            : 0,
        wifiConnected,
        hotspotLoggedIn,
        voucherCode: typeof parsed.voucherCode === 'string' ? parsed.voucherCode : '',
        remainBytes: parsedRemainBytes,
        usedBytes: parsedUsedBytes,
        consumedPercent: parsedConsumedPercent,
        consumedPercentLabelAr:
          typeof parsed.consumedPercentLabelAr === 'string' &&
          parsed.consumedPercentLabelAr.trim()
            ? parsed.consumedPercentLabelAr.trim()
            : null,
        speedProfile:
          typeof parsed.speedProfile === 'string' ? parsed.speedProfile.trim() : '',
        speedProfileLabelAr:
          typeof parsed.speedProfileLabelAr === 'string' &&
          parsed.speedProfileLabelAr.trim()
            ? parsed.speedProfileLabelAr.trim()
            : null,
        hasDataQuota: parsedHasDataQuota,
        timeLeftSeconds: parsedTimeLeftSec,
        hasTimeLimit: parsedHasTimeLimit,
        telemetryKnown: parsedTelemetryKnown,
        validityLabelAr:
          typeof parsed.validityLabelAr === 'string' &&
          parsed.validityLabelAr.trim()
            ? parsed.validityLabelAr.trim()
            : null,
        lastPingAtMillis:
          typeof parsed.lastPingAtMillis === 'number' &&
          Number.isFinite(parsed.lastPingAtMillis)
            ? parsed.lastPingAtMillis
            : null,
        lastUpdatedAtMillis:
          typeof parsed.lastUpdatedAtMillis === 'number' &&
          Number.isFinite(parsed.lastUpdatedAtMillis)
            ? parsed.lastUpdatedAtMillis
            : Date.now(),
      };
    } catch {
      return { ...fallback, supported: true };
    }
  },

  refreshLiveNotificationNow(): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.refreshLiveNotificationNow
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.refreshLiveNotificationNow());
    } catch {
      return false;
    }
  },

  setPushDeviceRole(role: 'admin' | 'client'): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.setPushDeviceRole) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.setPushDeviceRole(role));
    } catch {
      return false;
    }
  },

  getNotificationChannelDiagnostics(): NotificationChannelDiagnostics {
    if (typeof window === 'undefined') {
      return resolveNotificationChannelDiagnostics({
        hasNativeAndroidBridge: false,
        hasBrowserNotificationApi: false,
      });
    }
    const hasNative = Boolean(window.AndroidBridge);
    const permSnap = hasNative ? this.getPermissionsStatus() : null;
    const hasBrowserApi = typeof window.Notification === 'function';
    const browserPerm = hasBrowserApi ? window.Notification.permission : undefined;
    return resolveNotificationChannelDiagnostics({
      hasNativeAndroidBridge: hasNative,
      androidNotificationsGranted: permSnap?.supported
        ? permSnap.notificationsGranted
        : true,
      hasBrowserNotificationApi: hasBrowserApi,
      browserPermission: browserPerm,
    });
  },

  async requestOsNotificationPermission(): Promise<NotificationChannelDiagnostics> {
    if (typeof window !== 'undefined' && window.AndroidBridge) {
      const current = this.getPermissionsStatus();
      if (current.supported && !current.notificationsGranted) {
        if (!this.requestNotificationsPermission()) {
          this.openAppNotificationSettings();
        }
      }
      return this.getNotificationChannelDiagnostics();
    }
    if (typeof window !== 'undefined' && typeof window.Notification === 'function') {
      try {
        if (window.Notification.permission === 'default') {
          await window.Notification.requestPermission();
        }
      } catch {
        // Ignore browser permission prompt error
      }
    }
    return this.getNotificationChannelDiagnostics();
  },

  async dispatchSessionOsNotification(
    toast: HudToastItem,
    soundEnabled = true
  ): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (this.isNotificationsSnoozed()) return false;
    const payload = buildSessionSystemNotificationPayload(toast);

    if (window.AndroidBridge?.showSessionAlertNotification) {
      try {
        return Boolean(
          window.AndroidBridge.showSessionAlertNotification(
            payload.alertType,
            payload.title,
            payload.body,
            payload.severity,
            soundEnabled
          )
        );
      } catch {
        return false;
      }
    }

    if (
      typeof window.Notification === 'function' &&
      window.Notification.permission === 'granted'
    ) {
      const formattedBody =
        payload.title && payload.title !== NITRO_NOTIFICATION_BRAND_TITLE_AR
          ? `${payload.title}\n${payload.body}`
          : payload.body;
      const options: NotificationOptions = {
        body: formattedBody,
        tag: payload.tag,
        requireInteraction: payload.requireInteraction,
        silent: !soundEnabled,
        icon: './assets/aistudio/Picsart_26-12-21_09-25-05-899_e9e4125c.webp',
        data: {
          route: payload.targetRoute,
          alertType: payload.alertType,
        },
      };
      try {
        const notif = new window.Notification(NITRO_NOTIFICATION_BRAND_TITLE_AR, options);
        notif.onclick = () => {
          try {
            window.focus();
            window.dispatchEvent(
              new CustomEvent('nitro:deep-link', {
                detail: {
                  route: payload.targetRoute,
                  alertType: payload.alertType,
                },
              })
            );
            notif.close();
          } catch {
            // Ignore notification click error
          }
        };
        return true;
      } catch {
        try {
          if (
            typeof navigator !== 'undefined' &&
            'serviceWorker' in navigator &&
            navigator.serviceWorker.controller
          ) {
            const reg = await navigator.serviceWorker.ready;
            if (reg && typeof reg.showNotification === 'function') {
              await reg.showNotification(NITRO_NOTIFICATION_BRAND_TITLE_AR, options);
              return true;
            }
          }
        } catch {
          return false;
        }
        return false;
      }
    }

    return false;
  },

  haptic(style: HapticStyle = 'light'): void {
    if (typeof window === 'undefined') return;
    try {
      if (style === 'error') {
        HudAudio.play('error-alert', { force: true });
      } else if (style === 'success') {
        HudAudio.play('login-success', { force: true });
      } else if (style === 'heavy') {
        HudAudio.play('speed-up');
      } else if (style === 'medium') {
        HudAudio.play('nav-tab');
      } else {
        HudAudio.play('ui-tap');
      }

      if (window.AndroidBridge?.hapticFeedback) {
        window.AndroidBridge.hapticFeedback(style);
        return;
      }
      const duration =
        style === 'error' ? 65 : style === 'success' ? 35 : style === 'medium' ? 22 : 12;
      if (window.AndroidBridge?.vibrate) {
        window.AndroidBridge.vibrate(duration);
        return;
      }
      if (window.Capacitor?.Plugins?.Haptics?.impact) {
        window.Capacitor.Plugins.Haptics.impact({
          style: style === 'light' ? 'LIGHT' : 'MEDIUM',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(style === 'error' ? [30, 35, 45] : duration);
      }
    } catch {
      return;
    }
  },

  toggleDataSaverVpn(enabled: boolean): boolean {
    persistDataSaverState(enabled);
    if (typeof window === 'undefined') return false;
    try {
      if (window.AndroidBridge?.setLocalVpnDataSaver) {
        window.AndroidBridge.setLocalVpnDataSaver(enabled);
        return true;
      }
      if (window.AndroidBridge?.setDataSaverEnabled) {
        window.AndroidBridge.setDataSaverEnabled(enabled);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  isDataSaverVpnEnforced(): boolean {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.isDataSaverVpnEnforced !== 'function'
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.isDataSaverVpnEnforced());
    } catch {
      return false;
    }
  },

  notifyLoginSuccess(username: string, speedValue: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.AndroidBridge?.onLoginSuccess?.(username, speedValue);
    } catch {
      return;
    }
  },

  notifyLogout(): void {
    if (typeof window === 'undefined') return;
    try {
      window.AndroidBridge?.onLogout?.();
    } catch {
      return;
    }
  },

  triggerHybridSync(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.triggerHybridSync) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.triggerHybridSync());
    } catch {
      return false;
    }
  },

  getNetworkStatus(): {
    connected: boolean;
    anotherVpnActive: boolean;
    apiBaseUrl: string;
    timestampMillis: number;
  } | null {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getNetworkStatusJson) {
      return null;
    }
    try {
      const raw = window.AndroidBridge.getNetworkStatusJson();
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  getNativeAppInfo(): {
    applicationId: string;
    versionName: string;
    versionCode: number;
    sdkInt: number;
    apiBaseUrl: string;
    otaVersion?: string;
  } | null {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getNativeAppInfoJson) {
      return null;
    }
    try {
      const raw = window.AndroidBridge.getNativeAppInfoJson();
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  getOtaVersion(): string {
    if (typeof window === 'undefined') return 'web';
    try {
      if (typeof window.AndroidBridge?.getOtaVersion === 'function') {
        const val = String(window.AndroidBridge.getOtaVersion() ?? '').trim();
        if (val) return val;
      }
      const info = this.getNativeAppInfo();
      if (info?.otaVersion) return info.otaVersion;
    } catch {
      // Ignore bridge error
    }
    return this.hasNativeInterface() ? 'bundled' : 'web';
  },

  getOtaProgressState(): Record<string, unknown> | null {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.getOtaProgressJson !== 'function'
    ) {
      return null;
    }
    try {
      const raw = window.AndroidBridge.getOtaProgressJson();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  },

  triggerOtaCheckNow(): boolean {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.triggerOtaCheckNow !== 'function'
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.triggerOtaCheckNow());
    } catch {
      return false;
    }
  },

  applyReadyOtaUpdateNow(): boolean {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.applyReadyOtaUpdateNow !== 'function'
    ) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.applyReadyOtaUpdateNow());
    } catch {
      return false;
    }
  },

  closeCaptivePortal(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (window.AndroidBridge?.closeCaptivePortal) {
        window.AndroidBridge.closeCaptivePortal();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  getCaptivePortalState(): CaptivePortalStateSnapshot {
    const fallback: CaptivePortalStateSnapshot = {
      supported: false,
      wifiConnected: false,
      captivePortalActive: false,
      launchedFromSystemPortal: false,
      hasSystemToken: false,
      validatedByOs: false,
      gatewayIp: null,
      ssid: null,
      lastValidationFailedReason: null,
      timestampMillis: Date.now(),
    };
    if (typeof window === 'undefined' || !window.AndroidBridge?.getCaptivePortalStateJson) {
      return fallback;
    }
    try {
      const raw = window.AndroidBridge.getCaptivePortalStateJson();
      if (!raw) return { ...fallback, supported: true };
      const parsed = JSON.parse(raw) as Partial<CaptivePortalStateSnapshot>;
      return {
        supported: Boolean(parsed.supported ?? true),
        wifiConnected: Boolean(parsed.wifiConnected),
        captivePortalActive: Boolean(parsed.captivePortalActive),
        launchedFromSystemPortal: Boolean(parsed.launchedFromSystemPortal),
        hasSystemToken: Boolean(parsed.hasSystemToken),
        validatedByOs: Boolean(parsed.validatedByOs),
        gatewayIp:
          typeof parsed.gatewayIp === 'string' && parsed.gatewayIp.trim()
            ? parsed.gatewayIp
            : null,
        ssid:
          typeof parsed.ssid === 'string' && parsed.ssid.trim()
            ? parsed.ssid
            : null,
        lastValidationFailedReason:
          typeof parsed.lastValidationFailedReason === 'string' &&
          parsed.lastValidationFailedReason.trim()
            ? parsed.lastValidationFailedReason
            : null,
        timestampMillis:
          typeof parsed.timestampMillis === 'number' &&
          Number.isFinite(parsed.timestampMillis)
            ? parsed.timestampMillis
            : Date.now(),
      };
    } catch {
      return { ...fallback, supported: true };
    }
  },

  recheckCaptivePortal(): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.recheckCaptivePortal) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.recheckCaptivePortal());
    } catch {
      return false;
    }
  },

  cancelCaptivePortalSession(ignoreNetwork = false): boolean {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.cancelCaptivePortalSession
    ) {
      return false;
    }
    try {
      return Boolean(
        window.AndroidBridge.cancelCaptivePortalSession(ignoreNetwork)
      );
    } catch {
      return false;
    }
  },

  async readClipboardText(): Promise<{
    text: string;
    status: 'ok' | 'empty' | 'denied';
  }> {
    if (typeof window === 'undefined') {
      return { text: '', status: 'denied' };
    }
    if (typeof window.AndroidBridge?.readClipboardText === 'function') {
      try {
        const nativeText = String(window.AndroidBridge.readClipboardText() ?? '').trim();
        return { text: nativeText, status: nativeText ? 'ok' : 'empty' };
      } catch {
        return { text: '', status: 'denied' };
      }
    }
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.readText === 'function'
      ) {
        const webText = (await navigator.clipboard.readText()).trim();
        return { text: webText, status: webText ? 'ok' : 'empty' };
      }
    } catch {
      return { text: '', status: 'denied' };
    }
    return { text: '', status: 'denied' };
  },

  openExternalUrl(url: string): void {
    if (typeof window === 'undefined' || !url) return;
    const safeUrl = sanitizeExternalUrl(url);
    if (!safeUrl) return;
    try {
      if (window.AndroidBridge?.openExternalUrl) {
        window.AndroidBridge.openExternalUrl(safeUrl);
        return;
      }
      const lower = safeUrl.toLowerCase();
      if (lower.startsWith('tel:') || lower.startsWith('sms:') || lower.startsWith('mailto:')) {
        window.location.href = safeUrl;
        return;
      }
      if (typeof document !== 'undefined' && document.body) {
        const link = document.createElement('a');
        link.href = safeUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    } catch {
      return;
    }
  },

  saveAndShareTextFile(
    fileName: string,
    content: string,
    mimeType = 'application/octet-stream'
  ): boolean {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.saveAndShareTextFile !== 'function'
    ) {
      return false;
    }
    try {
      return Boolean(
        window.AndroidBridge.saveAndShareTextFile(fileName, content, mimeType)
      );
    } catch (err) {
      console.warn('[AndroidBridge] saveAndShareTextFile failed:', err);
      return false;
    }
  },

  startGoogleSignIn(state: string, authBaseUrl = ''): boolean {
    if (typeof window === 'undefined' || !window.AndroidBridge?.startGoogleSignIn) {
      return false;
    }
    try {
      return Boolean(window.AndroidBridge.startGoogleSignIn(state, authBaseUrl));
    } catch {
      return false;
    }
  },

  syncGoogleCredential(idToken: string, accessToken: string): void {
    if (typeof window === 'undefined' || !window.AndroidBridge?.syncGoogleCredential) {
      return;
    }
    try {
      window.AndroidBridge.syncGoogleCredential(idToken, accessToken);
    } catch {
      return;
    }
  },

  signOutNativeAccount(): void {
    if (typeof window === 'undefined' || !window.AndroidBridge?.signOutNativeAccount) {
      return;
    }
    try {
      window.AndroidBridge.signOutNativeAccount();
    } catch {
      return;
    }
  },

  getLocalVoucherBlocks(): NativeLocalVoucherBlock[] {
    if (typeof window === 'undefined' || !window.AndroidBridge?.getLocalVoucherBlocksJson) {
      return [];
    }
    try {
      const raw = window.AndroidBridge.getLocalVoucherBlocksJson();
      if (!raw || typeof raw !== 'string') return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          voucherHash: String(item.voucherHash ?? '').trim().toLowerCase(),
          blockedByName: String(item.blockedByName ?? 'صاحب البطاقة').trim() || 'صاحب البطاقة',
          blockedUid: String(item.blockedUid ?? '').trim(),
          blockedDeviceHash: String(item.blockedDeviceHash ?? '').trim().toLowerCase(),
          blockedAtMillis: Number(item.blockedAtMillis ?? 0) || 0,
        }))
        .filter((item) => /^[a-f0-9]{16}([a-f0-9]{48})?$/.test(item.voucherHash));
    } catch {
      return [];
    }
  },

  clearExpiredLocalVoucherBlocks(): number {
    if (
      typeof window === 'undefined' ||
      !window.AndroidBridge?.clearExpiredLocalVoucherBlocks
    ) {
      return 0;
    }
    try {
      const removed = Number(window.AndroidBridge.clearExpiredLocalVoucherBlocks());
      return Number.isFinite(removed) && removed > 0 ? Math.floor(removed) : 0;
    } catch {
      return 0;
    }
  },
};

export const ALLOWED_EXTERNAL_URL_PROTOCOLS: ReadonlySet<string> = new Set([
  'https:',
  'http:',
  'tel:',
  'sms:',
  'mailto:',
]);

/**
 * Strictly validates an external URL before opening it in a browser or Android Intent.
 * Allows only https:, http:, tel:, sms:, and mailto: schemes; rejects javascript:, data:, file:, etc.
 */
export function sanitizeExternalUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  // Block ASCII control characters that could smuggle schemes across parsers
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (!ALLOWED_EXTERNAL_URL_PROTOCOLS.has(protocol)) {
      return null;
    }
    if (protocol === 'http:' || protocol === 'https:') {
      if (!parsed.hostname) return null;
      return parsed.href;
    }
    const remainder = trimmed.slice(protocol.length).trim();
    if (!remainder) return null;
    return trimmed;
  } catch {
    return null;
  }
}
