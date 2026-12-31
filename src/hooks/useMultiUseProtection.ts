import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  SupportInboxNotificationRecord,
  VoucherGuardAccountUsageRecord,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../types/nitroFeatures';
import {
  buildAllowedActorKey,
  buildMultiUseIncidentRecord,
  findActiveMultiUseIntrusion,
  isLocalPlaceholderUid,
  isSelfMultiUseIncident,
} from '../utils/multiUseProtectionLogic';
import { archiveRejectedReportCopy } from '../utils/rejectedVoucherAnalysisLogic';
import {
  deleteLocalMultiUseBlock,
  deleteLocalMultiUseIncident,
  deleteLocalRejectedVoucherNotice,
  getOrCreateLocalDeviceId,
  loadLocalRejectedVoucherNotices,
  saveLocalMultiUseIncident,
  saveLocalRejectedVoucherNotice,
  subscribeLocalSyncChannel,
} from '../services/localNitroDb';
import {
  computeCanonicalVoucherHash,
  dismissSupportInboxNotice,
  executeOwnerMultiUseAction,
  fetchVoucherGuardContextByHash,
  loadInitialMultiUseState,
  markSupportInboxNoticeRead,
  registerVoucherGuardAndSession,
  subscribeActiveSessionKickStatus,
  subscribeOwnedVoucherGuards,
  subscribeSupportInboxNotices,
  subscribeVoucherGuardSessions,
  toggleVoucherBlockStatus,
} from '../services/multiUseProtectionService';
import { AndroidBridge } from '../utils/androidBridge';

export interface UseMultiUseProtectionParams {
  actorUid: string;
  actorName: string;
  isVerifiedSession: boolean;
  activeVoucherCode: string;
  activeSessionId: string;
  isVoucherLoggedIn: boolean;
  onForceVoucherLogoutByOwner: (reasonMessageAr: string) => Promise<void> | void;
  onBriefNotice: (msg: string) => void;
}

const MAX_PERSISTED_SEEN_IDS = 200;

interface PersistedMultiUseSeenState {
  handledSessionIds: string[];
  notifiedIncidentIds: string[];
  notifiedForeignGuardKeys: string[];
  allowedActorKeys: string[];
}

function getMultiUseSeenStorageKey(uid: string): string {
  return `nitro_multi_use_seen_v1_${uid}`;
}

function readPersistedMultiUseSeen(uid: string): PersistedMultiUseSeenState {
  const empty: PersistedMultiUseSeenState = {
    handledSessionIds: [],
    notifiedIncidentIds: [],
    notifiedForeignGuardKeys: [],
    allowedActorKeys: [],
  };
  if (!uid || typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(getMultiUseSeenStorageKey(uid));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedMultiUseSeenState>;
    return {
      handledSessionIds: Array.isArray(parsed.handledSessionIds)
        ? parsed.handledSessionIds.filter((x): x is string => typeof x === 'string')
        : [],
      notifiedIncidentIds: Array.isArray(parsed.notifiedIncidentIds)
        ? parsed.notifiedIncidentIds.filter((x): x is string => typeof x === 'string')
        : [],
      notifiedForeignGuardKeys: Array.isArray(parsed.notifiedForeignGuardKeys)
        ? parsed.notifiedForeignGuardKeys.filter((x): x is string => typeof x === 'string')
        : [],
      allowedActorKeys: Array.isArray(parsed.allowedActorKeys)
        ? parsed.allowedActorKeys.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return empty;
  }
}

function writePersistedMultiUseSeen(uid: string, state: PersistedMultiUseSeenState): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getMultiUseSeenStorageKey(uid),
      JSON.stringify({
        handledSessionIds: state.handledSessionIds.slice(-MAX_PERSISTED_SEEN_IDS),
        notifiedIncidentIds: state.notifiedIncidentIds.slice(-MAX_PERSISTED_SEEN_IDS),
        notifiedForeignGuardKeys: state.notifiedForeignGuardKeys.slice(
          -MAX_PERSISTED_SEEN_IDS
        ),
        allowedActorKeys: state.allowedActorKeys.slice(-MAX_PERSISTED_SEEN_IDS),
      })
    );
  } catch {
    // Ignore storage quota/availability errors
  }
}

