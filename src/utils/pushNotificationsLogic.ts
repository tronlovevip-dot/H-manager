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
  createdByUid?: string;
  createdAtMillis: number;
  processedAtMillis?: number;
  lastError?: string;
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
}): {
  valid: boolean;
  errors: string[];
  sanitized?: {
    title: string;
    body: string;
    targetAudience: PushTargetAudience;
    targetRoute: PortalSubRoute;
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
    },
  };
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
