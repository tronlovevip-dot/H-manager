import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebaseClient';
import {
  MAX_BACKUP_VOUCHERS,
  mergeLocalAndCloudBackupVouchers,
  normalizeBackupVoucherLabel,
  validateBackupVoucherCode,
  type BackupVoucherItem,
} from '../utils/backupVouchersLogic';
import {
  enqueueOfflineAction,
  registerOfflineOutboxHandler,
} from './offlineOutboxService';

export function buildBackupVoucherDocId(code: string): string {
  const clean = code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `bak_${clean}`.slice(0, 80);
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

async function writeCloudBackupVoucherDirect(
  uid: string,
  code: string,
  label: string
): Promise<void> {
  const check = validateBackupVoucherCode(code);
  if (!check.ok) return;
  const docId = buildBackupVoucherDocId(check.code);
  const ref = doc(db, 'users', uid, 'vouchers', docId);
  const existing = await getDoc(ref);
  const cleanLabel = normalizeBackupVoucherLabel(label);

  if (existing.exists()) {
    await updateDoc(ref, {
      notes: cleanLabel,
      status: 'SAVED',
      updated_at: serverTimestamp(),
    });
    return;
  }

  await setDoc(ref, {
    uid,
    voucher_code: check.code,
    source: 'MANUAL',
    status: 'SAVED',
    is_gift: false,
    speed_profile: '',
    remain_bytes: 0,
    time_left: '',
    notes: cleanLabel,
    saved_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });
}

async function deleteCloudBackupVoucherDirect(
  uid: string,
  code: string
): Promise<void> {
  const check = validateBackupVoucherCode(code);
  if (!check.ok) return;
  const docId = buildBackupVoucherDocId(check.code);
  const ref = doc(db, 'users', uid, 'vouchers', docId);
  await deleteDoc(ref);
}

registerOfflineOutboxHandler('backup_voucher_upsert', async (item) => {
  const code = String(item.payload.code ?? '');
  const label = String(item.payload.label ?? '');
  await writeCloudBackupVoucherDirect(item.uid, code, label);
});

registerOfflineOutboxHandler('backup_voucher_delete', async (item) => {
  const code = String(item.payload.code ?? '');
  await deleteCloudBackupVoucherDirect(item.uid, code);
});

export async function fetchAndMergeCloudBackupVouchers(
  uid: string,
  localItems: BackupVoucherItem[]
): Promise<{ items: BackupVoucherItem[]; synced: boolean }> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return { items: localItems, synced: false };

  try {
    const q = query(
      collection(db, 'users', cleanUid, 'vouchers'),
      where('source', '==', 'MANUAL'),
      limit(MAX_BACKUP_VOUCHERS)
    );
    const snap = await getDocs(q);
    const cloudItems: BackupVoucherItem[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const check = validateBackupVoucherCode(String(data.voucher_code ?? ''));
      if (!check.ok) return;
      cloudItems.push({
        id: docSnap.id,
        code: check.code,
        label: normalizeBackupVoucherLabel(String(data.notes ?? '')),
        createdAtMillis: toMillis(data.updated_at ?? data.saved_at),
      });
    });

    const merged = mergeLocalAndCloudBackupVouchers(localItems, cloudItems);
    return { items: merged, synced: true };
  } catch {
    return { items: localItems, synced: false };
  }
}

export async function syncBackupVoucherUpsertToCloud(
  uid: string | null | undefined,
  item: BackupVoucherItem
): Promise<'synced' | 'queued' | 'local_only'> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return 'local_only';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOfflineAction({
      kind: 'backup_voucher_upsert',
      dedupeKey: `bak_upsert_${cleanUid}_${item.code.toLowerCase()}`,
      uid: cleanUid,
      payload: { code: item.code, label: item.label },
    });
    return 'queued';
  }

  try {
    await writeCloudBackupVoucherDirect(cleanUid, item.code, item.label);
    return 'synced';
  } catch {
    enqueueOfflineAction({
      kind: 'backup_voucher_upsert',
      dedupeKey: `bak_upsert_${cleanUid}_${item.code.toLowerCase()}`,
      uid: cleanUid,
      payload: { code: item.code, label: item.label },
    });
    return 'queued';
  }
}

export async function syncBackupVoucherDeleteToCloud(
  uid: string | null | undefined,
  code: string
): Promise<'synced' | 'queued' | 'local_only'> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return 'local_only';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOfflineAction({
      kind: 'backup_voucher_delete',
      dedupeKey: `bak_delete_${cleanUid}_${code.toLowerCase()}`,
      uid: cleanUid,
      payload: { code },
    });
    return 'queued';
  }

  try {
    await deleteCloudBackupVoucherDirect(cleanUid, code);
    return 'synced';
  } catch {
    enqueueOfflineAction({
      kind: 'backup_voucher_delete',
      dedupeKey: `bak_delete_${cleanUid}_${code.toLowerCase()}`,
      uid: cleanUid,
      payload: { code },
    });
    return 'queued';
  }
}
