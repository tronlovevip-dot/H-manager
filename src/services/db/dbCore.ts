import { computeDeterministicCodeFingerprint } from '../../utils/adminHubLogic';
import { SUPER_ADMIN_EMAIL } from '../../utils/adminAuthLogic';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  GameWinnerRecord,
  TombstoneEvent,
  WinnerTombstoneRecord,
} from '../../types/nitroFeatures';

export const DB_NAME = 'nitro_hotspot_local_v1';
export const DB_VERSION = 9;
export const MIGRATION_FLAG_KEY = 'nitro_local_idb_migrated_v1';
export const SYNC_CHANNEL_NAME = 'nitro_local_sync_v1';

export interface SyncQueueItem {
  id: string;
  kind:
    | 'CUSTOMER_SNAPSHOT'
    | 'SUPPORT_MESSAGE'
    | 'WHEEL_WIN'
    | 'NITRO_CARD_WIN'
    | 'TOMBSTONE'
    | 'WINNER_TOMBSTONE'
    | 'MESSAGE_STATUS'
    | 'VOUCHER_LOGIN_RECORDED'
    | 'DAILY_USAGE_DELTA'
    | 'PRIZE_ASSIGNMENT'
    | 'MY_PRIZE_DELIVERED'
    | 'PRIZE_STOCK_OUT_ALERT';
  payload: unknown;
  createdAtMillis: number;
  synced: boolean;
  ownerUid?: string;
  attempts?: number;
  lastError?: string | null;
}

export interface LocalSyncBundle {
  version: 1;
  exportedAtMillis: number;
  sourceRole: 'customer' | 'admin_mt';
  customers: AdminCustomerRecord[];
  tombstones: TombstoneEvent[];
  threads: AdminSupportThread[];
  winners: GameWinnerRecord[];
  winnerTombstones?: WinnerTombstoneRecord[];
}

export interface StoredCryptoRecord {
  id: string;
  key?: CryptoKey;
  publicKey?: CryptoKey;
  privateKey?: CryptoKey;
  boundUid?: string;
  boundEmailLower?: string;
  boundAtMillis?: number;
}

export interface AdminSettingRecord {
  key: string;
  value: unknown;
}

export interface ProcessedEventRecord {
  eventId: string;
  processedAtMillis: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function openNitroDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error('IndexedDB غير متاح في هذه البيئة'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const stores: Array<{ name: string; keyPath: string }> = [
        { name: 'daily_usage', keyPath: 'id' },
        { name: 'used_vouchers', keyPath: 'id' },
        { name: 'voucher_sessions', keyPath: 'sessionId' },
        { name: 'migration_backups', keyPath: 'id' },
        { name: 'admin_customers', keyPath: 'uid' },
        { name: 'admin_tombstones', keyPath: 'uid' },
        { name: 'prize_vouchers_encrypted', keyPath: 'id' },
        { name: 'wheel_winners', keyPath: 'id' },
        { name: 'support_threads', keyPath: 'uid' },
        { name: 'support_messages', keyPath: 'id' },
        { name: 'sync_queue', keyPath: 'id' },
        { name: 'crypto_keys', keyPath: 'id' },
        // v2 stores for Hybrid Sync & DB Control
        { name: 'processed_events', keyPath: 'eventId' },
        { name: 'db_ops_log', keyPath: 'id' },
        { name: 'db_size_history', keyPath: 'id' },
        { name: 'aggregated_usage_summaries', keyPath: 'id' },
        { name: 'admin_settings', keyPath: 'key' },
        // v3 store for per-customer voucher attribution (Multi-Use & View Vouchers)
        { name: 'customer_voucher_usages', keyPath: 'id' },
        // v4 store for durable winner deletion tombstones & pending cloud retry tracking
        { name: 'winner_tombstones', keyPath: 'winId' },
        // v5 store for immutable finalized weekly top-consumers & weekly winners archive
        { name: 'weekly_top_consumers', keyPath: 'weekId' },
        // v6 stores for NITRO SCRATCH CARDS («بطائق نيترو»), prize backorders, My Prizes inbox & admin alerts
        { name: 'nitro_card_rounds', keyPath: 'roundId' },
        { name: 'nitro_card_records', keyPath: 'cardId' },
        { name: 'nitro_card_pending_ops', keyPath: 'requestId' },
        { name: 'prize_backorders', keyPath: 'backorderId' },
        { name: 'user_my_prizes', keyPath: 'prizeDeliveryId' },
        { name: 'admin_stock_alerts', keyPath: 'alertId' },
        // v7 store for per-customer Wi-Fi SSID/BSSID device history
        { name: 'customer_wifi_devices', keyPath: 'storageKey' },
        // v8 store for Admin local-only customer app usage reports (purged from Firestore after fetch)
        { name: 'admin_customer_app_usage', keyPath: 'uid' },
        // v9 stores for Multi-Use Protection, Support Inbox Notices & Archived Rejected Voucher Reports
        { name: 'rejected_voucher_notices', keyPath: 'id' },
        { name: 'multi_use_incidents', keyPath: 'id' },
        { name: 'multi_use_blocks', keyPath: 'id' },
        { name: 'support_inbox_notices', keyPath: 'id' },
      ];
      for (const s of stores) {
        if (!db.objectStoreNames.contains(s.name)) {
          db.createObjectStore(s.name, { keyPath: s.keyPath });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('تعذر فتح قاعدة البيانات المحلية'));
    };
  });

  return dbPromise;
}

