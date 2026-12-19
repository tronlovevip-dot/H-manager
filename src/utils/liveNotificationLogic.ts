export type LiveConnectionHealth =
  | 'CONNECTED'
  | 'UNSTABLE'
  | 'GATEWAY_UNREACHABLE'
  | 'CHECKING'
  | 'DISCONNECTED';

export type LiveMonitorRuntimeState =
  | 'ACTIVE'
  | 'PAUSED_NO_WIFI'
  | 'WAITING_LOGIN'
  | 'PERMISSION_DENIED'
  | 'DISABLED'
  | 'UNSUPPORTED_WEB';

export interface SmartLiveNotificationSettings {
  enabled: boolean;
  pingEnabled: boolean;
  showBalance: boolean;
  showTimeLeft: boolean;
  showValidity: boolean;
  gatewayHost: string;
}

export interface LiveNotificationRuntimeSnapshot {
  supported: boolean;
  permissionGranted: boolean;
  serviceRunning: boolean;
  runtimeState: LiveMonitorRuntimeState;
  connectionHealth: LiveConnectionHealth;
  gatewayHost: string;
  pingMs: number | null;
  consecutivePingFailures: number;
  wifiConnected: boolean;
  hotspotLoggedIn: boolean;
  voucherCode: string;
  remainBytes: number | null;
  usedBytes?: number | null;
  consumedPercent?: number | null;
  consumedPercentLabelAr?: string | null;
  speedProfile?: string | null;
  speedProfileLabelAr?: string | null;
  hasDataQuota: boolean;
  timeLeftSeconds: number | null;
  hasTimeLimit: boolean;
  telemetryKnown?: boolean;
  validityLabelAr: string | null;
  lastPingAtMillis: number | null;
  lastUpdatedAtMillis: number;
}

export const DEFAULT_LIVE_NOTIFICATION_GATEWAY = '10.0.0.1';
export const LIVE_PING_BASE_INTERVAL_MS = 10_000;
export const LIVE_PING_TIMEOUT_MS = 1_000;
export const LIVE_PING_SCREEN_OFF_INTERVAL_MS = 30_000;
export const LIVE_PING_MAX_BACKOFF_MS = 30_000;
export const LIVE_PING_UNSTABLE_THRESHOLD_MS = 150;
export const LIVE_PING_UNREACHABLE_FAILURE_THRESHOLD = 2;
export const LIVE_PING_INITIAL_STAGGER_MAX_MS = 4_000;
export const LIVE_PING_JITTER_WINDOW_MS = 650;

export const LIVE_NOTIFICATION_SETTINGS_STORAGE_KEY =
  'nitro_smart_live_notification_settings_v1';

export const LIVE_NOTIFICATION_STATE_EVENT_NAME =
  'nitro:live-notification-state';

export const DEFAULT_SMART_LIVE_NOTIFICATION_SETTINGS: SmartLiveNotificationSettings =
  {
    enabled: true,
    pingEnabled: true,
    showBalance: true,
    showTimeLeft: true,
    showValidity: true,
    gatewayHost: DEFAULT_HOTSPOT_HOST_FALLBACK(),
  };

function DEFAULT_HOTSPOT_HOST_FALLBACK(): string {
  return DEFAULT_LIVE_NOTIFICATION_GATEWAY;
}

export function sanitizeGatewayHost(raw?: string | null): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .trim();
  if (!cleaned) return DEFAULT_LIVE_NOTIFICATION_GATEWAY;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleaned)) {
    const octets = cleaned.split('.').map(Number);
    if (octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return cleaned;
    }
  }
  return DEFAULT_LIVE_NOTIFICATION_GATEWAY;
}

export function normalizeSmartLiveNotificationSettings(
  input?: Partial<SmartLiveNotificationSettings> | null
): SmartLiveNotificationSettings {
  return {
    enabled: input?.enabled !== false,
    pingEnabled: input?.pingEnabled !== false,
    showBalance: input?.showBalance !== false,
    showTimeLeft: input?.showTimeLeft !== false,
    showValidity: input?.showValidity !== false,
    gatewayHost: sanitizeGatewayHost(input?.gatewayHost),
  };
}

