import type { AdminTabSection, PortalSubRoute } from '../types/nitroFeatures';

export const PUSH_HIGH_IMPORTANCE_CHANNEL_ID = 'high_importance_channel';
export const PUSH_HIGH_IMPORTANCE_CHANNEL_NAME = 'إشعارات نيترو الهامة';
export const PUSH_HIGH_IMPORTANCE_CHANNEL_DESC =
  'التحديثات الإجبارية وإشعارات الإدارة الفورية';

export const DEVICE_TOKENS_COLLECTION = 'device_tokens';
export const NOTIFICATIONS_COLLECTION = 'notifications';

export const MAX_PUSH_TITLE_LENGTH = 120;
export const MAX_PUSH_BODY_LENGTH = 600;
export const FCM_MULTICAST_BATCH_SIZE = 500;
export const MIN_BROADCAST_DURATION_MINUTES = 1;
export const MAX_BROADCAST_DURATION_MINUTES = 10080; // 7 days
export const DEFAULT_BROADCAST_DURATION_MINUTES = 60;

export const BROADCAST_DURATION_PRESETS: ReadonlyArray<{
  minutes: number;
  label: string;
}> = [
  { minutes: 15, label: '15 دقيقة' },
  { minutes: 30, label: '30 دقيقة' },
  { minutes: 60, label: 'ساعة واحدة' },
  { minutes: 180, label: '3 ساعات' },
  { minutes: 720, label: '12 ساعة' },
  { minutes: 1440, label: '24 ساعة' },
];

export type PushDeviceRole = 'admin' | 'client';
export type PushTargetAudience = 'all' | 'client' | 'admin';
export type PushDeliveryStatus = 'queued' | 'sent' | 'partial' | 'failed';
export type PushPermissionState =
  | 'web_unsupported'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'error';

export interface ForegroundPushMessage {
  id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  receivedAtMillis: number;
}

export interface PushActionDestination {
  route: PortalSubRoute;
  adminSection?: AdminTabSection;
}

export interface BroadcastNotificationInput {
  title: string;
  body: string;
  targetAudience: PushTargetAudience;
  targetRoute?: PortalSubRoute;
  durationMinutes?: number;
}

export interface BroadcastNotificationRecord {
  id: string;
  title: string;
  body: string;
  targetAudience: PushTargetAudience;
  targetRoute: PortalSubRoute;
  channelId: string;
  deliveryStatus: PushDeliveryStatus;
  sentCount: number;
  failureCount: number;
  durationMinutes: number;
  expiresAtMillis: number;
  createdByUid?: string;
  createdAtMillis: number;
  processedAtMillis?: number;
  lastError?: string;
}

export interface ActiveBroadcastBannerRecord {
  id: string;
  isActive: boolean;
  title: string;
  body: string;
  targetAudience: 'all' | 'client';
  targetRoute: PortalSubRoute;
  durationMinutes: number;
  createdAtMillis: number;
  expiresAtMillis: number;
}

export interface PushRegistrationSnapshot {
  isNativePlatform: boolean;
  platform: 'android' | 'ios' | 'web';
  permissionState: PushPermissionState;
  channelCreated: boolean;
  token: string | null;
  role: PushDeviceRole;
  syncedToFirestore: boolean;
  lastSyncedAtMillis: number | null;
  errorMessage: string | null;
}

const VALID_FCM_TOKEN_REGEX = /^[A-Za-z0-9:_\-.~]{20,512}$/;

const ALLOWED_CLIENT_ROUTES = new Set<PortalSubRoute>([
  'home',
  'app-usage',
  'games',
  'rewards',
  'chat',
  'more',
  'settings',
  'profile',
  'usage-analytics',
  'voucher-vault',
]);

const ALLOWED_ADMIN_SECTIONS = new Set<AdminTabSection>([
  'notifications',
  'customers',
  'device-locations',
  'top-consumers',
  'wheel-winners',
  'wheel-control',
  'prize-inventory',
  'inbox',
  'ads-control',
  'dropdown-content',
  'database-control',
  'ota-updates',
]);

