import type { CustomerWifiDeviceRecord } from '../types/nitroFeatures';

export const WIFI_UNAVAILABLE_LABEL_AR = 'غير متاح';

const INVALID_SSIDS = new Set([
  '<unknown ssid>',
  'unknown ssid',
  '<unknown>',
  'null',
  'undefined',
  '0x',
]);

const INVALID_BSSIDS = new Set([
  '02:00:00:00:00:00',
  '00:00:00:00:00:00',
  'ff:ff:ff:ff:ff:ff',
]);

/**
 * Cleans an Android WifiInfo SSID string (removes surrounding quotes, rejects redacted placeholders).
 * Returns null if unavailable so no synthetic/fake SSID is ever stored.
 */
export function sanitizeWifiSsid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) return null;
  if (INVALID_SSIDS.has(cleaned.toLowerCase())) return null;
  return cleaned.slice(0, 128);
}

/**
 * Validates and normalizes a wireless AP MAC address (BSSID).
 * Rejects Android's redacted 02:00:00:00:00:00 placeholder and returns null when unavailable.
 */
export function sanitizeWifiBssid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(cleaned)) return null;
  if (INVALID_BSSIDS.has(cleaned)) return null;
  return cleaned;
}

/**
 * Deduplicates networks by BSSID when available, otherwise by SSID,
 * and falls back to 'unavailable' only when Wi-Fi is connected but Android restricts both.
 */
export function buildCustomerWifiNetworkKey(
  ssid: string | null,
  bssid: string | null
): string {
  const cleanBssid = sanitizeWifiBssid(bssid);
  if (cleanBssid) return `bssid:${cleanBssid}`;
  const cleanSsid = sanitizeWifiSsid(ssid);
  if (cleanSsid) return `ssid:${cleanSsid.toLowerCase()}`;
  return 'unavailable';
}

function fnv1a32Hex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Produces a deterministic, Firestore-safe document ID ([a-zA-Z0-9_-]) scoped to a networkKey.
 */
export function buildDeterministicWifiDocId(networkKey: string): string {
  const clean = networkKey.trim() || 'unavailable';
  if (clean === 'unavailable') return 'wifi_unavailable';
  const h1 = fnv1a32Hex(`a:${clean}`, 0x811c9dc5);
  const h2 = fnv1a32Hex(`b:${clean}`, 0x9e3779b9);
  const h3 = fnv1a32Hex(`c:${clean}`, 0x85ebca6b);
  const h4 = fnv1a32Hex(`d:${clean}`, 0xc2b2ae35);
  return `wifi_${h1}${h2}${h3}${h4}`;
}

export function buildWifiStorageKey(uid: string, docId: string): string {
  return `${uid.trim()}__${docId.trim()}`;
}

export function formatWifiFieldOrUnavailable(value: string | null | undefined): string {
  if (typeof value !== 'string') return WIFI_UNAVAILABLE_LABEL_AR;
  const trimmed = value.trim();
  return trimmed ? trimmed : WIFI_UNAVAILABLE_LABEL_AR;
}

export function sortCustomerWifiDevicesNewestFirst(
  records: CustomerWifiDeviceRecord[]
): CustomerWifiDeviceRecord[] {
  return [...records].sort(
    (a, b) =>
      b.lastConnectedAtMillis - a.lastConnectedAtMillis ||
      b.firstConnectedAtMillis - a.firstConnectedAtMillis ||
      b.connectionCount - a.connectionCount ||
      a.id.localeCompare(b.id)
  );
}

/**
 * Upserts a newly detected Wi-Fi connection for a customer without duplicating records.
 * Deduplication key: BSSID when available, otherwise SSID.
 */
