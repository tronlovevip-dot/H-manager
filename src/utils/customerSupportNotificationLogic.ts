import type {
  ChatMessage,
  SupportInboxNotificationRecord,
} from '../types/nitroFeatures';
import { isAutomatedSystemSupportMessage } from './adminManagementLogic';
import { formatSupportNotificationActorName } from './supportProfileLogic';

export type CustomerMessageNotificationKind = 'system' | 'support';

export interface CustomerSupportNotificationPayload {
  id: string;
  kind: CustomerMessageNotificationKind;
  title: string;
  body: string;
  actorName: string;
  timestampMillis: number;
}

const NOTIFIED_IDS_STORAGE_PREFIX = 'nitro_customer_notified_support_ids_';
const MAX_PERSISTED_NOTIFIED_IDS = 120;

export const CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR = 'رسالة من نظام نيترو';
export const CUSTOMER_SUPPORT_NOTIFICATION_TITLE_AR =
  'رسالة جديدة من الدعم الفني';

/**
 * Classifies an incoming customer-facing chat message as either an automated
 * NITRO system message (welcome gift, weekly reward, prediction prize, etc.)
 * or a direct reply from MT Support.
 */
export function classifyCustomerChatMessageKind(
  message: Pick<ChatMessage, 'id' | 'senderId' | 'senderLabel' | 'category'>
): CustomerMessageNotificationKind {
  if (isAutomatedSystemSupportMessage(message)) {
    return 'system';
  }
  return 'support';
}

export function buildCustomerNotificationBodyPreview(params: {
  text?: string | null;
  mediaType?: 'IMAGE' | 'AUDIO';
  mediaDurationSeconds?: number;
}): string {
  const clean = (params.text || '').replace(/\s+/g, ' ').trim();
  if (clean.length > 0) {
    return clean.length > 160 ? `${clean.slice(0, 157)}...` : clean;
  }
  if (params.mediaType === 'IMAGE') {
    return '📷 صورة مرفقة جديدة';
  }
  if (params.mediaType === 'AUDIO') {
    const secs =
      typeof params.mediaDurationSeconds === 'number' &&
      Number.isFinite(params.mediaDurationSeconds) &&
      params.mediaDurationSeconds > 0
        ? ` (${Math.round(params.mediaDurationSeconds)} ث)`
        : '';
    return `🎤 رسالة صوتية جديدة${secs}`;
  }
  return 'لديك رسالة جديدة في صندوق الدعم.';
}

export function buildCustomerChatNotificationPayload(
  message: ChatMessage,
  supportAdminName?: string
): CustomerSupportNotificationPayload {
  const kind = classifyCustomerChatMessageKind(message);
  const customLabel = (message.senderLabel || '').trim();
  const title =
    kind === 'system'
      ? customLabel && customLabel !== 'MT'
        ? customLabel
        : CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR
      : CUSTOMER_SUPPORT_NOTIFICATION_TITLE_AR;
  const actorName =
    (message.actorName || '').trim() ||
    (kind === 'system'
      ? 'نظام نيترو'
      : formatSupportNotificationActorName(supportAdminName));

  return {
    id: message.id,
    kind,
    title,
    body: buildCustomerNotificationBodyPreview({
      text: message.text,
      mediaType: message.mediaType,
      mediaDurationSeconds: message.mediaDurationSeconds,
    }),
    actorName,
    timestampMillis: Math.max(0, Number(message.timestampMillis) || 0),
  };
}

export function buildCustomerInboxNoticeNotificationPayload(
  notice: SupportInboxNotificationRecord
): CustomerSupportNotificationPayload {
  const customTitle = (notice.titleAr || '').trim();
  const title =
    customTitle && customTitle.toUpperCase() !== 'NITRO SUPPORT'
      ? customTitle
      : CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR;

  return {
    id: `inbox_${notice.id}`,
    kind: 'system',
    title,
    body: buildCustomerNotificationBodyPreview({ text: notice.bodyAr }),
    actorName: (notice.ownerName || '').trim() || 'نظام نيترو',
    timestampMillis: Math.max(0, Number(notice.createdAtMillis) || 0),
  };
}

