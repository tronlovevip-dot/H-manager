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

export function isSameVoucherActorOrDevice(params: {
  guardOwnerUid: string;
  actorUid: string;
  sessionDeviceId?: string | null;
  currentDeviceId?: string | null;
}): boolean {
  const owner = (params.guardOwnerUid || '').trim();
  const actor = (params.actorUid || '').trim();
  if (!owner || !actor) return false;
  if (owner !== actor) return false;
  if (
    params.sessionDeviceId &&
    params.currentDeviceId &&
    params.sessionDeviceId.trim() !== params.currentDeviceId.trim()
  ) {
    return false;
  }
  return true;
}

export function findActiveMultiUseIntrusion(params: {
  guard: VoucherGuardRecord | null;
  sessions: VoucherGuardSessionRecord[];
  ownerUid: string;
  ownerDeviceId?: string | null;
  handledSessionIds?: Set<string>;
  excludeOwnerAccount?: boolean;
}): VoucherGuardSessionRecord | null {
  const {
    guard,
    sessions,
    ownerUid,
    ownerDeviceId,
    handledSessionIds,
    excludeOwnerAccount = false,
  } = params;
  if (!guard || guard.ownerUid !== ownerUid) return null;

  const candidates = sessions
    .filter((s) => {
      if (s.status !== 'ACTIVE') return false;
      if (handledSessionIds?.has(s.sessionId)) return false;
      const isDifferentUser = s.actorUid !== ownerUid;
      if (excludeOwnerAccount) {
        return isDifferentUser;
      }
      const isDifferentDeviceSameAccount =
        Boolean(ownerDeviceId) &&
        Boolean(s.deviceId) &&
        s.actorUid === ownerUid &&
        s.deviceId !== ownerDeviceId;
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
    activeActorUid !== ownerUid &&
    activeSessionId &&
    !handledSessionIds?.has(activeSessionId)
  ) {
    const alreadyKnownNonActive = sessions.some(
      (s) => s.sessionId === activeSessionId && s.status !== 'ACTIVE'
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
      if (b.voucherHash.toLowerCase() !== cleanHash) return false;
      const isSameAccountDeviceBlock =
        Boolean(b.blockedByUid) && b.blockedByUid === b.blockedActorUid;
      if (!isSameAccountDeviceBlock && cleanUid && b.blockedActorUid === cleanUid) {
        return true;
      }
      if (cleanDevice && b.blockedDeviceId && b.blockedDeviceId === cleanDevice) {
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
    ownerUid: params.guard.ownerUid,
    ownerName: params.guard.ownerName || 'صاحب البطاقة',
    otherActorUid: params.intrudingSession.actorUid,
    otherActorName: params.intrudingSession.actorName || 'مستخدم آخر',
    otherDeviceId: params.intrudingSession.deviceId || '',
    sessionId: params.intrudingSession.sessionId,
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
