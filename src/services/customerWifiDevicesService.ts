import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import type {
  CustomerWifiDeviceRecord,
  NativeWifiConnectionSnapshot,
} from '../types/nitroFeatures';
import {
  buildCustomerWifiNetworkKey,
  buildDeterministicWifiDocId,
  buildWifiStorageKey,
  mergeCustomerWifiDeviceLists,
  sanitizeCapturedAtUtc,
  sanitizeGeoAccuracy,
  sanitizeGeoCoordinatePair,
  sanitizeWifiBssid,
  sanitizeWifiSsid,
  sortCustomerWifiDevicesNewestFirst,
  upsertCustomerWifiDeviceRecord,
} from '../utils/customerWifiDevicesLogic';
import {
  getAllFromStore,
  putManyInStore,
  putOneInStore,
} from './db/dbCore';
import { auth, db } from './firebaseClient';

const STORE_NAME = 'customer_wifi_devices';

export interface ForegroundGeolocationFix {
  lat: number;
  lng: number;
  accuracy: number | null;
  capturedAt: string;
}

function requestSingleGeolocationPass(
  options: PositionOptions
): Promise<ForegroundGeolocationFix | null> {
  return new Promise<ForegroundGeolocationFix | null>((resolve) => {
    let settled = false;
    const finish = (value: ForegroundGeolocationFix | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      resolve(value);
    };

    const safeTimeout = Math.max(1000, options.timeout ?? 4500);
    const timerId = setTimeout(() => {
      finish(null);
    }, safeTimeout + 500);

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const coords = sanitizeGeoCoordinatePair(
            position?.coords?.latitude,
            position?.coords?.longitude
          );
          if (!coords) {
            finish(null);
            return;
          }
          const accuracy = sanitizeGeoAccuracy(position?.coords?.accuracy);
          const capturedAt =
            sanitizeCapturedAtUtc(position?.timestamp, Date.now()) ??
            new Date().toISOString();
          finish({
            lat: coords.lat,
            lng: coords.lng,
            accuracy,
            capturedAt,
          });
        },
        () => {
          finish(null);
        },
        options
      );
    } catch {
      finish(null);
    }
  });
}

/**
 * Safely captures a foreground geolocation fix on Web / WebView using a dual-stage
 * strategy: fast cached/network fix first, then high-accuracy GPS fallback if unavailable.
 * Never throws or blocks if the user denies permission, GPS is off, or API is unavailable.
 */
