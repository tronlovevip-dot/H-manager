import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  MultiUseIncidentRecord,
  SupportInboxNotificationRecord,
  VoucherGuardAccountUsageRecord,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../types/nitroFeatures';
import {
  buildSupportInboxNotice,
  computeDeterministicVoucherHashHex16,
  findMatchingActiveBlock,
  isSelfMultiUseIncident,
  multiUseActionStatusLabelAr,
  normalizeVoucherCodeForGuard,
} from '../utils/multiUseProtectionLogic';
import { sha256Hex16WebCrypto } from '../utils/nitroCardsCrypto';
import { maskUsedVoucherCode } from '../utils/usageReorgLogic';
import { AndroidBridge } from '../utils/androidBridge';
import {
  PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS,
  REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS,
  withFastTimeout,
} from '../utils/hotspotLoginFlowLogic';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import {
  deleteLocalMultiUseBlock,
  deleteLocalMultiUseIncident,
  deleteLocalSupportInboxNotice,
  getOrCreateLocalDeviceId,
  loadLocalMultiUseBlocks,
  loadLocalMultiUseIncidents,
  loadLocalSupportInboxNotices,
  saveLocalMultiUseBlock,
  saveLocalMultiUseIncident,
  saveLocalSupportInboxNotice,
} from './localNitroDb';

const VOUCHER_GUARDS_COLLECTION = 'voucher_guards';

export async function computeCanonicalVoucherHash(
  rawCode: string
): Promise<string> {
  const norm = normalizeVoucherCodeForGuard(rawCode);
  if (!norm) return '0000000000000000';
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      return await sha256Hex16WebCrypto(norm);
    } catch {
      return computeDeterministicVoucherHashHex16(norm);
    }
  }
  return computeDeterministicVoucherHashHex16(norm);
}

function mapGuardDoc(
  data: Record<string, unknown>,
  docId: string
): VoucherGuardRecord {
  return {
    voucherHash: String(data.voucher_hash ?? docId),
    maskedCode: String(data.masked_code ?? '••••'),
    ownerUid: String(data.owner_uid ?? ''),
    ownerName: String(data.owner_name ?? 'صاحب البطاقة'),
    firstClaimedAtMillis: Number(data.first_claimed_at_millis ?? 0),
    updatedAtMillis: Number(data.updated_at_millis ?? 0),
    activeSessionId: String(data.active_session_id ?? ''),
    activeActorUid: String(data.active_actor_uid ?? ''),
    activeActorName: String(data.active_actor_name ?? ''),
  };
}

function mapGuardSessionDoc(
  data: Record<string, unknown>,
  docId: string
): VoucherGuardSessionRecord {
  const rawStatus = String(data.status ?? 'ACTIVE');
  const status: VoucherGuardSessionRecord['status'] =
    rawStatus === 'LOGGED_OUT' ||
    rawStatus === 'KICKED_BY_OWNER' ||
    rawStatus === 'BLOCKED'
      ? rawStatus
      : 'ACTIVE';
  return {
    sessionId: String(data.session_id ?? docId),
    voucherHash: String(data.voucher_hash ?? ''),
    actorUid: String(data.actor_uid ?? ''),
    actorName: String(data.actor_name ?? 'مستخدم'),
    deviceId: String(data.device_id ?? ''),
    status,
    startedAtMillis: Number(data.started_at_millis ?? 0),
    lastSeenAtMillis: Number(data.last_seen_at_millis ?? 0),
    endedAtMillis:
      typeof data.ended_at_millis === 'number' ? data.ended_at_millis : null,
    kickedByUid:
      typeof data.kicked_by_uid === 'string' ? data.kicked_by_uid : null,
    kickedByName:
      typeof data.kicked_by_name === 'string' ? data.kicked_by_name : null,
  };
}

function mapGuardBlockDoc(
  data: Record<string, unknown>,
  docId: string
): VoucherGuardBlockRecord {
  return {
    id: String(data.id ?? docId),
    voucherHash: String(data.voucher_hash ?? ''),
    maskedCode: String(data.masked_code ?? '••••'),
    blockedActorUid: String(data.blocked_actor_uid ?? ''),
    blockedActorName: String(data.blocked_actor_name ?? 'مستخدم'),
    blockedDeviceId: String(data.blocked_device_id ?? ''),
    blockedByUid: String(data.blocked_by_uid ?? ''),
    blockedByName: String(data.blocked_by_name ?? 'صاحب البطاقة'),
    isActive: Boolean(data.is_active),
    createdAtMillis: Number(data.created_at_millis ?? 0),
    unblockedAtMillis:
      typeof data.unblocked_at_millis === 'number'
        ? data.unblocked_at_millis
        : null,
  };
}

