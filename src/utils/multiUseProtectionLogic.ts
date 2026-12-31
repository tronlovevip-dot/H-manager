import type {
  MultiUseIncidentAction,
  MultiUseIncidentRecord,
  SupportInboxNoticeKind,
  SupportInboxNotificationRecord,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../types/nitroFeatures';
import { normalizeCardInput } from './hotspotLogic';
import { maskUsedVoucherCode } from './usageReorgLogic';

export function normalizeVoucherCodeForGuard(rawCode: string): string {
  return normalizeCardInput(rawCode || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  })
    .trim()
    .toUpperCase();
}

/**
 * Synchronous deterministic 16-hex fallback hash (used only when WebCrypto subtle is unavailable,
 * e.g., pure Node unit tests without subtle or legacy webviews). Online flows use sha256Hex16WebCrypto.
 */
export function computeDeterministicVoucherHashHex16(rawCode: string): string {
  const canonical = normalizeVoucherCodeForGuard(rawCode);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function isLocalPlaceholderUid(uid?: string | null): boolean {
  return (uid || '').trim() === 'local-device-subscriber';
}

export function buildAllowedActorKey(
  voucherHash: string,
  actorUid: string
): string {
  const cleanHash = (voucherHash || '').trim().toLowerCase();
  const cleanUid = (actorUid || '').trim();
  if (!cleanHash || !cleanUid) return '';
  return `${cleanHash}|${cleanUid}`;
}

export function isSelfMultiUseIncident(incident: {
  ownerUid?: string | null;
  otherActorUid?: string | null;
}): boolean {
  const owner = (incident.ownerUid || '').trim();
  const other = (incident.otherActorUid || '').trim();
  if (!owner || !other) return false;
  return owner === other;
}

export function isSameVoucherActorOrDevice(params: {
  guardOwnerUid: string;
  actorUid: string;
  sessionDeviceId?: string | null;
  currentDeviceId?: string | null;
}): boolean {
  const owner = (params.guardOwnerUid || '').trim();
  const actor = (params.actorUid || '').trim();
  if (!owner || !actor) return false;
  return owner === actor;
}

export function findActiveMultiUseIntrusion(params: {
  guard: VoucherGuardRecord | null;
  sessions: VoucherGuardSessionRecord[];
  ownerUid: string;
  ownerDeviceId?: string | null;
  handledSessionIds?: Set<string>;
  allowedActorKeys?: Set<string>;
  excludeOwnerAccount?: boolean;
}): VoucherGuardSessionRecord | null {
  const {
    guard,
    sessions,
    ownerUid,
    ownerDeviceId,
    handledSessionIds,
    allowedActorKeys,
    excludeOwnerAccount = true,
  } = params;
  const cleanOwnerUid = (ownerUid || '').trim();
  const cleanGuardOwnerUid = (guard?.ownerUid || '').trim();
  const cleanOwnerDeviceId = (ownerDeviceId || '').trim();
  if (!guard || !cleanOwnerUid || cleanGuardOwnerUid !== cleanOwnerUid) {
    return null;
  }

  const guardHashLower = (guard.voucherHash || '').trim().toLowerCase();
  const isActorAllowed = (uid: string) => {
    if (!allowedActorKeys || allowedActorKeys.size === 0) return false;
    const key = buildAllowedActorKey(guardHashLower, uid);
    return Boolean(key && allowedActorKeys.has(key));
  };

  const candidates = sessions
    .filter((s) => {
      if (s.status !== 'ACTIVE') return false;
      const cleanSessionId = (s.sessionId || '').trim();
      const cleanActorUid = (s.actorUid || '').trim();
      const cleanSessionDeviceId = (s.deviceId || '').trim();
      if (!cleanActorUid || isLocalPlaceholderUid(cleanActorUid)) return false;
      if (cleanSessionId && handledSessionIds?.has(cleanSessionId)) return false;
      if (isActorAllowed(cleanActorUid)) return false;

      const isDifferentUser = cleanActorUid !== cleanOwnerUid;
      if (excludeOwnerAccount) {
        return isDifferentUser;
      }
      const isDifferentDeviceSameAccount =
        Boolean(cleanOwnerDeviceId) &&
        Boolean(cleanSessionDeviceId) &&
        cleanActorUid === cleanOwnerUid &&
        cleanSessionDeviceId !== cleanOwnerDeviceId;
      return isDifferentUser || isDifferentDeviceSameAccount;
    })
    .sort((a, b) => b.lastSeenAtMillis - a.lastSeenAtMillis);

  if (candidates[0]) {
    return candidates[0];
  }

  // Fallback: detect intrusion immediately from parent guard doc metadata
  // even before the sessions subcollection listener finishes syncing.
  const activeActorUid = (guard.activeActorUid || '').trim();
  const activeSessionId = (guard.activeSessionId || '').trim();
  if (
    activeActorUid &&
    !isLocalPlaceholderUid(activeActorUid) &&
    activeActorUid !== cleanOwnerUid &&
    !isActorAllowed(activeActorUid) &&
    activeSessionId &&
    !handledSessionIds?.has(activeSessionId)
  ) {
    const alreadyKnownNonActive = sessions.some(
      (s) => (s.sessionId || '').trim() === activeSessionId && s.status !== 'ACTIVE'
    );
    if (!alreadyKnownNonActive) {
      return {
        sessionId: activeSessionId,
        voucherHash: guard.voucherHash,
        actorUid: activeActorUid,
        actorName: (guard.activeActorName || '').trim() || 'مستخدم آخر',
        deviceId: '',
        status: 'ACTIVE',
        startedAtMillis: guard.updatedAtMillis || Date.now(),
        lastSeenAtMillis: guard.updatedAtMillis || Date.now(),
        endedAtMillis: null,
        kickedByUid: null,
        kickedByName: null,
      };
    }
  }

  return null;
}

export function findMatchingActiveBlock(params: {
  blocks: VoucherGuardBlockRecord[];
  voucherHash: string;
  actorUid: string;
  deviceId: string;
}): VoucherGuardBlockRecord | null {
  const cleanHash = (params.voucherHash || '').trim().toLowerCase();
  const cleanUid = (params.actorUid || '').trim();
  const cleanDevice = (params.deviceId || '').trim();
  return (
    params.blocks.find((b) => {
      if (!b.isActive) return false;
      if ((b.voucherHash || '').trim().toLowerCase() !== cleanHash) return false;
      const blockedByUid = (b.blockedByUid || '').trim();
      const blockedActorUid = (b.blockedActorUid || '').trim();
      const blockedDeviceId = (b.blockedDeviceId || '').trim();
      const isSameAccountDeviceBlock =
        Boolean(blockedByUid) && blockedByUid === blockedActorUid;
      if (isSameAccountDeviceBlock) {
        if (
          cleanDevice &&
          blockedDeviceId &&
          blockedDeviceId === cleanDevice
        ) {
          return true;
        }
        return false;
      }
      if (cleanUid && blockedActorUid === cleanUid) {
        return true;
      }
      if (cleanDevice && blockedDeviceId && blockedDeviceId === cleanDevice) {
        return true;
      }
      return false;
    }) ?? null
  );
}

export function multiUseActionStatusLabelAr(action: MultiUseIncidentAction): string {
  switch (action) {
    case 'DISMISSED':
      return 'تم الإغلاق للمراجعة لاحقاً';
    case 'ALLOWED':
      return 'تم السماح للمستخدم باستخدام البطاقة';
    case 'KICKED':
      return 'تم المنع وتسجيل خروج المستخدم الآخر';
    case 'BLOCKED':
      return 'تم حظر المستخدم الآخر من البطاقة';
    case 'UNBLOCKED':
      return 'تم إلغاء الحظر';
    case 'PENDING':
    default:
      return 'بانتظار إجراء المالك';
  }
}

export function buildMultiUseIncidentRecord(params: {
  voucherCode: string;
  voucherHash: string;
  guard: VoucherGuardRecord;
  intrudingSession: VoucherGuardSessionRecord;
  actionTaken: MultiUseIncidentAction;
  ownerBytesUsed?: number;
  otherBytesUsed?: number;
  nowMillis?: number;
}): MultiUseIncidentRecord {
  const now = params.nowMillis ?? Date.now();
  const ownerBytes = Math.max(0, Math.floor(params.ownerBytesUsed ?? 0));
  const otherBytes = Math.max(0, Math.floor(params.otherBytesUsed ?? 0));
  const totalBytes = ownerBytes + otherBytes;
  const ownerPercent =
    totalBytes > 0 ? Math.round((ownerBytes / totalBytes) * 100) : 0;
  const otherPercent = totalBytes > 0 ? Math.max(0, 100 - ownerPercent) : 0;

  return {
    id: `inc_${params.voucherHash}_${params.intrudingSession.sessionId}`,
    voucherHash: params.voucherHash,
    voucherCode: normalizeVoucherCodeForGuard(params.voucherCode),
    maskedCode: maskUsedVoucherCode(params.voucherCode),
    ownerUid: (params.guard.ownerUid || '').trim(),
    ownerName: (params.guard.ownerName || '').trim() || 'صاحب البطاقة',
    otherActorUid: (params.intrudingSession.actorUid || '').trim(),
    otherActorName: (params.intrudingSession.actorName || '').trim() || 'مستخدم آخر',
    otherDeviceId: (params.intrudingSession.deviceId || '').trim(),
    sessionId: (params.intrudingSession.sessionId || '').trim(),
    actionTaken: params.actionTaken,
    statusLabelAr: multiUseActionStatusLabelAr(params.actionTaken),
    detectedAtMillis: params.intrudingSession.startedAtMillis || now,
    resolvedAtMillis: params.actionTaken === 'PENDING' ? null : now,
    isRead: params.actionTaken !== 'DISMISSED' && params.actionTaken !== 'PENDING',
    ownerBytesUsed: ownerBytes,
    otherBytesUsed: otherBytes,
    ownerPercent,
    otherPercent,
  };
}

export function buildSupportInboxNotice(params: {
  kind: SupportInboxNoticeKind;
  recipientUid: string;
  ownerUid: string;
  ownerName: string;
  voucherHash: string;
  voucherCode: string;
  nowMillis?: number;
}): SupportInboxNotificationRecord {
  const now = params.nowMillis ?? Date.now();
  const cleanOwner = (params.ownerName || '').trim() || 'صاحب البطاقة';
  const maskedCode = maskUsedVoucherCode(params.voucherCode);

  if (params.kind === 'MULTI_USE_KICKED') {
    return {
      id: `notice_kick_${params.voucherHash}_${now}`,
      recipientUid: params.recipientUid,
      kind: params.kind,
      titleAr: 'إشعار تسجيل خروج من البطاقة · NITRO SUPPORT',
      bodyAr: `تم تسجيل خروجك من استخدام هذه البطاقة (${maskedCode}) بواسطة المستخدم ${cleanOwner}.`,
      voucherHash: params.voucherHash,
      maskedCode,
      ownerUid: params.ownerUid,
      ownerName: cleanOwner,
      createdAtMillis: now,
      isRead: false,
    };
  }

  if (params.kind === 'MULTI_USE_BLOCKED') {
    return {
      id: `notice_block_${params.voucherHash}_${now}`,
      recipientUid: params.recipientUid,
      kind: params.kind,
      titleAr: 'إشعار حظر من استخدام البطاقة · NITRO SUPPORT',
      bodyAr: `تم حظرك من استخدام هذه البطاقة (${maskedCode}) بواسطة المستخدم ${cleanOwner}. لا يمكنك إعادة استخدامها.`,
      voucherHash: params.voucherHash,
      maskedCode,
      ownerUid: params.ownerUid,
      ownerName: cleanOwner,
      createdAtMillis: now,
      isRead: false,
    };
  }

  return {
    id: `notice_denied_${params.voucherHash}_${now}`,
    recipientUid: params.recipientUid,
    kind: params.kind,
    titleAr: 'تم رفض تسجيل الدخول · NITRO SUPPORT',
    bodyAr: `تم رفض تسجيل الدخول لأن المستخدم ${cleanOwner} قام بحظرك من استخدام هذه البطاقة (${maskedCode}).`,
    voucherHash: params.voucherHash,
    maskedCode,
    ownerUid: params.ownerUid,
    ownerName: cleanOwner,
    createdAtMillis: now,
    isRead: false,
  };
}