export async function captureForegroundGeolocationSafe(
  timeoutMs = 7500
): Promise<ForegroundGeolocationFix | null> {
  if (
    typeof navigator === 'undefined' ||
    !('geolocation' in navigator) ||
    typeof navigator.geolocation?.getCurrentPosition !== 'function'
  ) {
    return null;
  }

  const totalBudgetMs = Math.min(12_000, Math.max(2000, Math.floor(timeoutMs)));
  const fastTimeoutMs = Math.min(3000, Math.max(1200, Math.floor(totalBudgetMs * 0.4)));

  const fastFix = await requestSingleGeolocationPass({
    enableHighAccuracy: false,
    timeout: fastTimeoutMs,
    maximumAge: 300_000,
  });
  if (fastFix) return fastFix;

  const gpsTimeoutMs = Math.max(2500, totalBudgetMs - fastTimeoutMs);
  return requestSingleGeolocationPass({
    enableHighAccuracy: true,
    timeout: gpsTimeoutMs,
    maximumAge: 180_000,
  });
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const ts = val as Partial<Timestamp>;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export async function loadLocalCustomerWifiDevices(
  uid: string
): Promise<CustomerWifiDeviceRecord[]> {
  const cleanUid = uid.trim();
  if (!cleanUid) return [];
  try {
    const all = await getAllFromStore<CustomerWifiDeviceRecord>(STORE_NAME);
    return sortCustomerWifiDevicesNewestFirst(
      all.filter((item) => item.uid === cleanUid)
    );
  } catch {
    return [];
  }
}

async function saveLocalWifiRecords(
  records: CustomerWifiDeviceRecord[]
): Promise<void> {
  if (records.length === 0) return;
  try {
    await putManyInStore(
      STORE_NAME,
      records.map((r) => ({
        ...r,
        storageKey: buildWifiStorageKey(r.uid, r.id),
      }))
    );
  } catch {
    // Non-fatal in private browsing / restricted IDB
  }
}

function mapFirestoreDocToWifiRecord(
  uid: string,
  docId: string,
  data: Record<string, unknown>
): CustomerWifiDeviceRecord {
  const ssid = sanitizeWifiSsid(data.ssid);
  const bssid = sanitizeWifiBssid(data.bssid);
  const networkKey =
    typeof data.network_key === 'string' && data.network_key.trim()
      ? data.network_key.trim()
      : buildCustomerWifiNetworkKey(ssid, bssid);
  const firstMillis =
    typeof data.first_connected_at_millis === 'number' &&
    Number.isFinite(data.first_connected_at_millis)
      ? Math.max(0, Math.floor(data.first_connected_at_millis))
      : toMillis(data.created_at) || Date.now();
  const lastMillis =
    typeof data.last_connected_at_millis === 'number' &&
    Number.isFinite(data.last_connected_at_millis)
      ? Math.max(firstMillis, Math.floor(data.last_connected_at_millis))
      : toMillis(data.updated_at) || firstMillis;
  const count =
    typeof data.connection_count === 'number' &&
    Number.isFinite(data.connection_count)
      ? Math.max(1, Math.floor(data.connection_count))
      : 1;
  const coords = sanitizeGeoCoordinatePair(data.lat, data.lng);
  const accuracy = coords ? sanitizeGeoAccuracy(data.accuracy) : null;
  const capturedAt = sanitizeCapturedAtUtc(
    data.captured_at ?? data.capturedAt,
    lastMillis
  );

  return {
    id: docId,
    storageKey: buildWifiStorageKey(uid, docId),
    uid,
    networkKey,
    ssid,
    bssid,
    firstConnectedAtMillis: firstMillis,
    lastConnectedAtMillis: lastMillis,
    connectionCount: count,
    pendingIncrement: 0,
    syncState: 'SYNCED',
    updatedAtMillis: toMillis(data.updated_at) || lastMillis,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    accuracy,
    capturedAt,
  };
}

/**
 * Syncs a single Wi-Fi record to Firestore inside users/{uid}/wifi_devices/{id}
 * using an atomic transaction so offline pending connection counts accumulate safely.
 */
async function syncWifiRecordToFirestore(
  localRecord: CustomerWifiDeviceRecord
): Promise<CustomerWifiDeviceRecord> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== localRecord.uid) {
    return localRecord;
  }

  const ref = doc(db, 'users', localRecord.uid, 'wifi_devices', localRecord.id);
  const pendingInc = Math.max(
    1,
    Math.floor(localRecord.pendingIncrement ?? localRecord.connectionCount ?? 1)
  );
  const localCoords = sanitizeGeoCoordinatePair(localRecord.lat, localRecord.lng);
  const localAccuracy = localCoords
    ? sanitizeGeoAccuracy(localRecord.accuracy)
    : null;
  const localCapturedAt = sanitizeCapturedAtUtc(
    localRecord.capturedAt,
    localRecord.lastConnectedAtMillis
  );

  const committed = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const safeInitialCount = Math.min(500, Math.max(1, pendingInc));
      const payload: Record<string, unknown> = {
        id: localRecord.id,
        uid: localRecord.uid,
        network_key: localRecord.networkKey,
        ssid: localRecord.ssid ?? null,
        bssid: localRecord.bssid ?? null,
        first_connected_at_millis: localRecord.firstConnectedAtMillis,
        last_connected_at_millis: localRecord.lastConnectedAtMillis,
        connection_count: safeInitialCount,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (localCoords) {
        payload.lat = localCoords.lat;
        payload.lng = localCoords.lng;
        payload.accuracy = localAccuracy;
      }
      if (localCapturedAt) {
        payload.captured_at = localCapturedAt;
      }
      tx.set(ref, payload);
      return {
        ...localRecord,
        connectionCount: safeInitialCount,
        pendingIncrement: 0,
        syncState: 'SYNCED' as const,
        lat: localCoords?.lat ?? null,
        lng: localCoords?.lng ?? null,
        accuracy: localAccuracy,
        capturedAt: localCapturedAt,
      };
    }

    const existing = snap.data() as Record<string, unknown>;
    const existingCount =
      typeof existing.connection_count === 'number' &&
      Number.isFinite(existing.connection_count)
        ? Math.max(1, Math.floor(existing.connection_count))
        : 1;
    const existingFirst =
      typeof existing.first_connected_at_millis === 'number' &&
      Number.isFinite(existing.first_connected_at_millis)
        ? Math.max(0, Math.floor(existing.first_connected_at_millis))
        : localRecord.firstConnectedAtMillis;
    const existingLast =
      typeof existing.last_connected_at_millis === 'number' &&
      Number.isFinite(existing.last_connected_at_millis)
        ? Math.max(existingFirst, Math.floor(existing.last_connected_at_millis))
        : localRecord.lastConnectedAtMillis;

    const existingSsid = sanitizeWifiSsid(existing.ssid);
    const existingBssid = sanitizeWifiBssid(existing.bssid);
    const existingCoords = sanitizeGeoCoordinatePair(existing.lat, existing.lng);
    const existingAccuracy = existingCoords
      ? sanitizeGeoAccuracy(existing.accuracy)
      : null;
    const existingCapturedAt = sanitizeCapturedAtUtc(
      existing.captured_at,
      existingLast
    );

    const nextFirst = Math.min(existingFirst, localRecord.firstConnectedAtMillis);
    const nextLast = Math.max(existingLast, localRecord.lastConnectedAtMillis);
    const nextCount = Math.min(1_000_000, existingCount + Math.min(500, pendingInc));
    const nextSsid = localRecord.ssid ?? existingSsid ?? null;
    const nextBssid = localRecord.bssid ?? existingBssid ?? null;
    const nextCoords = localCoords ?? existingCoords;
    const nextAccuracy = localCoords ? localAccuracy : existingAccuracy;
    const nextCapturedAt = localCoords
      ? localCapturedAt
      : existingCoords
        ? existingCapturedAt ?? localCapturedAt
        : localCapturedAt ?? existingCapturedAt;

    const updatePayload: Record<string, unknown> = {
      ssid: nextSsid,
      bssid: nextBssid,
      first_connected_at_millis: nextFirst,
      last_connected_at_millis: nextLast,
      connection_count: nextCount,
      updated_at: serverTimestamp(),
    };
    if (nextCoords) {
      updatePayload.lat = nextCoords.lat;
      updatePayload.lng = nextCoords.lng;
      updatePayload.accuracy = nextAccuracy;
    }
    if (nextCapturedAt) {
      updatePayload.captured_at = nextCapturedAt;
    }

    tx.update(ref, updatePayload);

    return {
      ...localRecord,
      ssid: nextSsid,
      bssid: nextBssid,
      firstConnectedAtMillis: nextFirst,
      lastConnectedAtMillis: nextLast,
      connectionCount: nextCount,
      pendingIncrement: 0,
      syncState: 'SYNCED' as const,
      updatedAtMillis: nextLast,
      lat: nextCoords?.lat ?? null,
      lng: nextCoords?.lng ?? null,
      accuracy: nextAccuracy,
      capturedAt: nextCapturedAt,
    };
  });

  await putOneInStore(STORE_NAME, {
    ...committed,
    storageKey: buildWifiStorageKey(committed.uid, committed.id),
  }).catch(() => undefined);

  return committed;
}