function mapGuardUsageDoc(
  data: Record<string, unknown>,
  docId: string
): VoucherGuardAccountUsageRecord {
  return {
    uid: String(data.uid ?? docId),
    voucherHash: String(data.voucher_hash ?? ''),
    accountName: String(data.account_name ?? 'حساب مشترك'),
    bytesUsed: Math.max(0, Number(data.bytes_used ?? 0)),
    secondsUsed: Math.max(0, Number(data.seconds_used ?? 0)),
    remainBytes: Math.max(0, Number(data.remain_bytes ?? 0)),
    sessionsCount: Math.max(0, Number(data.sessions_count ?? 0)),
    lastUsedAtMillis: Number(data.last_used_at_millis ?? 0),
    updatedAtMillis: Number(data.updated_at_millis ?? 0),
  };
}

function mapSupportInboxDoc(
  data: Record<string, unknown>,
  docId: string
): SupportInboxNotificationRecord {
  const rawKind = String(data.kind ?? 'MULTI_USE_KICKED');
  const kind: SupportInboxNotificationRecord['kind'] =
    rawKind === 'MULTI_USE_BLOCKED' || rawKind === 'MULTI_USE_BLOCK_DENIED'
      ? rawKind
      : 'MULTI_USE_KICKED';
  return {
    id: String(data.id ?? docId),
    recipientUid: String(data.recipient_uid ?? ''),
    kind,
    titleAr: String(data.title_ar ?? 'NITRO SUPPORT'),
    bodyAr: String(data.body_ar ?? ''),
    voucherHash: String(data.voucher_hash ?? ''),
    maskedCode: String(data.masked_code ?? '••••'),
    ownerUid: String(data.owner_uid ?? ''),
    ownerName: String(data.owner_name ?? 'صاحب البطاقة'),
    createdAtMillis: Number(data.created_at_millis ?? 0),
    isRead: Boolean(data.is_read),
  };
}

export async function dispatchSupportInboxNotice(
  notice: SupportInboxNotificationRecord
): Promise<void> {
  await saveLocalSupportInboxNotice(notice);
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || !notice.recipientUid) return;

  const path = `users/${notice.recipientUid}/support_inbox/${notice.id}`;
  try {
    await setDoc(doc(db, 'users', notice.recipientUid, 'support_inbox', notice.id), {
      id: notice.id,
      recipient_uid: notice.recipientUid,
      kind: notice.kind,
      title_ar: notice.titleAr,
      body_ar: notice.bodyAr,
      voucher_hash: notice.voucherHash,
      masked_code: notice.maskedCode,
      owner_uid: notice.ownerUid,
      owner_name: notice.ownerName,
      created_at_millis: notice.createdAtMillis,
      is_read: false,
      created_at: serverTimestamp(),
    });
  } catch {
    // Local delivery already saved; cloud write best-effort for online verified accounts
    void path;
  }
}

