import type { SavedCard } from '../types/hotspot';
import type {
  AppIntelligenceSnapshot,
  AppUsagePeriod,
  CustomDateRange,
  FirewallStateSnapshot,
  SmartAlertEvent,
  SmartAlertSettings,
  UsageSessionRecord,
} from '../types/nitroFeatures';
import { APP_STATS_ESTIMATE_NOTICE_AR } from './appIntelligenceLogic';
import { DEFAULT_SMART_ALERT_SETTINGS } from './smartAlertsEngine';
import { normalizeCardInput, validateCardCode } from './hotspotLogic';
import { HudAudio } from './hudAudioEngine';

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'success' | 'error';

export interface NativeAndroidBridge {
  vibrate?: (durationMs: number) => void;
  hapticFeedback?: (style: HapticStyle) => void;
  setDataSaverEnabled?: (enabled: boolean) => void;
  setLocalVpnDataSaver?: (enabled: boolean) => void;
  onLoginSuccess?: (username: string, speedValue: string) => void;
  onLogout?: () => void;
  triggerHybridSync?: () => boolean;
  getNetworkStatusJson?: () => string;
  getNativeAppInfoJson?: () => string;
  closeCaptivePortal?: () => void;
  openExternalUrl?: (url: string) => void;
  openQrScanner?: () => void;
  getAppIntelligenceJson?: (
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
  getApiBaseUrl?: () => string;
  setSystemBarTheme?: (themeMode: 'light' | 'dark') => void;
  startGoogleSignIn?: (state: string, authBaseUrl: string) => boolean;
  syncGoogleCredential?: (idToken: string, accessToken: string) => void;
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
    return validItems.length > 0 ? validItems.slice(0, 6) : DEFAULT_RECENT_VOUCHERS;
  } catch {
    return DEFAULT_RECENT_VOUCHERS;
  }
}

export function saveRecentVoucher(
  code: string,
  storage?: StorageLike | null
): SavedCard[] {
  const clean = normalizeCardInput(code, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  });
  const current = loadRecentVouchers(storage);
  if (!validateCardCode(clean).valid) return current;

  const next: SavedCard[] = [
    { username: clean, password: clean },
    ...current.filter((item) => item.username !== clean),
  ].slice(0, 6);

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
    };
    if (typeof window === 'undefined' || !window.AndroidBridge?.getFirewallStateJson) {
      return fallback;
    }
    try {
      const raw = window.AndroidBridge.getFirewallStateJson();
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<FirewallStateSnapshot>;
      return {
        ...fallback,
        ...parsed,
        supported: Boolean(parsed.supported ?? true),
        blockedPackages: Array.isArray(parsed.blockedPackages)
          ? parsed.blockedPackages
          : [],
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

  openExternalUrl(url: string): void {
    if (typeof window === 'undefined' || !url) return;
    try {
      if (window.AndroidBridge?.openExternalUrl) {
        window.AndroidBridge.openExternalUrl(url);
        return;
      }
      if (url.startsWith('tel:') || url.startsWith('sms:')) {
        window.location.href = url;
        return;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      return;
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
};