/**
 * Records a detected Wi-Fi connection for the signed-in customer.
 * Attaches foreground coordinates from the native snapshot if present, or falls back safely
 * to one-shot `navigator.geolocation.getCurrentPosition` without blocking on denial/GPS off.
 * Saves locally immediately (offline-safe) and syncs to Firestore when online.
 */
export async function recordAndroidWifiConnectionForCustomer(params: {
  uid: string;
  snapshot: NativeWifiConnectionSnapshot;
  allowWebGeolocationFallback?: boolean;
}): Promise<{
  saved: CustomerWifiDeviceRecord | null;
  synced: boolean;
}> {
  const uid = params.uid.trim();
  if (!uid || !params.snapshot.supported || !params.snapshot.wifiConnected) {
    return { saved: null, synced: false };
  }

  const eventMillis = params.snapshot.timestampMillis || Date.now();
  const nativeCoords = sanitizeGeoCoordinatePair(
    params.snapshot.lat,
    params.snapshot.lng
  );
  let resolvedLat: number | null = nativeCoords?.lat ?? null;
  let resolvedLng: number | null = nativeCoords?.lng ?? null;
  let resolvedAccuracy: number | null = nativeCoords
    ? sanitizeGeoAccuracy(params.snapshot.accuracy)
    : null;
  let resolvedCapturedAt: string | null = sanitizeCapturedAtUtc(
    params.snapshot.capturedAt,
    eventMillis
  );

  if (!nativeCoords && params.allowWebGeolocationFallback !== false) {
    const webFix = await captureForegroundGeolocationSafe(7500);
    if (webFix) {
      resolvedLat = webFix.lat;
      resolvedLng = webFix.lng;
      resolvedAccuracy = webFix.accuracy;
      resolvedCapturedAt = webFix.capturedAt;
    }
  }

  const existingLocal = await loadLocalCustomerWifiDevices(uid);
  const { record, records } = upsertCustomerWifiDeviceRecord({
    existingRecords: existingLocal,
    uid,
    rawSsid: params.snapshot.ssid,
    rawBssid: params.snapshot.bssid,
    connectedAtMillis: eventMillis,
    markPendingSync: true,
    rawLat: resolvedLat,
    rawLng: resolvedLng,
    rawAccuracy: resolvedAccuracy,
    rawCapturedAt: resolvedCapturedAt,
  });

  await saveLocalWifiRecords(records);

  const isOffline =
    typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    return { saved: record, synced: false };
  }

  try {
    const syncedRecord = await syncWifiRecordToFirestore(record);
    return { saved: syncedRecord, synced: true };
  } catch {
    return { saved: record, synced: false };
  }
}

