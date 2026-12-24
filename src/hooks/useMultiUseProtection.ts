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
  buildMultiUseIncidentRecord,
  findActiveMultiUseIntrusion,
} from '../utils/multiUseProtectionLogic';
import { archiveRejectedReportCopy } from '../utils/rejectedVoucherAnalysisLogic';
import {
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
}

function getMultiUseSeenStorageKey(uid: string): string {
  return `nitro_multi_use_seen_v1_${uid}`;
}

function readPersistedMultiUseSeen(uid: string): PersistedMultiUseSeenState {
  const empty: PersistedMultiUseSeenState = {
    handledSessionIds: [],
    notifiedIncidentIds: [],
    notifiedForeignGuardKeys: [],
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
  const [isActionBusy, setIsActionBusy] = useState(false);

  const handledSessionIdsRef = useRef<Set<string>>(new Set());
  const notifiedIncidentIdsRef = useRef<Set<string>>(new Set());
  const notifiedForeignGuardKeysRef = useRef<Set<string>>(new Set());
  const registeredSessionKeyRef = useRef<string>('');
  const localDeviceIdRef = useRef<string>('');
  const activeVoucherHashRef = useRef<string>('');
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  const persistSeenSets = useCallback(() => {
    if (!actorUid) return;
    writePersistedMultiUseSeen(actorUid, {
      handledSessionIds: Array.from(handledSessionIdsRef.current),
      notifiedIncidentIds: Array.from(notifiedIncidentIdsRef.current),
      notifiedForeignGuardKeys: Array.from(notifiedForeignGuardKeysRef.current),
    });
  }, [actorUid]);

  const hydrateMultiUseLocalData = useCallback(async () => {
    if (!actorUid) {
      handledSessionIdsRef.current = new Set();
      notifiedIncidentIdsRef.current = new Set();
      notifiedForeignGuardKeysRef.current = new Set();
      setIncidents([]);
      setBlocks([]);
      setArchivedRejectedNotices([]);
      setActiveMultiUseAlert(null);
      return;
    }
    const persisted = readPersistedMultiUseSeen(actorUid);
    for (const sid of persisted.handledSessionIds) {
      handledSessionIdsRef.current.add(sid);
    }
    for (const iid of persisted.notifiedIncidentIds) {
      notifiedIncidentIdsRef.current.add(iid);
    }
    for (const fkey of persisted.notifiedForeignGuardKeys) {
      notifiedForeignGuardKeysRef.current.add(fkey);
    }

    const [state, rejectedList] = await Promise.all([
      loadInitialMultiUseState(),
      loadLocalRejectedVoucherNotices(),
    ]);
    const ownerIncidents = state.incidents.filter(
      (item) =>
        item.ownerUid === actorUid &&
        (!item.otherActorUid || item.otherActorUid !== actorUid)
    );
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
    }
    if (addedSeen) {
      writePersistedMultiUseSeen(actorUid, {
        handledSessionIds: Array.from(handledSessionIdsRef.current),
        notifiedIncidentIds: Array.from(notifiedIncidentIdsRef.current),
        notifiedForeignGuardKeys: Array.from(notifiedForeignGuardKeysRef.current),
      });
    }
    setIncidents(ownerIncidents);
    setBlocks(state.blocks.filter((item) => item.blockedByUid === actorUid));
    setArchivedRejectedNotices(rejectedList);
  }, [actorUid]);

  useEffect(() => {
    handledSessionIdsRef.current = new Set();
    notifiedIncidentIdsRef.current = new Set();
    notifiedForeignGuardKeysRef.current = new Set();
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
      if (guard && guard.ownerUid && guard.ownerUid !== actorUid) {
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
    if (!isVerifiedSession || !actorUid || ownedGuards.length === 0) return;

    for (const guard of ownedGuards) {
      const sessions = sessionsByHash[guard.voucherHash] ?? [];
      const intruding = findActiveMultiUseIntrusion({
        guard,
        sessions,
        ownerUid: actorUid,
        ownerDeviceId: localDeviceIdRef.current,
        handledSessionIds: handledSessionIdsRef.current,
        excludeOwnerAccount: true,
      });
      if (!intruding) continue;

      const usages = usagesByHash[guard.voucherHash] ?? [];
      const ownerUsage = usages.find((u) => u.uid === actorUid)?.bytesUsed ?? 0;
      const otherUsage =
        usages.find((u) => u.uid === intruding.actorUid)?.bytesUsed ?? 0;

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
          all.filter(
            (item) =>
              item.ownerUid === actorUid &&
              (!item.otherActorUid || item.otherActorUid !== actorUid)
          )
        )
      );
      break;
    }
  }, [
    isVerifiedSession,
    actorUid,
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
    async (action: 'DISMISSED' | 'KICKED' | 'BLOCKED') => {
      if (!activeMultiUseAlert) return;
      setIsActionBusy(true);
      try {
        handledSessionIdsRef.current.add(activeMultiUseAlert.sessionId);
        notifiedIncidentIdsRef.current.add(activeMultiUseAlert.id);
        persistSeenSets();
        const res = await executeOwnerMultiUseAction({
          action,
          incident: activeMultiUseAlert,
          ownerUid: actorUid,
          ownerName: actorName,
        });
        setIncidents(
          res.incidents.filter(
            (item) =>
              item.ownerUid === actorUid &&
              (!item.otherActorUid || item.otherActorUid !== actorUid)
          )
        );
        setBlocks(res.blocks);
        setActiveMultiUseAlert(null);

        if (res.deniedByOwnership) {
          onBriefNotice(
            res.errorAr || 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مملوكة لحساب آخر.'
          );
        } else if (action === 'DISMISSED') {
          onBriefNotice('تم إغلاق التنبيه وحفظ الحالة في قسم الاستخدام المتعدد.');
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
    [activeMultiUseAlert, actorUid, actorName, onBriefNotice, persistSeenSets]
  );

  const handleActionOnLoggedIncident = useCallback(
    async (
      incident: MultiUseIncidentRecord,
      action: 'KICKED' | 'BLOCKED' | 'UNBLOCKED'
    ) => {
      setIsActionBusy(true);
      try {
        const res = await executeOwnerMultiUseAction({
          action,
          incident,
          ownerUid: actorUid,
          ownerName: actorName,
        });
        if (incident.sessionId) {
          handledSessionIdsRef.current.add(incident.sessionId);
        }
        notifiedIncidentIdsRef.current.add(incident.id);
        persistSeenSets();
        setIncidents(
          res.incidents.filter(
            (item) =>
              item.ownerUid === actorUid &&
              (!item.otherActorUid || item.otherActorUid !== actorUid)
          )
        );
        setBlocks(res.blocks);
        if (res.deniedByOwnership) {
          onBriefNotice(
            res.errorAr || 'لا يمكن تنفيذ هذا الإجراء لأن هذه البطاقة مملوكة لحساب آخر.'
          );
        } else {
          onBriefNotice(
            action === 'KICKED'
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
    [actorUid, actorName, onBriefNotice, persistSeenSets]
  );

  const handleToggleBlock = useCallback(
    async (block: VoucherGuardBlockRecord, nextIsActive: boolean) => {
      setIsActionBusy(true);
      try {
        const nextBlocks = await toggleVoucherBlockStatus({
          block,
          nextIsActive,
          actorUid,
          actorName,
        });
        setBlocks(
          actorUid
            ? nextBlocks.filter((item) => item.blockedByUid === actorUid)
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
    [actorUid, actorName, onBriefNotice]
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
      const list = sessionsByHash[guard.voucherHash] ?? [];
      for (const s of list) {
        if (s.status !== 'ACTIVE') continue;
        // Never show the account owner himself as a multi-use card user
        if (s.actorUid === guard.ownerUid || (actorUid && s.actorUid === actorUid)) {
          continue;
        }
        out.push(s);
      }
    }
    return out.sort((a, b) => b.lastSeenAtMillis - a.lastSeenAtMillis);
  }, [ownedGuards, sessionsByHash, actorUid]);

  return {
    ownedGuards,
    activeConnectedSessions,
    incidents,
    blocks,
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