/**
 * Computes a deterministic per-device initial stagger in [0, 3999] ms
 * so 150 concurrent clients do not ping 10.0.0.1 on the exact same second.
 */
export function computeInitialStaggerDelayMs(deviceSeed: string): number {
  const seed = (deviceSeed || '').trim();
  if (!seed) return 1_250;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  return unsigned % LIVE_PING_INITIAL_STAGGER_MAX_MS;
}

/**
 * Computes the next ping schedule delay with jitter, exponential failure backoff,
 * and screen-off battery throttling for 150+ commercial hotspot clients.
 */
export function computeNextPingDelayMs(params: {
  consecutiveFailures: number;
  screenInteractive: boolean;
  powerSaveMode?: boolean;
  jitterUnit?: number; // Expected in [-1, 1]
}): number {
  const failures = Math.max(0, Math.floor(params.consecutiveFailures));
  const clampedUnit = Math.max(-1, Math.min(1, params.jitterUnit ?? 0));
  const jitter = Math.round(clampedUnit * LIVE_PING_JITTER_WINDOW_MS);

  if (!params.screenInteractive || params.powerSaveMode) {
    return Math.max(15_000, LIVE_PING_SCREEN_OFF_INTERVAL_MS + jitter);
  }

  let base = LIVE_PING_BASE_INTERVAL_MS;
  if (failures === 1) {
    base = 12_000;
  } else if (failures === 2) {
    base = 18_000;
  } else if (failures >= 3) {
    base = LIVE_PING_MAX_BACKOFF_MS;
  }

  return Math.max(8_000, Math.min(LIVE_PING_MAX_BACKOFF_MS + LIVE_PING_JITTER_WINDOW_MS, base + jitter));
}

/**
 * Evaluates connection health by combining Wi-Fi transport, hotspot session,
 * and gateway ping telemetry.
 *
 * CRITICAL RULE: A ping timeout NEVER triggers or implies a hotspot logout.
 */
export function evaluateLiveConnectionHealth(params: {
  wifiConnected: boolean;
  hotspotLoggedIn: boolean;
  pingEnabled: boolean;
  pingMs: number | null;
  consecutivePingFailures: number;
  isChecking?: boolean;
}): LiveConnectionHealth {
  if (!params.wifiConnected) {
    return 'DISCONNECTED';
  }
  if (params.isChecking) {
    return 'CHECKING';
  }
  if (!params.hotspotLoggedIn) {
    return 'DISCONNECTED';
  }
  if (!params.pingEnabled) {
    return 'CONNECTED';
  }

  const failures = Math.max(0, Math.floor(params.consecutivePingFailures));
  if (failures >= LIVE_PING_UNREACHABLE_FAILURE_THRESHOLD) {
    return 'GATEWAY_UNREACHABLE';
  }
  if (failures === 1) {
    return 'UNSTABLE';
  }
  if (params.pingMs === null || !Number.isFinite(params.pingMs)) {
    return 'CHECKING';
  }
  if (params.pingMs >= LIVE_PING_UNSTABLE_THRESHOLD_MS) {
    return 'UNSTABLE';
  }
  return 'CONNECTED';
}

export function resolveLiveMonitorRuntimeState(params: {
  supported: boolean;
  enabled: boolean;
  permissionGranted: boolean;
  wifiConnected: boolean;
  hotspotLoggedIn: boolean;
}): LiveMonitorRuntimeState {
  if (!params.supported) {
    return 'UNSUPPORTED_WEB';
  }
  if (!params.enabled) {
    return 'DISABLED';
  }
  if (!params.permissionGranted) {
    return 'PERMISSION_DENIED';
  }
  if (!params.hotspotLoggedIn) {
    return 'WAITING_LOGIN';
  }
  if (!params.wifiConnected) {
    return 'PAUSED_NO_WIFI';
  }
  return 'ACTIVE';
}

