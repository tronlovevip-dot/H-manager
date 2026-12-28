import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db } from './firebaseClient';
import {
  buildWelcomeSupportMessageText,
  evaluateDeviceRegistrationGate,
  type DeviceRegistrationGateResult,
} from '../utils/welcomeGiftAndDeviceGuardLogic';
import {
  decideWelcomeFallbackOutcome,
  planWelcomePrizeAdminReconciliation,
  resolvePreservedChatUnreadCount,
  sanitizeWelcomePrizeCloudPayload,
  type WelcomePrizeCloudSnapshotRow,
} from '../utils/welcomePrizeDeliveryLogic';
import {
  saveLocalSupportMessage,
  ensureLocalSupportThreadForCustomer,
} from './db/supportStore';
import { loadLocalPrizeInventory } from './db/adminVaultStore';
import { decryptPrizeCodeLocally, putManyInStore } from './db/dbCore';
import { hashPrizeCodeSha256 } from './localNitroDb';
import { maskPrizeCode } from '../utils/adminHubLogic';
import type {
  DeviceRegistryRecord,
  PrizeVoucherStatus,
} from '../types/nitroFeatures';

export const DEVICE_REGISTRY_COLLECTION = 'device_registry';
export const WELCOME_PRIZE_POOL_COLLECTION = 'welcome_prize_pool';
export const WELCOME_PRIZE_DELIVERIES_COLLECTION = 'welcome_prize_deliveries';
export const GAME_PRIZE_POOL_COLLECTION = 'game_prize_pool';
export const PREDICTION_PRIZE_POOL_COLLECTION = 'prediction_prize_pool';