export async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  if (!hasIndexedDb()) return [];
  const db = await openNitroDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function getOneFromStore<T>(
  storeName: string,
  key: string
): Promise<T | null> {
  if (!hasIndexedDb()) return null;
  const db = await openNitroDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function putOneInStore<T>(storeName: string, value: T): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openNitroDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function putManyInStore<T>(
  storeName: string,
  values: T[]
): Promise<void> {
  if (!hasIndexedDb() || values.length === 0) return;
  const db = await openNitroDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const val of values) {
      store.put(val);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOneFromStore(
  storeName: string,
  key: string
): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openNitroDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(view.byteLength);
  new Uint8Array(buf).set(view);
  return buf;
}

async function getOrCreatePrizeAesKey(): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const existing = await getOneFromStore<StoredCryptoRecord>(
    'crypto_keys',
    'prize_aes_key'
  );
  if (existing?.key) return existing.key;

  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  await putOneInStore<StoredCryptoRecord>('crypto_keys', {
    id: 'prize_aes_key',
    key,
  });
  return key;
}

export async function hashPrizeCodeSha256(code: string): Promise<string> {
  const clean = code.trim().toUpperCase();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(clean);
    const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(encoded));
    const arr = new Uint8Array(digest);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return computeDeterministicCodeFingerprint(clean);
}

export async function encryptPrizeCodeLocally(plainCode: string): Promise<string> {
  const key = await getOrCreatePrizeAesKey();
  const data = new TextEncoder().encode(plainCode.trim());
  if (!key || typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('تشفير WebCrypto AES-GCM غير متاح لحفظ كروت الجوائز بأمان');
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(data)
  );
  return `aesgcm:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipher))}`;
}

export async function decryptPrizeCodeLocally(
  encryptedCode: string
): Promise<string | null> {
  if (!encryptedCode.startsWith('aesgcm:')) return null;
  const parts = encryptedCode.split(':');
  if (parts.length !== 3) return null;
  const key = await getOrCreatePrizeAesKey();
  if (!key || typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const iv = base64ToBytes(parts[1]);
    const cipher = base64ToBytes(parts[2]);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipher)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

/**
 * Cryptographic trusted-device binding for Super Admin MT (`strangerperson621@gmail.com`).
 * Generates a non-extractable ECDSA P-256 keypair inside IndexedDB ONLY after Firebase verified ownership
 * and validates a live cryptographic challenge signature on subsequent privilege checks.
 */
export async function verifyOrBindTrustedAdminDevice(params: {
  uid: string;
  email: string;
  cloudPrivileged: boolean;
}): Promise<boolean> {
  const emailLower = params.email.trim().toLowerCase();
  if (emailLower !== SUPER_ADMIN_EMAIL || !params.cloudPrivileged || !params.uid) {
    return false;
  }
  if (!hasIndexedDb() || typeof crypto === 'undefined' || !crypto.subtle) {
    return true;
  }

  let rec = await getOneFromStore<StoredCryptoRecord>(
    'crypto_keys',
    'trusted_admin_ecdsa'
  );

  if (
    !rec?.privateKey ||
    !rec?.publicKey ||
    rec.boundUid !== params.uid ||
    rec.boundEmailLower !== emailLower
  ) {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify']
    );
    rec = {
      id: 'trusted_admin_ecdsa',
      publicKey: pair.publicKey,
      privateKey: pair.privateKey,
      boundUid: params.uid,
      boundEmailLower: emailLower,
      boundAtMillis: Date.now(),
    };
    await putOneInStore('crypto_keys', rec);
  }

  const challenge = new TextEncoder().encode(
    `NITRO_MT_ADMIN:${params.uid}:${emailLower}:${Date.now()}`
  );
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    rec.privateKey!,
    toArrayBuffer(challenge)
  );
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    rec.publicKey!,
    sig,
    toArrayBuffer(challenge)
  );
}

