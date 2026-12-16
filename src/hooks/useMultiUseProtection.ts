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
  executeOwnerMultiUseAction,
  fetchVoucherGuardContextForAnalysis,
  loadInitialMultiUseState,
  markSupportInboxNoticeRead,
  subscribeActiveSessionKickStatus,
  subscribeOwnedVoucherGuards,
  subscribeSupportInboxNotices,
  subscribeVoucherGuardSessions,
  toggleVoucherBlockStatus,
} from '../services/multiUseProtectionService';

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
  const localDeviceIdRef = useRef<string>('');
  const activeVoucherHashRef = useRef<string>('');

  const hydrateMultiUseLocalData = useCallback(async () => {
    const [state, rejectedList] = await Promise.all([
      loadInitialMultiUseState(),
      loadLocalRejectedVoucherNotices(),
    ]);
    setIncidents(state.incidents);
    setBlocks(state.blocks);
    setArchivedRejectedNotices(rejectedList);
  }, []);

  useEffect(() => {
    void getOrCreateLocalDeviceId().then((id) => {
      localDeviceIdRef.current = id;
    });
    void hydrateMultiUseLocalData();
    const unsub = subscribeLocalSyncChannel(() => {
      void hydrateMultiUseLocalData();
    });
    return unsub;
  }, [hydrateMultiUseLocalData]);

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

  // Subscribe to sessions on each owned voucher guard
  useEffect(() => {
    if (!isVerifiedSession || ownedGuards.length === 0) {
      setSessionsByHash({});
      return;
    }
    const unsubs = ownedGuards.map((g) => {
      void fetchVoucherGuardContextForAnalysis(g.voucherHash).then((ctx) => {
        if (ctx.accountUsages.length > 0) {
          setUsagesByHash((prev) => ({
            ...prev,
            [g.voucherHash]: ctx.accountUsages,
          }));
        }
      });
      return subscribeVoucherGuardSessions(g.voucherHash, (sessions) => {
        setSessionsByHash((prev) => ({
          ...prev,
          [g.voucherHash]: sessions,
        }));
      });
    });
    return () => {
      for (const u of unsubs) u();
    };
  }, [isVerifiedSession, ownedGuards]);

  // Detect live multi-use intrusion for the owner & trigger alert modal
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

      setActiveMultiUseAlert(incident);
      void saveLocalMultiUseIncident(incident).then(setIncidents);
      break;
    }
  }, [
    isVerifiedSession,
    actorUid,
    ownedGuards,
    sessionsByHash,
    usagesByHash,
    activeVoucherCode,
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
        const res = await executeOwnerMultiUseAction({
          action,
          incident: activeMultiUseAlert,
          ownerUid: actorUid,
          ownerName: actorName,
        });
        setIncidents(res.incidents);
        setBlocks(res.blocks);
        setActiveMultiUseAlert(null);

        if (action === 'DISMISSED') {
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
      } finally {
        setIsActionBusy(false);
      }
    },
    [activeMultiUseAlert, actorUid, actorName, onBriefNotice]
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
        setIncidents(res.incidents);
        setBlocks(res.blocks);
        onBriefNotice(
          action === 'KICKED'
            ? `تم منع جلسة ${incident.otherActorName} وإرسال إشعار له.`
            : action === 'BLOCKED'
              ? `تم حظر ${incident.otherActorName} من البطاقة.`
              : `تم إلغاء حظر ${incident.otherActorName}.`
        );
      } finally {
        setIsActionBusy(false);
      }
    },
    [actorUid, actorName, onBriefNotice]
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
        setBlocks(nextBlocks);
        onBriefNotice(
          nextIsActive
            ? `تم تفعيل حظر ${block.blockedActorName}.`
            : `تم فك الحظر عن ${block.blockedActorName}.`
        );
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

  const activeConnectedSessions = useMemo(() => {
    const out: VoucherGuardSessionRecord[] = [];
    for (const guard of ownedGuards) {
      const list = sessionsByHash[guard.voucherHash] ?? [];
      for (const s of list) {
        if (s.status === 'ACTIVE') {
          out.push(s);
        }
      }
    }
    return out.sort((a, b) => b.lastSeenAtMillis - a.lastSeenAtMillis);
  }, [ownedGuards, sessionsByHash]);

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
  };
}
