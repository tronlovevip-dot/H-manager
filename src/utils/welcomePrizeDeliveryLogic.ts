import type {
  AuthSessionState,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
} from '../types/nitroFeatures';
import { maskPrizeCode } from './adminHubLogic';
import {
  DEFAULT_WELCOME_PRIZE_PROFILE,
  normalizePrizeCategory,
} from './welcomeGiftAndDeviceGuardLogic';

export interface WelcomePrizeCloudPayload {
  id: string;
  code: string;
  masked_code: string;
  prize_profile: string;
  status: 'AVAILABLE';
  assigned_to_uid: '';
  assigned_to_name: '';
  created_by_uid: string;
  created_at_millis: number;
  delivered_at_millis: 0;
}

export interface WelcomePrizeCloudSnapshotRow {
  id: string;
  status: string;
  assignedToUid: string | null;
  assignedToName: string | null;
  deliveredAtMillis: number | null;
}

/**
 * Validates and clamps a welcome prize entry to match Firestore `isValidWelcomePrizePoolDoc`.
 * Returns null if the code violates length bounds (4..64) or required identifiers are missing.
 */
export function sanitizeWelcomePrizeCloudPayload(params: {
  id: string;
  code: string;
  prizeProfile?: string | null;
  createdAtMillis: number;
  adminUid: string;
  nowMillis?: number;
}): WelcomePrizeCloudPayload | null {
  const cleanId = params.id.trim();
  const cleanAdminUid = params.adminUid.trim();
  const cleanCode = params.code.trim();
  if (!cleanId || !cleanAdminUid) return null;
  if (cleanCode.length < 4 || cleanCode.length > 64) return null;

  const fallbackNow = params.nowMillis ?? Date.now();
  const safeCreatedAt =
    typeof params.createdAtMillis === 'number' &&
    Number.isFinite(params.createdAtMillis) &&
    params.createdAtMillis > 0
      ? Math.floor(params.createdAtMillis)
      : Math.max(1, Math.floor(fallbackNow));

  const safeProfile = (
    params.prizeProfile?.trim() || DEFAULT_WELCOME_PRIZE_PROFILE
  ).slice(0, 120);

  return {
    id: cleanId,
    code: cleanCode,
    masked_code: maskPrizeCode(cleanCode).slice(0, 64),
    prize_profile: safeProfile,
    status: 'AVAILABLE',
    assigned_to_uid: '',
    assigned_to_name: '',
    created_by_uid: cleanAdminUid,
    created_at_millis: safeCreatedAt,
    delivered_at_millis: 0,
  };
}

/**
 * Preserves `unread_by_admin` on existing `chats/{uid}` documents so welcome-gift
 * transactions satisfy `firestore.rules` (`incoming().unread_by_admin == existing().unread_by_admin`).
 */
export function resolvePreservedChatUnreadCount(
  existingChatData?: Record<string, unknown> | null
): number {
  if (!existingChatData) return 0;
  const raw = existingChatData.unread_by_admin;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 0;
  return Math.floor(raw);
}

/**
 * Decides whether a failed candidate loop means genuinely empty stock (`OUT_OF_STOCK`)
 * or transient contention / network failure (`ERROR`, leaving user eligible for retry).
 */
export function decideWelcomeFallbackOutcome(params: {
  candidatesCount: number;
  hadCandidateError: boolean;
}): 'OUT_OF_STOCK' | 'ERROR' {
  if (params.candidatesCount === 0) return 'OUT_OF_STOCK';
  if (params.hadCandidateError) return 'ERROR';
  return 'ERROR';
}

/**
 * Determines whether a verified customer session should attempt automatic welcome-gift
 * recovery (for example if initial signup delivery failed transiently due to network blip).
 */
export function shouldRetryWelcomeGiftClaim(params: {
  isAdmin: boolean;
  authState: AuthSessionState;
  hasProfile: boolean;
  needsProfileCompletion: boolean;
  hasExistingDeliveryDoc: boolean;
  eligibleForWelcomeGift: boolean;
}): boolean {
  if (params.isAdmin) return false;
  if (params.authState !== 'verified') return false;
  if (!params.hasProfile || params.needsProfileCompletion) return false;
  if (params.hasExistingDeliveryDoc) return false;
  return params.eligibleForWelcomeGift;
}

/**
 * Identifies automated welcome-gift system messages in Support Chat.
 */
export function isWelcomeSystemMessage(msg: {
  id?: string | null;
  senderId?: string | null;
  isAdmin?: boolean;
}): boolean {
  if (!msg.isAdmin) return false;
  if (msg.senderId === 'system_welcome') return true;
  if (typeof msg.id === 'string' && msg.id.startsWith('welcome_')) return true;
  return false;
}

