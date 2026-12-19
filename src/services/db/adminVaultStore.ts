import type {
  AdminCustomerRecord,
  AdminSupportThread,
  AggregatedHistoricalUsageSummary,
  ChatMessage,
  CustomerVoucherUsageRecord,
  DbOperationLogEntry,
  DbOperationType,
  DbSizeHistoryPoint,
  GameWinnerRecord,
  LocalDbSizeSummary,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
  StoreSizeBreakdownItem,
  TombstoneEvent,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  WeeklyTopConsumerArchiveRecord,
  WinnerCloudDeleteStatus,
  WinnerTombstoneRecord,
} from '../../types/nitroFeatures';
import {
  allocateWheelPrizeAtomically,
  canTransitionPrizeStatus,
  dedupeWinnersById,
  isAdminAccountRecord,
  maskPrizeCode,
  mergeCustomersWithTombstones,
  mergeWinnerTombstones,
} from '../../utils/adminHubLogic';
import {
  buildOldest25PercentCleanupPlan,
  computeDbCapEvaluation,
  estimateJsonUtf8Bytes,
  LOCAL_DB_MAX_BYTES,
  NITRO_BACKUP_FORMAT_VERSION,
} from '../../utils/hybridSyncLogic';
import {
  base64ToBytes,
  broadcastSyncNotification,
  bytesToBase64,
  decryptPrizeCodeLocally,
  deleteOneFromStore,
  encryptPrizeCodeLocally,
  getAllFromStore,
  getOneFromStore,
  hasIndexedDb,
  hashPrizeCodeSha256,
  type LocalSyncBundle,
  openNitroDb,
  putManyInStore,
  putOneInStore,
  type SyncQueueItem,
  toArrayBuffer,
} from './dbCore';
import {
  enqueueSyncEvent,
  getActiveResetEpoch,
  getRelayTtlHours,
  setActiveResetEpoch,
  setRelayTtlHours,
} from './syncQueueStore';
import {
  loadLocalCustomerVoucherUsages,
  loadLocalUsedVouchers,
  loadLocalVoucherSessions,
  loadLocalWeeklyTopConsumerArchives,
  type StoredDailyUsageRow,
} from './usageStore';
import { loadLocalSupportThreads } from './supportStore';
import { autoFulfillLocalBackordersAfterRestock } from './cardsAndGiftsStore';

// ====================== ADMIN PRIZE INVENTORY (ENCRYPTED) ======================