const LOCAL_DEVICE_ANCHOR_KEY = 'nitro_device_anchor_v1';
const UNIQUENESS_COLLECTION = 'uniqueness_index';

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const ts = val as Partial<Timestamp>;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback when WebCrypto unavailable in non-secure test contexts
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  const hexA = (h1 >>> 0).toString(16).padStart(8, '0');
  const hexB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hexA}${hexB}`.repeat(4).slice(0, 64);
}

function getOrCreateLocalDeviceAnchor(): string {
  if (typeof window === 'undefined') return 'nitro-ssr-fallback-anchor';
  try {
    const existing = window.localStorage.getItem(LOCAL_DEVICE_ANCHOR_KEY);
    if (existing && existing.trim().length >= 16) {
      return existing.trim();
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(LOCAL_DEVICE_ANCHOR_KEY, generated);
    return generated;
  } catch {
    return 'nitro-restricted-storage-anchor';
  }
}

/**
 * Generates a stable, privacy-preserving SHA-256 device fingerprint (64 hex chars).
 * Uses native Android hardware bridge when available, otherwise combines persistent
 * device anchor with stable environment traits.
 */
export async function getOrCreateStableDeviceHash(): Promise<string> {
  if (typeof window !== 'undefined') {
    const bridge = (
      window as unknown as {
        AndroidBridge?: { getDeviceFingerprint?: () => string };
      }
    ).AndroidBridge;
    try {
      const nativeId = bridge?.getDeviceFingerprint?.();
      if (nativeId && nativeId.trim().length >= 8) {
        return sha256Hex(`nitro:android:${nativeId.trim()}`);
      }
    } catch {
      // Fallback cleanly to web anchor
    }
  }

  const anchor = getOrCreateLocalDeviceAnchor();
  const traits =
    typeof navigator !== 'undefined' && typeof screen !== 'undefined'
      ? [
          navigator.platform || 'unknown',
          `${screen.width}x${screen.height}`,
          String(navigator.hardwareConcurrency || 0),
          Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        ].join('|')
      : 'headless';

  return sha256Hex(`nitro:web:${anchor}:${traits}`);
}

export async function fetchDeviceRegistryRecord(
  deviceHash: string,
  options?: { strictServer?: boolean }
): Promise<DeviceRegistryRecord | null> {
  const cleanHash = deviceHash.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) return null;

  const ref = doc(db, DEVICE_REGISTRY_COLLECTION, cleanHash);
  try {
    const snap = options?.strictServer
      ? await getDocFromServer(ref)
      : await getDocFromServer(ref).catch(() => getDoc(ref));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      deviceHash: cleanHash,
      activeUid: typeof d.active_uid === 'string' && d.active_uid ? d.active_uid : null,
      status: d.status === 'RELEASED' ? 'RELEASED' : 'ACTIVE',
      welcomeGiftClaimed: Boolean(d.welcome_gift_claimed),
      lastDeletedUid:
        typeof d.last_deleted_uid === 'string' && d.last_deleted_uid
          ? d.last_deleted_uid
          : null,
      updatedAtMillis: toMillis(d.updated_at),
    };
  } catch (err) {
    if (options?.strictServer) {
      throw err;
    }
    return null;
  }
}

export async function checkDeviceRegistrationEligibility(
  deviceHash: string,
  incomingUid?: string,
  options?: { strictServer?: boolean }
): Promise<{
  gate: DeviceRegistrationGateResult;
  registry: DeviceRegistryRecord | null;
}> {
  const registry = await fetchDeviceRegistryRecord(deviceHash, options);
  const gate = evaluateDeviceRegistrationGate(registry, incomingUid);
  return { gate, registry };
}

/**
 * Syncs newly added Admin NEW_USER_WELCOME prize codes into Firestore `welcome_prize_pool`
 * so any newly registered subscriber can receive a code automatically via support chat.
 */
export async function syncWelcomePrizeCodesToCloud(params: {
  entries: Array<{
    id: string;
    code: string;
    prizeProfile: string;
    createdAtMillis: number;
  }>;
}): Promise<number> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid || params.entries.length === 0) return 0;

  let synced = 0;
  // Firestore batch cap is 500 writes
  for (let offset = 0; offset < params.entries.length; offset += 400) {
    const chunk = params.entries.slice(offset, offset + 400);
    const batch = writeBatch(db);
    let chunkCount = 0;
    for (const entry of chunk) {
      const sanitized = sanitizeWelcomePrizeCloudPayload({
        id: entry.id,
        code: entry.code,
        prizeProfile: entry.prizeProfile,
        createdAtMillis: entry.createdAtMillis,
        adminUid,
      });
      if (!sanitized) continue;
      const codeHash = await hashPrizeCodeSha256(sanitized.code);
      batch.set(doc(db, WELCOME_PRIZE_POOL_COLLECTION, sanitized.id), {
        ...sanitized,
        code_hash: codeHash,
        updated_at: serverTimestamp(),
      });
      chunkCount += 1;
      synced += 1;
    }
    if (chunkCount > 0) {
      await batch.commit();
    }
  }
  return synced;
}

/**
 * Two-way reconciliation between Admin's local encrypted NEW_USER_WELCOME inventory
 * and Firestore `welcome_prize_pool`:
 * 1. Mirrors cloud DELIVERED/DISABLED statuses & recipient metadata back into local store.
 * 2. Uploads any local AVAILABLE welcome codes that were added offline and missed cloud sync.
 */
export async function reconcileWelcomePrizePoolWithAdminLocalInventory(): Promise<{
  updatedLocalCount: number;
  uploadedMissingCount: number;
}> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) return { updatedLocalCount: 0, uploadedMissingCount: 0 };

  try {
    const poolRef = collection(db, WELCOME_PRIZE_POOL_COLLECTION);
    const [localPrizes, cloudSnap] = await Promise.all([
      loadLocalPrizeInventory(),
      getDocsFromServer(poolRef).catch(() => getDocs(poolRef)),
    ]);

    const cloudDocs: WelcomePrizeCloudSnapshotRow[] = cloudSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        status: typeof data.status === 'string' ? data.status : '',
        assignedToUid:
          typeof data.assigned_to_uid === 'string' && data.assigned_to_uid.trim()
            ? data.assigned_to_uid.trim()
            : null,
        assignedToName:
          typeof data.assigned_to_name === 'string' && data.assigned_to_name.trim()
            ? data.assigned_to_name.trim()
            : null,
        deliveredAtMillis:
          typeof data.delivered_at_millis === 'number' && data.delivered_at_millis > 0
            ? data.delivered_at_millis
            : null,
      };
    });

    const plan = planWelcomePrizeAdminReconciliation({
      localPrizes,
      cloudDocs,
    });

    if (plan.localUpdatesToApply.length > 0) {
      await putManyInStore('prize_vouchers_encrypted', plan.localUpdatesToApply);
    }

    let uploadedMissingCount = 0;
    if (plan.missingLocalIdsToUpload.length > 0) {
      const localById = new Map(localPrizes.map((p) => [p.id, p]));
      const entriesToUpload: Array<{
        id: string;
        code: string;
        prizeProfile: string;
        createdAtMillis: number;
      }> = [];
      for (const id of plan.missingLocalIdsToUpload) {
        const rec = localById.get(id);
        if (!rec) continue;
        const decrypted = await decryptPrizeCodeLocally(rec.encryptedCode).catch(
          () => null
        );
        const clean = decrypted?.trim() || '';
        if (clean.length >= 4 && clean.length <= 64) {
          entriesToUpload.push({
            id: rec.id,
            code: clean,
            prizeProfile: rec.prizeProfile,
            createdAtMillis: rec.createdAtMillis,
          });
        }
      }
      if (entriesToUpload.length > 0) {
        uploadedMissingCount = await syncWelcomePrizeCodesToCloud({
          entries: entriesToUpload,
        });
      }
    }

    return {
      updatedLocalCount: plan.localUpdatesToApply.length,
      uploadedMissingCount,
    };
  } catch {
    return { updatedLocalCount: 0, uploadedMissingCount: 0 };
  }
}

export async function updateWelcomePrizeStatusInCloud(
  id: string,
  nextStatus: PrizeVoucherStatus
): Promise<void> {
  if (!id.trim()) return;
  const cloudStatus =
    nextStatus === 'AVAILABLE'
      ? 'AVAILABLE'
      : nextStatus === 'DELIVERED' || nextStatus === 'REDEEMED'
        ? 'DELIVERED'
        : 'DISABLED';
  try {
    const ref = doc(db, WELCOME_PRIZE_POOL_COLLECTION, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status: cloudStatus,
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal offline
  }
}

export async function deleteWelcomePrizeCodesFromCloud(
  ids: string[]
): Promise<void> {
  const cleanIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;
  for (const id of cleanIds) {
    try {
      await deleteDoc(doc(db, WELCOME_PRIZE_POOL_COLLECTION, id));
    } catch {
      // Ignore if code belonged strictly to GAME_PRIZE local vault
    }
  }
}

/**
 * Syncs Admin GAME_PRIZE inventory vouchers into Firestore `game_prize_pool`
 * so Match Predictions prize redemptions pull directly from the same prize vault atomically.
 */
export async function syncGamePrizeCodesToCloud(params: {
  entries: Array<{
    id: string;
    code: string;
    prizeProfile: string;
    createdAtMillis: number;
  }>;
}): Promise<number> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid || params.entries.length === 0) return 0;

  let synced = 0;
  for (let offset = 0; offset < params.entries.length; offset += 400) {
    const chunk = params.entries.slice(offset, offset + 400);
    const batch = writeBatch(db);
    let chunkCount = 0;
    for (const entry of chunk) {
      const cleanCode = entry.code.trim();
      if (cleanCode.length < 4 || cleanCode.length > 64) continue;
      const codeHash = await hashPrizeCodeSha256(cleanCode);
      batch.set(doc(db, GAME_PRIZE_POOL_COLLECTION, entry.id), {
        id: entry.id,
        code: cleanCode,
        masked_code: maskPrizeCode(cleanCode),
        code_hash: codeHash,
        prize_profile: entry.prizeProfile.trim() || 'نيترو هدية 1 جيجا · 4M',
        status: 'AVAILABLE',
        assigned_to_uid: '',
        assigned_to_name: '',
        created_by_uid: adminUid,
        created_at_millis: entry.createdAtMillis,
        delivered_at_millis: 0,
        updated_at: serverTimestamp(),
      });
      chunkCount += 1;
      synced += 1;
    }
    if (chunkCount > 0) {
      await batch.commit();
    }
  }
  return synced;
}

export async function updateGamePrizeStatusInCloud(
  id: string,
  nextStatus: PrizeVoucherStatus
): Promise<void> {
  if (!id.trim()) return;
  const cloudStatus =
    nextStatus === 'AVAILABLE'
      ? 'AVAILABLE'
      : nextStatus === 'DELIVERED' || nextStatus === 'REDEEMED'
        ? 'REWARDED'
        : 'DISABLED';
  try {
    const ref = doc(db, GAME_PRIZE_POOL_COLLECTION, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status: cloudStatus,
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal offline
  }
}

export async function deleteGamePrizeCodesFromCloud(ids: string[]): Promise<void> {
  const cleanIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;
  for (const id of cleanIds) {
    try {
      await deleteDoc(doc(db, GAME_PRIZE_POOL_COLLECTION, id));
    } catch {
      // Non-fatal if doc was not synced
    }
  }
}

/**
 * Syncs Admin PREDICTION_PRIZE inventory vouchers into Firestore `prediction_prize_pool`
 * so Match Predictions prize redemptions pull strictly from the dedicated predictions vault.
 */
export async function syncPredictionPrizeCodesToCloud(params: {
  entries: Array<{
    id: string;
    code: string;
    prizeProfile: string;
    createdAtMillis: number;
  }>;
}): Promise<number> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid || params.entries.length === 0) return 0;

  let synced = 0;
  for (let offset = 0; offset < params.entries.length; offset += 400) {
    const chunk = params.entries.slice(offset, offset + 400);
    const batch = writeBatch(db);
    let chunkCount = 0;
    for (const entry of chunk) {
      const cleanCode = entry.code.trim();
      if (cleanCode.length < 4 || cleanCode.length > 64) continue;
      const codeHash = await hashPrizeCodeSha256(cleanCode);
      batch.set(doc(db, PREDICTION_PRIZE_POOL_COLLECTION, entry.id), {
        id: entry.id,
        code: cleanCode,
        masked_code: maskPrizeCode(cleanCode),
        code_hash: codeHash,
        prize_profile: entry.prizeProfile.trim() || 'جائزة توقعات المباريات · نيترو',
        status: 'AVAILABLE',
        assigned_to_uid: '',
        assigned_to_name: '',
        created_by_uid: adminUid,
        created_at_millis: entry.createdAtMillis,
        delivered_at_millis: 0,
        updated_at: serverTimestamp(),
      });
      chunkCount += 1;
      synced += 1;
    }
    if (chunkCount > 0) {
      await batch.commit();
    }
  }
  return synced;
}

export async function updatePredictionPrizeStatusInCloud(
  id: string,
  nextStatus: PrizeVoucherStatus
): Promise<void> {
  if (!id.trim()) return;
  const cloudStatus =
    nextStatus === 'AVAILABLE'
      ? 'AVAILABLE'
      : nextStatus === 'DELIVERED' || nextStatus === 'REDEEMED'
        ? 'REWARDED'
        : 'DISABLED';
  try {
    const ref = doc(db, PREDICTION_PRIZE_POOL_COLLECTION, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status: cloudStatus,
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal offline
  }
}

export async function deletePredictionPrizeCodesFromCloud(ids: string[]): Promise<void> {
  const cleanIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;
  for (const id of cleanIds) {
    try {
      await deleteDoc(doc(db, PREDICTION_PRIZE_POOL_COLLECTION, id));
    } catch {
      // Non-fatal if doc was not synced
    }
  }
}

export interface WelcomeGiftDeliveryResult {
  delivered: boolean;
  prizeCode: string | null;
  prizeProfile: string | null;
  reason: 'DELIVERED' | 'OUT_OF_STOCK' | 'ALREADY_CLAIMED_DEVICE' | 'ALREADY_DELIVERED' | 'ERROR';
}

/**
 * Atomically claims one AVAILABLE voucher from `welcome_prize_pool` and delivers
 * an official automatic welcome support message to `chats/{uid}/messages/welcome_{uid}`.
 * Idempotent per UID via `welcome_prize_deliveries/{uid}`.
 */
export async function claimAndDeliverWelcomeGiftViaSupportChat(params: {
  uid: string;
  fullName: string;
  phone: string;
  deviceHash: string;
  eligibleForWelcomeGift: boolean;
}): Promise<WelcomeGiftDeliveryResult> {
  const { uid, fullName, phone, deviceHash, eligibleForWelcomeGift } = params;
  const safeName = fullName.trim() || 'مشترك نيترو';
  const safePhone = phone.trim();

  try {
    const deliveryRef = doc(db, WELCOME_PRIZE_DELIVERIES_COLLECTION, uid);
    const existingDelivery = await getDocFromServer(deliveryRef).catch(() =>
      getDoc(deliveryRef)
    );
    if (existingDelivery.exists()) {
      const d = existingDelivery.data() as Record<string, unknown>;
      const wasDelivered = d.status === 'DELIVERED';
      return {
        delivered: wasDelivered,
        prizeCode: typeof d.masked_code === 'string' && d.masked_code ? d.masked_code : null,
        prizeProfile:
          typeof d.prize_profile === 'string' && d.prize_profile ? d.prize_profile : null,
        reason: wasDelivered ? 'ALREADY_DELIVERED' : 'ALREADY_CLAIMED_DEVICE',
      };
    }

    const deviceRef = doc(db, DEVICE_REGISTRY_COLLECTION, deviceHash);
    const chatRef = doc(db, 'chats', uid);
    const msgRef = doc(db, 'chats', uid, 'messages', `welcome_${uid}`);

    if (!eligibleForWelcomeGift) {
      const welcomeNoCode = buildWelcomeSupportMessageText({
        fullName: safeName,
        prizeCode: null,
      });
      try {
        const existingChatSnap = await getDocFromServer(chatRef)
          .catch(() => getDoc(chatRef))
          .catch(() => null);
        const preservedUnread = resolvePreservedChatUnreadCount(
          existingChatSnap?.exists()
            ? (existingChatSnap.data() as Record<string, unknown>)
            : null
        );
        const batch = writeBatch(db);
        batch.set(deliveryRef, {
          uid,
          prize_pool_id: '',
          masked_code: '',
          prize_profile: '',
          status: 'SKIPPED_ALREADY_CLAIMED',
          device_hash: deviceHash,
          delivered_at: serverTimestamp(),
        });
        batch.set(
          chatRef,
          {
            uid,
            user_name: safeName.slice(0, 120),
            user_phone: safePhone.slice(0, 20),
            last_message: welcomeNoCode.slice(0, 200),
            updated_at: serverTimestamp(),
            unread_by_admin: preservedUnread,
          },
          { merge: true }
        );
        batch.set(msgRef, {
          sender_id: 'system_welcome',
          is_admin: true,
          text: welcomeNoCode,
          timestamp: serverTimestamp(),
        });
        await batch.commit();
      } catch {
        // Non-fatal: still mirror locally below
      }
      await mirrorWelcomeMessageLocally(uid, safeName, safePhone, welcomeNoCode);
      return {
        delivered: false,
        prizeCode: null,
        prizeProfile: null,
        reason: 'ALREADY_CLAIMED_DEVICE',
      };
    }

    // Fetch up to 5 available welcome prize candidates from server first to avoid stale cache
    const availQuery = query(
      collection(db, WELCOME_PRIZE_POOL_COLLECTION),
      where('status', '==', 'AVAILABLE'),
      limit(5)
    );
    const availSnap = await getDocsFromServer(availQuery).catch(() =>
      getDocs(availQuery)
    );

    const candidates = availSnap.docs
      .map((d) => ({
        id: d.id,
        ref: d.ref,
        data: d.data() as Record<string, unknown>,
      }))
      .sort(
        (a, b) =>
          Number(a.data.created_at_millis ?? 0) -
            Number(b.data.created_at_millis ?? 0) || a.id.localeCompare(b.id)
      );

    let hadCandidateError = false;
    for (const picked of candidates) {
      const nowMillis = Date.now();
      let outcome:
        | {
            status: 'DELIVERED' | 'ALREADY_DELIVERED' | 'ALREADY_CLAIMED_DEVICE' | 'RETRY_NEXT';
            code: string | null;
            profile: string | null;
            messageText: string;
          }
        | null = null;

      try {
        outcome = await runTransaction(db, async (tx) => {
          const [freshDelivery, freshPrize, freshDevice, freshChat] =
            await Promise.all([
              tx.get(deliveryRef),
              tx.get(picked.ref),
              tx.get(deviceRef),
              tx.get(chatRef),
            ]);

          if (freshDelivery.exists()) {
            const dd = freshDelivery.data() as Record<string, unknown>;
            return {
              status: 'ALREADY_DELIVERED' as const,
              code: String(dd.masked_code ?? ''),
              profile: String(dd.prize_profile ?? ''),
              messageText: '',
            };
          }

          if (freshDevice.exists() && freshDevice.data()?.welcome_gift_claimed === true) {
            return {
              status: 'ALREADY_CLAIMED_DEVICE' as const,
              code: null,
              profile: null,
              messageText: '',
            };
          }

          if (!freshPrize.exists() || freshPrize.data()?.status !== 'AVAILABLE') {
            return {
              status: 'RETRY_NEXT' as const,
              code: null,
              profile: null,
              messageText: '',
            };
          }

          const prizeData = freshPrize.data() as Record<string, unknown>;
          const prizeCode = String(prizeData.code ?? '').trim();
          if (prizeCode.length < 4 || prizeCode.length > 64) {
            return {
              status: 'RETRY_NEXT' as const,
              code: null,
              profile: null,
              messageText: '',
            };
          }
          const maskedCode = String(
            prizeData.masked_code ?? maskPrizeCode(prizeCode)
          ).slice(0, 64);
          const prizeProfile = String(
            prizeData.prize_profile ?? 'هدية ترحيب مستخدم جديد · نيترو'
          ).slice(0, 120);

          const messageText = buildWelcomeSupportMessageText({
            fullName: safeName,
            prizeCode,
            prizeProfile,
          });
          const preservedUnread = resolvePreservedChatUnreadCount(
            freshChat.exists()
              ? (freshChat.data() as Record<string, unknown>)
              : null
          );

          tx.update(picked.ref, {
            status: 'DELIVERED',
            assigned_to_uid: uid,
            assigned_to_name: safeName.slice(0, 120),
            delivered_at_millis: nowMillis,
            updated_at: serverTimestamp(),
          });

          tx.set(deliveryRef, {
            uid,
            prize_pool_id: picked.id,
            masked_code: maskedCode,
            prize_profile: prizeProfile,
            status: 'DELIVERED',
            device_hash: deviceHash,
            delivered_at: serverTimestamp(),
          });

          if (freshDevice.exists()) {
            tx.update(deviceRef, {
              welcome_gift_claimed: true,
              updated_at: serverTimestamp(),
            });
          }

          tx.set(
            chatRef,
            {
              uid,
              user_name: safeName.slice(0, 120),
              user_phone: safePhone.slice(0, 20),
              last_message: messageText.slice(0, 200),
              updated_at: serverTimestamp(),
              unread_by_admin: preservedUnread,
            },
            { merge: true }
          );

          tx.set(msgRef, {
            sender_id: 'system_welcome',
            is_admin: true,
            text: messageText,
            timestamp: serverTimestamp(),
          });

          return {
            status: 'DELIVERED' as const,
            code: prizeCode,
            profile: prizeProfile,
            messageText,
          };
        });
      } catch {
        // Concurrent claimer may have taken this candidate (triggering rules PERMISSION_DENIED on get/update).
        // Continue cleanly to the next candidate instead of aborting the loop.
        hadCandidateError = true;
        continue;
      }

      if (!outcome || outcome.status === 'RETRY_NEXT') {
        continue;
      }

      if (outcome.status === 'DELIVERED' && outcome.messageText) {
        await mirrorWelcomeMessageLocally(
          uid,
          safeName,
          safePhone,
          outcome.messageText
        );
        return {
          delivered: true,
          prizeCode: outcome.code,
          prizeProfile: outcome.profile,
          reason: 'DELIVERED',
        };
      }

      return {
        delivered: outcome.status === 'ALREADY_DELIVERED',
        prizeCode: outcome.code,
        prizeProfile: outcome.profile,
        reason: outcome.status,
      };
    }

    const fallbackOutcome = decideWelcomeFallbackOutcome({
      candidatesCount: candidates.length,
      hadCandidateError,
    });
    if (fallbackOutcome === 'ERROR') {
      // Do not permanently mark OUT_OF_STOCK when candidates existed but failed due to contention/network;
      // this keeps the user eligible for automatic recovery on next verified session.
      return {
        delivered: false,
        prizeCode: null,
        prizeProfile: null,
        reason: 'ERROR',
      };
    }

    // Graceful welcome message without code when welcome stock is genuinely empty
    const welcomeNoCode = buildWelcomeSupportMessageText({
      fullName: safeName,
      prizeCode: null,
    });
    try {
      const existingChatSnap = await getDocFromServer(chatRef)
        .catch(() => getDoc(chatRef))
        .catch(() => null);
      const preservedUnread = resolvePreservedChatUnreadCount(
        existingChatSnap?.exists()
          ? (existingChatSnap.data() as Record<string, unknown>)
          : null
      );
      const batch = writeBatch(db);
      batch.set(deliveryRef, {
        uid,
        prize_pool_id: '',
        masked_code: '',
        prize_profile: '',
        status: 'OUT_OF_STOCK',
        device_hash: deviceHash,
        delivered_at: serverTimestamp(),
      });
      batch.set(
        chatRef,
        {
          uid,
          user_name: safeName.slice(0, 120),
          user_phone: safePhone.slice(0, 20),
          last_message: welcomeNoCode.slice(0, 200),
          updated_at: serverTimestamp(),
          unread_by_admin: preservedUnread,
        },
        { merge: true }
      );
      batch.set(msgRef, {
        sender_id: 'system_welcome',
        is_admin: true,
        text: welcomeNoCode,
        timestamp: serverTimestamp(),
      });
      await batch.commit();
    } catch {
      // Non-fatal: still mirror locally below
    }
    await mirrorWelcomeMessageLocally(uid, safeName, safePhone, welcomeNoCode);
    return {
      delivered: false,
      prizeCode: null,
      prizeProfile: null,
      reason: 'OUT_OF_STOCK',
    };
  } catch {
    return {
      delivered: false,
      prizeCode: null,
      prizeProfile: null,
      reason: 'ERROR',
    };
  }
}

/**
 * Idempotent verified-session recovery: if a newly registered user's initial welcome
 * gift delivery failed transiently (network blip or concurrent contention), no
 * `welcome_prize_deliveries/{uid}` doc exists yet. This helper checks that doc first
 * (1 cheap read) and retries delivery automatically if the device is still eligible.
 */
export async function ensurePendingWelcomeGiftDeliveredIfEligible(params: {
  uid: string;
  fullName: string;
  phone: string;
  deviceHash?: string | null;
}): Promise<WelcomeGiftDeliveryResult | null> {
  const cleanUid = params.uid.trim();
  if (!cleanUid) return null;

  try {
    const deliveryRef = doc(db, WELCOME_PRIZE_DELIVERIES_COLLECTION, cleanUid);
    const existingDelivery = await getDocFromServer(deliveryRef).catch(() =>
      getDoc(deliveryRef)
    );
    if (existingDelivery.exists()) {
      return null;
    }

    const candidateHash = params.deviceHash?.trim().toLowerCase() || '';
    const resolvedHash = /^[0-9a-f]{64}$/.test(candidateHash)
      ? candidateHash
      : await getOrCreateStableDeviceHash();

    const { gate } = await checkDeviceRegistrationEligibility(
      resolvedHash,
      cleanUid
    );

    return await claimAndDeliverWelcomeGiftViaSupportChat({
      uid: cleanUid,
      fullName: params.fullName,
      phone: params.phone,
      deviceHash: resolvedHash,
      eligibleForWelcomeGift: gate.eligibleForWelcomeGift,
    });
  } catch {
    return null;
  }
}

async function mirrorWelcomeMessageLocally(
  uid: string,
  fullName: string,
  phone: string,
  text: string
): Promise<void> {
  try {
    await ensureLocalSupportThreadForCustomer({
      uid,
      userName: fullName,
      userPhone: phone,
    });
    await saveLocalSupportMessage({
      threadUid: uid,
      userName: fullName,
      userPhone: phone,
      message: {
        id: `welcome_${uid}`,
        senderId: 'system_welcome',
        isAdmin: true,
        text,
        timestampMillis: Date.now(),
        deliveryStatus: 'DELIVERED',
        syncState: 'SYNCED',
      },
      incrementUnreadForAdmin: false,
      queueForSync: false,
    });
  } catch {
    // Non-fatal local cache mirror
  }
}

async function computeUniquenessDocId(
  kind: 'name' | 'phone',
  normalizedValue: string
): Promise<string> {
  const hash = await sha256Hex(normalizedValue.trim().toLowerCase());
  return `${kind}_${hash}`;
}

/**
 * Permanently deletes a customer's Firestore profile, subcollections, uniqueness index
 * entries (name & phone), and RELEASES their device_registry lock so if they register
 * a new account later from the same device, they are NOT blocked and NOT flagged as
 * multi-account.
 */
export async function permanentlyDeleteCustomerAndReleaseDevice(params: {
  uid: string;
  fullName?: string;
  phone?: string;
  deviceHash?: string | null;
}): Promise<{ releasedDeviceHash: string | null; cloudDeleted: boolean }> {
  const cleanUid = params.uid.trim();
  if (!cleanUid) return { releasedDeviceHash: null, cloudDeleted: false };

  let resolvedName = params.fullName?.trim() || '';
  let resolvedPhone = params.phone?.trim() || '';
  let resolvedDeviceHash = params.deviceHash?.trim().toLowerCase() || '';

  try {
    const userRef = doc(db, 'users', cleanUid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const u = userSnap.data() as Record<string, unknown>;
      if (!resolvedName && typeof u.full_name === 'string') {
        resolvedName = u.full_name.trim();
      }
      if (!resolvedPhone && typeof u.phone === 'string') {
        resolvedPhone = u.phone.trim();
      }
      if (!resolvedDeviceHash && typeof u.device_hash === 'string') {
        resolvedDeviceHash = u.device_hash.trim().toLowerCase();
      }
    }

    // 1. Delete user subcollections (daily_usage, vouchers, wifi_devices, app_usage_inbox, support_inbox)
    const [usageSnap, voucherSnap, wifiSnap, appUsageInboxSnap, supportInboxSnap] =
      await Promise.all([
        getDocs(collection(db, 'users', cleanUid, 'daily_usage')).catch(() => null),
        getDocs(collection(db, 'users', cleanUid, 'vouchers')).catch(() => null),
        getDocs(collection(db, 'users', cleanUid, 'wifi_devices')).catch(() => null),
        getDocs(collection(db, 'users', cleanUid, 'app_usage_inbox')).catch(() => null),
        getDocs(collection(db, 'users', cleanUid, 'support_inbox')).catch(() => null),
      ]);
    for (const snap of [
      usageSnap,
      voucherSnap,
      wifiSnap,
      appUsageInboxSnap,
      supportInboxSnap,
    ]) {
      if (!snap) continue;
      for (const item of snap.docs) {
        await deleteDoc(item.ref).catch(() => undefined);
      }
    }
    await import('./customerAppUsageService')
      .then((m) => m.deleteLocalCustomerAppUsageRecord(cleanUid))
      .catch(() => undefined);

    // 2. Delete user profile document permanently
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }

    // 3. Free uniqueness_index entries for name & phone so re-registration is allowed
    if (resolvedName) {
      const nameDocId = await computeUniquenessDocId(
        'name',
        resolvedName.replace(/\s+/g, ' ').trim()
      );
      const nameRef = doc(db, UNIQUENESS_COLLECTION, nameDocId);
      const nameSnap = await getDoc(nameRef).catch(() => null);
      if (nameSnap?.exists() && nameSnap.data()?.uid === cleanUid) {
        await deleteDoc(nameRef).catch(() => undefined);
      }
    }
    if (resolvedPhone) {
      const phoneDocId = await computeUniquenessDocId('phone', resolvedPhone);
      const phoneRef = doc(db, UNIQUENESS_COLLECTION, phoneDocId);
      const phoneSnap = await getDoc(phoneRef).catch(() => null);
      if (phoneSnap?.exists() && phoneSnap.data()?.uid === cleanUid) {
        await deleteDoc(phoneRef).catch(() => undefined);
      }
    }

    // 4. Release device_registry lock (ACTIVE -> RELEASED, active_uid -> null)
    let releasedDeviceHash: string | null = null;
    if (/^[0-9a-f]{64}$/.test(resolvedDeviceHash)) {
      const devRef = doc(db, DEVICE_REGISTRY_COLLECTION, resolvedDeviceHash);
      const devSnap = await getDoc(devRef).catch(() => null);
      if (devSnap?.exists()) {
        const currentActiveUid = devSnap.data()?.active_uid;
        if (!currentActiveUid || currentActiveUid === cleanUid) {
          await setDoc(
            devRef,
            {
              device_hash: resolvedDeviceHash,
              active_uid: '',
              status: 'RELEASED',
              welcome_gift_claimed: Boolean(devSnap.data()?.welcome_gift_claimed),
              last_deleted_uid: cleanUid,
              updated_at: serverTimestamp(),
            },
            { merge: true }
          );
          releasedDeviceHash = resolvedDeviceHash;
        }
      }
    } else {
      // Fallback query if device_hash wasn't cached on local customer row
      const devQuery = await getDocs(
        query(
          collection(db, DEVICE_REGISTRY_COLLECTION),
          where('active_uid', '==', cleanUid),
          limit(5)
        )
      ).catch(() => null);
      if (devQuery) {
        for (const d of devQuery.docs) {
          await updateDoc(d.ref, {
            active_uid: '',
            status: 'RELEASED',
            last_deleted_uid: cleanUid,
            updated_at: serverTimestamp(),
          }).catch(() => undefined);
          releasedDeviceHash = d.id;
        }
      }
    }

    return { releasedDeviceHash, cloudDeleted: true };
  } catch {
    return { releasedDeviceHash: null, cloudDeleted: false };
  }
}