/**
 * Flushes any queued offline Wi-Fi records for the active customer when connectivity returns.
 */
export async function flushPendingCustomerWifiSync(
  uid: string
): Promise<{ syncedCount: number; remainingPending: number }> {
  const cleanUid = uid.trim();
  if (!cleanUid) return { syncedCount: 0, remainingPending: 0 };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const local = await loadLocalCustomerWifiDevices(cleanUid);
    return {
      syncedCount: 0,
      remainingPending: local.filter((r) => r.syncState === 'PENDING_SYNC').length,
    };
  }

  const local = await loadLocalCustomerWifiDevices(cleanUid);
  const pending = local.filter((r) => r.syncState === 'PENDING_SYNC');
  if (pending.length === 0) {
    return { syncedCount: 0, remainingPending: 0 };
  }

  let syncedCount = 0;
  let remainingPending = 0;
  for (const item of pending) {
    try {
      await syncWifiRecordToFirestore(item);
      syncedCount += 1;
    } catch {
      remainingPending += 1;
    }
  }

  return { syncedCount, remainingPending };
}

export interface FetchCustomerWifiDevicesResult {
  records: CustomerWifiDeviceRecord[];
  fromCacheOnly: boolean;
  errorMessage: string | null;
}

/**
 * Fetches Wi-Fi network history strictly for a single customer (`uid`),
 * merging Firestore records with any local records and sorting newest-to-oldest.
 */
export async function fetchCustomerWifiDevices(
  uid: string
): Promise<FetchCustomerWifiDevicesResult> {
  const cleanUid = uid.trim();
  if (!cleanUid) {
    return { records: [], fromCacheOnly: false, errorMessage: null };
  }

  const localRecords = await loadLocalCustomerWifiDevices(cleanUid);

  try {
    const q = query(
      collection(db, 'users', cleanUid, 'wifi_devices'),
      orderBy('last_connected_at_millis', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    const remoteRecords = snap.docs.map((d) =>
      mapFirestoreDocToWifiRecord(
        cleanUid,
        d.id,
        d.data() as Record<string, unknown>
      )
    );
    const merged = mergeCustomerWifiDeviceLists({
      uid: cleanUid,
      remoteRecords,
      localRecords,
    });
    if (merged.length > 0) {
      await saveLocalWifiRecords(merged);
    }
    return {
      records: merged,
      fromCacheOnly: false,
      errorMessage: null,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : '';
    const lower = raw.toLowerCase();
    const message =
      lower.includes('permission') || lower.includes('insufficient')
        ? 'يتطلب جلب السجل السحابي صلاحية المشرف أو جلسة مصادقة صالحة.'
        : lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')
          ? 'تعذر الاتصال بالسحابة حالياً — يتم الاعتماد على النسخة المحلية.'
          : raw || 'تعذر مزامنة سجل الشبكات من الخادم حالياً.';
    return {
      records: sortCustomerWifiDevicesNewestFirst(localRecords),
      fromCacheOnly: true,
      errorMessage: message,
    };
  }
}

export { buildDeterministicWifiDocId };