export async function checkPreLoginVoucherBlock(params: {
  voucherCode: string;
  actorUid: string;
  actorName: string;
}): Promise<{
  blocked: boolean;
  blockRecord: VoucherGuardBlockRecord | null;
  denialMessageAr: string | null;
  supportNotice: SupportInboxNotificationRecord | null;
}> {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  if (!normCode) {
    return {
      blocked: false,
      blockRecord: null,
      denialMessageAr: null,
      supportNotice: null,
    };
  }
  const voucherHash = await computeCanonicalVoucherHash(normCode);
  const deviceId = await getOrCreateLocalDeviceId().catch(() => 'web_device');

  const localBlocks = await loadLocalMultiUseBlocks();

  // Merge native Android SharedPreferences blocks persisted by background FCM FORCE_BLOCK
  AndroidBridge.clearExpiredLocalVoucherBlocks();
  const nativeRawBlocks = AndroidBridge.getLocalVoucherBlocks();
  const nativeBlocks: VoucherGuardBlockRecord[] = nativeRawBlocks
    .filter((entry) => {
      const h = entry.voucherHash.toLowerCase();
      return (
        h === voucherHash ||
        (h.length === 64 && voucherHash.length === 16 && h.startsWith(voucherHash))
      );
    })
    .map((entry) => ({
      id: `native_${entry.voucherHash}_${entry.blockedUid || deviceId}`,
      voucherHash,
      maskedCode: maskUsedVoucherCode(normCode),
      blockedActorUid: entry.blockedUid || params.actorUid,
      blockedActorName: params.actorName || 'مستخدم',
      blockedDeviceId: entry.blockedDeviceHash || deviceId,
      blockedByUid: 'native_owner_block',
      blockedByName: entry.blockedByName || 'صاحب البطاقة',
      isActive: true,
      createdAtMillis: entry.blockedAtMillis || Date.now(),
      unblockedAtMillis: null,
    }));

  // 1) Instant offline check against local IndexedDB + native SharedPreferences FCM blocks (<5ms)
  const instantLocalMatch = findMatchingActiveBlock({
    blocks: [...localBlocks, ...nativeBlocks],
    voucherHash,
    actorUid: params.actorUid,
    deviceId,
  });

  let matched = instantLocalMatch;

  // 2) Best-effort bounded cloud block check (capped so captive portals without WAN never stall login)
  if (
    !matched &&
    auth.currentUser &&
    auth.currentUser.emailVerified &&
    (typeof navigator === 'undefined' || navigator.onLine !== false)
  ) {
    try {
      const snap = await withFastTimeout(
        getDocs(
          query(
            collection(db, VOUCHER_GUARDS_COLLECTION, voucherHash, 'blocks'),
            limit(20)
          )
        ),
        PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS,
        null
      );
      if (snap) {
        const cloudBlocks: VoucherGuardBlockRecord[] = snap.docs.map((d) =>
          mapGuardBlockDoc(d.data() as Record<string, unknown>, d.id)
        );
        for (const blk of cloudBlocks) {
          void saveLocalMultiUseBlock(blk);
        }
        matched = findMatchingActiveBlock({
          blocks: [...cloudBlocks, ...localBlocks, ...nativeBlocks],
          voucherHash,
          actorUid: params.actorUid,
          deviceId,
        });
      }
    } catch {
      // Offline or unowned/unavailable; rely on local & native blocks cache
    }
  }

  const cleanActorUid = (params.actorUid || '').trim();
  if (!matched) {
    return {
      blocked: false,
      blockRecord: null,
      denialMessageAr: null,
      supportNotice: null,
    };
  }
  const isSelfBlock =
    Boolean(cleanActorUid) &&
    (matched.blockedByUid || '').trim() === cleanActorUid &&
    (matched.blockedActorUid || '').trim() === cleanActorUid;

  if (isSelfBlock) {
    return {
      blocked: false,
      blockRecord: null,
      denialMessageAr: null,
      supportNotice: null,
    };
  }

  const notice = buildSupportInboxNotice({
    kind: 'MULTI_USE_BLOCK_DENIED',
    recipientUid: cleanActorUid,
    ownerUid: matched.blockedByUid,
    ownerName: matched.blockedByName,
    voucherHash,
    voucherCode: normCode,
  });

  await dispatchSupportInboxNotice(notice);

  return {
    blocked: true,
    blockRecord: matched,
    denialMessageAr: notice.bodyAr,
    supportNotice: notice,
  };
}

