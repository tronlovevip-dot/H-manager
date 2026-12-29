import {
  enqueueOutboxItem,
  getPendingOutboxCountForUser,
  loadOutboxQueue,
  markOutboxItemFailed,
  removeOutboxItem,
  saveOutboxQueue,
  type OfflineOutboxItem,
  type OfflineOutboxKind,
} from '../utils/offlineOutboxLogic';

export const OFFLINE_OUTBOX_UPDATED_EVENT = 'nitro:outbox-updated';

type OutboxHandler = (item: OfflineOutboxItem) => Promise<void>;

const handlers = new Map<OfflineOutboxKind, OutboxHandler>();
let flushInFlight: Promise<{ flushed: number; remaining: number }> | null = null;
let listenersBound = false;

function dispatchOutboxUpdated(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  const queue = loadOutboxQueue();
  window.dispatchEvent(
    new CustomEvent(OFFLINE_OUTBOX_UPDATED_EVENT, {
      detail: {
        totalCount: queue.length,
        userCount: uid ? getPendingOutboxCountForUser(queue, uid) : queue.length,
      },
    })
  );
}

export function registerOfflineOutboxHandler(
  kind: OfflineOutboxKind,
  handler: OutboxHandler
): void {
  handlers.set(kind, handler);
}

export function enqueueOfflineAction(input: {
  kind: OfflineOutboxKind;
  dedupeKey: string;
  uid: string;
  payload: Record<string, unknown>;
}): number {
  const current = loadOutboxQueue();
  const next = enqueueOutboxItem(current, input);
  saveOutboxQueue(next);
  dispatchOutboxUpdated(input.uid);
  return getPendingOutboxCountForUser(next, input.uid);
}

export function getOfflineOutboxCount(uid?: string | null): number {
  return getPendingOutboxCountForUser(loadOutboxQueue(), uid);
}

export async function flushOfflineOutbox(
  activeUid?: string | null
): Promise<{ flushed: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const queue = loadOutboxQueue();
    return { flushed: 0, remaining: getPendingOutboxCountForUser(queue, activeUid) };
  }
  if (flushInFlight) return flushInFlight;

  flushInFlight = (async () => {
    let queue = loadOutboxQueue();
    let flushed = 0;

    for (const item of [...queue]) {
      if (activeUid && item.uid !== activeUid) continue;
      const handler = handlers.get(item.kind);
      if (!handler) continue;
      try {
        await handler(item);
        queue = removeOutboxItem(queue, item.id);
        saveOutboxQueue(queue);
        flushed += 1;
      } catch (err) {
        queue = markOutboxItemFailed(queue, item.id, err);
        saveOutboxQueue(queue);
      }
    }

    dispatchOutboxUpdated(activeUid);
    return {
      flushed,
      remaining: getPendingOutboxCountForUser(queue, activeUid),
    };
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}

export function initOfflineOutboxAutoFlush(getActiveUid: () => string | null): () => void {
  if (typeof window === 'undefined' || listenersBound) {
    return () => undefined;
  }
  listenersBound = true;

  const triggerFlush = () => {
    const uid = getActiveUid();
    if (!uid) return;
    if (getOfflineOutboxCount(uid) === 0) return;
    void flushOfflineOutbox(uid);
  };

  const onOnline = () => triggerFlush();
  const onResume = () => triggerFlush();
  const onNetworkChange = (event: Event) => {
    const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
    if (online !== false) triggerFlush();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('nitro:app-resume', onResume);
  window.addEventListener('nitro:network-change', onNetworkChange);

  return () => {
    listenersBound = false;
    window.removeEventListener('online', onOnline);
    window.removeEventListener('nitro:app-resume', onResume);
    window.removeEventListener('nitro:network-change', onNetworkChange);
  };
}
