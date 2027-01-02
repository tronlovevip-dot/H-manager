import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AdminLocalCustomerAppUsageRecord,
  CustomerAppUsageCompactEntry,
  CustomerAppUsagePeriodSummary,
  CustomerAppUsagePullRequest,
  CustomerAppUsageSnapshotPayload,
} from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import {
  CUSTOMER_APP_USAGE_MAX_APPS,
  CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID,
  CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID,
  buildCustomerAppUsageSnapshotPayload,
  executeFetchCommitThenDeleteFlow,
  shouldUploadCustomerAppUsageSnapshot,
} from '../utils/customerAppUsageLogic';
import { fetchRealWifiUsageStats } from './wifiUsageService';
import {
  deleteOneFromStore,
  getAllFromStore,
  getOneFromStore,
  putOneInStore,
} from './db/dbCore';
import { auth, db } from './firebaseClient';

const STORE_NAME = 'admin_customer_app_usage';
const LOCAL_FALLBACK_PREFIX = 'nitro_admin_customer_app_usage_v1_';
const CUSTOMER_LAST_UPLOAD_PREFIX = 'nitro_customer_app_usage_last_upload_v1_';

function fallbackReadLocal(uid: string): AdminLocalCustomerAppUsageRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_FALLBACK_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminLocalCustomerAppUsageRecord;
    return parsed && typeof parsed.uid === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function fallbackWriteLocal(record: AdminLocalCustomerAppUsageRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${LOCAL_FALLBACK_PREFIX}${record.uid}`,
      JSON.stringify(record)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function fallbackDeleteLocal(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${LOCAL_FALLBACK_PREFIX}${uid}`);
  } catch {
    // Ignore
  }
}