export async function registerVoucherGuardAndSession(params: {
  voucherCode: string;
  actorUid: string;
  actorName: string;
  sessionId: string;
}): Promise<{
  voucherHash: string;
  guard: VoucherGuardRecord | null;
}> {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  const voucherHash = await computeCanonicalVoucherHash(normCode);
  const cleanActorUid = (params.actorUid || '').trim();
  if (
    !normCode ||
    !cleanActorUid ||
    !auth.currentUser ||
    !auth.currentUser.emailVerified
  ) {
    return { voucherHash, guard: null };
  }

  const deviceId = await getOrCreateLocalDeviceId().catch(() => 'web_device');
  const now = Date.now();
  const maskedCode = maskUsedVoucherCode(normCode);
  const safeActorName = (params.actorName || '').trim() || 'مشترك نيترو';
  const guardRef = doc(db, VOUCHER_GUARDS_COLLECTION, voucherHash);
  const sessionRef = doc(
    db,
    VOUCHER_GUARDS_COLLECTION,
    voucherHash,
    'sessions',
    params.sessionId
  );

  let resolvedGuard: VoucherGuardRecord | null = null;
  try {
    const existingSnap = await getDoc(guardRef);
    if (!existingSnap.exists()) {
      await setDoc(guardRef, {
        voucher_hash: voucherHash,
        masked_code: maskedCode,
        owner_uid: cleanActorUid,
        owner_name: safeActorName,
        first_claimed_at_millis: now,
        updated_at_millis: now,
        active_session_id: params.sessionId,
        active_actor_uid: cleanActorUid,
        active_actor_name: safeActorName,
        updated_at: serverTimestamp(),
      });
      resolvedGuard = {
        voucherHash,
        maskedCode,
        ownerUid: cleanActorUid,
        ownerName: safeActorName,
        firstClaimedAtMillis: now,
        updatedAtMillis: now,
        activeSessionId: params.sessionId,
        activeActorUid: cleanActorUid,
        activeActorName: safeActorName,
      };
    } else {
      const existingGuard = mapGuardDoc(
        existingSnap.data() as Record<string, unknown>,
        existingSnap.id
      );
      await updateDoc(guardRef, {
        active_session_id: params.sessionId,
        active_actor_uid: cleanActorUid,
        active_actor_name: safeActorName,
        updated_at_millis: now,
        updated_at: serverTimestamp(),
      });
      resolvedGuard = {
        ...existingGuard,
        ownerUid: (existingGuard.ownerUid || '').trim(),
        activeSessionId: params.sessionId,
        activeActorUid: cleanActorUid,
        activeActorName: safeActorName,
        updatedAtMillis: now,
      };
    }

    await setDoc(sessionRef, {
      session_id: params.sessionId,
      voucher_hash: voucherHash,
      actor_uid: cleanActorUid,
      actor_name: safeActorName,
      device_id: deviceId,
      status: 'ACTIVE',
      started_at_millis: now,
      last_seen_at_millis: now,
      ended_at_millis: null,
      kicked_by_uid: null,
      kicked_by_name: null,
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-blocking: hotspot login already verified; guard sync retries on next poll
  }

  return { voucherHash, guard: resolvedGuard };
}

export async function syncAccountVoucherUsageToGuard(params: {
  voucherCode: string;
  uid: string;
  accountName: string;
  bytesUsed: number;
  secondsUsed: number;
  remainBytes: number;
  sessionsCount: number;
  lastUsedAtMillis: number;
}): Promise<void> {
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  if (!normCode || !auth.currentUser || !auth.currentUser.emailVerified) return;
  if (auth.currentUser.uid !== params.uid) return;

  const voucherHash = await computeCanonicalVoucherHash(normCode);
  const now = Date.now();
  const usageRef = doc(
    db,
    VOUCHER_GUARDS_COLLECTION,
    voucherHash,
    'usages',
    params.uid
  );

  try {
    await setDoc(
      usageRef,
      {
        uid: params.uid,
        voucher_hash: voucherHash,
        account_name: (params.accountName || '').trim() || 'حساب مشترك',
        bytes_used: Math.max(0, Math.floor(params.bytesUsed)),
        seconds_used: Math.max(0, Math.floor(params.secondsUsed)),
        remain_bytes: Math.max(0, Math.floor(params.remainBytes)),
        sessions_count: Math.max(0, Math.floor(params.sessionsCount)),
        last_used_at_millis: Math.max(0, Math.floor(params.lastUsedAtMillis)),
        updated_at_millis: now,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Ignore transient offline sync failures
  }
}

export async function fetchVoucherGuardContextByHash(
  voucherHash: string
): Promise<{
  voucherHash: string;
  guard: VoucherGuardRecord | null;
  accountUsages: VoucherGuardAccountUsageRecord[];
}> {
  const cleanHash = (voucherHash || '').trim().toLowerCase();
  if (
    !cleanHash ||
    !auth.currentUser ||
    !auth.currentUser.emailVerified ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return { voucherHash: cleanHash, guard: null, accountUsages: [] };
  }

  try {
    const fetched = await withFastTimeout(
      Promise.all([
        getDoc(doc(db, VOUCHER_GUARDS_COLLECTION, cleanHash)),
        getDocs(
          query(
            collection(db, VOUCHER_GUARDS_COLLECTION, cleanHash, 'usages'),
            limit(20)
          )
        ),
      ]),
      REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS,
      null
    );
    if (!fetched) {
      return { voucherHash: cleanHash, guard: null, accountUsages: [] };
    }
    const [guardSnap, usagesSnap] = fetched;

    return {
      voucherHash: cleanHash,
      guard: guardSnap.exists()
        ? mapGuardDoc(guardSnap.data() as Record<string, unknown>, guardSnap.id)
        : null,
      accountUsages: usagesSnap.docs.map((d) =>
        mapGuardUsageDoc(d.data() as Record<string, unknown>, d.id)
      ),
    };
  } catch {
    return { voucherHash: cleanHash, guard: null, accountUsages: [] };
  }
}

export async function fetchVoucherGuardContextForAnalysis(
  voucherCode: string
): Promise<{
  voucherHash: string;
  guard: VoucherGuardRecord | null;
  accountUsages: VoucherGuardAccountUsageRecord[];
}> {
  const normCode = normalizeVoucherCodeForGuard(voucherCode);
  const voucherHash = await computeCanonicalVoucherHash(normCode);
  if (!normCode) {
    return { voucherHash, guard: null, accountUsages: [] };
  }
  return fetchVoucherGuardContextByHash(voucherHash);
}

export async function markGuardSessionLoggedOut(params: {
  voucherCode: string;
  sessionId: string;
}): Promise<void> {
  if (!params.sessionId || !auth.currentUser || !auth.currentUser.emailVerified) {
    return;
  }
  const normCode = normalizeVoucherCodeForGuard(params.voucherCode);
  if (!normCode) return;
  const voucherHash = await computeCanonicalVoucherHash(normCode);
  const now = Date.now();
  try {
    await updateDoc(
      doc(
        db,
        VOUCHER_GUARDS_COLLECTION,
        voucherHash,
        'sessions',
        params.sessionId
      ),
      {
        status: 'LOGGED_OUT',
        last_seen_at_millis: now,
        ended_at_millis: now,
        updated_at: serverTimestamp(),
      }
    );
  } catch {
    // Ignore if session doc wasn't created or user offline
  }
}

export async function executeOwnerMultiUseAction(params: {
  action: 'DISMISSED' | 'ALLOWED' | 'KICKED' | 'BLOCKED' | 'UNBLOCKED';
  incident: MultiUseIncidentRecord;
  ownerUid: string;
  ownerName: string;
}): Promise<{
  incidents: MultiUseIncidentRecord[];
  blocks: VoucherGuardBlockRecord[];
  deniedByOwnership?: boolean;
  errorAr?: string;
}> {
  const now = Math.floor(Date.now());
  const { action, incident, ownerUid, ownerName } = params;
  const effectiveOwnerUid = (auth.currentUser?.uid || ownerUid || '').trim();
  const incidentOwnerUid = (incident.ownerUid || '').trim();
  const otherActorUid = (incident.otherActorUid || '').trim();
  const safeOwnerName = ((ownerName || '').trim() || 'صاحب البطاقة').slice(0, 120);

  // Never allow recording, kicking, blocking, or notifying the owner's own account
  if (
    isSelfMultiUseIncident({ ownerUid: effectiveOwnerUid, otherActorUid }) ||
    isSelfMultiUseIncident(incident)
  ) {
    if (incident.id) {
      await deleteLocalMultiUseIncident(incident.id).catch(() => undefined);
    }
    const [incidents, blocks] = await Promise.all([
      loadLocalMultiUseIncidents(),
      loadLocalMultiUseBlocks(),
    ]);
    return {
      incidents: incidents.filter(
        (item) =>
          (item.ownerUid || '').trim() === effectiveOwnerUid &&
          !isSelfMultiUseIncident(item)
      ),
      blocks: blocks.filter(
        (item) =>
          (item.blockedByUid || '').trim() === effectiveOwnerUid &&
          (item.blockedActorUid || '').trim() !== effectiveOwnerUid
      ),
    };
  }

  // Guard against stale/cross-account local incidents where the signed-in account is not the voucher owner
  if (
    action !== 'DISMISSED' &&
    incidentOwnerUid &&
    effectiveOwnerUid &&
    incidentOwnerUid !== effectiveOwnerUid
  ) {
    const [incidents, blocks] = await Promise.all([
      loadLocalMultiUseIncidents(),
      loadLocalMultiUseBlocks(),
    ]);
    return {
      incidents: incidents.filter(
        (item) => (item.ownerUid || '').trim() === effectiveOwnerUid
      ),
      blocks: blocks.filter(
        (item) => (item.blockedByUid || '').trim() === effectiveOwnerUid
      ),
      deniedByOwnership: true,
      errorAr: 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مملوكة لحساب آخر.',
    };
  }

  let cloudOwnerVerified = false;
  if (
    action !== 'DISMISSED' &&
    auth.currentUser &&
    auth.currentUser.emailVerified &&
    incident.voucherHash
  ) {
    try {
      const guardSnap = await getDoc(
        doc(db, VOUCHER_GUARDS_COLLECTION, incident.voucherHash)
      );
      if (guardSnap.exists()) {
        const cloudOwnerUid = String(guardSnap.data()?.owner_uid ?? '').trim();
        if (cloudOwnerUid && cloudOwnerUid !== effectiveOwnerUid) {
          const [incidents, blocks] = await Promise.all([
            loadLocalMultiUseIncidents(),
            loadLocalMultiUseBlocks(),
          ]);
          return {
            incidents: incidents.filter(
              (item) => (item.ownerUid || '').trim() === effectiveOwnerUid
            ),
            blocks: blocks.filter(
              (item) => (item.blockedByUid || '').trim() === effectiveOwnerUid
            ),
            deniedByOwnership: true,
            errorAr: 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مسجلة باسم مالك آخر.',
          };
        }
        cloudOwnerVerified = cloudOwnerUid === effectiveOwnerUid;
      }
    } catch {
      // Offline or transient read failure; keep local state consistent
    }
  }

  const nextIncident: MultiUseIncidentRecord = {
    ...incident,
    ownerUid: effectiveOwnerUid || incidentOwnerUid,
    otherActorUid,
    actionTaken: action,
    statusLabelAr: multiUseActionStatusLabelAr(action),
    resolvedAtMillis: now,
    isRead: action !== 'DISMISSED',
  };

  if (action === 'KICKED' || action === 'BLOCKED') {
    if (
      cloudOwnerVerified &&
      auth.currentUser &&
      auth.currentUser.emailVerified &&
      incident.sessionId
    ) {
      const sessionPath = `voucher_guards/${incident.voucherHash}/sessions/${incident.sessionId}`;
      const sessionRef = doc(
        db,
        VOUCHER_GUARDS_COLLECTION,
        incident.voucherHash,
        'sessions',
        incident.sessionId
      );
      const nextStatus = action === 'KICKED' ? 'KICKED_BY_OWNER' : 'BLOCKED';
      let attemptedOp = OperationType.UPDATE;
      try {
        const existingSnap = await getDoc(sessionRef);
        if (existingSnap.exists()) {
          attemptedOp = OperationType.UPDATE;
          await updateDoc(sessionRef, {
            status: nextStatus,
            ended_at_millis: now,
            last_seen_at_millis: now,
            kicked_by_uid: effectiveOwnerUid,
            kicked_by_name: safeOwnerName,
            updated_at: serverTimestamp(),
          });
        } else if (otherActorUid) {
          attemptedOp = OperationType.CREATE;
          const safeStartedAt =
            Number.isFinite(incident.detectedAtMillis) && incident.detectedAtMillis > 0
              ? Math.floor(incident.detectedAtMillis)
              : now;
          await setDoc(sessionRef, {
            session_id: incident.sessionId,
            voucher_hash: incident.voucherHash,
            actor_uid: otherActorUid,
            actor_name: ((incident.otherActorName || '').trim() || 'مستخدم آخر').slice(0, 120),
            device_id: (incident.otherDeviceId || '').slice(0, 128),
            status: nextStatus,
            started_at_millis: safeStartedAt,
            last_seen_at_millis: now,
            ended_at_millis: now,
            kicked_by_uid: effectiveOwnerUid,
            kicked_by_name: safeOwnerName,
            updated_at: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, attemptedOp, sessionPath);
      }
    }

    if (cloudOwnerVerified && otherActorUid && otherActorUid !== effectiveOwnerUid) {
      const notice = buildSupportInboxNotice({
        kind: action === 'KICKED' ? 'MULTI_USE_KICKED' : 'MULTI_USE_BLOCKED',
        recipientUid: otherActorUid,
        ownerUid: effectiveOwnerUid,
        ownerName: safeOwnerName,
        voucherHash: incident.voucherHash,
        voucherCode: incident.voucherCode,
        nowMillis: now,
      });
      await dispatchSupportInboxNotice(notice);
    }
  }

  if (
    (action === 'BLOCKED' || action === 'UNBLOCKED' || action === 'ALLOWED') &&
    otherActorUid &&
    otherActorUid !== effectiveOwnerUid
  ) {
    const blockId = `blk_${incident.voucherHash}_${otherActorUid}`;
    const existingLocalBlocks = action === 'ALLOWED' ? await loadLocalMultiUseBlocks() : [];
    const hasExistingActiveBlock =
      action !== 'ALLOWED' ||
      existingLocalBlocks.some(
        (b) =>
          b.isActive &&
          (b.voucherHash || '').trim().toLowerCase() ===
            (incident.voucherHash || '').trim().toLowerCase() &&
          (b.blockedActorUid || '').trim() === otherActorUid
      );

    if (hasExistingActiveBlock) {
      const isBlocking = action === 'BLOCKED';
      const nextBlock: VoucherGuardBlockRecord = {
        id: blockId,
        voucherHash: incident.voucherHash,
        maskedCode: incident.maskedCode,
        blockedActorUid: otherActorUid,
        blockedActorName: (incident.otherActorName || '').slice(0, 120),
        blockedDeviceId: (incident.otherDeviceId || '').slice(0, 128),
        blockedByUid: effectiveOwnerUid,
        blockedByName: safeOwnerName,
        isActive: isBlocking,
        createdAtMillis:
          Number.isFinite(incident.detectedAtMillis) && incident.detectedAtMillis > 0
            ? Math.floor(incident.detectedAtMillis)
            : now,
        unblockedAtMillis: isBlocking ? null : now,
      };

      await saveLocalMultiUseBlock(nextBlock);

      const canSyncCloudBlock =
        cloudOwnerVerified &&
        Boolean(auth.currentUser && auth.currentUser.emailVerified);

      if (canSyncCloudBlock) {
        const blockPath = `voucher_guards/${incident.voucherHash}/blocks/${blockId}`;
        try {
          await setDoc(
            doc(db, VOUCHER_GUARDS_COLLECTION, incident.voucherHash, 'blocks', blockId),
            {
              id: nextBlock.id,
              voucher_hash: nextBlock.voucherHash,
              masked_code: nextBlock.maskedCode,
              blocked_actor_uid: nextBlock.blockedActorUid,
              blocked_actor_name: nextBlock.blockedActorName,
              blocked_device_id: nextBlock.blockedDeviceId,
              blocked_by_uid: nextBlock.blockedByUid,
              blocked_by_name: nextBlock.blockedByName,
              is_active: nextBlock.isActive,
              created_at_millis: nextBlock.createdAtMillis,
              unblocked_at_millis: nextBlock.unblockedAtMillis,
              updated_at: serverTimestamp(),
            }
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, blockPath);
        }
      }
    }
  }

  const allIncidents = await saveLocalMultiUseIncident(nextIncident);
  const allBlocks = await loadLocalMultiUseBlocks();
  return {
    incidents: effectiveOwnerUid
      ? allIncidents.filter(
          (item) =>
            (item.ownerUid || '').trim() === effectiveOwnerUid &&
            !isSelfMultiUseIncident(item)
        )
      : allIncidents,
    blocks: effectiveOwnerUid
      ? allBlocks.filter(
          (item) =>
            (item.blockedByUid || '').trim() === effectiveOwnerUid &&
            (item.blockedActorUid || '').trim() !== effectiveOwnerUid
        )
      : allBlocks,
  };
}

export async function toggleVoucherBlockStatus(params: {
  block: VoucherGuardBlockRecord;
  nextIsActive: boolean;
  actorUid: string;
  actorName: string;
}): Promise<VoucherGuardBlockRecord[]> {
  const now = Math.floor(Date.now());
  const effectiveActorUid = (auth.currentUser?.uid || params.actorUid || '').trim();
  const blockedActorUid = (params.block.blockedActorUid || '').trim();
  if (effectiveActorUid && blockedActorUid === effectiveActorUid) {
    await deleteLocalMultiUseBlock(params.block.id).catch(() => undefined);
    const cleaned = await loadLocalMultiUseBlocks();
    return cleaned.filter(
      (item) =>
        (item.blockedByUid || '').trim() === effectiveActorUid &&
        (item.blockedActorUid || '').trim() !== effectiveActorUid
    );
  }
  const safeActorName = (
    (params.actorName || params.block.blockedByName || '').trim() || 'صاحب البطاقة'
  ).slice(0, 120);
  const updated: VoucherGuardBlockRecord = {
    ...params.block,
    isActive: params.nextIsActive,
    unblockedAtMillis: params.nextIsActive ? null : now,
  };
  const nextBlocks = await saveLocalMultiUseBlock(updated);

  if (
    auth.currentUser &&
    auth.currentUser.emailVerified &&
    updated.voucherHash &&
    effectiveActorUid
  ) {
    try {
      const guardSnap = await getDoc(
        doc(db, VOUCHER_GUARDS_COLLECTION, updated.voucherHash)
      );
      const cloudOwnerUid = guardSnap.exists()
        ? String(guardSnap.data()?.owner_uid ?? '').trim()
        : '';
      const canWriteCloudBlock = cloudOwnerUid === effectiveActorUid;

      if (canWriteCloudBlock) {
        await setDoc(
          doc(
            db,
            VOUCHER_GUARDS_COLLECTION,
            updated.voucherHash,
            'blocks',
            updated.id
          ),
          {
            id: updated.id,
            voucher_hash: updated.voucherHash,
            masked_code: updated.maskedCode,
            blocked_actor_uid: blockedActorUid,
            blocked_actor_name: (updated.blockedActorName || '').slice(0, 120),
            blocked_device_id: (updated.blockedDeviceId || '').slice(0, 128),
            blocked_by_uid: effectiveActorUid,
            blocked_by_name: safeActorName,
            is_active: updated.isActive,
            created_at_millis:
              Number.isFinite(updated.createdAtMillis) && updated.createdAtMillis > 0
                ? Math.floor(updated.createdAtMillis)
                : now,
            unblocked_at_millis: updated.unblockedAtMillis,
            updated_at: serverTimestamp(),
          }
        );
      }
    } catch {
      // Local change persisted
    }
  }

  return effectiveActorUid
    ? nextBlocks.filter(
        (item) =>
          (item.blockedByUid || '').trim() === effectiveActorUid &&
          (item.blockedActorUid || '').trim() !== effectiveActorUid
      )
    : nextBlocks;
}

export function subscribeOwnedVoucherGuards(
  ownerUid: string,
  onData: (guards: VoucherGuardRecord[]) => void
): Unsubscribe {
  if (!ownerUid || !auth.currentUser || !auth.currentUser.emailVerified) {
    onData([]);
    return () => undefined;
  }

  const q = query(
    collection(db, VOUCHER_GUARDS_COLLECTION),
    where('owner_uid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapGuardDoc(d.data() as Record<string, unknown>, d.id)
      );
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeVoucherGuardSessions(
  voucherHash: string,
  onData: (sessions: VoucherGuardSessionRecord[]) => void
): Unsubscribe {
  if (!voucherHash || !auth.currentUser || !auth.currentUser.emailVerified) {
    onData([]);
    return () => undefined;
  }
  return onSnapshot(
    collection(db, VOUCHER_GUARDS_COLLECTION, voucherHash, 'sessions'),
    (snap) => {
      const list = snap.docs.map((d) =>
        mapGuardSessionDoc(d.data() as Record<string, unknown>, d.id)
      );
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeActiveSessionKickStatus(params: {
  voucherHash: string;
  sessionId: string;
  onStatusChanged: (session: VoucherGuardSessionRecord | null) => void;
}): Unsubscribe {
  if (
    !params.voucherHash ||
    !params.sessionId ||
    !auth.currentUser ||
    !auth.currentUser.emailVerified
  ) {
    return () => undefined;
  }
  return onSnapshot(
    doc(
      db,
      VOUCHER_GUARDS_COLLECTION,
      params.voucherHash,
      'sessions',
      params.sessionId
    ),
    (snap) => {
      if (!snap.exists()) {
        params.onStatusChanged(null);
        return;
      }
      params.onStatusChanged(
        mapGuardSessionDoc(snap.data() as Record<string, unknown>, snap.id)
      );
    },
    () => undefined
  );
}

const MAX_DISMISSED_NOTICES = 200;

function getDismissedNoticesStorageKey(uid: string): string {
  return `nitro_dismissed_support_notices_v1_${uid}`;
}

function readDismissedSupportNoticeIds(uid: string): Set<string> {
  if (!uid || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(getDismissedNoticesStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((x): x is string => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function addDismissedSupportNoticeId(uid: string, noticeId: string): void {
  if (!uid || !noticeId || typeof window === 'undefined') return;
  try {
    const current = Array.from(readDismissedSupportNoticeIds(uid));
    if (current.includes(noticeId)) return;
    current.push(noticeId);
    window.localStorage.setItem(
      getDismissedNoticesStorageKey(uid),
      JSON.stringify(current.slice(-MAX_DISMISSED_NOTICES))
    );
  } catch {
    // Ignore storage errors
  }
}

export function subscribeSupportInboxNotices(
  recipientUid: string,
  onData: (notices: SupportInboxNotificationRecord[]) => void
): Unsubscribe {
  let disposed = false;
  let cloudSnapshotReceived = false;

  const filterVisible = (list: SupportInboxNotificationRecord[]) => {
    const dismissed = readDismissedSupportNoticeIds(recipientUid);
    return list.filter(
      (n) =>
        (!recipientUid || n.recipientUid === recipientUid) &&
        !dismissed.has(n.id) &&
        !n.isRead
    );
  };

  void loadLocalSupportInboxNotices().then((local) => {
    if (disposed || cloudSnapshotReceived) return;
    onData(filterVisible(local));
  });

  if (!recipientUid || !auth.currentUser || !auth.currentUser.emailVerified) {
    return () => {
      disposed = true;
    };
  }

  const unsub = onSnapshot(
    collection(db, 'users', recipientUid, 'support_inbox'),
    async (snap) => {
      cloudSnapshotReceived = true;
      const dismissed = readDismissedSupportNoticeIds(recipientUid);
      const cloudNotices = snap.docs.map((d) =>
        mapSupportInboxDoc(d.data() as Record<string, unknown>, d.id)
      );
      for (const n of cloudNotices) {
        if (dismissed.has(n.id)) continue;
        await saveLocalSupportInboxNotice(n);
      }
      if (disposed) return;
      const merged = await loadLocalSupportInboxNotices();
      if (disposed) return;
      onData(filterVisible(merged));
    },
    () => undefined
  );

  return () => {
    disposed = true;
    unsub();
  };
}

export async function markSupportInboxNoticeRead(
  notice: SupportInboxNotificationRecord
): Promise<SupportInboxNotificationRecord[]> {
  addDismissedSupportNoticeId(notice.recipientUid, notice.id);
  const updated: SupportInboxNotificationRecord = {
    ...notice,
    isRead: true,
  };
  const next = await saveLocalSupportInboxNotice(updated);
  if (
    auth.currentUser &&
    auth.currentUser.emailVerified &&
    auth.currentUser.uid === notice.recipientUid
  ) {
    try {
      await updateDoc(
        doc(db, 'users', notice.recipientUid, 'support_inbox', notice.id),
        { is_read: true }
      );
    } catch {
      // Local mark preserved
    }
  }
  return next.filter((n) => !n.isRead);
}

export async function dismissSupportInboxNotice(
  notice: SupportInboxNotificationRecord
): Promise<SupportInboxNotificationRecord[]> {
  addDismissedSupportNoticeId(notice.recipientUid, notice.id);
  const next = await deleteLocalSupportInboxNotice(notice.id);
  if (
    auth.currentUser &&
    auth.currentUser.emailVerified &&
    notice.recipientUid
  ) {
    const noticeRef = doc(db, 'users', notice.recipientUid, 'support_inbox', notice.id);
    try {
      await deleteDoc(noticeRef);
    } catch {
      if (auth.currentUser.uid === notice.recipientUid) {
        try {
          await updateDoc(noticeRef, { is_read: true });
        } catch {
          // Local deletion preserved
        }
      }
    }
  }
  return next.filter(
    (n) => !readDismissedSupportNoticeIds(notice.recipientUid).has(n.id) && !n.isRead
  );
}

export async function loadInitialMultiUseState(): Promise<{
  incidents: MultiUseIncidentRecord[];
  blocks: VoucherGuardBlockRecord[];
}> {
  const [incidents, blocks] = await Promise.all([
    loadLocalMultiUseIncidents(),
    loadLocalMultiUseBlocks(),
  ]);
  return { incidents, blocks };
}