export function upsertCustomerWifiDeviceRecord(params: {
  existingRecords: CustomerWifiDeviceRecord[];
  uid: string;
  rawSsid: unknown;
  rawBssid: unknown;
  connectedAtMillis?: number;
  markPendingSync?: boolean;
}): {
  record: CustomerWifiDeviceRecord;
  records: CustomerWifiDeviceRecord[];
} {
  const uid = params.uid.trim();
  if (!uid) {
    throw new Error('Customer UID is required to record Wi-Fi network.');
  }

  const timestamp =
    typeof params.connectedAtMillis === 'number' &&
    Number.isFinite(params.connectedAtMillis) &&
    params.connectedAtMillis > 0
      ? Math.floor(params.connectedAtMillis)
      : Date.now();

  const ssid = sanitizeWifiSsid(params.rawSsid);
  const bssid = sanitizeWifiBssid(params.rawBssid);
  const networkKey = buildCustomerWifiNetworkKey(ssid, bssid);
  const docId = buildDeterministicWifiDocId(networkKey);
  const storageKey = buildWifiStorageKey(uid, docId);

  const existingIndex = params.existingRecords.findIndex(
    (item) =>
      item.uid === uid &&
      (item.id === docId || item.networkKey === networkKey)
  );

  const pendingSync = params.markPendingSync ?? true;
  let nextRecord: CustomerWifiDeviceRecord;

  if (existingIndex >= 0) {
    const prev = params.existingRecords[existingIndex];
    nextRecord = {
      ...prev,
      id: docId,
      storageKey,
      uid,
      networkKey,
      ssid: ssid ?? prev.ssid ?? null,
      bssid: bssid ?? prev.bssid ?? null,
      firstConnectedAtMillis: Math.min(prev.firstConnectedAtMillis, timestamp),
      lastConnectedAtMillis: Math.max(prev.lastConnectedAtMillis, timestamp),
      connectionCount: Math.max(1, Math.floor(prev.connectionCount || 0) + 1),
      pendingIncrement: pendingSync
        ? Math.max(0, Math.floor(prev.pendingIncrement || 0)) + 1
        : 0,
      syncState: pendingSync ? 'PENDING_SYNC' : 'SYNCED',
      updatedAtMillis: timestamp,
    };
  } else {
    nextRecord = {
      id: docId,
      storageKey,
      uid,
      networkKey,
      ssid,
      bssid,
      firstConnectedAtMillis: timestamp,
      lastConnectedAtMillis: timestamp,
      connectionCount: 1,
      pendingIncrement: pendingSync ? 1 : 0,
      syncState: pendingSync ? 'PENDING_SYNC' : 'SYNCED',
      updatedAtMillis: timestamp,
    };
  }

  const nextList = sortCustomerWifiDevicesNewestFirst([
    nextRecord,
    ...params.existingRecords.filter(
      (item, idx) =>
        idx !== existingIndex &&
        !(item.uid === uid && (item.id === docId || item.networkKey === networkKey))
    ),
  ]);

  return {
    record: nextRecord,
    records: nextList,
  };
}

/**
 * Merges remote Firestore records with local cached/pending records strictly scoped by uid,
 * preserving offline connection counts and sorting newest-to-oldest.
 */
export function mergeCustomerWifiDeviceLists(params: {
  uid: string;
  remoteRecords: CustomerWifiDeviceRecord[];
  localRecords: CustomerWifiDeviceRecord[];
}): CustomerWifiDeviceRecord[] {
  const uid = params.uid.trim();
  if (!uid) return [];

  const byKey = new Map<string, CustomerWifiDeviceRecord>();

  for (const r of params.remoteRecords) {
    if (r.uid !== uid) continue;
    const key = r.networkKey || buildCustomerWifiNetworkKey(r.ssid, r.bssid);
    const id = r.id || buildDeterministicWifiDocId(key);
    byKey.set(key, {
      ...r,
      id,
      storageKey: buildWifiStorageKey(uid, id),
      uid,
      networkKey: key,
      ssid: sanitizeWifiSsid(r.ssid),
      bssid: sanitizeWifiBssid(r.bssid),
      connectionCount: Math.max(1, Math.floor(r.connectionCount || 1)),
      pendingIncrement: 0,
      syncState: 'SYNCED',
    });
  }

  for (const l of params.localRecords) {
    if (l.uid !== uid) continue;
    const key = l.networkKey || buildCustomerWifiNetworkKey(l.ssid, l.bssid);
    const id = l.id || buildDeterministicWifiDocId(key);
    const remote = byKey.get(key);
    if (!remote) {
      byKey.set(key, {
        ...l,
        id,
        storageKey: buildWifiStorageKey(uid, id),
        uid,
        networkKey: key,
        ssid: sanitizeWifiSsid(l.ssid),
        bssid: sanitizeWifiBssid(l.bssid),
        connectionCount: Math.max(1, Math.floor(l.connectionCount || 1)),
      });
      continue;
    }

    const pendingInc =
      l.syncState === 'PENDING_SYNC'
        ? Math.max(0, Math.floor(l.pendingIncrement || 0))
        : 0;
    const mergedCount =
      pendingInc > 0
        ? Math.max(remote.connectionCount + pendingInc, l.connectionCount)
        : Math.max(remote.connectionCount, l.connectionCount);

    byKey.set(key, {
      id,
      storageKey: buildWifiStorageKey(uid, id),
      uid,
      networkKey: key,
      ssid: sanitizeWifiSsid(l.ssid) ?? remote.ssid ?? null,
      bssid: sanitizeWifiBssid(l.bssid) ?? remote.bssid ?? null,
      firstConnectedAtMillis: Math.min(
        remote.firstConnectedAtMillis,
        l.firstConnectedAtMillis
      ),
      lastConnectedAtMillis: Math.max(
        remote.lastConnectedAtMillis,
        l.lastConnectedAtMillis
      ),
      connectionCount: mergedCount,
      pendingIncrement: pendingInc,
      syncState: pendingInc > 0 ? 'PENDING_SYNC' : 'SYNCED',
      updatedAtMillis: Math.max(remote.updatedAtMillis, l.updatedAtMillis),
    });
  }

  return sortCustomerWifiDevicesNewestFirst(Array.from(byKey.values()));
}