/**
 * Extracts the prize voucher code from an automated Arabic welcome-gift support message
 * (`كود الجائزة: <CODE>`) so the Support Chat UI can offer a 1-tap copy card.
 */
export function extractWelcomeGiftCodeFromMessage(
  text: string,
  meta?: { id?: string | null; senderId?: string | null; isAdmin?: boolean }
): string | null {
  if (!text) return null;
  if (meta && meta.isAdmin === false) return null;
  const match = text.match(/كود الجائزة\s*[:：]\s*([^\s\r\n]{4,64})/);
  if (!match || !match[1]) return null;
  const cleaned = match[1].trim().replace(/[.,،؛!?]+$/, '');
  if (cleaned.length < 4 || cleaned.length > 64) return null;
  return cleaned;
}

function mapCloudWelcomeStatusToLocal(
  cloudStatus: string
): PrizeVoucherStatus | null {
  const upper = cloudStatus.trim().toUpperCase();
  if (upper === 'DELIVERED') return 'DELIVERED';
  if (upper === 'DISABLED') return 'RESERVED';
  if (upper === 'AVAILABLE') return 'AVAILABLE';
  return null;
}

/**
 * Plans two-way reconciliation between Admin's local encrypted `NEW_USER_WELCOME`
 * inventory and Firestore `welcome_prize_pool`:
 * 1. Pulls cloud `DELIVERED` / `DISABLED` transitions (plus recipient UID/name/timestamp)
 *    into local records so Admin sees accurate delivered stock immediately.
 * 2. Identifies local `AVAILABLE` welcome vouchers missing from Firestore (e.g., added
 *    while offline) so they can be uploaded to `welcome_prize_pool`.
 */
export function planWelcomePrizeAdminReconciliation(params: {
  localPrizes: ReadonlyArray<PrizeVoucherRecord>;
  cloudDocs: ReadonlyArray<WelcomePrizeCloudSnapshotRow>;
}): {
  localUpdatesToApply: PrizeVoucherRecord[];
  missingLocalIdsToUpload: string[];
} {
  const cloudById = new Map<string, WelcomePrizeCloudSnapshotRow>();
  for (const row of params.cloudDocs) {
    if (row.id.trim()) {
      cloudById.set(row.id.trim(), row);
    }
  }

  const localUpdatesToApply: PrizeVoucherRecord[] = [];
  const missingLocalIdsToUpload: string[] = [];

  for (const local of params.localPrizes) {
    if (normalizePrizeCategory(local.prizeCategory) !== 'NEW_USER_WELCOME') {
      continue;
    }

    const cloud = cloudById.get(local.id);
    if (!cloud) {
      if (local.status === 'AVAILABLE') {
        missingLocalIdsToUpload.push(local.id);
      }
      continue;
    }

    const mappedCloudStatus = mapCloudWelcomeStatusToLocal(cloud.status);
    if (!mappedCloudStatus) continue;

    // Cloud DELIVERED always wins over local AVAILABLE/ASSIGNED; DISABLED maps to RESERVED over AVAILABLE.
    const shouldUpdateStatus =
      (mappedCloudStatus === 'DELIVERED' &&
        local.status !== 'DELIVERED' &&
        local.status !== 'REDEEMED') ||
      (mappedCloudStatus === 'RESERVED' && local.status === 'AVAILABLE');

    const nextAssignedUid =
      cloud.assignedToUid?.trim() || local.assignedToUid || null;
    const nextAssignedName =
      cloud.assignedToName?.trim() || local.assignedToName || null;
    const nextDeliveredAt =
      cloud.deliveredAtMillis && cloud.deliveredAtMillis > 0
        ? cloud.deliveredAtMillis
        : local.deliveredAtMillis ?? null;

    const metadataChanged =
      mappedCloudStatus === 'DELIVERED' &&
      (nextAssignedUid !== (local.assignedToUid ?? null) ||
        nextAssignedName !== (local.assignedToName ?? null) ||
        nextDeliveredAt !== (local.deliveredAtMillis ?? null));

    if (shouldUpdateStatus || metadataChanged) {
      localUpdatesToApply.push({
        ...local,
        status: shouldUpdateStatus ? mappedCloudStatus : local.status,
        assignedToUid: nextAssignedUid,
        assignedToName: nextAssignedName,
        assignedAtMillis:
          local.assignedAtMillis ??
          (mappedCloudStatus === 'DELIVERED' ? nextDeliveredAt : null),
        deliveredAtMillis: nextDeliveredAt,
      });
    }
  }

  return {
    localUpdatesToApply,
    missingLocalIdsToUpload,
  };
}
