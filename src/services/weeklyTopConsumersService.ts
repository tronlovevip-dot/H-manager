import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
  TombstoneEvent,
  WeeklyTopConsumerArchiveRecord,
} from '../types/nitroFeatures';
import {
  applyAuditedArchiveCorrection,
  buildWeeklyArchiveRecord,
  computeWeeklyTopConsumers,
  getAdenWeekWindowForYmd,
  isWeekEnded,
  listEndedWeekWindowsWithData,
  mergeWeeklyArchives,
} from '../utils/topConsumersLogic';
import {
  loadLocalWeeklyTopConsumerArchives,
  putManyLocalWeeklyTopConsumerArchives,
  saveLocalWeeklyTopConsumerArchive,
} from './localNitroDb';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';

const WEEKLY_TOP_CONSUMERS_COLLECTION = 'weekly_top_consumers';
const MAX_SNAPSHOT_JSON_BYTES = 140_000;

interface FirestoreWeeklyArchiveDoc {
  week_id: string;
  start_ymd: string;
  end_ymd: string;
  start_at_millis: number;
  end_at_millis: number;
  status: 'FINALIZED';
  finalized_at_millis: number;
  total_weekly_bytes: number;
  total_weekly_dl_bytes: number;
  total_weekly_ul_bytes: number;
  has_separate_dl_ul: boolean;
  active_consumers_count: number;
  is_joint_tie: boolean;
  winner_uids: string[];
  correction_count: number;
  snapshot_json: string;
  updated_by_uid: string;
}

function serializeArchiveCompact(record: WeeklyTopConsumerArchiveRecord): string {
  const full = JSON.stringify(record);
  if (full.length <= MAX_SNAPSHOT_JSON_BYTES) return full;
  // Strip large inline avatar data URLs if snapshot approaches Firestore rules string cap
  const slim: WeeklyTopConsumerArchiveRecord = {
    ...record,
    winners: record.winners.map((w) => ({
      ...w,
      avatarData:
        w.avatarData && w.avatarData.length <= 24_000 ? w.avatarData : undefined,
    })),
    top10: record.top10.map((entry) => ({
      ...entry,
      avatarData:
        entry.avatarData && entry.avatarData.length <= 8_000
          ? entry.avatarData
          : undefined,
    })),
  };
  const slimJson = JSON.stringify(slim);
  if (slimJson.length <= MAX_SNAPSHOT_JSON_BYTES) return slimJson;
  const ultraSlim: WeeklyTopConsumerArchiveRecord = {
    ...slim,
    winners: slim.winners.map((w) => ({ ...w, avatarData: undefined })),
    top10: slim.top10.map((e) => ({ ...e, avatarData: undefined })),
  };
  return JSON.stringify(ultraSlim);
}

function parseFirestoreArchiveDoc(
  raw: Record<string, unknown>
): WeeklyTopConsumerArchiveRecord | null {
  try {
    if (typeof raw.snapshot_json === 'string' && raw.snapshot_json.trim().startsWith('{')) {
      const parsed = JSON.parse(raw.snapshot_json) as WeeklyTopConsumerArchiveRecord;
      if (parsed && typeof parsed.weekId === 'string' && parsed.status === 'FINALIZED') {
        return {
          ...parsed,
          correctionLogs: Array.isArray(parsed.correctionLogs)
            ? parsed.correctionLogs
            : [],
          top10: Array.isArray(parsed.top10) ? parsed.top10 : [],
          winners: Array.isArray(parsed.winners) ? parsed.winners : [],
        };
      }
    }
  } catch {
    // Malformed snapshot JSON ignored safely
  }
  return null;
}