export interface LiveConnectionHealthPresentation {
  labelAr: string;
  shortLabelAr: string;
  detailAr: string;
  tone: 'emerald' | 'amber' | 'rose' | 'cyan' | 'slate';
}

export function getLiveConnectionHealthPresentation(
  health: LiveConnectionHealth,
  _gatewayHost = DEFAULT_LIVE_NOTIFICATION_GATEWAY
): LiveConnectionHealthPresentation {
  switch (health) {
    case 'CONNECTED':
      return {
        labelAr: 'متصل بالشبكة',
        shortLabelAr: 'متصل',
        detailAr: 'اتصال مستقر مع النظام',
        tone: 'emerald',
      };
    case 'UNSTABLE':
      return {
        labelAr: 'اتصال ضعيف أو غير مستقر',
        shortLabelAr: 'غير مستقر',
        detailAr: 'ارتفاع في زمن الاستجابة أو تذبذب مؤقت في الإشارة',
        tone: 'amber',
      };
    case 'GATEWAY_UNREACHABLE':
      return {
        labelAr: 'النظام لا يستجيب',
        shortLabelAr: 'لا يستجيب',
        detailAr: 'تعذر الوصول إلى النظام حالياً (الجلسة محفوظة)',
        tone: 'rose',
      };
    case 'CHECKING':
      return {
        labelAr: 'جارٍ التحقق من الاتصال',
        shortLabelAr: 'جارٍ التحقق',
        detailAr: 'فحص استجابة النظام عبر Wi-Fi',
        tone: 'cyan',
      };
    case 'DISCONNECTED':
    default:
      return {
        labelAr: 'غير متصل',
        shortLabelAr: 'غير متصل',
        detailAr: 'تم تعليق المراقبة مؤقتاً لعدم توفر اتصال Wi-Fi نشط',
        tone: 'slate',
      };
  }
}

export function formatLivePingLabel(params: {
  pingEnabled: boolean;
  wifiConnected: boolean;
  pingMs: number | null;
  consecutiveFailures: number;
}): string {
  if (!params.pingEnabled) return 'معطّل';
  if (!params.wifiConnected) return 'غير متصل';
  if (params.consecutiveFailures >= LIVE_PING_UNREACHABLE_FAILURE_THRESHOLD) {
    return 'لا يستجيب';
  }
  if (params.pingMs !== null && Number.isFinite(params.pingMs) && params.pingMs >= 0) {
    const rounded = Math.max(1, Math.round(params.pingMs));
    return `${rounded} ms`;
  }
  return 'جارٍ القياس';
}

export function formatLiveRemainBytesLabel(params: {
  remainBytes: number | null;
  hasDataQuota: boolean;
}): string {
  if (params.remainBytes === null || !Number.isFinite(params.remainBytes)) {
    return 'غير متوفر';
  }
  const safe = Math.max(0, params.remainBytes);
  if (safe === 0 && !params.hasDataQuota) {
    return 'غير محدود';
  }
  const KB = 1024;
  const MB = 1024 * 1024;
  const GB = 1024 * 1024 * 1024;
  if (safe >= GB) {
    const val = safe / GB;
    return `${val >= 10 ? val.toFixed(1) : val.toFixed(2).replace(/\.?0+$/, '')} GB`;
  }
  if (safe >= MB) {
    const val = safe / MB;
    return `${val >= 100 ? Math.round(val) : Number(val.toFixed(1))} MB`;
  }
  if (safe >= KB) {
    return `${Math.round(safe / KB)} KB`;
  }
  return `${Math.round(safe)} B`;
}

