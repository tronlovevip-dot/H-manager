import type { AdminCustomerRecord, ChatMessage } from '../../types/nitroFeatures';
import { DEFAULT_RELAY_TTL_HOURS } from '../../utils/hybridSyncLogic';
import { auth } from '../firebaseClient';
import {
  type AdminSettingRecord,
  broadcastSyncNotification,
  deleteOneFromStore,
  getAllFromStore,
  getOneFromStore,
  hasIndexedDb,
  type ProcessedEventRecord,
  putManyInStore,
  putOneInStore,
  type SyncQueueItem,
} from './dbCore';

export function toSafeRelayEventId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export async function enqueueSyncEvent(
  kind: SyncQueueItem['kind'],
  payload: unknown
): Promise<void> {
  const ownerUid = auth.currentUser?.uid?.trim() || undefined;
  const item: SyncQueueItem = {
    id: `sq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind,
    payload,
    createdAtMillis: Date.now(),
    synced: false,
    ...(ownerUid ? { ownerUid } : {}),
  };
  await putOneInStore('sync_queue', item);
  broadcastSyncNotification(kind);
}

export async function loadPendingSyncQueue(): Promise<SyncQueueItem[]> {
  const all = await getAllFromStore<SyncQueueItem>('sync_queue');
  return all
    .filter((s) => !s.synced)
    .sort((a, b) => a.createdAtMillis - b.createdAtMillis);
}

export async function markAllSyncQueueDelivered(): Promise<void> {
  const pending = await loadPendingSyncQueue();
  const updated = pending.map((p) => ({ ...p, synced: true }));
  await putManyInStore('sync_queue', updated);

  const customers = await getAllFromStore<AdminCustomerRecord>('admin_customers');
  const now = Date.now();
  await putManyInStore(
    'admin_customers',
    customers.map((c) => ({
      ...c,
      syncStatus: 'SYNCED' as const,
      lastSyncedAtMillis: now,
    }))
  );

  const msgs = await getAllFromStore<ChatMessage & { threadUid?: string }>(
    'support_messages'
  );
  await putManyInStore(
    'support_messages',
    msgs.map((m) =>
      m.deliveryStatus === 'PENDING_SEND'
        ? { ...m, deliveryStatus: 'SENT' as const, syncState: 'SYNCED' as const }
        : m
    )
  );
}

export async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  if (!hasIndexedDb()) return fallback;
  const rec = await getOneFromStore<AdminSettingRecord>('admin_settings', key);
  return rec && rec.value !== undefined ? (rec.value as T) : fallback;
}

export async function setSettingValue<T>(key: string, value: T): Promise<void> {
  if (!hasIndexedDb()) return;
  await putOneInStore<AdminSettingRecord>('admin_settings', { key, value });
}

export async function getOrCreateLocalDeviceId(): Promise<string> {
  const existing = await getSettingValue<string>('device_id', '');
  if (existing) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `web_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
      : `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  await setSettingValue('device_id', generated);
  return generated;
}

export async function getNextSyncSequence(): Promise<number> {
  const current = await getSettingValue<number>('sync_seq', 0);
  const next = current + 1;
  await setSettingValue('sync_seq', next);
  return next;
}

export async function getActiveResetEpoch(): Promise<number> {
  return getSettingValue<number>('reset_epoch', 0);
}

export async function setActiveResetEpoch(epoch: number): Promise<void> {
  await setSettingValue('reset_epoch', Math.max(0, Math.floor(epoch)));
}

export async function getRelayTtlHours(): Promise<number> {
  return getSettingValue<number>('relay_ttl_hours', DEFAULT_RELAY_TTL_HOURS);
}

export async function setRelayTtlHours(hours: number): Promise<void> {
  const safe = Math.max(1, Math.min(168, Math.floor(hours)));
  await setSettingValue('relay_ttl_hours', safe);
}

export async function loadProcessedEventIds(): Promise<Set<string>> {
  const list = await getAllFromStore<ProcessedEventRecord>('processed_events');
  return new Set(list.map((r) => r.eventId));
}

export async function recordProcessedEvent(eventId: string): Promise<void> {
  await putOneInStore<ProcessedEventRecord>('processed_events', {
    eventId,
    processedAtMillis: Date.now(),
  });
}

export async function loadAllSyncQueueItems(): Promise<SyncQueueItem[]> {
  const all = await getAllFromStore<SyncQueueItem>('sync_queue');
  return all.sort((a, b) => a.createdAtMillis - b.createdAtMillis);
}

export async function markSyncQueueItemSynced(id: string): Promise<void> {
  const item = await getOneFromStore<SyncQueueItem>('sync_queue', id);
  if (!item) return;
  await putOneInStore<SyncQueueItem>('sync_queue', {
    ...item,
    synced: true,
    lastError: null,
  });
}

export async function markSyncQueueItemFailed(
  id: string,
  errMsg: string
): Promise<void> {
  const item = await getOneFromStore<SyncQueueItem>('sync_queue', id);
  if (!item) return;
  await putOneInStore<SyncQueueItem>('sync_queue', {
    ...item,
    attempts: (item.attempts ?? 0) + 1,
    lastError: errMsg,
  });
}

export async function deleteSyncQueueItem(id: string): Promise<void> {
  await deleteOneFromStore('sync_queue', id);
}

export async function deleteSyncQueueItemsBySafeEventId(
  safeEventId: string
): Promise<void> {
  await deleteOneFromStore('sync_queue', safeEventId);
  const all = await getAllFromStore<SyncQueueItem>('sync_queue');
  for (const item of all) {
    if (item.id !== safeEventId && toSafeRelayEventId(item.id) === safeEventId) {
      await deleteOneFromStore('sync_queue', item.id);
    }
  }
}