export async function persistWeeklyArchiveToCloud(
  record: WeeklyTopConsumerArchiveRecord,
  adminUid: string
): Promise<void> {
  const uid = adminUid || auth.currentUser?.uid || '';
  if (!uid || record.status !== 'FINALIZED') return;
  const path = `${WEEKLY_TOP_CONSUMERS_COLLECTION}/${record.weekId}`;
  const snapshotJson = serializeArchiveCompact(record);

  const payload: FirestoreWeeklyArchiveDoc & { updated_at: ReturnType<typeof serverTimestamp> } = {
    week_id: record.weekId,
    start_ymd: record.startYmd,
    end_ymd: record.endYmd,
    start_at_millis: Math.max(0, Math.floor(record.startAtMillis)),
    end_at_millis: Math.max(0, Math.floor(record.endAtMillis)),
    status: 'FINALIZED',
    finalized_at_millis: Math.max(1, Math.floor(record.finalizedAtMillis ?? Date.now())),
    total_weekly_bytes: Math.max(0, Math.floor(record.totalWeeklyBytes)),
    total_weekly_dl_bytes: Math.max(0, Math.floor(record.totalWeeklyDownloadBytes)),
    total_weekly_ul_bytes: Math.max(0, Math.floor(record.totalWeeklyUploadBytes)),
    has_separate_dl_ul: Boolean(record.hasSeparateDlUl),
    active_consumers_count: Math.max(0, Math.floor(record.activeConsumersCount)),
    is_joint_tie: Boolean(record.isJointTie),
    winner_uids: record.winners.map((w) => w.uid).slice(0, 10),
    correction_count: Math.max(0, record.correctionLogs?.length ?? 0),
    snapshot_json: snapshotJson,
    updated_by_uid: uid,
    updated_at: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, WEEKLY_TOP_CONSUMERS_COLLECTION, record.weekId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeWeeklyTopConsumerArchives(
  isAdmin: boolean,
  onUpdate: (archives: WeeklyTopConsumerArchiveRecord[]) => void
): Unsubscribe {
  if (!isAdmin || !auth.currentUser?.uid) {
    return () => {};
  }
  let active = true;

  // Immediate local-first hydration
  loadLocalWeeklyTopConsumerArchives()
    .then((local) => {
      if (active) onUpdate(local);
    })
    .catch(() => {});

  const q = query(
    collection(db, WEEKLY_TOP_CONSUMERS_COLLECTION),
    orderBy('week_id', 'desc'),
    limit(104)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      const remote: WeeklyTopConsumerArchiveRecord[] = [];
      snap.forEach((docSnap) => {
        const parsed = parseFirestoreArchiveDoc(
          docSnap.data() as Record<string, unknown>
        );
        if (parsed) remote.push(parsed);
      });
      loadLocalWeeklyTopConsumerArchives()
        .then(async (local) => {
          const merged = mergeWeeklyArchives({
            localArchives: local,
            remoteArchives: remote,
          });
          if (merged.length > 0) {
            await putManyLocalWeeklyTopConsumerArchives(merged);
          }
          if (active) onUpdate(merged);
        })
        .catch(() => {
          if (active) onUpdate(remote);
        });
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        WEEKLY_TOP_CONSUMERS_COLLECTION
      );
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export async function fetchWeeklyTopConsumerArchivesOnce(): Promise<
  WeeklyTopConsumerArchiveRecord[]
> {
  const local = await loadLocalWeeklyTopConsumerArchives();
  if (!auth.currentUser?.uid) return local;

  try {
    const q = query(
      collection(db, WEEKLY_TOP_CONSUMERS_COLLECTION),
      orderBy('week_id', 'desc'),
      limit(104)
    );
    const snap = await getDocs(q);
    const remote: WeeklyTopConsumerArchiveRecord[] = [];
    snap.forEach((d) => {
      const parsed = parseFirestoreArchiveDoc(d.data() as Record<string, unknown>);
      if (parsed) remote.push(parsed);
    });
    const merged = mergeWeeklyArchives({
      localArchives: local,
      remoteArchives: remote,
    });
    if (merged.length > 0) {
      await putManyLocalWeeklyTopConsumerArchives(merged);
    }
    return merged;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      WEEKLY_TOP_CONSUMERS_COLLECTION
    );
  }
}

/**
 * Reads finalized weekly archives directly from Firestore without merging local IndexedDB
 * state first, preventing local-before-cloud rename races from hiding remote staleness.
 */
export async function fetchRemoteWeeklyTopConsumerArchivesOnce(): Promise<
  WeeklyTopConsumerArchiveRecord[]
> {
  if (!auth.currentUser?.uid) return [];
  const q = query(
    collection(db, WEEKLY_TOP_CONSUMERS_COLLECTION),
    orderBy('week_id', 'desc'),
    limit(104)
  );
  const snap = await getDocs(q);
  const remote: WeeklyTopConsumerArchiveRecord[] = [];
  snap.forEach((d) => {
    const parsed = parseFirestoreArchiveDoc(d.data() as Record<string, unknown>);
    if (parsed) remote.push(parsed);
  });
  return remote;
}

/**
 * Automatically finalizes any ended week (`weekId < currentWeekId`) that has real usage records
 * and is NOT yet locked in the archive. Strictly idempotent — never overwrites an existing finalized week!
 */
export async function autoFinalizeEndedWeeksIfNeeded(params: {
  customers: ReadonlyArray<AdminCustomerRecord>;
  customerVoucherUsages: ReadonlyArray<CustomerVoucherUsageRecord>;
  tombstones?: ReadonlyArray<TombstoneEvent>;
  existingArchives: ReadonlyArray<WeeklyTopConsumerArchiveRecord>;
  adminUid: string;
  nowMillis?: number;
}): Promise<{
  archives: WeeklyTopConsumerArchiveRecord[];
  newlyFinalizedWeekIds: string[];
}> {
  const nowMillis = params.nowMillis ?? Date.now();
  const existingById = new Map<string, WeeklyTopConsumerArchiveRecord>();
  for (const a of params.existingArchives) {
    if (a?.weekId && a.status === 'FINALIZED') {
      existingById.set(a.weekId, a);
    }
  }

  const endedWindows = listEndedWeekWindowsWithData({
    customerVoucherUsages: params.customerVoucherUsages,
    customers: params.customers,
    nowMillis,
  });

  const newlyFinalized: WeeklyTopConsumerArchiveRecord[] = [];
  for (const win of endedWindows) {
    // Idempotency guard: already finalized weeks are NEVER overwritten automatically
    if (existingById.has(win.weekId)) continue;
    if (!isWeekEnded(win, nowMillis)) continue;

    const computed = computeWeeklyTopConsumers({
      window: win,
      customers: params.customers,
      customerVoucherUsages: params.customerVoucherUsages,
      tombstones: params.tombstones,
      nowMillis,
    });
    if (computed.totalWeeklyBytes <= 0 || computed.winners.length === 0) continue;

    const archiveRec = buildWeeklyArchiveRecord({
      computed,
      status: 'FINALIZED',
      finalizedAtMillis: nowMillis,
      correctionLogs: [],
      updatedByUid: params.adminUid,
      updatedAtMillis: nowMillis,
    });
    newlyFinalized.push(archiveRec);
    existingById.set(win.weekId, archiveRec);
  }

  if (newlyFinalized.length > 0) {
    await putManyLocalWeeklyTopConsumerArchives(newlyFinalized);
    for (const rec of newlyFinalized) {
      try {
        await persistWeeklyArchiveToCloud(rec, params.adminUid);
      } catch {
        // Local archive is already locked safely; will push on next manual sync/reconnect
      }
    }
  }

  const sorted = Array.from(existingById.values()).sort((a, b) =>
    b.weekId.localeCompare(a.weekId)
  );
  return {
    archives: sorted,
    newlyFinalizedWeekIds: newlyFinalized.map((r) => r.weekId),
  };
}

/**
 * Applies an explicit MT Admin audited correction to a finalized past week when late offline
 * records arrive, saving both locally and in Firestore with full before/after audit metadata.
 */
export async function commitAuditedWeeklyArchiveCorrection(params: {
  archived: WeeklyTopConsumerArchiveRecord;
  customers: ReadonlyArray<AdminCustomerRecord>;
  customerVoucherUsages: ReadonlyArray<CustomerVoucherUsageRecord>;
  tombstones?: ReadonlyArray<TombstoneEvent>;
  actorUid: string;
  reason: string;
}): Promise<WeeklyTopConsumerArchiveRecord> {
  const win = getAdenWeekWindowForYmd(params.archived.weekId);
  const recomputed = computeWeeklyTopConsumers({
    window: win,
    customers: params.customers,
    customerVoucherUsages: params.customerVoucherUsages,
    tombstones: params.tombstones,
  });
  const corrected = applyAuditedArchiveCorrection({
    archived: params.archived,
    recomputed,
    actorUid: params.actorUid,
    reason: params.reason,
  });
  await saveLocalWeeklyTopConsumerArchive(corrected);
  await persistWeeklyArchiveToCloud(corrected, params.actorUid);
  return corrected;
}
