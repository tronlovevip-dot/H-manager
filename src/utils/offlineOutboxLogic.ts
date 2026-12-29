export type OfflineOutboxKind =
  | 'backup_voucher_upsert'
  | 'backup_voucher_delete'
  | 'daily_checkin_sync';

export interface OfflineOutboxItem {
  id: string;
  kind: OfflineOutboxKind;
  dedupeKey: string;
  uid: string;
  payload: Record<string, unknown>;
  createdAtMillis: number;
  attempts: number;
  lastError?: string;
}

export const OFFLINE_OUTBOX_STORAGE_KEY = 'nitro_offline_outbox_v1';
export const MAX_OFFLINE_OUTBOX_ITEMS = 50;
export const MAX_OFFLINE_OUTBOX_ATTEMPTS = 6;

const VALID_KINDS = new Set<OfflineOutboxKind>([
  'backup_voucher_upsert',
  'backup_voucher_delete',
  'daily_checkin_sync',
]);

export function loadOutboxQueue(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): OfflineOutboxItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: OfflineOutboxItem[] = [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const kind = String(obj.kind ?? '') as OfflineOutboxKind;
      const id = String(obj.id ?? '').trim();
      const dedupeKey = String(obj.dedupeKey ?? '').trim();
      const uid = String(obj.uid ?? '').trim();
      if (!VALID_KINDS.has(kind) || !id || !dedupeKey || !uid) continue;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        id,
        kind,
        dedupeKey,
        uid,
        payload:
          obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)
            ? (obj.payload as Record<string, unknown>)
            : {},
        createdAtMillis:
          typeof obj.createdAtMillis === 'number' && Number.isFinite(obj.createdAtMillis)
            ? obj.createdAtMillis
            : Date.now(),
        attempts:
          typeof obj.attempts === 'number' && Number.isFinite(obj.attempts) && obj.attempts >= 0
            ? Math.floor(obj.attempts)
            : 0,
        lastError: typeof obj.lastError === 'string' ? obj.lastError.slice(0, 180) : undefined,
      });
      if (out.length >= MAX_OFFLINE_OUTBOX_ITEMS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveOutboxQueue(
  queue: OfflineOutboxItem[],
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): void {
  if (!storage) return;
  try {
    storage.setItem(
      OFFLINE_OUTBOX_STORAGE_KEY,
      JSON.stringify(queue.slice(-MAX_OFFLINE_OUTBOX_ITEMS))
    );
  } catch {
    // Ignore storage quota / private mode failures cleanly
  }
}

export function enqueueOutboxItem(
  queue: OfflineOutboxItem[],
  input: {
    kind: OfflineOutboxKind;
    dedupeKey: string;
    uid: string;
    payload: Record<string, unknown>;
    nowMillis?: number;
  }
): OfflineOutboxItem[] {
  const uid = String(input.uid || '').trim();
  const dedupeKey = String(input.dedupeKey || '').trim();
  if (!uid || !dedupeKey) return queue;
  const nowMillis = input.nowMillis ?? Date.now();
  const item: OfflineOutboxItem = {
    id: `out_${nowMillis}_${Math.random().toString(36).slice(2, 7)}`,
    kind: input.kind,
    dedupeKey,
    uid,
    payload: input.payload,
    createdAtMillis: nowMillis,
    attempts: 0,
  };
  const filtered = queue.filter((existing) => existing.dedupeKey !== dedupeKey);
  const next = [...filtered, item];
  return next.length > MAX_OFFLINE_OUTBOX_ITEMS
    ? next.slice(next.length - MAX_OFFLINE_OUTBOX_ITEMS)
    : next;
}

export function removeOutboxItem(
  queue: OfflineOutboxItem[],
  idOrDedupeKey: string
): OfflineOutboxItem[] {
  const needle = String(idOrDedupeKey || '').trim();
  if (!needle) return queue;
  return queue.filter((item) => item.id !== needle && item.dedupeKey !== needle);
}

export function isPermanentOutboxError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`.toLowerCase()
      : String(error ?? '').toLowerCase();
  return (
    text.includes('permission-denied') ||
    text.includes('permission_denied') ||
    text.includes('invalid-argument') ||
    text.includes('failed-precondition')
  );
}

export function markOutboxItemFailed(
  queue: OfflineOutboxItem[],
  id: string,
  error: unknown,
  maxAttempts: number = MAX_OFFLINE_OUTBOX_ATTEMPTS
): OfflineOutboxItem[] {
  if (isPermanentOutboxError(error)) {
    return removeOutboxItem(queue, id);
  }
  const message =
    error instanceof Error ? error.message.slice(0, 180) : String(error ?? '').slice(0, 180);
  const next: OfflineOutboxItem[] = [];
  for (const item of queue) {
    if (item.id !== id) {
      next.push(item);
      continue;
    }
    const attempts = item.attempts + 1;
    if (attempts >= maxAttempts) {
      continue;
    }
    next.push({
      ...item,
      attempts,
      lastError: message || undefined,
    });
  }
  return next;
}

export function getPendingOutboxCountForUser(
  queue: OfflineOutboxItem[],
  uid?: string | null
): number {
  const targetUid = String(uid || '').trim();
  if (!targetUid) return queue.length;
  return queue.filter((item) => item.uid === targetUid).length;
}
