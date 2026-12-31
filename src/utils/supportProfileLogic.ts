import { SUPER_ADMIN_DISPLAY_NAME } from './adminAuthLogic';

export const DEFAULT_SUPPORT_ADMIN_NAME = SUPER_ADMIN_DISPLAY_NAME;
export const SUPPORT_PROFILE_SETTING_ID = 'support_profile';

export interface SupportProfileConfig {
  displayName: string;
  updatedAtMillis: number;
}

export const DEFAULT_SUPPORT_PROFILE_CONFIG: SupportProfileConfig = {
  displayName: DEFAULT_SUPPORT_ADMIN_NAME,
  updatedAtMillis: 0,
};

/**
 * Normalizes the public Support / Admin display name (2..120 chars, collapsed whitespace),
 * falling back to `'MT'` only when empty or shorter than 2 characters.
 */
export function normalizeSupportAdminDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SUPPORT_ADMIN_NAME;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 120);
  return cleaned.length >= 2 ? cleaned : DEFAULT_SUPPORT_ADMIN_NAME;
}

/**
 * Resolves the canonical account display name for both subscribers and administrators.
 * Crucially, an administrator's saved `docFullName` or `authDisplayName` always takes
 * precedence over the default `'MT'` fallback so renaming the admin account persists.
 */
export function resolveAccountDisplayName(params: {
  docFullName?: string | null;
  authDisplayName?: string | null;
  email?: string | null;
  isAdmin?: boolean;
  fallbackAdminName?: string | null;
}): string {
  const fromDoc =
    typeof params.docFullName === 'string'
      ? params.docFullName.trim().replace(/\s+/g, ' ')
      : '';
  if (fromDoc.length > 0) return fromDoc;

  const fromAuth =
    typeof params.authDisplayName === 'string'
      ? params.authDisplayName.trim().replace(/\s+/g, ' ')
      : '';
  if (fromAuth.length > 0) return fromAuth;

  if (params.isAdmin) {
    return normalizeSupportAdminDisplayName(params.fallbackAdminName);
  }

  const email = typeof params.email === 'string' ? params.email.trim() : '';
  if (email && !email.toLowerCase().endsWith('@nitro.local')) {
    return email.split('@')[0]?.trim() || '';
  }

  return '';
}

export function parseSupportProfileDoc(raw: unknown): SupportProfileConfig {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_SUPPORT_PROFILE_CONFIG;
  }
  const data = raw as Record<string, unknown>;
  const displayName = normalizeSupportAdminDisplayName(data.display_name);
  let updatedAtMillis = 0;
  const ts = data.updated_at;
  if (
    ts &&
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    updatedAtMillis = (ts as { toMillis: () => number }).toMillis();
  } else if (typeof data.updated_at_millis === 'number' && Number.isFinite(data.updated_at_millis)) {
    updatedAtMillis = data.updated_at_millis;
  }
  return {
    displayName,
    updatedAtMillis,
  };
}

export function serializeSupportProfileDoc(displayName: string): {
  setting_id: typeof SUPPORT_PROFILE_SETTING_ID;
  display_name: string;
} {
  return {
    setting_id: SUPPORT_PROFILE_SETTING_ID,
    display_name: normalizeSupportAdminDisplayName(displayName),
  };
}

function hasAdminPrefixAr(name: string): boolean {
  return /^(?:الإدارة|إدارة|الدعم)(?:\s|$)/.test(name);
}

/**
 * Formats the admin sender label shown inside customer & admin support chat bubbles.
 * Keeps `'الإدارة MT'` for default `'MT'`, avoids duplicating prefixes if the admin's
 * custom name already begins with `'الإدارة'` / `'إدارة'` / `'الدعم'`.
 */
export function formatSupportAdminSenderLabel(displayName?: string | null): string {
  const clean = normalizeSupportAdminDisplayName(displayName);
  return hasAdminPrefixAr(clean) ? clean : `الإدارة ${clean}`;
}

export function formatSupportChatSubtitle(params: {
  displayName?: string | null;
  isCloudSynced: boolean;
}): string {
  const label = formatSupportAdminSenderLabel(params.displayName);
  return params.isCloudSynced
    ? `قناة محادثة مباشرة مع ${label}`
    : `وضع محلي · تُزامن رسائلك تلقائياً مع ${label}`;
}

export function formatSupportConnectionBadge(params: {
  isOnline: boolean;
  isCloudSynced: boolean;
  displayName?: string | null;
}): string {
  if (!params.isOnline) return 'غير متصل';
  if (!params.isCloudSynced) return 'محلي';
  return `متصل · ${normalizeSupportAdminDisplayName(params.displayName)}`;
}

export function formatSupportEmptyPrompt(displayName?: string | null): string {
  const label = formatSupportAdminSenderLabel(displayName);
  return `اكتب استفسارك حول الكروت أو الباقات وسيصل إلى مركز ${label} وتصلك الردود هنا مباشرة.`;
}

export function formatSupportNotificationActorName(displayName?: string | null): string {
  const clean = normalizeSupportAdminDisplayName(displayName);
  if (/^الدعم(?:\s|$)/.test(clean)) return clean;
  return `الدعم الفني ${clean}`;
}