const INVALID_FCM_ERROR_CODES = new Set<string>([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

export function isValidFcmToken(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (trimmed.includes('/') || trimmed.includes('..')) return false;
  return VALID_FCM_TOKEN_REGEX.test(trimmed);
}

export function maskFcmToken(token: string | null | undefined): string {
  if (!token || token.length < 16) return token || 'غير مسجل';
  return `${token.slice(0, 8)}…${token.slice(-6)}`;
}

export function validateBroadcastNotificationInput(input: {
  title: string;
  body: string;
  targetAudience?: string;
  targetRoute?: string;
  durationMinutes?: number;
}): {
  valid: boolean;
  errors: string[];
  sanitized?: {
    title: string;
    body: string;
    targetAudience: PushTargetAudience;
    targetRoute: PortalSubRoute;
    durationMinutes: number;
  };
} {
  const errors: string[] = [];
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';

  if (title.length < 2) {
    errors.push('يرجى كتابة عنوان واضح للإشعار (حرفان على الأقل).');
  } else if (title.length > MAX_PUSH_TITLE_LENGTH) {
    errors.push(`عنوان الإشعار يجب ألا يتجاوز ${MAX_PUSH_TITLE_LENGTH} حرفاً.`);
  }

  if (body.length < 2) {
    errors.push('يرجى كتابة نص الإشعار (حرفان على الأقل).');
  } else if (body.length > MAX_PUSH_BODY_LENGTH) {
    errors.push(`نص الإشعار يجب ألا يتجاوز ${MAX_PUSH_BODY_LENGTH} حرفاً.`);
  }

  const rawAudience = input.targetAudience ?? 'all';
  const targetAudience: PushTargetAudience =
    rawAudience === 'client' || rawAudience === 'admin' || rawAudience === 'all'
      ? rawAudience
      : 'all';

  const rawRoute = (input.targetRoute ?? 'home') as PortalSubRoute;
  const targetRoute: PortalSubRoute =
    ALLOWED_CLIENT_ROUTES.has(rawRoute) || rawRoute === 'admin'
      ? rawRoute
      : 'home';

  const rawDuration =
    input.durationMinutes === undefined
      ? DEFAULT_BROADCAST_DURATION_MINUTES
      : Number(input.durationMinutes);
  const roundedDuration = Number.isFinite(rawDuration) ? Math.round(rawDuration) : NaN;
  if (
    !Number.isInteger(roundedDuration) ||
    roundedDuration < MIN_BROADCAST_DURATION_MINUTES ||
    roundedDuration > MAX_BROADCAST_DURATION_MINUTES
  ) {
    errors.push(
      `مدة عرض التنبيه يجب أن تكون بين ${MIN_BROADCAST_DURATION_MINUTES} دقيقة و ${MAX_BROADCAST_DURATION_MINUTES} دقيقة (7 أيام).`
    );
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      title,
      body,
      targetAudience,
      targetRoute,
      durationMinutes: roundedDuration,
    },
  };
}

export function computeBroadcastExpiresAtMillis(
  createdAtMillis: number,
  durationMinutes: number
): number {
  const safeStart = Number.isFinite(createdAtMillis) && createdAtMillis > 0
    ? Math.floor(createdAtMillis)
    : Date.now();
  const safeMinutes = Math.max(
    MIN_BROADCAST_DURATION_MINUTES,
    Math.min(MAX_BROADCAST_DURATION_MINUTES, Math.round(durationMinutes || DEFAULT_BROADCAST_DURATION_MINUTES))
  );
  return safeStart + safeMinutes * 60_000;
}

export function isBroadcastAlertActive(
  alert: {
    isActive?: boolean;
    expiresAtMillis?: number;
    createdAtMillis?: number;
    durationMinutes?: number;
    title?: string;
    body?: string;
  } | null | undefined,
  nowMillis: number = Date.now()
): boolean {
  if (!alert) return false;
  if (alert.isActive === false) return false;
  if (!alert.title?.trim() || !alert.body?.trim()) return false;
  const expiresAt =
    typeof alert.expiresAtMillis === 'number' && alert.expiresAtMillis > 0
      ? alert.expiresAtMillis
      : typeof alert.createdAtMillis === 'number' && alert.createdAtMillis > 0
        ? computeBroadcastExpiresAtMillis(
            alert.createdAtMillis,
            alert.durationMinutes ?? DEFAULT_BROADCAST_DURATION_MINUTES
          )
        : 0;
  return expiresAt > nowMillis;
}

export function shouldShowBroadcastToViewer(
  alert: {
    isActive?: boolean;
    targetAudience?: PushTargetAudience;
    expiresAtMillis?: number;
    createdAtMillis?: number;
    durationMinutes?: number;
    title?: string;
    body?: string;
  } | null | undefined,
  isAdmin: boolean,
  nowMillis: number = Date.now()
): boolean {
  if (!isBroadcastAlertActive(alert, nowMillis)) return false;
  const audience = alert?.targetAudience ?? 'all';
  if (audience === 'all') return true;
  if (audience === 'admin') return isAdmin;
  return true; // 'client' is visible to clients (and admins previewing the portal)
}

export function formatBroadcastDurationAr(durationMinutes: number): string {
  const safe = Math.max(1, Math.round(durationMinutes || DEFAULT_BROADCAST_DURATION_MINUTES));
  if (safe < 60) {
    return `${safe} دقيقة`;
  }
  const days = Math.floor(safe / 1440);
  const remAfterDays = safe % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(days === 1 ? 'يوم' : `${days} أيام`);
  if (hours > 0) parts.push(hours === 1 ? 'ساعة' : `${hours} ساعات`);
  if (mins > 0) parts.push(`${mins} د`);
  return parts.join(' و ');
}

export function formatBroadcastRemainingTimeAr(
  expiresAtMillis: number,
  nowMillis: number = Date.now()
): string {
  const remainingMs = expiresAtMillis - nowMillis;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 'منتهي';
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  if (totalSeconds < 60) {
    return `متبقي ${totalSeconds} ث`;
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes < 60) {
    return `متبقي ${totalMinutes} د`;
  }
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `متبقي ${days} ي ${hours} س` : `متبقي ${days} ي`;
  }
  return mins > 0 ? `متبقي ${hours} س ${mins} د` : `متبقي ${hours} س`;
}

