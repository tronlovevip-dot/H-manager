import type {
  AdminLocalCustomerAppUsageRecord,
  CustomerAppUsageCompactEntry,
  CustomerAppUsagePeriodKey,
  CustomerAppUsagePeriodSummary,
  CustomerAppUsageSnapshotPayload,
} from '../types/nitroFeatures';
import { toArabicBytes } from './hotspotLogic';

export const CUSTOMER_APP_USAGE_MAX_APPS = 15;
export const CUSTOMER_APP_USAGE_AUTO_UPLOAD_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
export const CUSTOMER_APP_USAGE_SNAPSHOT_DOC_ID = 'latest_snapshot';
export const CUSTOMER_APP_USAGE_PULL_REQUEST_DOC_ID = 'pull_request';

export interface RawAppUsageInput {
  appName?: string | null;
  packageName?: string | null;
  rxBytes?: number | null;
  txBytes?: number | null;
  totalBytes?: number | null;
  sharePercent?: number | null;
}

function clampSafeInt(value: unknown, max = 10_000_000_000_000): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function sanitizeLabel(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

/**
 * Normalizes raw Android Wi-Fi app usage entries into a compact, icon-free top-15 list
 * sorted descending by totalBytes, with recomputed totals and exact share percentages.
 */
export function normalizeCustomerAppUsagePeriod(
  rawApps: RawAppUsageInput[],
  maxApps = CUSTOMER_APP_USAGE_MAX_APPS
): CustomerAppUsagePeriodSummary {
  const safeLimit = Math.max(1, Math.min(CUSTOMER_APP_USAGE_MAX_APPS, Math.floor(maxApps)));
  const dedup = new Map<string, { appName: string; packageName: string; rxBytes: number; txBytes: number }>();

  let totalRxBytes = 0;
  let totalTxBytes = 0;

  for (const item of rawApps || []) {
    if (!item || typeof item !== 'object') continue;
    const packageName = sanitizeLabel(item.packageName, '', 140);
    const appName = sanitizeLabel(item.appName, packageName || 'تطبيق غير معروف', 100);
    const rxBytes = clampSafeInt(item.rxBytes);
    const txBytes = clampSafeInt(item.txBytes);
    const rawTotal = clampSafeInt(item.totalBytes);
    const resolvedRx = rxBytes > 0 || txBytes > 0 ? rxBytes : rawTotal;
    const resolvedTx = rxBytes > 0 || txBytes > 0 ? txBytes : 0;
    const entryTotal = resolvedRx + resolvedTx;
    if (entryTotal <= 0) continue;

    totalRxBytes += resolvedRx;
    totalTxBytes += resolvedTx;

    const key = (packageName || appName).toLowerCase();
    const existing = dedup.get(key);
    if (existing) {
      existing.rxBytes += resolvedRx;
      existing.txBytes += resolvedTx;
      if (existing.appName === existing.packageName && appName !== packageName) {
        existing.appName = appName;
      }
    } else {
      dedup.set(key, {
        appName,
        packageName: packageName || key.slice(0, 140),
        rxBytes: resolvedRx,
        txBytes: resolvedTx,
      });
    }
  }

  const totalBytes = totalRxBytes + totalTxBytes;
  const sorted = Array.from(dedup.values())
    .map((item) => {
      const itemTotal = item.rxBytes + item.txBytes;
      const sharePercent =
        totalBytes > 0
          ? Math.min(100, Math.max(0, Math.round((itemTotal / totalBytes) * 1000) / 10))
          : 0;
      return {
        appName: item.appName,
        packageName: item.packageName,
        rxBytes: item.rxBytes,
        txBytes: item.txBytes,
        totalBytes: itemTotal,
        sharePercent,
      } satisfies CustomerAppUsageCompactEntry;
    })
    .sort((a, b) => b.totalBytes - a.totalBytes || a.appName.localeCompare(b.appName))
    .slice(0, safeLimit);

  return {
    totalRxBytes,
    totalTxBytes,
    totalBytes,
    apps: sorted,
  };
}

export function buildCustomerAppUsageSnapshotPayload(params: {
  uid: string;
  capturedAtMillis: number;
  todayRawApps: RawAppUsageInput[];
  weekRawApps: RawAppUsageInput[];
}): CustomerAppUsageSnapshotPayload {
  const cleanUid = params.uid.trim();
  const capturedAtMillis = clampSafeInt(params.capturedAtMillis, 4_102_444_800_000) || Date.now();
  return {
    uid: cleanUid,
    schemaVersion: 1,
    capturedAtMillis,
    today: normalizeCustomerAppUsagePeriod(params.todayRawApps),
    last7Days: normalizeCustomerAppUsagePeriod(params.weekRawApps),
  };
}

/**
 * Determines whether the customer Android device should upload a fresh snapshot now.
 * - Always uploads immediately if an Admin pull request is pending (bypasses cooldown).
 * - Otherwise uploads only if no upload has occurred yet or cooldown has elapsed.
 */
export function shouldUploadCustomerAppUsageSnapshot(params: {
  lastUploadedAtMillis: number | null;
  nowMillis: number;
  hasPendingAdminPullRequest: boolean;
  pullRequestTimestampMillis?: number | null;
  cooldownMs?: number;
}): { shouldUpload: boolean; reason: 'ADMIN_PULL_REQUEST' | 'INITIAL_UPLOAD' | 'COOLDOWN_ELAPSED' | 'COOLDOWN_ACTIVE' } {
  const cooldown = params.cooldownMs ?? CUSTOMER_APP_USAGE_AUTO_UPLOAD_COOLDOWN_MS;
  if (params.hasPendingAdminPullRequest) {
    const reqTs = params.pullRequestTimestampMillis ?? 0;
    const lastUp = params.lastUploadedAtMillis ?? 0;
    if (!lastUp || reqTs >= lastUp || params.nowMillis - lastUp >= 15_000) {
      return { shouldUpload: true, reason: 'ADMIN_PULL_REQUEST' };
    }
  }
  if (!params.lastUploadedAtMillis || params.lastUploadedAtMillis <= 0) {
    return { shouldUpload: true, reason: 'INITIAL_UPLOAD' };
  }
  if (params.nowMillis - params.lastUploadedAtMillis >= cooldown) {
    return { shouldUpload: true, reason: 'COOLDOWN_ELAPSED' };
  }
  return { shouldUpload: false, reason: 'COOLDOWN_ACTIVE' };
}

/**
 * Pure Fetch-Commit-Then-Delete orchestrator used by the Admin client.
 * Guarantees local persistence succeeds & is verified BEFORE cloud deletion runs.
 * If cloud deletion fails after local save, marks `pendingCloudDelete = true` locally
 * so the report is NEVER lost and cloud cleanup is safely retried later.
 */
export async function executeFetchCommitThenDeleteFlow(params: {
  uid: string;
  customerName: string;
  customerPhone: string;
  nowMillis?: number;
  fetchCloudSnapshot: () => Promise<CustomerAppUsageSnapshotPayload | null>;
  saveLocalRecord: (record: AdminLocalCustomerAppUsageRecord) => Promise<void>;
  verifyLocalRecord: () => Promise<AdminLocalCustomerAppUsageRecord | null>;
  deleteCloudDocuments: () => Promise<void>;
}): Promise<
  | {
      status: 'FETCHED_AND_PURGED' | 'FETCHED_LOCAL_DELETE_PENDING';
      record: AdminLocalCustomerAppUsageRecord;
      cloudDeleteError: string | null;
    }
  | { status: 'NO_CLOUD_SNAPSHOT' }
> {
  const now = params.nowMillis ?? Date.now();
  const snapshot = await params.fetchCloudSnapshot();
  if (!snapshot) {
    return { status: 'NO_CLOUD_SNAPSHOT' };
  }

  const initialLocalRecord: AdminLocalCustomerAppUsageRecord = {
    uid: params.uid.trim(),
    customerName: params.customerName.trim() || 'مشترك نيترو',
    customerPhone: params.customerPhone.trim(),
    capturedAtMillis: snapshot.capturedAtMillis,
    fetchedAtMillis: now,
    cloudDeletedAtMillis: null,
    pendingCloudDelete: true,
    today: snapshot.today,
    last7Days: snapshot.last7Days,
  };

  // Step 1: Commit to Admin's local phone storage FIRST
  await params.saveLocalRecord(initialLocalRecord);

  // Step 2: Verify local persistence succeeded before touching cloud data
  const verified = await params.verifyLocalRecord();
  if (!verified || verified.fetchedAtMillis !== initialLocalRecord.fetchedAtMillis) {
    throw new Error('تعذر تأكيد حفظ التقرير في ذاكرة الهاتف المحلية — لم يتم حذف النسخة السحابية حفاظاً على البيانات.');
  }

  // Step 3: Immediately purge cloud Firestore documents
  try {
    await params.deleteCloudDocuments();
    const finalized: AdminLocalCustomerAppUsageRecord = {
      ...initialLocalRecord,
      cloudDeletedAtMillis: now,
      pendingCloudDelete: false,
    };
    await params.saveLocalRecord(finalized);
    return {
      status: 'FETCHED_AND_PURGED',
      record: finalized,
      cloudDeleteError: null,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error && err.message
        ? err.message
        : 'تعذر حذف النسخة السحابية مؤقتاً — سيتم إعادة الحذف تلقائياً عند استقرار الاتصال.';
    return {
      status: 'FETCHED_LOCAL_DELETE_PENDING',
      record: initialLocalRecord,
      cloudDeleteError: errMsg,
    };
  }
}

export function formatSnapshotTimestampAr(millis?: number | null): string {
  if (!millis || !Number.isFinite(millis)) return '—';
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

/**
 * Generates a crisp, polite Arabic advisory message listing the customer's top Wi-Fi consuming apps
 * ready to be copied to clipboard and sent manually by the Admin.
 */
export function buildCustomerAppUsageSummaryText(params: {
  customerName: string;
  period: CustomerAppUsagePeriodKey;
  record: AdminLocalCustomerAppUsageRecord;
  maxHighlightedApps?: number;
}): string {
  const periodLabel = params.period === 'today' ? 'اليوم' : 'آخر 7 أيام';
  const summary =
    params.period === 'today' ? params.record.today : params.record.last7Days;
  const maxApps = Math.max(1, Math.min(10, params.maxHighlightedApps ?? 5));
  const cleanName = params.customerName.trim() || params.record.customerName || 'عميلنا العزيز';

  const lines: string[] = [
    `مرحباً ${cleanName}،`,
    `بعد مراجعة تقرير استهلاك التطبيقات عبر Wi-Fi (${periodLabel}):`,
    `• إجمالي الاستهلاك: ${toArabicBytes(summary.totalBytes)} (تحميل ${toArabicBytes(summary.totalRxBytes)} · رفع ${toArabicBytes(summary.totalTxBytes)})`,
  ];

  if (summary.apps.length > 0) {
    lines.push('• أعلى التطبيقات استهلاكاً لرصيد الكرت:');
    summary.apps.slice(0, maxApps).forEach((app, idx) => {
      const pct = Number.isFinite(app.sharePercent) ? `${app.sharePercent}%` : '0%';
      lines.push(
        `  ${idx + 1}. ${app.appName}: ${toArabicBytes(app.totalBytes)} (${pct})`
      );
    });
    lines.push(
      'نصيحة لتوفير الرصيد: يمكنك إيقاف التحديثات التلقائية وتشغيل الفيديوهات بجودة متوسطة أو تقييد بيانات الخلفية للتطبيقات أعلاه من قسم «الاستهلاك» داخل تطبيق NITRO.'
    );
  } else {
    lines.push('لم يُسجَّل استهلاك بارز للتطبيقات خلال هذه الفترة.');
  }

  return lines.join('\n');
}

export interface AggregatedGeneralAppEntry {
  key: string;
  appName: string;
  packageName: string;
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  sharePercent: number;
  customersCount: number;
  topCustomerName: string;
  topCustomerBytes: number;
}

export interface AggregatedGeneralAppSummary {
  period: CustomerAppUsagePeriodKey;
  reportingCustomersCount: number;
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  topApps: AggregatedGeneralAppEntry[];
}

/**
 * Aggregates app usage reports across distinct customers and returns the top N (default 10)
 * most-consumed apps ranked descending by combined Wi-Fi bytes.
 */
export function aggregateGeneralAppConsumption(params: {
  records: AdminLocalCustomerAppUsageRecord[];
  period: CustomerAppUsagePeriodKey;
  excludedUids?: Set<string>;
  customersByUid?: Map<string, { fullName?: string }>;
  limit?: number;
}): AggregatedGeneralAppSummary {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(params.limit ?? 10)));
  const excluded = params.excludedUids;
  const byUid = new Map<string, AdminLocalCustomerAppUsageRecord>();

  // Deduplicate by customer UID, preferring the freshest fetched/captured report
  for (const rec of params.records || []) {
    const uid = (rec?.uid || '').trim();
    if (!uid || excluded?.has(uid)) continue;
    const prev = byUid.get(uid);
    if (
      !prev ||
      (rec.fetchedAtMillis ?? rec.capturedAtMillis ?? 0) >=
        (prev.fetchedAtMillis ?? prev.capturedAtMillis ?? 0)
    ) {
      byUid.set(uid, rec);
    }
  }

  const appBuckets = new Map<
    string,
    {
      appName: string;
      packageName: string;
      totalRxBytes: number;
      totalTxBytes: number;
      totalBytes: number;
      customerUids: Set<string>;
      topCustomerName: string;
      topCustomerBytes: number;
    }
  >();

  let reportingCustomersCount = 0;
  let totalRxBytes = 0;
  let totalTxBytes = 0;
  let totalBytes = 0;

  for (const [uid, rec] of byUid.entries()) {
    const periodSummary = params.period === 'today' ? rec.today : rec.last7Days;
    const apps = periodSummary?.apps ?? [];
    const validApps = apps.filter((a) => (a?.totalBytes ?? 0) > 0);
    if (validApps.length === 0) continue;

    reportingCustomersCount += 1;
    const liveName = params.customersByUid?.get(uid)?.fullName?.trim();
    const customerName = liveName || rec.customerName?.trim() || 'مشترك نيترو';

    // Track per-customer per-app totals so duplicate packages within a single report never skew customer counts
    const perCustomerMap = new Map<
      string,
      { appName: string; packageName: string; rx: number; tx: number; total: number }
    >();

    for (const app of validApps) {
      const packageName = sanitizeLabel(app.packageName, '', 140);
      const appName = sanitizeLabel(app.appName, packageName || 'تطبيق غير معروف', 100);
      const key = (packageName || appName).toLowerCase();
      const rx = clampSafeInt(app.rxBytes);
      const tx = clampSafeInt(app.txBytes);
      const tot = Math.max(rx + tx, clampSafeInt(app.totalBytes));
      if (tot <= 0) continue;

      const cur = perCustomerMap.get(key);
      if (cur) {
        cur.rx += rx;
        cur.tx += tx;
        cur.total += tot;
        if (cur.appName === cur.packageName && appName !== packageName) {
          cur.appName = appName;
        }
      } else {
        perCustomerMap.set(key, {
          appName,
          packageName: packageName || key.slice(0, 140),
          rx,
          tx,
          total: tot,
        });
      }
    }

    for (const [key, item] of perCustomerMap.entries()) {
      totalRxBytes += item.rx;
      totalTxBytes += item.tx;
      totalBytes += item.total;

      const bucket = appBuckets.get(key);
      if (!bucket) {
        appBuckets.set(key, {
          appName: item.appName,
          packageName: item.packageName,
          totalRxBytes: item.rx,
          totalTxBytes: item.tx,
          totalBytes: item.total,
          customerUids: new Set([uid]),
          topCustomerName: customerName,
          topCustomerBytes: item.total,
        });
      } else {
        bucket.totalRxBytes += item.rx;
        bucket.totalTxBytes += item.tx;
        bucket.totalBytes += item.total;
        bucket.customerUids.add(uid);
        if (bucket.appName === bucket.packageName && item.appName !== item.packageName) {
          bucket.appName = item.appName;
        }
        if (item.total > bucket.topCustomerBytes) {
          bucket.topCustomerBytes = item.total;
          bucket.topCustomerName = customerName;
        }
      }
    }
  }

  const topApps: AggregatedGeneralAppEntry[] = Array.from(appBuckets.entries())
    .map(([key, bucket]) => ({
      key,
      appName: bucket.appName,
      packageName: bucket.packageName,
      totalRxBytes: bucket.totalRxBytes,
      totalTxBytes: bucket.totalTxBytes,
      totalBytes: bucket.totalBytes,
      sharePercent:
        totalBytes > 0
          ? Math.min(100, Math.max(0, Math.round((bucket.totalBytes / totalBytes) * 1000) / 10))
          : 0,
      customersCount: bucket.customerUids.size,
      topCustomerName: bucket.topCustomerName,
      topCustomerBytes: bucket.topCustomerBytes,
    }))
    .sort(
      (a, b) =>
        b.totalBytes - a.totalBytes ||
        b.customersCount - a.customersCount ||
        a.appName.localeCompare(b.appName)
    )
    .slice(0, safeLimit);

  return {
    period: params.period,
    reportingCustomersCount,
    totalRxBytes,
    totalTxBytes,
    totalBytes,
    topApps,
  };
}