function readCustomerLastUploadedAt(uid: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CUSTOMER_LAST_UPLOAD_PREFIX}${uid}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCustomerLastUploadedAt(uid: string, ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CUSTOMER_LAST_UPLOAD_PREFIX}${uid}`, String(Math.floor(ts)));
  } catch {
    // Ignore
  }
}

function mapFirestoreApps(raw: unknown): CustomerAppUsageCompactEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomerAppUsageCompactEntry[] = [];
  for (const item of raw.slice(0, CUSTOMER_APP_USAGE_MAX_APPS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const appName = typeof rec.app_name === 'string' ? rec.app_name.trim() : '';
    const packageName = typeof rec.package_name === 'string' ? rec.package_name.trim() : '';
    if (!appName && !packageName) continue;
    const rxBytes = Math.max(0, Math.floor(Number(rec.rx_bytes) || 0));
    const txBytes = Math.max(0, Math.floor(Number(rec.tx_bytes) || 0));
    const totalBytes = Math.max(rxBytes + txBytes, Math.floor(Number(rec.total_bytes) || 0));
    const sharePercent = Math.min(100, Math.max(0, Number(rec.share_percent) || 0));
    out.push({
      appName: appName || packageName,
      packageName: packageName || appName,
      rxBytes,
      txBytes,
      totalBytes,
      sharePercent,
    });
  }
  return out;
}

function toFirestoreApps(apps: CustomerAppUsageCompactEntry[]): Array<{
  app_name: string;
  package_name: string;
  rx_bytes: number;
  tx_bytes: number;
  total_bytes: number;
  share_percent: number;
}> {
  return apps.slice(0, CUSTOMER_APP_USAGE_MAX_APPS).map((item) => ({
    app_name: item.appName.slice(0, 100),
    package_name: item.packageName.slice(0, 140),
    rx_bytes: Math.max(0, Math.floor(item.rxBytes)),
    tx_bytes: Math.max(0, Math.floor(item.txBytes)),
    total_bytes: Math.max(0, Math.floor(item.totalBytes)),
    share_percent: Math.min(100, Math.max(0, Math.round(item.sharePercent * 10) / 10)),
  }));
}

function mapFirestoreSnapshotDoc(
  uid: string,
  data: Record<string, unknown>
): CustomerAppUsageSnapshotPayload {
  const todayApps = mapFirestoreApps(data.today_apps);
  const weekApps = mapFirestoreApps(data.week_apps);
  const today: CustomerAppUsagePeriodSummary = {
    totalRxBytes: Math.max(0, Math.floor(Number(data.today_total_rx_bytes) || 0)),
    totalTxBytes: Math.max(0, Math.floor(Number(data.today_total_tx_bytes) || 0)),
    totalBytes: Math.max(0, Math.floor(Number(data.today_total_bytes) || 0)),
    apps: todayApps,
  };
  const last7Days: CustomerAppUsagePeriodSummary = {
    totalRxBytes: Math.max(0, Math.floor(Number(data.week_total_rx_bytes) || 0)),
    totalTxBytes: Math.max(0, Math.floor(Number(data.week_total_tx_bytes) || 0)),
    totalBytes: Math.max(0, Math.floor(Number(data.week_total_bytes) || 0)),
    apps: weekApps,
  };

  return {
    uid,
    schemaVersion: 1,
    capturedAtMillis:
      Math.max(0, Math.floor(Number(data.captured_at_millis) || 0)) || Date.now(),
    today,
    last7Days,
  };
}

// ====================== ADMIN LOCAL STORAGE (INDEXEDDB + FALLBACK) ======================

export async function loadLocalCustomerAppUsageRecord(
  uid: string
): Promise<AdminLocalCustomerAppUsageRecord | null> {
  const cleanUid = uid.trim();
  if (!cleanUid) return null;
  try {
    const idbRecord = await getOneFromStore<AdminLocalCustomerAppUsageRecord>(
      STORE_NAME,
      cleanUid
    );
    if (idbRecord) return idbRecord;
  } catch {
    // Fallback to localStorage below
  }
  return fallbackReadLocal(cleanUid);
}

export async function loadAllLocalCustomerAppUsageRecords(): Promise<
  Record<string, AdminLocalCustomerAppUsageRecord>
> {
  const map: Record<string, AdminLocalCustomerAppUsageRecord> = {};
  try {
    const all = await getAllFromStore<AdminLocalCustomerAppUsageRecord>(STORE_NAME);
    for (const rec of all) {
      if (rec?.uid) {
        map[rec.uid] = rec;
      }
    }
  } catch {
    // Fallback scan of localStorage
    if (typeof window !== 'undefined') {
      try {
        for (let i = 0; i < window.localStorage.length; i++) {
          const key = window.localStorage.key(i);
          if (key && key.startsWith(LOCAL_FALLBACK_PREFIX)) {
            const raw = window.localStorage.getItem(key);
            if (!raw) continue;
            const rec = JSON.parse(raw) as AdminLocalCustomerAppUsageRecord;
            if (rec?.uid) map[rec.uid] = rec;
          }
        }
      } catch {
        // Ignore
      }
    }
  }
  return map;
}

export async function saveLocalCustomerAppUsageRecord(
  record: AdminLocalCustomerAppUsageRecord
): Promise<void> {
  fallbackWriteLocal(record);
  try {
    await putOneInStore(STORE_NAME, record);
  } catch {
    // Local fallback already persisted
  }
}

export async function deleteLocalCustomerAppUsageRecord(uid: string): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid) return;
  fallbackDeleteLocal(cleanUid);
  try {
    await deleteOneFromStore(STORE_NAME, cleanUid);
  } catch {
    // Ignore
  }
}

// ====================== CUSTOMER ANDROID UPLOADER ======================

/**
 * Customer-side Android-native lightweight snapshot uploader.
 * - Zero-op on Web browsers or when Usage Access permission is not granted.
 * - Checks for an active Admin `pull_request` to bypass the 6h auto-upload cooldown.
 * - Reads real Today + Last 7 Days Wi-Fi usage via Android NetworkStatsManager,
 *   uploads a compact top-15 snapshot to `users/{uid}/app_usage_inbox/latest_snapshot`,
 *   and deletes any fulfilled `pull_request` doc.
 */
export async function syncCustomerAndroidAppUsageToInbox(params: {
  uid: string;
  forceBypassCooldown?: boolean;
}): Promise<{
  uploaded: boolean;
  reason: string;
}> {
  const cleanUid = params.uid.trim();
  if (!cleanUid) return { uploaded: false, reason: 'NO_UID' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { uploaded: false, reason: 'OFFLINE' };
  }
  if (!AndroidBridge.hasAppIntelligenceSupport()) {
    return { uploaded: false, reason: 'WEB_UNSUPPORTED' };
  }
  const perm = AndroidBridge.getPermissionsStatus();
  if (perm.supported && !perm.usageAccessGranted) {
    return { uploaded: false, reason: 'USAGE_PERMISSION_MISSING' };
  }
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== cleanUid) {
    return { uploaded: false, reason: 'AUTH_MISMATCH' };
  }

  const now = Date.now();
  const pullReqRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
  );

  let hasPendingPullRequest = false;
  let pullRequestTimestampMillis: number | null = null;
  try {
    const reqSnap = await getDoc(pullReqRef);
    if (reqSnap.exists()) {
      const data = reqSnap.data() as Record<string, unknown>;
      if (data.status === 'PENDING') {
        hasPendingPullRequest = true;
        pullRequestTimestampMillis =
          Math.max(0, Math.floor(Number(data.requested_at_millis) || 0)) || now;
      }
    }
  } catch {
    // Non-fatal; continue with cooldown check
  }

  if (!params.forceBypassCooldown) {
    const decision = shouldUploadCustomerAppUsageSnapshot({
      lastUploadedAtMillis: readCustomerLastUploadedAt(cleanUid),
      nowMillis: now,
      hasPendingAdminPullRequest: hasPendingPullRequest,
      pullRequestTimestampMillis,
    });
    if (!decision.shouldUpload) {
      return { uploaded: false, reason: decision.reason };
    }
  }

  const [todayRes, weekRes] = await Promise.all([
    fetchRealWifiUsageStats({ filter: 'today', includeIcons: false }),
    fetchRealWifiUsageStats({ filter: '7d', includeIcons: false }),
  ]);

  if (!todayRes.isNativePlatform || !todayRes.hasPermission) {
    return { uploaded: false, reason: 'USAGE_PERMISSION_MISSING' };
  }

  const payload = buildCustomerAppUsageSnapshotPayload({
    uid: cleanUid,
    capturedAtMillis: now,
    todayRawApps: todayRes.apps,
    weekRawApps: weekRes.apps,
  });

  const snapshotRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID
  );

  await setDoc(snapshotRef, {
    uid: cleanUid,
    schema_version: 1,
    captured_at_millis: payload.capturedAtMillis,
    today_total_rx_bytes: payload.today.totalRxBytes,
    today_total_tx_bytes: payload.today.totalTxBytes,
    today_total_bytes: payload.today.totalBytes,
    today_apps: toFirestoreApps(payload.today.apps),
    week_total_rx_bytes: payload.last7Days.totalRxBytes,
    week_total_tx_bytes: payload.last7Days.totalTxBytes,
    week_total_bytes: payload.last7Days.totalBytes,
    week_apps: toFirestoreApps(payload.last7Days.apps),
    updated_at: serverTimestamp(),
  });

  writeCustomerLastUploadedAt(cleanUid, now);

  if (hasPendingPullRequest) {
    await deleteDoc(pullReqRef).catch(() => undefined);
  }

  return {
    uploaded: true,
    reason: hasPendingPullRequest ? 'ADMIN_PULL_REQUEST' : 'AUTO_SYNC',
  };
}

// ====================== ADMIN FETCH-COMMIT-THEN-DELETE ======================

export async function checkCustomerAppUsagePullRequestStatus(
  uid: string
): Promise<CustomerAppUsagePullRequest | null> {
  const cleanUid = uid.trim();
  if (!cleanUid) return null;
  try {
    const ref = doc(
      db,
      'users',
      cleanUid,
      'app_usage_inbox',
      CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
    );
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== 'PENDING') return null;
    return {
      uid: cleanUid,
      status: 'PENDING',
      requestedByUid: String(data.requested_by_uid || ''),
      requestedAtMillis: Math.max(0, Math.floor(Number(data.requested_at_millis) || 0)),
    };
  } catch {
    return null;
  }
}

export async function requestCustomerAppUsageRefresh(
  uid: string
): Promise<CustomerAppUsagePullRequest> {
  const cleanUid = uid.trim();
  const adminUid = auth.currentUser?.uid?.trim();
  if (!cleanUid || !adminUid) {
    throw new Error('يتطلب إرسال طلب التحديث جلسة إدارة موثقة.');
  }
  const now = Date.now();
  const ref = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
  );
  await setDoc(ref, {
    uid: cleanUid,
    status: 'PENDING',
    requested_by_uid: adminUid,
    requested_at_millis: now,
    requested_at: serverTimestamp(),
  });
  return {
    uid: cleanUid,
    status: 'PENDING',
    requestedByUid: adminUid,
    requestedAtMillis: now,
  };
}

export async function retryPendingCloudAppUsageDelete(
  uid: string
): Promise<AdminLocalCustomerAppUsageRecord | null> {
  const cleanUid = uid.trim();
  if (!cleanUid) return null;
  const local = await loadLocalCustomerAppUsageRecord(cleanUid);
  if (!local || !local.pendingCloudDelete) return local;

  const snapshotRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID
  );
  const pullReqRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
  );

  await deleteDoc(snapshotRef);
  await deleteDoc(pullReqRef).catch(() => undefined);

  const updated: AdminLocalCustomerAppUsageRecord = {
    ...local,
    cloudDeletedAtMillis: Date.now(),
    pendingCloudDelete: false,
  };
  await saveLocalCustomerAppUsageRecord(updated);
  return updated;
}

/**
 * Fetches the latest app usage snapshot for `uid` from Firestore, commits and verifies
 * it inside Admin's local phone storage (IndexedDB), and immediately deletes the cloud
 * Firestore documents so zero cloud history lingers.
 */
export async function fetchAndPurgeCustomerAppUsageFromCloud(params: {
  uid: string;
  customerName: string;
  customerPhone: string;
}): Promise<
  | {
      status: 'FETCHED_AND_PURGED' | 'FETCHED_LOCAL_DELETE_PENDING';
      record: AdminLocalCustomerAppUsageRecord;
      cloudDeleteError: string | null;
    }
  | { status: 'NO_CLOUD_SNAPSHOT' }
> {
  const cleanUid = params.uid.trim();
  if (!cleanUid) {
    return { status: 'NO_CLOUD_SNAPSHOT' };
  }

  const snapshotRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID
  );
  const pullReqRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
  );

  return executeFetchCommitThenDeleteFlow({
    uid: cleanUid,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    fetchCloudSnapshot: async () => {
      const snap = await getDoc(snapshotRef);
      if (!snap.exists()) return null;
      return mapFirestoreSnapshotDoc(
        cleanUid,
        snap.data() as Record<string, unknown>
      );
    },
    saveLocalRecord: async (record) => {
      await saveLocalCustomerAppUsageRecord(record);
    },
    verifyLocalRecord: async () => loadLocalCustomerAppUsageRecord(cleanUid),
    deleteCloudDocuments: async () => {
      await deleteDoc(snapshotRef);
      await deleteDoc(pullReqRef).catch(() => undefined);
    },
  });
}

/**
 * Single-document real-time listener on the customer's Android device so
 * an Admin «طلب تحديث فوري» triggers an immediate upload without waiting for app restart.
 */
export function subscribeCustomerAppUsagePullRequest(
  uid: string,
  onPending: (request: CustomerAppUsagePullRequest) => void
): Unsubscribe {
  const cleanUid = uid.trim();
  if (!cleanUid) return () => undefined;
  const pullReqRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID
  );
  return onSnapshot(
    pullReqRef,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (data.status !== 'PENDING') return;
      onPending({
        uid: cleanUid,
        status: 'PENDING',
        requestedByUid: String(data.requested_by_uid || ''),
        requestedAtMillis: Math.max(0, Math.floor(Number(data.requested_at_millis) || 0)),
      });
    },
    () => undefined
  );
}

/**
 * Single-document real-time listener used while Admin inspects a customer's
 * App Usage modal so fresh snapshots are fetched, saved locally, and purged automatically.
 */
export function subscribeAdminCustomerAppUsageSnapshot(
  uid: string,
  onSnapshotReady: () => void
): Unsubscribe {
  const cleanUid = uid.trim();
  if (!cleanUid) return () => undefined;
  const snapshotRef = doc(
    db,
    'users',
    cleanUid,
    'app_usage_inbox',
    CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID
  );
  return onSnapshot(
    snapshotRef,
    (snap) => {
      if (!snap.exists()) return;
      onSnapshotReady();
    },
    () => undefined
  );
}