/**
 * Pure selector that determines which customer phone notifications should fire
 * for newly arrived support replies and system messages.
 *
 * Anti-spam guarantees:
 * - Never fires for admin sessions or unverified sessions.
 * - Suppresses alerts while the customer is actively reading the chat screen in foreground.
 * - On initial hydration (`hasHydratedBaseline === false`), only notifies messages strictly
 *   newer than `lastReadMillis` if `notifyUnreadOnBoot` is true; otherwise seeds historical IDs
 *   silently so opening the app never replays old history.
 * - Deduplicates against `alreadyNotifiedIds` so each message notifies at most once.
 */
export function selectCustomerSupportNotificationsToDispatch(params: {
  isVerifiedCustomer: boolean;
  isChatActivelyVisible: boolean;
  hasHydratedBaseline: boolean;
  chatMessages: ReadonlyArray<ChatMessage>;
  supportInboxNotices: ReadonlyArray<SupportInboxNotificationRecord>;
  lastReadMillis: number;
  alreadyNotifiedIds: ReadonlySet<string>;
  supportAdminName?: string;
}): {
  toNotify: CustomerSupportNotificationPayload[];
  allCandidateIds: string[];
} {
  const allCandidateIds: string[] = [];
  if (!params.isVerifiedCustomer) {
    return { toNotify: [], allCandidateIds };
  }

  const safeLastRead =
    Number.isFinite(params.lastReadMillis) && params.lastReadMillis > 0
      ? params.lastReadMillis
      : 0;

  const candidates: CustomerSupportNotificationPayload[] = [];

  for (const msg of params.chatMessages) {
    if (!msg?.id || !msg.isAdmin) continue;
    allCandidateIds.push(msg.id);
    if (params.alreadyNotifiedIds.has(msg.id)) continue;
    const ts = Math.max(0, Number(msg.timestampMillis) || 0);
    if (safeLastRead > 0 && ts <= safeLastRead) continue;
    candidates.push(
      buildCustomerChatNotificationPayload(msg, params.supportAdminName)
    );
  }

  for (const notice of params.supportInboxNotices) {
    if (!notice?.id) continue;
    const dedupeId = `inbox_${notice.id}`;
    allCandidateIds.push(dedupeId);
    if (notice.isRead) continue;
    if (params.alreadyNotifiedIds.has(dedupeId)) continue;
    candidates.push(buildCustomerInboxNoticeNotificationPayload(notice));
  }

  // If the customer is actively looking at the chat screen in the foreground,
  // mark candidates as seen without firing redundant phone banners.
  if (params.isChatActivelyVisible) {
    return { toNotify: [], allCandidateIds };
  }

  // On initial mount before the live baseline has settled, avoid spamming
  // legacy/historical chat messages that predate this session unless unread
  // notices exist after a known read watermark.
  if (!params.hasHydratedBaseline) {
    if (safeLastRead === 0) {
      return { toNotify: [], allCandidateIds };
    }
    const recentUnread = candidates
      .filter((c) => c.timestampMillis > safeLastRead)
      .sort((a, b) => a.timestampMillis - b.timestampMillis)
      .slice(-3);
    return { toNotify: recentUnread, allCandidateIds };
  }

  candidates.sort((a, b) => a.timestampMillis - b.timestampMillis);
  return {
    toNotify: candidates.slice(-5),
    allCandidateIds,
  };
}

export function loadPersistedNotifiedSupportIds(uid: string): Set<string> {
  if (!uid || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(
      `${NOTIFIED_IDS_STORAGE_PREFIX}${uid}`
    );
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
    );
  } catch {
    return new Set();
  }
}

export function persistNotifiedSupportIds(
  uid: string,
  ids: ReadonlySet<string>
): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const arr = Array.from(ids).slice(-MAX_PERSISTED_NOTIFIED_IDS);
    window.localStorage.setItem(
      `${NOTIFIED_IDS_STORAGE_PREFIX}${uid}`,
      JSON.stringify(arr)
    );
  } catch {
    // Ignore storage quota errors
  }
}