export async function loadLocalPrizeInventory(): Promise<PrizeVoucherRecord[]> {
  const list = await getAllFromStore<PrizeVoucherRecord>(
    'prize_vouchers_encrypted'
  );
  return list.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

export async function addBulkPrizeVouchersEncryptedDetailed(params: {
  validCodes: string[];
  prizeProfile: string;
  prizeCategory?: 'GAME_PRIZE' | 'NEW_USER_WELCOME';
}): Promise<{
  created: Array<{
    record: PrizeVoucherRecord;
    rawCode: string;
  }>;
  inventory: PrizeVoucherRecord[];
}> {
  const now = Date.now();
  const category =
    params.prizeCategory === 'NEW_USER_WELCOME'
      ? 'NEW_USER_WELCOME'
      : 'GAME_PRIZE';
  const defaultProfile =
    category === 'NEW_USER_WELCOME'
      ? 'هدية ترحيب مستخدم جديد · نيترو'
      : 'نيترو هدية 1 جيجا · 4M';
  const createdPairs: Array<{ record: PrizeVoucherRecord; rawCode: string }> = [];
  for (let i = 0; i < params.validCodes.length; i++) {
    const code = params.validCodes[i].trim();
    const [encryptedCode, codeHash] = await Promise.all([
      encryptPrizeCodeLocally(code),
      hashPrizeCodeSha256(code),
    ]);
    createdPairs.push({
      rawCode: code,
      record: {
        id: `pv_${now}_${i}_${codeHash.slice(0, 8)}`,
        encryptedCode,
        codeHash,
        maskedCode: maskPrizeCode(code),
        prizeProfile: params.prizeProfile || defaultProfile,
        prizeCategory: category,
        status: 'AVAILABLE',
        createdAtMillis: now + i,
        assignedAtMillis: null,
        assignedToUid: null,
        assignedToName: null,
        deliveredAtMillis: null,
        redeemedAtMillis: null,
        winRecordId: null,
      },
    });
  }
  await putManyInStore(
    'prize_vouchers_encrypted',
    createdPairs.map((pair) => pair.record)
  );
  if (category === 'GAME_PRIZE') {
    try {
      await autoFulfillLocalBackordersAfterRestock();
    } catch {
      // Non-fatal if IndexedDB store or crypto key unavailable during background restock
    }
  }
  const inventory = await loadLocalPrizeInventory();
  return { created: createdPairs, inventory };
}

export async function addBulkPrizeVouchersEncrypted(params: {
  validCodes: string[];
  prizeProfile: string;
  prizeCategory?: 'GAME_PRIZE' | 'NEW_USER_WELCOME';
}): Promise<PrizeVoucherRecord[]> {
  const { inventory } = await addBulkPrizeVouchersEncryptedDetailed(params);
  return inventory;
}

export async function updateLocalPrizeStatus(params: {
  id: string;
  nextStatus: PrizeVoucherStatus;
}): Promise<PrizeVoucherRecord[]> {
  const item = await getOneFromStore<PrizeVoucherRecord>(
    'prize_vouchers_encrypted',
    params.id
  );
  if (!item || !canTransitionPrizeStatus(item.status, params.nextStatus)) {
    return loadLocalPrizeInventory();
  }
  const now = Date.now();
  const updated: PrizeVoucherRecord = {
    ...item,
    status: params.nextStatus,
    deliveredAtMillis:
      params.nextStatus === 'DELIVERED' ? now : item.deliveredAtMillis ?? null,
    redeemedAtMillis:
      params.nextStatus === 'REDEEMED' ? now : item.redeemedAtMillis ?? null,
  };
  await putOneInStore('prize_vouchers_encrypted', updated);
  return loadLocalPrizeInventory();
}

export async function deleteLocalPrizesByIds(ids: string[]): Promise<{
  deletedCount: number;
  inventory: PrizeVoucherRecord[];
  winners: GameWinnerRecord[];
}> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    const [inventory, winners] = await Promise.all([
      loadLocalPrizeInventory(),
      loadLocalWinners(),
    ]);
    return { deletedCount: 0, inventory, winners };
  }

  const before = await measureLocalDbSizeSummary();
  const idSet = new Set(uniqueIds);
  const existingPrizes = await loadLocalPrizeInventory();
  const matchingCount = existingPrizes.filter((p) => idSet.has(p.id)).length;

  const db = await openNitroDb();
  const winners = await loadLocalWinners();
  const affectedWinners = winners
    .filter((w) => w.prizeVoucherId && idSet.has(w.prizeVoucherId))
    .map((w) => ({
      ...w,
      prizeVoucherId: null,
    }));

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      ['prize_vouchers_encrypted', 'wheel_winners'],
      'readwrite'
    );
    const prizeStore = tx.objectStore('prize_vouchers_encrypted');
    for (const id of uniqueIds) {
      prizeStore.delete(id);
    }
    if (affectedWinners.length > 0) {
      const winnerStore = tx.objectStore('wheel_winners');
      for (const w of affectedWinners) {
        winnerStore.put(w);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const [after, nextInventory, nextWinners] = await Promise.all([
    measureLocalDbSizeSummary(),
    loadLocalPrizeInventory(),
    loadLocalWinners(),
  ]);

  if (matchingCount > 0) {
    await appendDbOperationLog({
      operationType: 'delete_data',
      reason: 'حذف أكواد جوائز من مخزون الإدارة العليا',
      sizeBeforeBytes: before.totalBytes,
      sizeAfterBytes: after.totalBytes,
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      deletedRecordsCount: matchingCount,
      details: `تم حذف ${matchingCount} كود جائزة من المخزون وفك ارتباط ${affectedWinners.length} سجل فوز مرتبط مع إبقاء سجل الفائزين محفوظاً.`,
    });
    broadcastSyncNotification('PRIZE_DELETED');
  }

  return {
    deletedCount: matchingCount,
    inventory: nextInventory,
    winners: nextWinners,
  };
}

export async function allocatePrizeForWheelWin(params: {
  winnerUid: string;
  winnerName: string;
  winRecordId: string;
  preferredPrizeProfile?: string;
}): Promise<{
  allocatedPrize: PrizeVoucherRecord | null;
  decryptedCode: string | null;
  inventory: PrizeVoucherRecord[];
}> {
  const current = await loadLocalPrizeInventory();
  const { allocated, inventory } = allocateWheelPrizeAtomically({
    inventory: current,
    winnerUid: params.winnerUid,
    winnerName: params.winnerName,
    winRecordId: params.winRecordId,
    preferredPrizeProfile: params.preferredPrizeProfile,
  });

  if (!allocated) {
    return {
      allocatedPrize: null,
      decryptedCode: null,
      inventory: current,
    };
  }

  await putOneInStore('prize_vouchers_encrypted', allocated);
  const decryptedCode = await decryptPrizeCodeLocally(allocated.encryptedCode);
  return {
    allocatedPrize: allocated,
    decryptedCode,
    inventory,
  };
}

// ====================== WINNERS, TOMBSTONES & CUSTOMERS ======================

export async function loadLocalWinnerTombstones(): Promise<
  WinnerTombstoneRecord[]
> {
  const rows = await getAllFromStore<WinnerTombstoneRecord>('winner_tombstones');
  return rows.sort((a, b) => b.deletedAtMillis - a.deletedAtMillis);
}

export async function loadPendingWinnerCloudDeleteTombstones(): Promise<
  WinnerTombstoneRecord[]
> {
  const rows = await loadLocalWinnerTombstones();
  return rows.filter((t) => t.cloudDeleteStatus !== 'DONE');
}

export async function isWinnerTombstoned(winId: string): Promise<boolean> {
  const cleanId = (winId || '').trim();
  if (!cleanId) return false;
  const existing = await getOneFromStore<WinnerTombstoneRecord>(
    'winner_tombstones',
    cleanId
  );
  return Boolean(existing);
}

export async function updateWinnerTombstoneCloudState(params: {
  winId: string;
  status: WinnerCloudDeleteStatus;
  deletedByUid?: string;
  lastError?: string | null;
  incrementAttempt?: boolean;
}): Promise<void> {
  const cleanId = params.winId.trim();
  if (!cleanId) return;
  const now = Date.now();
  const prev = await getOneFromStore<WinnerTombstoneRecord>(
    'winner_tombstones',
    cleanId
  );
  const nextStatus: WinnerCloudDeleteStatus =
    prev?.cloudDeleteStatus === 'DONE' ? 'DONE' : params.status;
  const nextRecord: WinnerTombstoneRecord = {
    winId: cleanId,
    deletedAtMillis: prev?.deletedAtMillis ?? now,
    deletedByUid: prev?.deletedByUid || params.deletedByUid || 'mt-admin',
    cloudDeleteStatus: nextStatus,
    attempts: (prev?.attempts ?? 0) + (params.incrementAttempt ? 1 : 0),
    lastAttemptMillis: now,
    lastError: nextStatus === 'DONE' ? null : params.lastError ?? null,
  };
  await putOneInStore('winner_tombstones', nextRecord);
}

export async function applyIncomingWinnerTombstones(
  incoming: WinnerTombstoneRecord[]
): Promise<{
  tombstones: WinnerTombstoneRecord[];
  winners: GameWinnerRecord[];
}> {
  if (incoming.length === 0) {
    const [tombstones, winners] = await Promise.all([
      loadLocalWinnerTombstones(),
      loadLocalWinners(),
    ]);
    return { tombstones, winners };
  }

  const [existingTombstones, pendingQueue] = await Promise.all([
    loadLocalWinnerTombstones(),
    getAllFromStore<SyncQueueItem>('sync_queue'),
  ]);

  const merged = mergeWinnerTombstones({
    existing: existingTombstones,
    incoming,
  });
  const deadIds = merged.map((t) => t.winId);
  const deadSet = new Set(deadIds);
  const queueIdsToRemove = pendingQueue
    .filter((item) => {
      if (item.kind !== 'WHEEL_WIN' && item.kind !== 'PRIZE_ASSIGNMENT') {
        return false;
      }
      const p = (item.payload ?? {}) as Record<string, unknown>;
      const payloadId = typeof p.id === 'string' ? p.id : '';
      const payloadWinId = typeof p.winId === 'string' ? p.winId : '';
      return deadSet.has(payloadId) || deadSet.has(payloadWinId);
    })
    .map((item) => item.id);

  const db = await openNitroDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      ['wheel_winners', 'winner_tombstones', 'sync_queue'],
      'readwrite'
    );
    const winnerStore = tx.objectStore('wheel_winners');
    const tombStore = tx.objectStore('winner_tombstones');
    const queueStore = tx.objectStore('sync_queue');
    for (const t of merged) {
      tombStore.put(t);
    }
    for (const id of deadIds) {
      winnerStore.delete(id);
    }
    for (const qId of queueIdsToRemove) {
      queueStore.delete(qId);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  broadcastSyncNotification('WHEEL_WINNER_DELETED');
  const [tombstones, winners] = await Promise.all([
    loadLocalWinnerTombstones(),
    loadLocalWinners(),
  ]);
  return { tombstones, winners };
}

export async function loadLocalWinners(): Promise<GameWinnerRecord[]> {
  const [list, tombstones] = await Promise.all([
    getAllFromStore<GameWinnerRecord>('wheel_winners'),
    getAllFromStore<WinnerTombstoneRecord>('winner_tombstones'),
  ]);
  return dedupeWinnersById(list, tombstones);
}

export async function saveLocalWinner(
  winner: GameWinnerRecord,
  queueForSync = true
): Promise<boolean> {
  const cleanId = (winner.id || '').trim();
  if (!cleanId) return false;
  if (await isWinnerTombstoned(cleanId)) {
    return false;
  }
  const normalized: GameWinnerRecord = {
    ...winner,
    id: cleanId,
  };
  await putOneInStore('wheel_winners', normalized);
  if (queueForSync) {
    await enqueueSyncEvent('WHEEL_WIN', normalized);
  }
  return true;
}

export async function updateLocalWinnerDeliveryStatus(
  winId: string,
  status: GameWinnerRecord['deliveryStatus']
): Promise<GameWinnerRecord[]> {
  const cleanId = (winId || '').trim();
  if (!cleanId || (await isWinnerTombstoned(cleanId))) {
    return loadLocalWinners();
  }
  const existing = await getOneFromStore<GameWinnerRecord>(
    'wheel_winners',
    cleanId
  );
  if (existing && status) {
    await putOneInStore('wheel_winners', {
      ...existing,
      deliveryStatus: status,
    });
  }
  return loadLocalWinners();
}

export async function deleteLocalWheelWinnersByIds(
  winIds: string[],
  actorUid = 'mt-admin',
  queueCrossDeviceTombstone = true
): Promise<{
  deletedCount: number;
  winners: GameWinnerRecord[];
  tombstonesCreated: WinnerTombstoneRecord[];
}> {
  const uniqueIds = Array.from(
    new Set(winIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return {
      deletedCount: 0,
      winners: await loadLocalWinners(),
      tombstonesCreated: [],
    };
  }

  const before = await measureLocalDbSizeSummary();
  const idSet = new Set(uniqueIds);
  const [rawWinners, existingTombstones, pendingQueue] = await Promise.all([
    getAllFromStore<GameWinnerRecord>('wheel_winners'),
    loadLocalWinnerTombstones(),
    getAllFromStore<SyncQueueItem>('sync_queue'),
  ]);

  const existingWinnerById = new Map(rawWinners.map((w) => [w.id, w]));
  const existingTombById = new Map(existingTombstones.map((t) => [t.winId, t]));
  const matchingCount = rawWinners.filter((w) => idSet.has(w.id)).length;
  const now = Date.now();

  const newIncomingTombstones: WinnerTombstoneRecord[] = uniqueIds.map(
    (winId) => {
      const prev = existingTombById.get(winId);
      return {
        winId,
        deletedAtMillis: Math.max(prev?.deletedAtMillis ?? 0, now),
        deletedByUid: actorUid || prev?.deletedByUid || 'mt-admin',
        cloudDeleteStatus:
          prev?.cloudDeleteStatus === 'DONE' ? 'DONE' : 'PENDING',
        attempts: prev?.attempts ?? 0,
        lastAttemptMillis: prev?.lastAttemptMillis ?? null,
        lastError:
          prev?.cloudDeleteStatus === 'DONE' ? null : prev?.lastError ?? null,
      };
    }
  );

  const mergedTombstones = mergeWinnerTombstones({
    existing: existingTombstones,
    incoming: newIncomingTombstones,
  });
  const mergedForTargets = mergedTombstones.filter((t) => idSet.has(t.winId));

  const queueIdsToRemove = pendingQueue
    .filter((item) => {
      if (item.kind !== 'WHEEL_WIN' && item.kind !== 'PRIZE_ASSIGNMENT') {
        return false;
      }
      const p = (item.payload ?? {}) as Record<string, unknown>;
      const payloadId = typeof p.id === 'string' ? p.id : '';
      const payloadWinId = typeof p.winId === 'string' ? p.winId : '';
      return idSet.has(payloadId) || idSet.has(payloadWinId);
    })
    .map((item) => item.id);

  const relayTombstoneItems: SyncQueueItem[] = queueCrossDeviceTombstone
    ? uniqueIds
        .filter((winId) => !existingTombById.has(winId))
        .map((winId, idx) => {
          const targetWinner = existingWinnerById.get(winId);
          return {
            id: `wt_${now}_${idx}_${winId.slice(0, 24)}`,
            kind: 'WINNER_TOMBSTONE' as const,
            payload: {
              winId,
              uid: targetWinner?.uid || 'MT_ADMIN',
              deletedAtMillis: now,
              deletedByUid: actorUid || 'mt-admin',
            },
            createdAtMillis: now,
            synced: false,
          };
        })
    : [];

  const db = await openNitroDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      ['wheel_winners', 'winner_tombstones', 'sync_queue'],
      'readwrite'
    );
    const winnerStore = tx.objectStore('wheel_winners');
    const tombStore = tx.objectStore('winner_tombstones');
    const queueStore = tx.objectStore('sync_queue');
    for (const id of uniqueIds) {
      winnerStore.delete(id);
    }
    for (const tomb of mergedForTargets) {
      tombStore.put(tomb);
    }
    for (const qId of queueIdsToRemove) {
      queueStore.delete(qId);
    }
    for (const qi of relayTombstoneItems) {
      queueStore.put(qi);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const [after, nextWinners] = await Promise.all([
    measureLocalDbSizeSummary(),
    loadLocalWinners(),
  ]);

  if (matchingCount > 0 || relayTombstoneItems.length > 0) {
    await appendDbOperationLog({
      operationType: 'delete_data',
      reason: 'حذف سجلات الفائزين وتسجيل Tombstone محلياً',
      sizeBeforeBytes: before.totalBytes,
      sizeAfterBytes: after.totalBytes,
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      deletedRecordsCount: matchingCount,
      details: `تم حذف ${matchingCount} سجل فوز، وتثبيت ${mergedForTargets.length} سجل Tombstone لمنع العودة، وتنظيف ${queueIdsToRemove.length} حدث مزامنة مرتبط.`,
    });
    broadcastSyncNotification('WHEEL_WINNER_DELETED');
  }

  return {
    deletedCount: matchingCount,
    winners: nextWinners,
    tombstonesCreated: mergedForTargets,
  };
}

export async function loadLocalCustomers(): Promise<AdminCustomerRecord[]> {
  const [customers, tombstones] = await Promise.all([
    getAllFromStore<AdminCustomerRecord>('admin_customers'),
    getAllFromStore<TombstoneEvent>('admin_tombstones'),
  ]);
  const nonAdminCustomers = customers.filter((c) => !isAdminAccountRecord(c));
  return mergeCustomersWithTombstones({
    existing: nonAdminCustomers,
    incoming: [],
    tombstones,
  });
}

export async function loadLocalTombstones(): Promise<TombstoneEvent[]> {
  return getAllFromStore<TombstoneEvent>('admin_tombstones');
}

export async function upsertLocalCustomer(
  customer: AdminCustomerRecord,
  queueForSync = true
): Promise<AdminCustomerRecord[]> {
  if (isAdminAccountRecord(customer)) {
    await deleteOneFromStore('admin_customers', customer.uid).catch(() => undefined);
    return loadLocalCustomers();
  }
  const tomb = await getOneFromStore<TombstoneEvent>(
    'admin_tombstones',
    customer.uid
  );
  if (tomb?.action === 'DELETE_PERMANENT') {
    return loadLocalCustomers();
  }
  const normalized: AdminCustomerRecord =
    tomb?.action === 'DISABLE' ? { ...customer, isDisabled: true } : customer;
  await putOneInStore('admin_customers', normalized);
  if (queueForSync) {
    await enqueueSyncEvent('CUSTOMER_SNAPSHOT', normalized);
  }
  return loadLocalCustomers();
}

export async function applyCustomerTombstone(params: {
  uid: string;
  action: 'DELETE_PERMANENT' | 'DISABLE';
  actorUid: string;
  queueForSync?: boolean;
}): Promise<{ customers: AdminCustomerRecord[]; tombstones: TombstoneEvent[] }> {
  const event: TombstoneEvent = {
    uid: params.uid,
    action: params.action,
    timestampMillis: Date.now(),
    actorUid: params.actorUid,
  };
  await putOneInStore('admin_tombstones', event);
  if (params.action === 'DELETE_PERMANENT') {
    await deleteOneFromStore('admin_customers', params.uid);
  } else {
    const existing = await getOneFromStore<AdminCustomerRecord>(
      'admin_customers',
      params.uid
    );
    if (existing) {
      await putOneInStore('admin_customers', {
        ...existing,
        isDisabled: true,
      });
    }
  }
  if (params.queueForSync !== false) {
    await enqueueSyncEvent('TOMBSTONE', event);
  }
  const [customers, tombstones] = await Promise.all([
    loadLocalCustomers(),
    loadLocalTombstones(),
  ]);
  return { customers, tombstones };
}

// ====================== LOCAL SYNC BUNDLE EXPORT / IMPORT ======================

export async function exportLocalSyncBundle(
  sourceRole: 'customer' | 'admin_mt'
): Promise<string> {
  const [customers, tombstones, threads, winners, winnerTombstones] =
    await Promise.all([
      loadLocalCustomers(),
      loadLocalTombstones(),
      loadLocalSupportThreads(),
      loadLocalWinners(),
      loadLocalWinnerTombstones(),
    ]);
  const bundle: LocalSyncBundle = {
    version: 1,
    exportedAtMillis: Date.now(),
    sourceRole,
    customers,
    tombstones,
    threads,
    winners,
    winnerTombstones,
  };
  return `NITRO-SYNC-V1:${btoa(unescape(encodeURIComponent(JSON.stringify(bundle))))}`;
}

export async function importLocalSyncBundle(rawPacket: string): Promise<{
  customers: AdminCustomerRecord[];
  tombstones: TombstoneEvent[];
  threads: AdminSupportThread[];
  winners: GameWinnerRecord[];
}> {
  const trimmed = rawPacket.trim();
  const encoded = trimmed.startsWith('NITRO-SYNC-V1:')
    ? trimmed.slice('NITRO-SYNC-V1:'.length)
    : trimmed;
  const json = decodeURIComponent(escape(atob(encoded)));
  const parsed = JSON.parse(json) as Partial<LocalSyncBundle>;
  if (parsed.version !== 1) {
    throw new Error('صيغة حزمة المزامنة المحلية غير صالحة');
  }

  const [existingCustomers, existingTombstones, existingWinnerTombstones] =
    await Promise.all([
      getAllFromStore<AdminCustomerRecord>('admin_customers'),
      getAllFromStore<TombstoneEvent>('admin_tombstones'),
      loadLocalWinnerTombstones(),
    ]);

  const combinedTombstones = [
    ...existingTombstones,
    ...(Array.isArray(parsed.tombstones) ? parsed.tombstones : []),
  ];
  await putManyInStore('admin_tombstones', combinedTombstones);

  const combinedWinnerTombstones = mergeWinnerTombstones({
    existing: existingWinnerTombstones,
    incoming: Array.isArray(parsed.winnerTombstones)
      ? parsed.winnerTombstones
      : [],
  });
  await applyIncomingWinnerTombstones(combinedWinnerTombstones);

  const mergedCustomers = mergeCustomersWithTombstones({
    existing: existingCustomers,
    incoming: Array.isArray(parsed.customers) ? parsed.customers : [],
    tombstones: combinedTombstones,
  });
  const now = Date.now();
  await putManyInStore(
    'admin_customers',
    mergedCustomers.map((c) => ({
      ...c,
      syncStatus: 'SYNCED' as const,
      lastSyncedAtMillis: now,
    }))
  );

  for (const t of parsed.threads ?? []) {
    await putOneInStore('support_threads', { ...t, messages: [] });
    for (const m of t.messages ?? []) {
      await putOneInStore('support_messages', {
        ...m,
        threadUid: t.uid,
        deliveryStatus:
          m.deliveryStatus === 'PENDING_SEND'
            ? 'DELIVERED'
            : m.deliveryStatus ?? 'DELIVERED',
        syncState: 'SYNCED',
      });
    }
  }

  if (Array.isArray(parsed.winners) && parsed.winners.length > 0) {
    const filteredWinners = dedupeWinnersById(
      parsed.winners,
      combinedWinnerTombstones
    );
    if (filteredWinners.length > 0) {
      await putManyInStore('wheel_winners', filteredWinners);
    }
  }

  broadcastSyncNotification('CUSTOMER_SNAPSHOT');
  const [customers, tombstones, threads, winners] = await Promise.all([
    loadLocalCustomers(),
    loadLocalTombstones(),
    loadLocalSupportThreads(),
    loadLocalWinners(),
  ]);
  return { customers, tombstones, threads, winners };
}

// ====================== DB COUNTS, OPS LOG, SIZE MONITOR & CLEANUP ======================

export async function getLegacySyncCounts(): Promise<{
  users: number;
  dailyUsage: number;
  vouchers: number;
  gameWinners: number;
  chatThreads: number;
  chatMessages: number;
}> {
  const [customers, daily, vouchers, winners, threads, messages] =
    await Promise.all([
      loadLocalCustomers(),
      getAllFromStore<StoredDailyUsageRow>('daily_usage'),
      loadLocalUsedVouchers(),
      loadLocalWinners(),
      getAllFromStore<AdminSupportThread>('support_threads'),
      getAllFromStore<ChatMessage>('support_messages'),
    ]);
  return {
    users: customers.length,
    dailyUsage: daily.length,
    vouchers: vouchers.length,
    gameWinners: winners.length,
    chatThreads: threads.length,
    chatMessages: messages.length,
  };
}

export async function appendDbOperationLog(
  entry: Omit<DbOperationLogEntry, 'id' | 'executedAtMillis'> & {
    executedAtMillis?: number;
  }
): Promise<DbOperationLogEntry> {
  const full: DbOperationLogEntry = {
    ...entry,
    id: `dbop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    executedAtMillis: entry.executedAtMillis ?? Date.now(),
  };
  await putOneInStore('db_ops_log', full);
  return full;
}

export async function loadDbOperationLogs(): Promise<DbOperationLogEntry[]> {
  const list = await getAllFromStore<DbOperationLogEntry>('db_ops_log');
  return list.sort((a, b) => b.executedAtMillis - a.executedAtMillis);
}

export async function loadDbSizeHistory(): Promise<DbSizeHistoryPoint[]> {
  const list = await getAllFromStore<DbSizeHistoryPoint>('db_size_history');
  return list.sort((a, b) => a.recordedAtMillis - b.recordedAtMillis);
}

export async function recordDbSizeHistorySnapshot(
  localDbBytes: number,
  relayEstimatedBytes: number
): Promise<void> {
  const history = await loadDbSizeHistory();
  const latest = history[history.length - 1];
  const now = Date.now();
  if (
    latest &&
    now - latest.recordedAtMillis < 30_000 &&
    Math.abs(latest.localDbBytes - localDbBytes) < 1024
  ) {
    return;
  }
  await putOneInStore<DbSizeHistoryPoint>('db_size_history', {
    id: `sz_${now}_${Math.random().toString(36).slice(2, 6)}`,
    recordedAtMillis: now,
    localDbBytes,
    relayEstimatedBytes,
  });
  if (history.length >= 40) {
    const oldest = history[0];
    if (oldest) await deleteOneFromStore('db_size_history', oldest.id);
  }
}

const STORE_LABELS: Array<{
  name: string;
  labelAr: string;
  cleanupEligible: boolean;
}> = [
  { name: 'admin_customers', labelAr: 'ملفات العملاء', cleanupEligible: false },
  {
    name: 'customer_voucher_usages',
    labelAr: 'سجلات استخدام الكروت لكل مشترك',
    cleanupEligible: false,
  },
  {
    name: 'customer_wifi_devices',
    labelAr: 'سجل أجهزة وشبكات Wi-Fi للعملاء',
    cleanupEligible: false,
  },
  {
    name: 'admin_customer_app_usage',
    labelAr: 'تقارير استهلاك تطبيقات العملاء (محلية)',
    cleanupEligible: true,
  },
  {
    name: 'used_vouchers',
    labelAr: 'سجلات الكروت المستخدمة',
    cleanupEligible: true,
  },
  {
    name: 'voucher_sessions',
    labelAr: 'تفاصيل جلسات الكروت',
    cleanupEligible: true,
  },
  {
    name: 'daily_usage',
    labelAr: 'سجلات الاستهلاك اليومي',
    cleanupEligible: true,
  },
  {
    name: 'aggregated_usage_summaries',
    labelAr: 'ملخصات الاستهلاك المجمّعة',
    cleanupEligible: false,
  },
  {
    name: 'prize_vouchers_encrypted',
    labelAr: 'مخزون كروت الجوائز المشفرة',
    cleanupEligible: false,
  },
  {
    name: 'wheel_winners',
    labelAr: 'سجل الفائزين ببطائق نيترو والعجلة',
    cleanupEligible: false,
  },
  {
    name: 'weekly_top_consumers',
    labelAr: 'سجل أفضل العملاء والفائزين الأسبوعيين',
    cleanupEligible: false,
  },
  {
    name: 'winner_tombstones',
    labelAr: 'سجلات منع الفائزين المحذوفين',
    cleanupEligible: false,
  },
  {
    name: 'support_threads',
    labelAr: 'محادثات الدعم الفني',
    cleanupEligible: false,
  },
  {
    name: 'support_messages',
    labelAr: 'رسائل الدعم الفني',
    cleanupEligible: false,
  },
  {
    name: 'admin_tombstones',
    labelAr: 'سجلات المنع (Tombstones)',
    cleanupEligible: false,
  },
  {
    name: 'sync_queue',
    labelAr: 'طابور الإرسال (Outbox)',
    cleanupEligible: false,
  },
  {
    name: 'processed_events',
    labelAr: 'سجل منع التكرار (Idempotency)',
    cleanupEligible: false,
  },
  {
    name: 'db_ops_log',
    labelAr: 'سجل عمليات قاعدة البيانات',
    cleanupEligible: false,
  },
];

export async function measureLocalDbSizeSummary(): Promise<LocalDbSizeSummary> {
  const stores: StoreSizeBreakdownItem[] = [];
  let totalBytes = 0;

  if (hasIndexedDb()) {
    for (const meta of STORE_LABELS) {
      try {
        const rows = await getAllFromStore<unknown>(meta.name);
        const bytes = rows.reduce<number>(
          (sum, r) => sum + estimateJsonUtf8Bytes(r) + 64,
          0
        );
        totalBytes += bytes;
        stores.push({
          storeName: meta.name,
          labelAr: meta.labelAr,
          recordsCount: rows.length,
          estimatedBytes: bytes,
          cleanupEligible: meta.cleanupEligible,
        });
      } catch {
        stores.push({
          storeName: meta.name,
          labelAr: meta.labelAr,
          recordsCount: 0,
          estimatedBytes: 0,
          cleanupEligible: meta.cleanupEligible,
        });
      }
    }
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') browserUsageBytes = est.usage;
      if (typeof est.quota === 'number') browserQuotaBytes = est.quota;
    } catch {
      // Ignore storage estimate restriction
    }
  }

  const evalCap = computeDbCapEvaluation(totalBytes, LOCAL_DB_MAX_BYTES);
  return {
    totalBytes: evalCap.totalBytes,
    maxBytes: evalCap.maxBytes,
    percentUsed: evalCap.percentUsed,
    nearLimit: evalCap.nearLimit,
    overLimit: evalCap.overLimit,
    browserUsageBytes,
    browserQuotaBytes,
    estimatedByApp: true,
    stores,
  };
}

export async function runLocalDbCleanup(params: {
  mode: Extract<DbOperationType, 'auto_cleanup' | 'manual_cleanup'>;
  reason: string;
  activeVoucherCode?: string;
  forceAtLeastOneIfEligible?: boolean;
}): Promise<{
  deletedCount: number;
  sizeBeforeBytes: number;
  sizeAfterBytes: number;
  freedBytes: number;
}> {
  const before = await measureLocalDbSizeSummary();
  const [dailyRows, vouchers, sessions] = await Promise.all([
    getAllFromStore<StoredDailyUsageRow>('daily_usage'),
    loadLocalUsedVouchers(),
    loadLocalVoucherSessions(),
  ]);

  const plan = buildOldest25PercentCleanupPlan({
    totalDbBytes: before.totalBytes,
    activeVoucherCode: params.activeVoucherCode,
    dailyUsage: dailyRows,
    usedVouchers: vouchers,
    voucherSessions: sessions,
    forceAtLeastOneIfEligible: params.forceAtLeastOneIfEligible ?? true,
  });

  if (plan.deletedRecordsCount === 0) {
    return {
      deletedCount: 0,
      sizeBeforeBytes: before.totalBytes,
      sizeAfterBytes: before.totalBytes,
      freedBytes: 0,
    };
  }

  const db = await openNitroDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [
        'aggregated_usage_summaries',
        'daily_usage',
        'used_vouchers',
        'voucher_sessions',
      ],
      'readwrite'
    );
    if (plan.aggregatedSummary) {
      tx.objectStore('aggregated_usage_summaries').put(plan.aggregatedSummary);
    }
    const dailyStore = tx.objectStore('daily_usage');
    for (const id of plan.dailyUsageIdsToDelete) {
      dailyStore.delete(id);
    }
    const voucherStore = tx.objectStore('used_vouchers');
    for (const id of plan.usedVoucherIdsToDelete) {
      voucherStore.delete(id);
    }
    const sessStore = tx.objectStore('voucher_sessions');
    for (const id of plan.sessionIdsToDelete) {
      sessStore.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const after = await measureLocalDbSizeSummary();
  const freedBytes = Math.max(0, before.totalBytes - after.totalBytes);
  await appendDbOperationLog({
    operationType: params.mode,
    reason: params.reason,
    sizeBeforeBytes: before.totalBytes,
    sizeAfterBytes: after.totalBytes,
    freedBytes,
    deletedRecordsCount: plan.deletedRecordsCount,
    details: `تم تلخيص البيانات التاريخية وحذف أقدم ${plan.deletedRecordsCount} سجل استهلاك/تفاصيل فقط مع الحفاظ الكامل على العملاء والجوائز والمحادثات.`,
  });
  await recordDbSizeHistorySnapshot(after.totalBytes, 0);
  broadcastSyncNotification('DB_CLEANUP');
  return {
    deletedCount: plan.deletedRecordsCount,
    sizeBeforeBytes: before.totalBytes,
    sizeAfterBytes: after.totalBytes,
    freedBytes,
  };
}

export async function checkAndEnforce900MbCap(
  activeVoucherCode?: string
): Promise<boolean> {
  const size = await measureLocalDbSizeSummary();
  if (!size.overLimit) return false;
  await runLocalDbCleanup({
    mode: 'auto_cleanup',
    reason: 'تجاوز حد 900 ميجابايت تلقائياً — حذف أقدم 25%',
    activeVoucherCode,
  });
  return true;
}

// ====================== ENCRYPTED LOCAL BACKUP & RESTORE (PBKDF2 + AES-GCM) ======================

async function deriveBackupAesKey(
  passphrase: string,
  salt: Uint8Array,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(passphrase);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(enc),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createEncryptedMasterBackup(passphrase: string): Promise<{
  fileContent: string;
  fileName: string;
  sizeBytes: number;
}> {
  if (!passphrase || passphrase.trim().length < 6) {
    throw new Error(
      'يرجى إدخال كلمة مرور لا تقل عن 6 أحرف لتشفير النسخة الاحتياطية.'
    );
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('تشفير WebCrypto AES-GCM غير متاح في هذا المتصفح.');
  }

  const sizeBefore = await measureLocalDbSizeSummary();
  const [
    dailyUsage,
    usedVouchers,
    customerVoucherUsages,
    voucherSessions,
    aggregatedSummaries,
    customers,
    tombstones,
    prizes,
    winners,
    winnerTombstones,
    weeklyTopConsumers,
    threads,
    messages,
    resetEpoch,
    relayTtlHours,
  ] = await Promise.all([
    getAllFromStore<StoredDailyUsageRow>('daily_usage'),
    loadLocalUsedVouchers(),
    loadLocalCustomerVoucherUsages(),
    loadLocalVoucherSessions(),
    getAllFromStore<AggregatedHistoricalUsageSummary>(
      'aggregated_usage_summaries'
    ),
    getAllFromStore<AdminCustomerRecord>('admin_customers'),
    loadLocalTombstones(),
    loadLocalPrizeInventory(),
    loadLocalWinners(),
    loadLocalWinnerTombstones(),
    loadLocalWeeklyTopConsumerArchives(),
    getAllFromStore<AdminSupportThread>('support_threads'),
    getAllFromStore<ChatMessage & { threadUid?: string }>('support_messages'),
    getActiveResetEpoch(),
    getRelayTtlHours(),
  ]);

  const exportablePrizes = await Promise.all(
    prizes.map(async (p) => ({
      ...p,
      codePlain: (await decryptPrizeCodeLocally(p.encryptedCode)) ?? '',
    }))
  );

  const innerPayload = JSON.stringify({
    formatVersion: NITRO_BACKUP_FORMAT_VERSION,
    createdAtMillis: Date.now(),
    resetEpoch,
    relayTtlHours,
    stores: {
      dailyUsage,
      usedVouchers,
      customerVoucherUsages,
      voucherSessions,
      aggregatedSummaries,
      customers,
      tombstones,
      prizes: exportablePrizes,
      winners,
      winnerTombstones,
      weeklyTopConsumers,
      threads,
      messages,
    },
  });

  const sha256Checksum = await computeSha256Hex(innerPayload);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupAesKey(passphrase.trim(), salt, ['encrypt']);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(new TextEncoder().encode(innerPayload))
  );

  const envelope = JSON.stringify({
    magic: 'NITRO-MASTER-BACKUP-V1',
    formatVersion: NITRO_BACKUP_FORMAT_VERSION,
    kdf: 'PBKDF2-SHA256-120000',
    cipher: 'AES-GCM-256',
    checksumSha256: sha256Checksum,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipher)),
    exportedAtMillis: Date.now(),
  });

  const fileName = `nitro-master-backup-${new Date().toISOString().slice(0, 10)}.nitrobak`;
  const sizeBytes = estimateJsonUtf8Bytes(envelope);
  await appendDbOperationLog({
    operationType: 'backup',
    reason: 'نسخ احتياطي محلي مشفّر (AES-GCM 256)',
    sizeBeforeBytes: sizeBefore.totalBytes,
    sizeAfterBytes: sizeBefore.totalBytes,
    freedBytes: 0,
    deletedRecordsCount: 0,
    details: `تم تصدير النسخة المشفرة (${fileName}) محلياً دون رفعها للسحابة.`,
  });

  return { fileContent: envelope, fileName, sizeBytes };
}

export async function restoreEncryptedMasterBackup(
  rawContent: string,
  passphrase: string
): Promise<{
  restoredCustomers: number;
  restoredVouchers: number;
  restoredWinners: number;
  restoredMessages: number;
}> {
  if (!passphrase || passphrase.trim().length < 6) {
    throw new Error('أدخل كلمة مرور فك التشفير المستخدمة عند إنشاء النسخة.');
  }
  const sizeBefore = await measureLocalDbSizeSummary();
  const parsed = JSON.parse(rawContent) as {
    magic?: string;
    formatVersion?: number;
    checksumSha256?: string;
    saltB64?: string;
    ivB64?: string;
    ciphertextB64?: string;
  };
  if (
    parsed.magic !== 'NITRO-MASTER-BACKUP-V1' ||
    parsed.formatVersion !== NITRO_BACKUP_FORMAT_VERSION ||
    !parsed.saltB64 ||
    !parsed.ivB64 ||
    !parsed.ciphertextB64 ||
    !parsed.checksumSha256
  ) {
    throw new Error(
      'ملف النسخة الاحتياطية غير صالح أو غير متوافق مع هذا الإصدار.'
    );
  }

  let decryptedJson = '';
  try {
    const salt = base64ToBytes(parsed.saltB64);
    const iv = base64ToBytes(parsed.ivB64);
    const cipherBytes = base64ToBytes(parsed.ciphertextB64);
    const key = await deriveBackupAesKey(passphrase.trim(), salt, ['decrypt']);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes)
    );
    decryptedJson = new TextDecoder().decode(plain);
  } catch {
    throw new Error('فشل فك التشفير: كلمة المرور غير صحيحة أو الملف تالف.');
  }

  const verifiedHash = await computeSha256Hex(decryptedJson);
  if (verifiedHash !== parsed.checksumSha256) {
    throw new Error('فشل التحقق من سلامة الملف (Checksum Mismatch).');
  }

  const inner = JSON.parse(decryptedJson) as {
    formatVersion?: number;
    resetEpoch?: number;
    relayTtlHours?: number;
    stores?: {
      dailyUsage?: StoredDailyUsageRow[];
      usedVouchers?: UsedVoucherRecord[];
      customerVoucherUsages?: CustomerVoucherUsageRecord[];
      voucherSessions?: UsedVoucherSessionRecord[];
      aggregatedSummaries?: AggregatedHistoricalUsageSummary[];
      customers?: AdminCustomerRecord[];
      tombstones?: TombstoneEvent[];
      prizes?: Array<PrizeVoucherRecord & { codePlain?: string }>;
      winners?: GameWinnerRecord[];
      winnerTombstones?: WinnerTombstoneRecord[];
      weeklyTopConsumers?: WeeklyTopConsumerArchiveRecord[];
      threads?: AdminSupportThread[];
      messages?: Array<ChatMessage & { threadUid?: string }>;
    };
  };

  if (inner.formatVersion !== NITRO_BACKUP_FORMAT_VERSION || !inner.stores) {
    throw new Error('بنية النسخة الاحتياطية غير متوافقة.');
  }

  const s = inner.stores;
  const restoredPrizes: PrizeVoucherRecord[] = [];
  for (const p of s.prizes ?? []) {
    const { codePlain, ...rest } = p;
    const trimmedPlain = typeof codePlain === 'string' ? codePlain.trim() : '';
    if (trimmedPlain) {
      const [encryptedCode, codeHash] = await Promise.all([
        encryptPrizeCodeLocally(trimmedPlain),
        rest.codeHash
          ? Promise.resolve(rest.codeHash)
          : hashPrizeCodeSha256(trimmedPlain),
      ]);
      restoredPrizes.push({
        ...rest,
        encryptedCode,
        codeHash,
      });
    } else {
      restoredPrizes.push(rest);
    }
  }

  const existingWinnerTombstones = await loadLocalWinnerTombstones();
  const combinedWinnerTombstones = mergeWinnerTombstones({
    existing: existingWinnerTombstones,
    incoming: s.winnerTombstones ?? [],
  });
  await applyIncomingWinnerTombstones(combinedWinnerTombstones);
  const safeRestoredWinners = dedupeWinnersById(
    s.winners ?? [],
    combinedWinnerTombstones
  );

  await Promise.all([
    putManyInStore('daily_usage', s.dailyUsage ?? []),
    putManyInStore('used_vouchers', s.usedVouchers ?? []),
    putManyInStore('customer_voucher_usages', s.customerVoucherUsages ?? []),
    putManyInStore('voucher_sessions', s.voucherSessions ?? []),
    putManyInStore('aggregated_usage_summaries', s.aggregatedSummaries ?? []),
    putManyInStore('admin_customers', s.customers ?? []),
    putManyInStore('admin_tombstones', s.tombstones ?? []),
    putManyInStore('prize_vouchers_encrypted', restoredPrizes),
    putManyInStore('wheel_winners', safeRestoredWinners),
    putManyInStore('weekly_top_consumers', s.weeklyTopConsumers ?? []),
    putManyInStore('support_threads', s.threads ?? []),
    putManyInStore('support_messages', s.messages ?? []),
  ]);

  if (typeof inner.resetEpoch === 'number') {
    const curEpoch = await getActiveResetEpoch();
    await setActiveResetEpoch(Math.max(curEpoch, inner.resetEpoch));
  }
  if (typeof inner.relayTtlHours === 'number') {
    await setRelayTtlHours(inner.relayTtlHours);
  }

  const sizeAfter = await measureLocalDbSizeSummary();
  await appendDbOperationLog({
    operationType: 'restore',
    reason: 'استعادة قاعدة البيانات من نسخة احتياطية مشفرة',
    sizeBeforeBytes: sizeBefore.totalBytes,
    sizeAfterBytes: sizeAfter.totalBytes,
    freedBytes: 0,
    deletedRecordsCount: 0,
    details: `تمت استعادة ${(s.customers ?? []).length} عميل و${(s.usedVouchers ?? []).length} كرت و${safeRestoredWinners.length} فائز بعد التحقق الكامل من البصمة الرقمية ومنع إعادة الفائزين المحذوفين.`,
  });
  broadcastSyncNotification('RESTORE_BACKUP');

  return {
    restoredCustomers: (s.customers ?? []).length,
    restoredVouchers: (s.usedVouchers ?? []).length,
    restoredWinners: safeRestoredWinners.length,
    restoredMessages: (s.messages ?? []).length,
  };
}

export async function executeMasterDatabaseReset(): Promise<{
  newResetEpoch: number;
  sizeBeforeBytes: number;
  sizeAfterBytes: number;
}> {
  const sizeBefore = await measureLocalDbSizeSummary();
  const prevEpoch = await getActiveResetEpoch();
  const nextEpoch = prevEpoch + 1;

  const storesToClear = [
    'daily_usage',
    'used_vouchers',
    'customer_voucher_usages',
    'voucher_sessions',
    'aggregated_usage_summaries',
    'admin_customers',
    'admin_tombstones',
    'customer_wifi_devices',
    'admin_customer_app_usage',
    'prize_vouchers_encrypted',
    'wheel_winners',
    'weekly_top_consumers',
    'winner_tombstones',
    'support_threads',
    'support_messages',
    'sync_queue',
    'processed_events',
    'db_size_history',
  ];

  const db = await openNitroDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storesToClear, 'readwrite');
    for (const storeName of storesToClear) {
      tx.objectStore(storeName).clear();
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  await setActiveResetEpoch(nextEpoch);
  const sizeAfter = await measureLocalDbSizeSummary();

  await appendDbOperationLog({
    operationType: 'database_reset',
    reason: 'تصفير شامل لقاعدة البيانات المحلية بأمر المدير MT',
    sizeBeforeBytes: sizeBefore.totalBytes,
    sizeAfterBytes: sizeAfter.totalBytes,
    freedBytes: Math.max(0, sizeBefore.totalBytes - sizeAfter.totalBytes),
    deletedRecordsCount: sizeBefore.stores.reduce(
      (acc, st) => acc + st.recordsCount,
      0
    ),
    details: `تم رفع حقبة المزامنة (resetEpoch=${nextEpoch}) لمنع إعادة حقن بيانات العملاء القديمة تلقائياً مع الحفاظ على جلسة MT وهوية الجهاز.`,
  });
  await recordDbSizeHistorySnapshot(sizeAfter.totalBytes, 0);
  broadcastSyncNotification('DATABASE_RESET');

  return {
    newResetEpoch: nextEpoch,
    sizeBeforeBytes: sizeBefore.totalBytes,
    sizeAfterBytes: sizeAfter.totalBytes,
  };
}