export function formatLiveSessionTimeLeftLabel(params: {
  timeLeftSeconds: number | null;
  hasTimeLimit: boolean;
  telemetryKnown?: boolean;
}): string {
  if (
    params.telemetryKnown === false &&
    !params.hasTimeLimit &&
    (params.timeLeftSeconds === null || !Number.isFinite(params.timeLeftSeconds))
  ) {
    return 'غير متوفر';
  }
  if (!params.hasTimeLimit) {
    return 'مفتوح';
  }
  if (params.timeLeftSeconds === null || !Number.isFinite(params.timeLeftSeconds)) {
    return 'غير متوفر';
  }
  const safe = Math.max(0, Math.floor(params.timeLeftSeconds));
  if (safe === 0) return '00:00';

  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const mins = Math.floor((safe % 3_600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (days > 0) {
    return `${days}ي ${pad(hours)}:${pad(mins)}`;
  }
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}`;
  }
  return `00:${pad(mins)}${mins === 0 ? `:${pad(secs)}` : ''}`;
}

export function formatArabicDaysCount(days: number): string {
  const safe = Math.max(0, Math.floor(days));
  if (safe === 0) return 'أقل من يوم';
  if (safe === 1) return 'يوم واحد';
  if (safe === 2) return 'يومان';
  if (safe <= 10) return `${safe} أيام`;
  return `${safe} يوماً`;
}

export function sanitizeNotificationVoucherCode(raw?: string | null): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  if (/^\$\([^)]+\)$/.test(clean)) return '';
  const lower = clean.toLowerCase();
  if (
    clean === 'متصل' ||
    clean === 'غير متوفر' ||
    clean === 'غير معروف' ||
    lower === 'active' ||
    lower === 'connected' ||
    lower === 'null' ||
    lower === 'undefined'
  ) {
    return '';
  }
  return clean;
}

export function resolveLiveCardValidityLabel(params: {
  explicitValidityRaw?: string | null;
  expiresAtMillis?: number | null;
  timeLeftSeconds?: number | null;
  hasTimeLimit?: boolean;
  telemetryKnown?: boolean;
  nowMillis?: number;
}): string {
  const explicit = (params.explicitValidityRaw ?? '').trim();
  if (
    explicit &&
    !/^\$\([^)]+\)$/.test(explicit) &&
    explicit !== 'غير محددة' &&
    explicit !== 'غير متوفر'
  ) {
    return explicit;
  }

  const now = params.nowMillis ?? Date.now();
  if (
    typeof params.expiresAtMillis === 'number' &&
    Number.isFinite(params.expiresAtMillis) &&
    params.expiresAtMillis > 0
  ) {
    const diffSec = Math.max(0, Math.floor((params.expiresAtMillis - now) / 1000));
    if (diffSec === 0) return 'منتهية';
    if (diffSec >= 86_400) {
      return formatArabicDaysCount(Math.ceil(diffSec / 86_400));
    }
    const hrs = Math.max(1, Math.ceil(diffSec / 3_600));
    return hrs === 1 ? 'ساعة واحدة' : hrs === 2 ? 'ساعتان' : `${hrs} ساعات`;
  }

  if (
    params.hasTimeLimit &&
    typeof params.timeLeftSeconds === 'number' &&
    Number.isFinite(params.timeLeftSeconds) &&
    params.timeLeftSeconds > 0
  ) {
    if (params.timeLeftSeconds >= 86_400) {
      return formatArabicDaysCount(Math.floor(params.timeLeftSeconds / 86_400));
    }
    return 'أقل من يوم';
  }

  if (params.telemetryKnown === false) {
    return 'غير متوفر';
  }

  return 'غير محددة';
}

export function sanitizeNotificationSpeedProfile(raw?: string | null): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  if (/^\$\([^)]+\)$/.test(clean)) return '';
  const lower = clean.toLowerCase();
  if (clean === '—' || clean === '--' || lower === 'null' || lower === 'undefined') {
    return '';
  }
  return clean.slice(0, 64);
}

export function formatLiveSpeedProfileLabel(rawSpeed?: string | null): string {
  const clean = sanitizeNotificationSpeedProfile(rawSpeed);
  if (!clean) return 'سرعة افتراضية';
  const lower = clean.toLowerCase();
  if (lower === '1m/1m' || lower.includes('اقتصادي') || lower.includes('eco')) {
    return 'سرعة اقتصادية';
  }
  if (lower === '1m/2m' || lower.includes('بطي') || lower.includes('slow')) {
    return 'سرعة بطيئة';
  }
  if (lower === '2m/4m' || lower.includes('متوسط') || lower.includes('normal')) {
    return 'سرعة متوسطة';
  }
  if (lower === '4m/8m' || lower.includes('عالي') || lower.includes('high')) {
    return 'سرعة عالية';
  }
  if (lower === '0m/0m' || lower.includes('بلا حدود') || lower.includes('nitro')) {
    return 'سرعة بلا حدود';
  }
  if (lower.includes('إدارة') || lower.includes('أدارة') || lower.includes('manager')) {
    return 'خاص بالإدارة';
  }
  if (
    lower === 'default' ||
    lower === 'افتراضي' ||
    lower === 'افتراضية' ||
    lower === 'السرعة الافتراضية' ||
    lower === 'سرعة افتراضية'
  ) {
    return 'سرعة افتراضية';
  }
  const primary = clean.split('/')[0]?.trim();
  return primary || clean;
}

export function computeLiveConsumedPercent(params: {
  usedBytes: number | null | undefined;
  remainBytes: number | null | undefined;
  hasDataQuota: boolean;
}): number | null {
  if (!params.hasDataQuota) return null;
  if (
    typeof params.usedBytes !== 'number' ||
    !Number.isFinite(params.usedBytes) ||
    typeof params.remainBytes !== 'number' ||
    !Number.isFinite(params.remainBytes)
  ) {
    return null;
  }
  const safeUsed = Math.max(0, params.usedBytes);
  const safeRemain = Math.max(0, params.remainBytes);
  const total = safeUsed + safeRemain;
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((safeUsed / total) * 100)));
}

export function formatLiveConsumedPercentLabel(params: {
  usedBytes: number | null | undefined;
  remainBytes: number | null | undefined;
  hasDataQuota: boolean;
}): string {
  const pct = computeLiveConsumedPercent(params);
  if (pct === null) return '—';
  return `${pct}%`;
}

export function getRuntimeStateSummaryAr(state: LiveMonitorRuntimeState): {
  titleAr: string;
  detailAr: string;
  tone: 'emerald' | 'amber' | 'rose' | 'sky' | 'slate';
} {
  switch (state) {
    case 'ACTIVE':
      return {
        titleAr: 'المراقبة الذكية نشطة الآن',
        detailAr: 'يتم عرض وتحديث إشعار NITRO المستمر في مركز الإشعارات بكفاءة عالية.',
        tone: 'emerald',
      };
    case 'PAUSED_NO_WIFI':
      return {
        titleAr: 'متوقفة مؤقتاً — لا يوجد اتصال Wi-Fi',
        detailAr: 'تم تعليق قياس Ping لحين عودة الاتصال بشبكة الواي فاي تلقائياً.',
        tone: 'amber',
      };
    case 'WAITING_LOGIN':
      return {
        titleAr: 'جاهزة — بانتظار تسجيل الدخول بالكرت',
        detailAr: 'سيظهر الإشعار المستمر تلقائياً فور نجاح المصادقة على النظام.',
        tone: 'sky',
      };
    case 'PERMISSION_DENIED':
      return {
        titleAr: 'الميزة غير مفعّلة — إذن الإشعارات مرفوض',
        detailAr: 'منح إذن الإشعارات من نظام Android مطلوب لعرض إشعار الاتصال الذكي.',
        tone: 'rose',
      };
    case 'UNSUPPORTED_WEB':
      return {
        titleAr: 'متاح على تطبيق NITRO لنظام Android',
        detailAr: 'يتم حفظ تفضيلاتك هنا وتطبيقها تلقائياً داخل تطبيق Android الأصلي.',
        tone: 'slate',
      };
    case 'DISABLED':
    default:
      return {
        titleAr: 'الإشعار الذكي متوقف',
        detailAr: 'فعّل المفتاح أعلاه لمتابعة Ping والرصيد والوقت والصلاحية من شريط الإشعارات.',
        tone: 'slate',
      };
  }
}
