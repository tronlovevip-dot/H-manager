import type {
  CustomerVoucherUsageRecord,
  DailyUsagePoint,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  WeeklyTopConsumerArchiveRecord,
} from '../../types/nitroFeatures';
import { maskPrizeCode } from '../../utils/adminHubLogic';
import { normalizeCardInput } from '../../utils/hotspotLogic';
import {
  broadcastSyncNotification,
  getAllFromStore,
  getOneFromStore,
  hasIndexedDb,
  putManyInStore,
  putOneInStore,
} from './dbCore';

export interface StoredDailyUsageRow extends DailyUsagePoint {
  id: string;
}

export async function loadLocalDailyUsage(): Promise<DailyUsagePoint[]> {
  const rows = await getAllFromStore<StoredDailyUsageRow>('daily_usage');
  return rows
    .map(({ date, voucherCode, bytesUsed, secondsUsed, rxBytes, txBytes }) => ({
      date,
      voucherCode,
      bytesUsed,
      secondsUsed,
      rxBytes,
      txBytes,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function saveLocalDailyUsagePoint(
  point: DailyUsagePoint
): Promise<void> {
  const id = `${point.date}__${point.voucherCode || 'active'}`;
  await putOneInStore<StoredDailyUsageRow>('daily_usage', {
    id,
    ...point,
  });
}

export async function loadLocalUsedVouchers(): Promise<UsedVoucherRecord[]> {
  const list = await getAllFromStore<UsedVoucherRecord>('used_vouchers');
  return list.sort((a, b) => b.lastUsedAtMillis - a.lastUsedAtMillis);
}

export async function saveLocalUsedVouchers(
  vouchers: UsedVoucherRecord[]
): Promise<void> {
  await putManyInStore('used_vouchers', vouchers);
}

export async function loadLocalVoucherSessions(): Promise<UsedVoucherSessionRecord[]> {
  const list = await getAllFromStore<UsedVoucherSessionRecord>('voucher_sessions');
  return list.sort((a, b) => b.loginAtMillis - a.loginAtMillis);
}

export async function saveLocalVoucherSessions(
  sessions: UsedVoucherSessionRecord[]
): Promise<void> {
  await putManyInStore('voucher_sessions', sessions);
}

function normalizeUsageVoucherCode(raw: string): string {
  return normalizeCardInput(raw || '', {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  })
    .trim()
    .toUpperCase();
}

export async function loadLocalCustomerVoucherUsages(): Promise<
  CustomerVoucherUsageRecord[]
> {
  const list = await getAllFromStore<CustomerVoucherUsageRecord>(
    'customer_voucher_usages'
  );
  return list.sort((a, b) => b.lastUsedAtMillis - a.lastUsedAtMillis);
}

export async function upsertLocalCustomerVoucherUsage(params: {
  uid: string;
  customerName?: string;
  voucherCode: string;
  packageName?: string;
  speedProfile?: string;
  status?: CustomerVoucherUsageRecord['status'];
  bytesUsed?: number;
  downloadBytes?: number;
  uploadBytes?: number;
  secondsUsed?: number;
  remainBytes?: number;
  hasDataQuota?: boolean;
  incrementSessions?: number;
  timestampMillis?: number;
  dateYmd?: string;
}): Promise<CustomerVoucherUsageRecord[]> {
  const uid = (params.uid || '').trim();
  const code = normalizeUsageVoucherCode(params.voucherCode);
  if (!uid || !code || code === '—') {
    return loadLocalCustomerVoucherUsages();
  }

  const id = `${uid}__${code}`;
  const now = params.timestampMillis ?? Date.now();
  const existing = await getOneFromStore<CustomerVoucherUsageRecord>(
    'customer_voucher_usages',
    id
  );

  const nextDaily = { ...(existing?.dailyBreakdown ?? {}) };
  let totalBytes = existing?.bytesUsed ?? 0;
  let totalSeconds = existing?.secondsUsed ?? 0;
  let totalDl = existing?.downloadBytes ?? 0;
  let totalUl = existing?.uploadBytes ?? 0;

  if (params.dateYmd) {
    const prevDay = nextDaily[params.dateYmd] ?? {
      bytesUsed: 0,
      secondsUsed: 0,
      dl: 0,
      ul: 0,
    };
    nextDaily[params.dateYmd] = {
      bytesUsed: Math.max(prevDay.bytesUsed, Math.max(0, params.bytesUsed ?? 0)),
      secondsUsed: Math.max(
        prevDay.secondsUsed,
        Math.max(0, params.secondsUsed ?? 0)
      ),
      dl: Math.max(prevDay.dl ?? 0, Math.max(0, params.downloadBytes ?? 0)),
      ul: Math.max(prevDay.ul ?? 0, Math.max(0, params.uploadBytes ?? 0)),
    };
    let sumB = 0;
    let sumS = 0;
    let sumDl = 0;
    let sumUl = 0;
    for (const dayVal of Object.values(nextDaily)) {
      sumB += dayVal.bytesUsed;
      sumS += dayVal.secondsUsed;
      sumDl += dayVal.dl ?? 0;
      sumUl += dayVal.ul ?? 0;
    }
    totalBytes = Math.max(totalBytes, sumB);
    totalSeconds = Math.max(totalSeconds, sumS);
    totalDl = Math.max(totalDl, sumDl);
    totalUl = Math.max(totalUl, sumUl);
  } else {
    totalBytes = Math.max(totalBytes, Math.max(0, params.bytesUsed ?? 0));
    totalSeconds = Math.max(totalSeconds, Math.max(0, params.secondsUsed ?? 0));
    totalDl = Math.max(totalDl, Math.max(0, params.downloadBytes ?? 0));
    totalUl = Math.max(totalUl, Math.max(0, params.uploadBytes ?? 0));
  }

  const resolvedHasDataQuota =
    typeof params.remainBytes === 'number' && params.remainBytes > 0
      ? true
      : params.hasDataQuota ?? existing?.hasDataQuota;
  const resolvedStatus =
    params.status ??
    (resolvedHasDataQuota === false && existing?.status === 'EXHAUSTED'
      ? 'ACTIVE'
      : existing?.status || 'ACTIVE');

  const nextRecord: CustomerVoucherUsageRecord = {
    id,
    uid,
    customerName: params.customerName || existing?.customerName,
    voucherCode: code,
    maskedCode: existing?.maskedCode || maskPrizeCode(code),
    packageName:
      params.packageName ||
      existing?.packageName ||
      params.speedProfile ||
      'غير محددة',
    speedProfile: params.speedProfile || existing?.speedProfile || '—',
    status: resolvedStatus,
    bytesUsed: totalBytes,
    downloadBytes: totalDl,
    uploadBytes: totalUl,
    secondsUsed: totalSeconds,
    remainBytes:
      typeof params.remainBytes === 'number'
        ? Math.max(0, params.remainBytes)
        : existing?.remainBytes ?? 0,
    hasDataQuota: resolvedHasDataQuota,
    sessionsCount:
      (existing?.sessionsCount ?? 0) + Math.max(0, params.incrementSessions ?? 0),
    firstLoginAtMillis: existing?.firstLoginAtMillis
      ? Math.min(existing.firstLoginAtMillis, now)
      : now,
    lastUsedAtMillis: Math.max(existing?.lastUsedAtMillis ?? 0, now),
    dailyBreakdown: nextDaily,
  };
  if (nextRecord.sessionsCount === 0) {
    nextRecord.sessionsCount = 1;
  }

  await putOneInStore('customer_voucher_usages', nextRecord);
  return loadLocalCustomerVoucherUsages();
}

export async function loadLocalWeeklyTopConsumerArchives(): Promise<
  WeeklyTopConsumerArchiveRecord[]
> {
  if (!hasIndexedDb()) return [];
  const rows = await getAllFromStore<WeeklyTopConsumerArchiveRecord>(
    'weekly_top_consumers'
  );
  return rows
    .filter((r) => Boolean(r?.weekId))
    .sort((a, b) => b.weekId.localeCompare(a.weekId));
}

export async function getLocalWeeklyTopConsumerArchive(
  weekId: string
): Promise<WeeklyTopConsumerArchiveRecord | null> {
  if (!hasIndexedDb() || !weekId.trim()) return null;
  const row = await getOneFromStore<WeeklyTopConsumerArchiveRecord>(
    'weekly_top_consumers',
    weekId.trim()
  );
  return row ?? null;
}

export async function saveLocalWeeklyTopConsumerArchive(
  record: WeeklyTopConsumerArchiveRecord
): Promise<WeeklyTopConsumerArchiveRecord[]> {
  if (!hasIndexedDb() || !record?.weekId) {
    return loadLocalWeeklyTopConsumerArchives();
  }
  await putOneInStore('weekly_top_consumers', record);
  broadcastSyncNotification('WEEKLY_ARCHIVE_UPDATED');
  return loadLocalWeeklyTopConsumerArchives();
}

export async function putManyLocalWeeklyTopConsumerArchives(
  records: ReadonlyArray<WeeklyTopConsumerArchiveRecord>
): Promise<WeeklyTopConsumerArchiveRecord[]> {
  if (!hasIndexedDb() || records.length === 0) {
    return loadLocalWeeklyTopConsumerArchives();
  }
  await putManyInStore('weekly_top_consumers', [...records]);
  broadcastSyncNotification('WEEKLY_ARCHIVE_UPDATED');
  return loadLocalWeeklyTopConsumerArchives();
}