export function useMultiUseProtection(params: UseMultiUseProtectionParams) {
  const {
    actorUid,
    actorName,
    isVerifiedSession,
    activeVoucherCode,
    activeSessionId,
    isVoucherLoggedIn,
    onForceVoucherLogoutByOwner,
    onBriefNotice,
  } = params;

  const [ownedGuards, setOwnedGuards] = useState<VoucherGuardRecord[]>([]);
  const [sessionsByHash, setSessionsByHash] = useState<
    Record<string, VoucherGuardSessionRecord[]>
  >({});
  const [usagesByHash, setUsagesByHash] = useState<
    Record<string, VoucherGuardAccountUsageRecord[]>
  >({});
  const [incidents, setIncidents] = useState<MultiUseIncidentRecord[]>([]);
  const [blocks, setBlocks] = useState<VoucherGuardBlockRecord[]>([]);
  const [archivedRejectedNotices, setArchivedRejectedNotices] = useState<
    RejectedVoucherAnalysisReport[]
  >([]);
  const [supportInboxNotices, setSupportInboxNotices] = useState<
    SupportInboxNotificationRecord[]
  >([]);
  const [activeMultiUseAlert, setActiveMultiUseAlert] =
    useState<MultiUseIncidentRecord | null>(null);
  const [allowedActorKeys, setAllowedActorKeys] = useState<string[]>([]);
  const [isActionBusy, setIsActionBusy] = useState(false);

  const handledSessionIdsRef = useRef<Set<string>>(new Set());
  const notifiedIncidentIdsRef = useRef<Set<string>>(new Set());
  const notifiedForeignGuardKeysRef = useRef<Set<string>>(new Set());
  const allowedActorKeysRef = useRef<Set<string>>(new Set());
  const registeredSessionKeyRef = useRef<string>('');
  const localDeviceIdRef = useRef<string>('');
  const activeVoucherHashRef = useRef<string>('');
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  const cleanActorUid = (actorUid || '').trim();

  const persistSeenSets = useCallback(() => {
    if (!cleanActorUid) return;
    const allowedArr = Array.from(allowedActorKeysRef.current);
    writePersistedMultiUseSeen(cleanActorUid, {
      handledSessionIds: Array.from(handledSessionIdsRef.current),
      notifiedIncidentIds: Array.from(notifiedIncidentIdsRef.current),
      notifiedForeignGuardKeys: Array.from(notifiedForeignGuardKeysRef.current),
      allowedActorKeys: allowedArr,
    });
  }, [cleanActorUid]);

  const hydrateMultiUseLocalData = useCallback(async () => {
    if (!cleanActorUid) {
      handledSessionIdsRef.current = new Set();
      notifiedIncidentIdsRef.current = new Set();
      notifiedForeignGuardKeysRef.current = new Set();
      allowedActorKeysRef.current = new Set();
      setAllowedActorKeys([]);
      setIncidents([]);
      setBlocks([]);
      setArchivedRejectedNotices([]);
      setActiveMultiUseAlert(null);
      return;
    }
    const persisted = readPersistedMultiUseSeen(cleanActorUid);
    for (const sid of persisted.handledSessionIds) {
      handledSessionIdsRef.current.add(sid);
    }
    for (const iid of persisted.notifiedIncidentIds) {
      notifiedIncidentIdsRef.current.add(iid);
    }
    for (const fkey of persisted.notifiedForeignGuardKeys) {
      notifiedForeignGuardKeysRef.current.add(fkey);
    }
    for (const akey of persisted.allowedActorKeys) {
      allowedActorKeysRef.current.add(akey);
    }
    setAllowedActorKeys(Array.from(allowedActorKeysRef.current));

    const [state, rejectedList] = await Promise.all([
      loadInitialMultiUseState(),
      loadLocalRejectedVoucherNotices(),
    ]);

    // Purge any stale same-account false-positive incidents & blocks from IndexedDB
    for (const stale of state.incidents) {
      if (isSelfMultiUseIncident(stale)) {
        void deleteLocalMultiUseIncident(stale.id).catch(() => undefined);
      }
    }
    for (const staleBlk of state.blocks) {
      const blkOwner = (staleBlk.blockedByUid || '').trim();
      const blkActor = (staleBlk.blockedActorUid || '').trim();
      if (blkOwner && blkActor && blkOwner === blkActor) {
        void deleteLocalMultiUseBlock(staleBlk.id).catch(() => undefined);
      }
    }

    const ownerIncidents = state.incidents.filter((item) => {
      const itemOwner = (item.ownerUid || '').trim();
      const itemOther = (item.otherActorUid || '').trim();
      return (
        itemOwner === cleanActorUid &&
        itemOther.length > 0 &&
        !isLocalPlaceholderUid(itemOther) &&
        itemOther !== cleanActorUid
      );
    });
    let addedSeen = false;
    for (const inc of ownerIncidents) {
      if (!notifiedIncidentIdsRef.current.has(inc.id)) {
        notifiedIncidentIdsRef.current.add(inc.id);
        addedSeen = true;
      }
      if (
        inc.actionTaken !== 'PENDING' &&
        inc.sessionId &&
        !handledSessionIdsRef.current.has(inc.sessionId)
      ) {
        handledSessionIdsRef.current.add(inc.sessionId);
        addedSeen = true;
      }
      if (inc.actionTaken === 'ALLOWED') {
        const allowKey = buildAllowedActorKey(inc.voucherHash, inc.otherActorUid);
        if (allowKey && !allowedActorKeysRef.current.has(allowKey)) {
          allowedActorKeysRef.current.add(allowKey);
          addedSeen = true;
        }
      }
    }
    if (addedSeen) {
      setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
      writePersistedMultiUseSeen(cleanActorUid, {
        handledSessionIds: Array.from(handledSessionIdsRef.current),
        notifiedIncidentIds: Array.from(notifiedIncidentIdsRef.current),
        notifiedForeignGuardKeys: Array.from(notifiedForeignGuardKeysRef.current),
        allowedActorKeys: Array.from(allowedActorKeysRef.current),
      });
    }
    setIncidents(ownerIncidents);
    setBlocks(
      state.blocks.filter((item) => {
        const blkOwner = (item.blockedByUid || '').trim();
        const blkActor = (item.blockedActorUid || '').trim();
        return blkOwner === cleanActorUid && blkActor !== cleanActorUid;
      })
    );
    setArchivedRejectedNotices(rejectedList);
  }, [cleanActorUid]);

  useEffect(() => {
    handledSessionIdsRef.current = new Set();
    notifiedIncidentIdsRef.current = new Set();
    notifiedForeignGuardKeysRef.current = new Set();
    allowedActorKeysRef.current = new Set();
    setAllowedActorKeys([]);
    registeredSessionKeyRef.current = '';
    setActiveMultiUseAlert(null);
    void getOrCreateLocalDeviceId().then((id) => {
      localDeviceIdRef.current = id;
    });
    void hydrateMultiUseLocalData();
    const unsub = subscribeLocalSyncChannel(() => {
      void hydrateMultiUseLocalData();
    });
    return unsub;
  }, [hydrateMultiUseLocalData]);

  // Ensure any active connected voucher (including resumed sessions from router /status)
  // is registered in voucher_guards so multi-use detection always fires reliably.
  useEffect(() => {
    if (!isVerifiedSession || !actorUid || !isVoucherLoggedIn || !activeVoucherCode) {
      return;
    }
    const cleanCode = activeVoucherCode.trim();
    if (!cleanCode) return;
    const effectiveSessionId =
      activeSessionId?.trim() || `sess_${actorUid.slice(0, 8)}_${cleanCode.slice(0, 8)}`;
    const regKey = `${actorUid}|${cleanCode}|${effectiveSessionId}`;
    if (registeredSessionKeyRef.current === regKey) return;
    registeredSessionKeyRef.current = regKey;

    void registerVoucherGuardAndSession({
      voucherCode: cleanCode,
      actorUid,
      actorName: actorName || 'مشترك نيترو',
      sessionId: effectiveSessionId,
    }).then(({ voucherHash, guard }) => {
      if (voucherHash) {
        activeVoucherHashRef.current = voucherHash;
      }
      const guardOwnerUid = (guard?.ownerUid || '').trim();
      if (
        guard &&
        guardOwnerUid &&
        !isLocalPlaceholderUid(guardOwnerUid) &&
        guardOwnerUid !== cleanActorUid
      ) {
        const foreignKey = `${voucherHash || cleanCode}|${effectiveSessionId}`;
        if (!notifiedForeignGuardKeysRef.current.has(foreignKey)) {
          notifiedForeignGuardKeysRef.current.add(foreignKey);
          persistSeenSets();
          const ownerDisplay = guard.ownerName || 'مشترك آخر';
          AndroidBridge.haptic('heavy');
          onBriefNoticeRef.current(
            `تنبيه استخدام متعدد: هذا الكرت مسجّل مسبقاً باسم ${ownerDisplay} وتم إشعار المالك.`
          );
        }
      }
    });
  }, [
    isVerifiedSession,
    actorUid,
    actorName,
    isVoucherLoggedIn,
    activeVoucherCode,
    activeSessionId,
    persistSeenSets,
  ]);

  // Subscribe to support inbox notices (kick, block, block-denied messages)
  useEffect(() => {
    if (!isVerifiedSession || !actorUid) {
      setSupportInboxNotices([]);
      return;
    }
    return subscribeSupportInboxNotices(actorUid, setSupportInboxNotices);
  }, [isVerifiedSession, actorUid]);

  // Subscribe to voucher guards owned by this subscriber
  useEffect(() => {
    if (!isVerifiedSession || !actorUid) {
      setOwnedGuards([]);
      return;
    }
    return subscribeOwnedVoucherGuards(actorUid, setOwnedGuards);
  }, [isVerifiedSession, actorUid]);

  const ownedGuardHashesKey = useMemo(
    () =>
      ownedGuards
        .map((g) => g.voucherHash)
        .filter(Boolean)
        .sort()
        .join(','),
    [ownedGuards]
  );

  // Subscribe to sessions on each owned voucher guard (keyed by hashes so metadata updates don't tear down listeners)
  useEffect(() => {
    if (!isVerifiedSession || !ownedGuardHashesKey) {
      setSessionsByHash({});
      return;
    }
    const hashes = ownedGuardHashesKey.split(',').filter(Boolean);
    const unsubs = hashes.map((voucherHash) => {
      void fetchVoucherGuardContextByHash(voucherHash).then((ctx) => {
        if (ctx.accountUsages.length > 0) {
          setUsagesByHash((prev) => ({
            ...prev,
            [voucherHash]: ctx.accountUsages,
          }));
        }
      });
      return subscribeVoucherGuardSessions(voucherHash, (sessions) => {
        setSessionsByHash((prev) => ({
          ...prev,
          [voucherHash]: sessions,
        }));
      });
    });
    return () => {
      for (const u of unsubs) u();
    };
  }, [isVerifiedSession, ownedGuardHashesKey]);

  // Detect live multi-use intrusion for the owner & trigger alert modal + haptic + OS notification
  useEffect(() => {
    if (!isVerifiedSession || !cleanActorUid || ownedGuards.length === 0) return;

    for (const guard of ownedGuards) {
      const sessions = sessionsByHash[guard.voucherHash] ?? [];
      const intruding = findActiveMultiUseIntrusion({
        guard,
        sessions,
        ownerUid: cleanActorUid,
        ownerDeviceId: localDeviceIdRef.current,
        handledSessionIds: handledSessionIdsRef.current,
        allowedActorKeys: allowedActorKeysRef.current,
        excludeOwnerAccount: true,
      });
      if (!intruding) continue;

      const usages = usagesByHash[guard.voucherHash] ?? [];
      const ownerUsage = usages.find((u) => (u.uid || '').trim() === cleanActorUid)?.bytesUsed ?? 0;
      const otherUsage =
        usages.find((u) => (u.uid || '').trim() === (intruding.actorUid || '').trim())?.bytesUsed ?? 0;

      const incident = buildMultiUseIncidentRecord({
        voucherCode:
          activeVoucherHashRef.current === guard.voucherHash && activeVoucherCode
            ? activeVoucherCode
            : guard.maskedCode,
        voucherHash: guard.voucherHash,
        guard,
        intrudingSession: intruding,
        actionTaken: 'PENDING',
        ownerBytesUsed: ownerUsage,
        otherBytesUsed: otherUsage,
      });

      if (
        !incident.otherActorUid ||
        isLocalPlaceholderUid(incident.otherActorUid) ||
        isSelfMultiUseIncident(incident)
      ) {
        continue;
      }

      // Do not re-open modal, re-fire OS notification, or overwrite an already-seen/resolved incident on app reopen
      if (notifiedIncidentIdsRef.current.has(incident.id)) {
        continue;
      }
      notifiedIncidentIdsRef.current.add(incident.id);
      persistSeenSets();

      setActiveMultiUseAlert(incident);
      AndroidBridge.haptic('error');
      const alertTitle = 'تنبيه استخدام متعدد للكرت';
      const alertBody = `يقوم المستخدم (${incident.otherActorName}) باستخدام الكرت (${incident.maskedCode}) حالياً. اضغط لاتخاذ إجراء.`;
      onBriefNoticeRef.current(alertBody);
      void AndroidBridge.dispatchSessionOsNotification(
        {
          id: incident.id,
          category: 'SYSTEM_NOTICE',
          severity: 'critical',
          titleAr: alertTitle,
          messageAr: alertBody,
          badgeEn: 'MULTI-USE',
          voucherCode: incident.maskedCode,
          createdAtMillis: Date.now(),
        },
        true
      );
      void saveLocalMultiUseIncident(incident).then((all) =>
        setIncidents(
          all.filter((item) => {
            const itemOwner = (item.ownerUid || '').trim();
            const itemOther = (item.otherActorUid || '').trim();
            return (
              itemOwner === cleanActorUid &&
              itemOther.length > 0 &&
              !isLocalPlaceholderUid(itemOther) &&
              itemOther !== cleanActorUid
            );
          })
        )
      );
      break;
    }
  }, [
    isVerifiedSession,
    cleanActorUid,
    ownedGuards,
    sessionsByHash,
    usagesByHash,
    activeVoucherCode,
    persistSeenSets,
  ]);

  // Watch if the currently active session on this device gets kicked/blocked by the voucher owner
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;

    if (!isVerifiedSession || !isVoucherLoggedIn || !activeVoucherCode || !activeSessionId) {
      return;
    }

    void computeCanonicalVoucherHash(activeVoucherCode).then((voucherHash) => {
      if (!active) return;
      activeVoucherHashRef.current = voucherHash;
      unsub = subscribeActiveSessionKickStatus({
        voucherHash,
        sessionId: activeSessionId,
        onStatusChanged: (sess) => {
          if (!sess) return;
          if (sess.status === 'KICKED_BY_OWNER') {
            const owner = sess.kickedByName || 'صاحب البطاقة';
            void onForceVoucherLogoutByOwner(
              `تم تسجيل خروجك من استخدام هذه البطاقة بواسطة المستخدم ${owner}.`
            );
          } else if (sess.status === 'BLOCKED') {
            const owner = sess.kickedByName || 'صاحب البطاقة';
            void onForceVoucherLogoutByOwner(
              `تم حظرك من استخدام هذه البطاقة بواسطة المستخدم ${owner}. لا يمكنك إعادة استخدامها.`
            );
          }
        },
      });
    });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [
    isVerifiedSession,
    isVoucherLoggedIn,
    activeVoucherCode,
    activeSessionId,
    onForceVoucherLogoutByOwner,
  ]);

  const handleOwnerAlertAction = useCallback(
    async (action: 'DISMISSED' | 'ALLOWED' | 'KICKED' | 'BLOCKED') => {
      if (!activeMultiUseAlert) return;
      setIsActionBusy(true);
      try {
        handledSessionIdsRef.current.add(activeMultiUseAlert.sessionId);
        notifiedIncidentIdsRef.current.add(activeMultiUseAlert.id);
        const allowKey = buildAllowedActorKey(
          activeMultiUseAlert.voucherHash,
          activeMultiUseAlert.otherActorUid
        );
        if (allowKey) {
          if (action === 'ALLOWED') {
            allowedActorKeysRef.current.add(allowKey);
            setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
          } else if (action === 'KICKED' || action === 'BLOCKED') {
            allowedActorKeysRef.current.delete(allowKey);
            setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
          }
        }
        persistSeenSets();
        const res = await executeOwnerMultiUseAction({
          action,
          incident: activeMultiUseAlert,
          ownerUid: cleanActorUid,
          ownerName: actorName,
        });
        setIncidents(
          res.incidents.filter((item) => {
            const itemOwner = (item.ownerUid || '').trim();
            const itemOther = (item.otherActorUid || '').trim();
            return (
              itemOwner === cleanActorUid &&
              itemOther.length > 0 &&
              !isLocalPlaceholderUid(itemOther) &&
              itemOther !== cleanActorUid
            );
          })
        );
        setBlocks(res.blocks);
        setActiveMultiUseAlert(null);

        if (res.deniedByOwnership) {
          onBriefNotice(
            res.errorAr || 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مملوكة لحساب آخر.'
          );
        } else if (action === 'ALLOWED') {
          onBriefNotice(
            `تم السماح للمستخدم ${activeMultiUseAlert.otherActorName} باستخدام البطاقة.`
          );
        } else if (action === 'DISMISSED') {
          onBriefNotice('تم إغلاق التنبيه وحفظ الحالة في قسم حماية الكروت.');
        } else if (action === 'KICKED') {
          onBriefNotice(
            `تم إنهاء جلسة ${activeMultiUseAlert.otherActorName} وإشعاره بذلك.`
          );
        } else if (action === 'BLOCKED') {
          onBriefNotice(
            `تم حظر ${activeMultiUseAlert.otherActorName} من استخدام البطاقة.`
          );
        }
      } catch {
        setActiveMultiUseAlert(null);
        onBriefNotice('تعذّر إتمام الإجراء على السحابة حالياً. تحقق من الاتصال أو صلاحية ملكية البطاقة.');
      } finally {
        setIsActionBusy(false);
      }
    },
    [activeMultiUseAlert, cleanActorUid, actorName, onBriefNotice, persistSeenSets]
  );

  const handleActionOnLoggedIncident = useCallback(
    async (
      incident: MultiUseIncidentRecord,
      action: 'ALLOWED' | 'KICKED' | 'BLOCKED' | 'UNBLOCKED'
    ) => {
      setIsActionBusy(true);
      try {
        const res = await executeOwnerMultiUseAction({
          action,
          incident,
          ownerUid: cleanActorUid,
          ownerName: actorName,
        });
        if (incident.sessionId) {
          handledSessionIdsRef.current.add(incident.sessionId);
        }
        notifiedIncidentIdsRef.current.add(incident.id);
        const allowKey = buildAllowedActorKey(
          incident.voucherHash,
          incident.otherActorUid
        );
        if (allowKey) {
          if (action === 'ALLOWED') {
            allowedActorKeysRef.current.add(allowKey);
            setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
          } else if (action === 'KICKED' || action === 'BLOCKED') {
            allowedActorKeysRef.current.delete(allowKey);
            setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
          }
        }
        persistSeenSets();
        setIncidents(
          res.incidents.filter((item) => {
            const itemOwner = (item.ownerUid || '').trim();
            const itemOther = (item.otherActorUid || '').trim();
            return (
              itemOwner === cleanActorUid &&
              itemOther.length > 0 &&
              !isLocalPlaceholderUid(itemOther) &&
              itemOther !== cleanActorUid
            );
          })
        );
        setBlocks(res.blocks);
        if (res.deniedByOwnership) {
          onBriefNotice(
            res.errorAr || 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مملوكة لحساب آخر.'
          );
        } else {
          onBriefNotice(
            action === 'ALLOWED'
              ? `تم السماح للمستخدم ${incident.otherActorName} باستخدام البطاقة.`
              : action === 'KICKED'
                ? `تم منع جلسة ${incident.otherActorName} وإرسال إشعار له.`
                : action === 'BLOCKED'
                  ? `تم حظر ${incident.otherActorName} من البطاقة.`
                  : `تم إلغاء حظر ${incident.otherActorName}.`
          );
        }
      } catch {
        onBriefNotice('تعذّر إتمام الإجراء على السحابة حالياً. تحقق من الاتصال أو صلاحية ملكية البطاقة.');
      } finally {
        setIsActionBusy(false);
      }
    },
    [cleanActorUid, actorName, onBriefNotice, persistSeenSets]
  );

  const handleToggleBlock = useCallback(
    async (block: VoucherGuardBlockRecord, nextIsActive: boolean) => {
      setIsActionBusy(true);
      try {
        if (nextIsActive) {
          const allowKey = buildAllowedActorKey(
            block.voucherHash,
            block.blockedActorUid
          );
          if (allowKey && allowedActorKeysRef.current.has(allowKey)) {
            allowedActorKeysRef.current.delete(allowKey);
            setAllowedActorKeys(Array.from(allowedActorKeysRef.current));
            persistSeenSets();
          }
        }
        const nextBlocks = await toggleVoucherBlockStatus({
          block,
          nextIsActive,
          actorUid: cleanActorUid,
          actorName,
        });
        setBlocks(
          cleanActorUid
            ? nextBlocks.filter(
                (item) =>
                  (item.blockedByUid || '').trim() === cleanActorUid &&
                  (item.blockedActorUid || '').trim() !== cleanActorUid
              )
            : nextBlocks
        );
        onBriefNotice(
          nextIsActive
            ? `تم تفعيل حظر ${block.blockedActorName}.`
            : `تم فك الحظر عن ${block.blockedActorName}.`
        );
      } catch {
        onBriefNotice('تعذّر تحديث حالة الحظر حالياً.');
      } finally {
        setIsActionBusy(false);
      }
    },
    [cleanActorUid, actorName, onBriefNotice, persistSeenSets]
  );

  const archiveRejectedReportToPhone = useCallback(
    async (report: RejectedVoucherAnalysisReport) => {
      const archived = archiveRejectedReportCopy(report, Date.now());
      const next = await saveLocalRejectedVoucherNotice(archived);
      setArchivedRejectedNotices(next);
      onBriefNotice('تم حفظ نسخة من التقرير في قسم الاستخدام المتعدد بالهاتف.');
    },
    [onBriefNotice]
  );

  const removeArchivedRejectedNotice = useCallback(
    async (id: string) => {
      const next = await deleteLocalRejectedVoucherNotice(id);
      setArchivedRejectedNotices(next);
      onBriefNotice('تم حذف التقرير المحفوظ من السجل.');
    },
    [onBriefNotice]
  );

  const markNoticeAsRead = useCallback(
    async (notice: SupportInboxNotificationRecord) => {
      const next = await markSupportInboxNoticeRead(notice);
      setSupportInboxNotices(
        next.filter((n) => !actorUid || n.recipientUid === actorUid)
      );
    },
    [actorUid]
  );

  const dismissNotice = useCallback(
    async (notice: SupportInboxNotificationRecord) => {
      setSupportInboxNotices((prev) => prev.filter((n) => n.id !== notice.id));
      const next = await dismissSupportInboxNotice(notice);
      setSupportInboxNotices(
        next.filter((n) => !actorUid || n.recipientUid === actorUid)
      );
      AndroidBridge.clearSupportNotifications();
    },
    [actorUid]
  );

  const dismissAllNotices = useCallback(
    async (notices: SupportInboxNotificationRecord[]) => {
      if (notices.length === 0) return;
      const targetIds = new Set(notices.map((n) => n.id));
      setSupportInboxNotices((prev) => prev.filter((n) => !targetIds.has(n.id)));
      let latest: SupportInboxNotificationRecord[] = [];
      for (const notice of notices) {
        latest = await dismissSupportInboxNotice(notice);
      }
      setSupportInboxNotices(
        latest.filter((n) => !actorUid || n.recipientUid === actorUid)
      );
      AndroidBridge.clearSupportNotifications();
    },
    [actorUid]
  );

  const activeConnectedSessions = useMemo(() => {
    const out: VoucherGuardSessionRecord[] = [];
    for (const guard of ownedGuards) {
      const guardOwner = (guard.ownerUid || '').trim();
      const list = sessionsByHash[guard.voucherHash] ?? [];
      for (const s of list) {
        if (s.status !== 'ACTIVE') continue;
        const sessActor = (s.actorUid || '').trim();
        // Never show the account owner himself or local placeholder as a multi-use card user
        if (
          !sessActor ||
          isLocalPlaceholderUid(sessActor) ||
          sessActor === guardOwner ||
          (cleanActorUid && sessActor === cleanActorUid)
        ) {
          continue;
        }
        out.push(s);
      }
    }
    return out.sort((a, b) => b.lastSeenAtMillis - a.lastSeenAtMillis);
  }, [ownedGuards, sessionsByHash, cleanActorUid]);

  return {
    ownedGuards,
    activeConnectedSessions,
    incidents,
    blocks,
    allowedActorKeys,
    archivedRejectedNotices,
    supportInboxNotices,
    activeMultiUseAlert,
    isActionBusy,
    handleOwnerAlertAction,
    handleActionOnLoggedIncident,
    handleToggleBlock,
    archiveRejectedReportToPhone,
    removeArchivedRejectedNotice,
    markNoticeAsRead,
    dismissNotice,
    dismissAllNotices,
  };
}