/**
 * Safely maps FCM notification `data` payloads to an authorized in-app destination.
 * Non-admin users are strictly prevented from being routed to admin panels.
 */
export function resolvePushActionDestination(
  data: Record<string, unknown> | undefined | null,
  isAdmin: boolean
): PushActionDestination {
  if (!data || typeof data !== 'object') {
    return { route: 'home' };
  }

  const type = typeof data.type === 'string' ? data.type.trim() : '';
  const rawRoute = typeof data.route === 'string' ? data.route.trim() : '';
  const rawAdminSection =
    typeof data.adminSection === 'string' ? data.adminSection.trim() : '';

  if (type === 'ota_pending') {
    if (isAdmin) {
      return { route: 'admin', adminSection: 'ota-updates' };
    }
    return { route: 'home' };
  }

  if (type === 'ota_update') {
    return { route: 'home' };
  }

  if (type === 'support_reply') {
    return isAdmin
      ? { route: 'admin', adminSection: 'inbox' }
      : { route: 'chat' };
  }

  if (rawRoute === 'admin') {
    if (!isAdmin) {
      return { route: 'home' };
    }
    const section = ALLOWED_ADMIN_SECTIONS.has(rawAdminSection as AdminTabSection)
      ? (rawAdminSection as AdminTabSection)
      : 'notifications';
    return { route: 'admin', adminSection: section };
  }

  if (ALLOWED_CLIENT_ROUTES.has(rawRoute as PortalSubRoute)) {
    return { route: rawRoute as PortalSubRoute };
  }

  return { route: 'home' };
}

export function chunkFcmTokens(
  tokens: ReadonlyArray<string>,
  batchSize: number = FCM_MULTICAST_BATCH_SIZE
): string[][] {
  const safeBatchSize = Math.max(1, Math.min(500, Math.floor(batchSize)));
  const uniqueValid: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (isValidFcmToken(token)) {
      const normalized = token.trim();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        uniqueValid.push(normalized);
      }
    }
  }

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueValid.length; i += safeBatchSize) {
    chunks.push(uniqueValid.slice(i, i + safeBatchSize));
  }
  return chunks;
}

export function extractInvalidFcmTokens(
  tokens: ReadonlyArray<string>,
  responses: ReadonlyArray<{ success: boolean; errorCode?: string }>
): string[] {
  const invalid: string[] = [];
  const limit = Math.min(tokens.length, responses.length);
  for (let i = 0; i < limit; i += 1) {
    const res = responses[i];
    if (!res.success && res.errorCode && INVALID_FCM_ERROR_CODES.has(res.errorCode)) {
      invalid.push(tokens[i]);
    }
  }
  return invalid;
}