/**
 * Verifies an existing local non-extractable ECDSA admin device binding (previously created
 * only after verified cloud admin authentication) so the Super Admin account does not
 * temporarily degrade into a regular customer when reopening the app offline.
 */
export async function hasVerifiedTrustedAdminBinding(params: {
  uid: string;
  email: string;
}): Promise<boolean> {
  const emailLower = params.email.trim().toLowerCase();
  if (emailLower !== SUPER_ADMIN_EMAIL || !params.uid) {
    return false;
  }
  if (!hasIndexedDb() || typeof crypto === 'undefined' || !crypto.subtle) {
    return false;
  }
  try {
    const rec = await getOneFromStore<StoredCryptoRecord>(
      'crypto_keys',
      'trusted_admin_ecdsa'
    );
    if (
      !rec?.privateKey ||
      !rec?.publicKey ||
      rec.boundUid !== params.uid ||
      rec.boundEmailLower !== emailLower
    ) {
      return false;
    }
    const challenge = new TextEncoder().encode(
      `NITRO_MT_ADMIN_OFFLINE:${params.uid}:${emailLower}:${Date.now()}`
    );
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      rec.privateKey,
      toArrayBuffer(challenge)
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      rec.publicKey,
      sig,
      toArrayBuffer(challenge)
    );
  } catch {
    return false;
  }
}

/**
 * Safe one-time migration from legacy localStorage entries with full verified backup first.
 */
export async function backupAndMigrateLegacyStorage(): Promise<void> {
  if (typeof window === 'undefined' || !hasIndexedDb()) return;
  try {
    if (window.localStorage.getItem(MIGRATION_FLAG_KEY) === 'done') return;
    const keysToBackup = [
      'nitro_hotspot_recent_vouchers_v1',
      'nitro_hotspot_data_saver_v1',
      'nitro_hotspot_smart_alert_settings_v1',
    ];
    const snapshot: Record<string, string | null> = {};
    for (const k of keysToBackup) {
      snapshot[k] = window.localStorage.getItem(k);
    }

    await putOneInStore('migration_backups', {
      id: 'legacy_localstorage_v1',
      backedUpAtMillis: Date.now(),
      snapshot,
    });

    const verified = await getOneFromStore<{ id: string }>(
      'migration_backups',
      'legacy_localstorage_v1'
    );
    if (verified) {
      window.localStorage.setItem(MIGRATION_FLAG_KEY, 'done');
    }
  } catch {
    // Non-fatal: preserve existing localStorage untouched
  }
}

const LOCAL_SYNC_DOM_EVENT = 'nitro:local-sync';

export function broadcastSyncNotification(kind: string): void {
  const detail = { kind, at: Date.now() };
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(LOCAL_SYNC_DOM_EVENT, { detail }));
    } catch {
      // Ignore restricted environments
    }
  }
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage(detail);
    ch.close();
  } catch {
    // Ignore restricted broadcast channels
  }
}

export function subscribeLocalSyncChannel(onNotify: () => void): () => void {
  let ch: BroadcastChannel | null = null;
  const domHandler = () => onNotify();
  if (typeof window !== 'undefined') {
    window.addEventListener(LOCAL_SYNC_DOM_EVENT, domHandler);
  }
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.onmessage = () => onNotify();
    } catch {
      ch = null;
    }
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(LOCAL_SYNC_DOM_EVENT, domHandler);
    }
    try {
      ch?.close();
    } catch {
      // Ignore close error
    }
  };
}
