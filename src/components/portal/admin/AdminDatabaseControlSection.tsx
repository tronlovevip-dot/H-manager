import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  History,
  Lock,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AdAnalyticsPeriod,
  AdAnalyticsSummary,
  DbOperationLogEntry,
  DbSizeHistoryPoint,
  LegacyMigrationCounts,
  LegacyMigrationSummary,
  LocalDbSizeSummary,
  RelayMonitorSummary,
} from '../../../types/nitroFeatures';
import { formatAdBytes } from '../../../utils/adSystemLogic';
import {
  formatBytesCompact,
  RESET_CONFIRMATION_PHRASE,
  validateResetConfirmation,
} from '../../../utils/hybridSyncLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface AdminDatabaseControlSectionProps {
  dbSizeSummary: LocalDbSizeSummary | null;
  dbSizeHistory: DbSizeHistoryPoint[];
  dbOpsLogs: DbOperationLogEntry[];
  relaySummary: RelayMonitorSummary | null;
  activeResetEpoch: number;
  isBusy: boolean;
  onRefreshMetrics: () => Promise<void>;
  onManualCleanup25Percent: () => Promise<void>;
  onCleanupRelayDocs: () => Promise<void>;
  onUpdateRelayTtlHours: (hours: number) => Promise<void>;
  onCreateEncryptedBackup: (passphrase: string) => Promise<{
    fileContent: string;
    fileName: string;
    sizeBytes: number;
  }>;
  onRestoreEncryptedBackup: (
    rawContent: string,
    passphrase: string
  ) => Promise<{
    restoredCustomers: number;
    restoredVouchers: number;
    restoredWinners: number;
    restoredMessages: number;
  }>;
  onVerifyMtPassword: (
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onExecuteMasterReset: () => Promise<void>;
  onInspectLegacyCounts: () => Promise<LegacyMigrationCounts>;
  onRunLegacyMigration: () => Promise<LegacyMigrationSummary>;
  onCleanupLegacyFirestore: () => Promise<{ deletedDocsCount: number }>;
  adAnalytics?: AdAnalyticsSummary | null;
  adAnalyticsPeriod?: AdAnalyticsPeriod;
  onChangeAdAnalyticsPeriod?: (period: AdAnalyticsPeriod) => void;
  onRefreshAdAnalytics?: () => Promise<void>;
}

function opTypeLabelAr(opType: DbOperationLogEntry['operationType']): string {
  switch (opType) {
    case 'auto_cleanup':
      return 'تنظيف تلقائي (900MB)';
    case 'manual_cleanup':
      return 'تنظيف يدوي (25%)';
    case 'backup':
      return 'نسخة احتياطية مشفرة';
    case 'restore':
      return 'استعادة نسخة احتياطية';
    case 'delete_data':
      return 'حذف بيانات';
    case 'database_reset':
      return 'تصفير قاعدة البيانات';
    case 'relay_cleanup':
      return 'تنظيف Relay السحابي';
    case 'legacy_migration':
      return 'ترحيل بيانات تاريخية';
  }
}

function formatDateTimeAr(millis: number): string {
  if (!millis) return '—';
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function AdminDatabaseControlSection({
  dbSizeSummary,
  dbSizeHistory,
  dbOpsLogs,
  relaySummary,
  activeResetEpoch,
  isBusy,
  onRefreshMetrics,
  onManualCleanup25Percent,
  onCleanupRelayDocs,
  onUpdateRelayTtlHours,
  onCreateEncryptedBackup,
  onRestoreEncryptedBackup,
  onVerifyMtPassword,
  onExecuteMasterReset,
  onInspectLegacyCounts,
  onRunLegacyMigration,
  onCleanupLegacyFirestore,
  adAnalytics = null,
  adAnalyticsPeriod = 'today',
  onChangeAdAnalyticsPeriod,
  onRefreshAdAnalytics,
}: AdminDatabaseControlSectionProps) {
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Backup & Restore modal state
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [pendingRestoreRaw, setPendingRestoreRaw] = useState<string | null>(null);
  const [pendingRestoreFileName, setPendingRestoreFileName] = useState('');
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  // TTL selector state
  const [ttlDraft, setTtlDraft] = useState<string>(
    String(relaySummary?.ttlHours ?? 24)
  );
  useEffect(() => {
    if (typeof relaySummary?.ttlHours === 'number' && Number.isFinite(relaySummary.ttlHours)) {
      setTtlDraft(String(relaySummary.ttlHours));
    }
  }, [relaySummary?.ttlHours]);

  // Automatic metrics refresh on mount and periodically while visible
  const onRefreshMetricsRef = useRef(onRefreshMetrics);
  onRefreshMetricsRef.current = onRefreshMetrics;
  useEffect(() => {
    void onRefreshMetricsRef.current();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void onRefreshMetricsRef.current();
      }
    }, 45_000);
    return () => window.clearInterval(timer);
  }, []);

  // Automatic ad analytics refresh on mount, period switch, and periodically while visible
  const onRefreshAdAnalyticsRef = useRef(onRefreshAdAnalytics);
  onRefreshAdAnalyticsRef.current = onRefreshAdAnalytics;
  useEffect(() => {
    if (!onRefreshAdAnalyticsRef.current) return;
    void onRefreshAdAnalyticsRef.current();
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void onRefreshAdAnalyticsRef.current?.();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [adAnalyticsPeriod]);

  // Danger Zone Reset Wizard state
  const [resetPanelOpen, setResetPanelOpen] = useState(false);
  const [resetWarningAck, setResetWarningAck] = useState(false);
  const [resetMtPassword, setResetMtPassword] = useState('');
  const [resetReauthVerified, setResetReauthVerified] = useState(false);
  const [resetPhraseInput, setResetPhraseInput] = useState('');

  // Legacy Migration panel state
  const [legacyCounts, setLegacyCounts] = useState<LegacyMigrationCounts | null>(
    null
  );
  const [migrationReport, setMigrationReport] =
    useState<LegacyMigrationSummary | null>(null);
  const [legacyBusy, setLegacyBusy] = useState(false);

  const percentUsed = dbSizeSummary?.percentUsed ?? 0;

  async function handleDownloadBackup() {
    setFeedback(null);
    try {
      const res = await onCreateEncryptedBackup(backupPassphrase);
      if (
        typeof window !== 'undefined' &&
        typeof window.AndroidBridge?.saveAndShareTextFile === 'function'
      ) {
        const exported = AndroidBridge.saveAndShareTextFile(
          res.fileName,
          res.fileContent,
          'application/octet-stream'
        );
        if (!exported) {
          throw new Error('تعذر حفظ أو مشاركة ملف النسخة الاحتياطية على جهاز الأندرويد.');
        }
        setBackupPassphrase('');
        setFeedback({
          type: 'ok',
          text: `تم حفظ ومشاركة النسخة المشفرة (${res.fileName}) بحجم ${formatBytesCompact(res.sizeBytes)} في مجلد التنزيلات.`,
        });
        return;
      }

      const blob = new Blob([res.fileContent], {
        type: 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupPassphrase('');
      setFeedback({
        type: 'ok',
        text: `تم إنشاء وتنزيل النسخة المشفرة (${res.fileName}) بحجم ${formatBytesCompact(res.sizeBytes)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إنشاء النسخة الاحتياطية',
      });
    }
  }

  async function handleRestoreFilePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setPendingRestoreRaw(text);
      setPendingRestoreFileName(file.name);
      setFeedback(null);
    } catch {
      setFeedback({ type: 'err', text: 'تعذر قراءة ملف النسخة الاحتياطية.' });
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestoreRaw) return;
    setFeedback(null);
    try {
      const res = await onRestoreEncryptedBackup(
        pendingRestoreRaw,
        restorePassphrase
      );
      setPendingRestoreRaw(null);
      setPendingRestoreFileName('');
      setRestorePassphrase('');
      setFeedback({
        type: 'ok',
        text: `تمت الاستعادة بنجاح: ${res.restoredCustomers} عميل، ${res.restoredVouchers} كرت، ${res.restoredWinners} فائز، ${res.restoredMessages} رسالة.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشلت استعادة النسخة المشفرة',
      });
    }
  }

  async function handleVerifyPasswordForReset() {
    setFeedback(null);
    const res = await onVerifyMtPassword(resetMtPassword);
    if (res.ok) {
      setResetReauthVerified(true);
      setResetMtPassword('');
      setFeedback({
        type: 'ok',
        text: 'تم التحقق من هوية المدير MT بنجاح — يمكنك الآن كتابة عبارة التأكيد.',
      });
    } else {
      setResetReauthVerified(false);
      setFeedback({ type: 'err', text: res.error });
    }
  }

  async function handleConfirmReset() {
    setFeedback(null);
    const check = validateResetConfirmation({
      typedPhrase: resetPhraseInput,
      reauthVerified: resetReauthVerified,
      warningAcknowledged: resetWarningAck,
    });
    if (!check.valid) {
      setFeedback({ type: 'err', text: check.error ?? 'تأكيد التصفير غير مكتمل' });
      return;
    }
    try {
      await onExecuteMasterReset();
      setResetPanelOpen(false);
      setResetWarningAck(false);
      setResetReauthVerified(false);
      setResetPhraseInput('');
      setFeedback({
        type: 'ok',
        text: 'تم تصفير قاعدة البيانات المحلية ورفع حقبة المزامنة (resetEpoch) بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصفير قاعدة البيانات',
      });
    }
  }

  // Real SVG polyline points from dbSizeHistory (never fake chart points)
  const chartPoints =
    dbSizeHistory.length >= 2
      ? (() => {
          const maxB = Math.max(
            1,
            ...dbSizeHistory.map((p) => p.localDbBytes)
          );
          return dbSizeHistory
            .map((pt, i) => {
              const x = (i / (dbSizeHistory.length - 1)) * 280 + 10;
              const y = 70 - (pt.localDbBytes / maxB) * 55;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
        })()
      : '';

  return (
    <div className="space-y-4" data-testid="admin-database-control-section">
      {/* 1. Local Master DB Cap (900 MB) + Refresh */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                NITRO DATABASE CONTROL · مركز التحكم بالقاعدة
              </h3>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                سقف القاعدة المحلية: 900 MB · حقبة المزامنة الحالية: #{activeResetEpoch}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onRefreshMetrics()}
              data-testid="db-refresh-metrics-btn"
              className="h-8 px-2.5 rounded-xl hud-action-tile text-[10.5px] font-extrabold text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              <span>تحديث القياس</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onManualCleanup25Percent()}
              data-testid="db-manual-cleanup-btn"
              className="h-8 px-2.5 rounded-xl bg-amber-500/15 dark:bg-amber-500/18 border border-amber-500/40 dark:border-amber-400/45 text-[10.5px] font-black text-amber-800 dark:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>تنظيف يدوي (أقدم 25%)</span>
            </button>
          </div>
        </div>

        {/* 900 MB Progress Bar */}
        <div className="rounded-2xl hud-subpanel p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">
              حجم القاعدة المحلية المقاس (تقدير التطبيق للسجلات):
            </span>
            <span dir="ltr" className="font-mono font-black text-purple-700 dark:text-[#C084FC] tabular-nums">
              {formatBytesCompact(dbSizeSummary?.totalBytes ?? 0)} / 900 MB ({percentUsed}%)
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-black/45 overflow-hidden border border-slate-300/80 dark:border-white/[0.08]">
            <div
              style={{ width: `${Math.max(1.5, percentUsed)}%` }}
              className={`h-full transition-all duration-500 ${
                dbSizeSummary?.overLimit
                  ? 'bg-rose-500'
                  : dbSizeSummary?.nearLimit
                  ? 'bg-amber-400'
                  : 'bg-gradient-to-r from-[#C084FC] to-[#8B5CF6]'
              }`}
            />
          </div>
          {dbSizeSummary?.browserUsageBytes !== null &&
            dbSizeSummary?.browserUsageBytes !== undefined && (
              <p className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                تخزين المتصفح الكلي (navigator.storage):{' '}
                <span dir="ltr" className="font-mono font-bold text-slate-900 dark:text-white">
                  {formatBytesCompact(dbSizeSummary.browserUsageBytes)}
                </span>
              </p>
            )}
          <p className="text-[10px] text-emerald-700 dark:text-emerald-300/90">
            * يحافظ التنظيف التلقائي واليدوي دائماً على ملفات العملاء، الجوائز، الفائزين، الرسائل، والكروت النشطة.
          </p>
        </div>

        {/* Store Breakdown Table */}
        {dbSizeSummary && (
          <div className="overflow-x-auto">
            <table className="w-full text-[10.5px] text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]">
                  <th className="py-1.5 px-2 font-bold">الجدول / المخزن</th>
                  <th className="py-1.5 px-2 font-bold">السجلات</th>
                  <th className="py-1.5 px-2 font-bold">الحجم التقديري</th>
                  <th className="py-1.5 px-2 font-bold">سياسة التنظيف</th>
                </tr>
              </thead>
              <tbody>
                {dbSizeSummary.stores.map((st) => (
                  <tr
                    key={st.storeName}
                    className="border-b border-slate-200/70 dark:border-white/[0.04] hover:bg-slate-100/60 dark:hover:bg-white/[0.02]"
                  >
                    <td className="py-1.5 px-2 font-bold text-slate-900 dark:text-white">{st.labelAr}</td>
                    <td className="py-1.5 px-2 font-mono text-blue-700 dark:text-[#93C5FD] tabular-nums">
                      {st.recordsCount}
                    </td>
                    <td
                      dir="ltr"
                      className="py-1.5 px-2 font-mono text-slate-700 dark:text-slate-200 text-right tabular-nums"
                    >
                      {formatBytesCompact(st.estimatedBytes)}
                    </td>
                    <td className="py-1.5 px-2">
                      {st.cleanupEligible ? (
                        <span className="text-amber-700 dark:text-amber-300 font-bold">قابل للتنظيف 25%</span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-300 font-bold">محمي بالكامل</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Firestore Temporary Sync Relay Monitor */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                مراقب وسيط المزامنة المؤقت (Firestore Relay)
              </h3>
              <p className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                {relaySummary?.estimatedNoticeAr ||
                  'قيمة تقديرية محسوبة من وثائق sync_relay النشطة داخل التطبيق وليست قراءة فوترة Cloud Firestore الكلية.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onCleanupRelayDocs()}
            data-testid="cleanup-relay-docs-btn"
            className="h-8 px-2.5 rounded-xl hud-action-tile text-[10.5px] font-black text-purple-700 dark:text-[#D8B4FE] inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
            <span>تنظيف وثائق Relay المستلمة/المنتهية</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">وثائق Relay النشطة</div>
            <div className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
              {relaySummary?.docCount ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">حجم Relay التقديري</div>
            <div dir="ltr" className="font-mono font-black text-purple-700 dark:text-[#C084FC] text-right tabular-nums">
              {formatBytesCompact(relaySummary?.estimatedBytes ?? 0)}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">معلقة / ACK / فشل</div>
            <div className="font-mono font-black tabular-nums">
              <span className="text-amber-700 dark:text-amber-300">{relaySummary?.pendingCount ?? 0}</span>
              <span className="text-slate-400 dark:text-[#64748B]"> / </span>
              <span className="text-emerald-700 dark:text-emerald-300">{relaySummary?.ackedCount ?? 0}</span>
              <span className="text-slate-400 dark:text-[#64748B]"> / </span>
              <span className="text-rose-700 dark:text-rose-300">{relaySummary?.failedCount ?? 0}</span>
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">منتهية الصلاحية (TTL)</div>
            <div className="font-mono font-black text-slate-800 dark:text-slate-200 tabular-nums">
              {relaySummary?.expiredCount ?? 0}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            مدة صلاحية وثائق Relay (ساعات):
          </span>
          <input
            type="number"
            min={1}
            max={168}
            dir="ltr"
            value={ttlDraft}
            onChange={(e) => setTtlDraft(e.target.value)}
            aria-label="مدة صلاحية وثائق المزامنة بالساعات"
            className="w-20 min-h-[38px] rounded-xl hud-input-chassis px-2.5 text-xs font-mono text-slate-900 dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
          />
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              const parsed = Math.round(Number(ttlDraft));
              if (!Number.isFinite(parsed) || parsed < 1 || parsed > 168) {
                setFeedback({
                  type: 'err',
                  text: 'أدخل مدة صلاحية صحيحة بين 1 و 168 ساعة.',
                });
                return;
              }
              setFeedback(null);
              void onUpdateRelayTtlHours(parsed);
            }}
            className="min-h-[38px] px-3.5 rounded-xl hud-action-tile text-[11px] font-bold text-slate-800 dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
          >
            تحديث TTL
          </button>
        </div>
      </div>

      {/* 3. Real Size History Chart */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
          <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            رسم تطور حجم قاعدة البيانات الفعلي
          </h3>
        </div>
        {dbSizeHistory.length < 2 ? (
          <div className="rounded-xl hud-subpanel p-4 text-center text-[11px] text-slate-600 dark:text-[#9CA8C7]">
            لا توجد نقطتا قياس فعليتان كافيتان للرسم بعد — سيتم تسجيل القراءات تلقائياً مع كل مزامنة أو عملية قاعدة بيانات.
          </div>
        ) : (
          <div className="rounded-xl hud-subpanel p-3">
            <svg viewBox="0 0 300 80" className="w-full h-24 overflow-visible">
              <polyline
                fill="none"
                className="stroke-purple-600 dark:stroke-[#C084FC]"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={chartPoints}
              />
            </svg>
            <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-[#9CA8C7] pt-1">
              <span>أقدم: {formatDateTimeAr(dbSizeHistory[0].recordedAtMillis)}</span>
              <span>
                الأحدث: {formatBytesCompact(dbSizeHistory[dbSizeHistory.length - 1].localDbBytes)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 4. Encrypted Local Backup (.nitrobak) & Verified Restore */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
          <div>
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              النسخ الاحتياطي المحلي المشفّر (.nitrobak) والاستعادة
            </h3>
            <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
              تشفير PBKDF2-SHA256 + AES-GCM-256 بكلمة مرور يختارها المدير (لا يرفع للسحابة أبداً)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Create Backup */}
          <div className="rounded-2xl hud-subpanel p-3 space-y-2">
            <div className="text-xs font-black text-emerald-700 dark:text-emerald-300">
              إنشاء نسخة احتياطية مشفرة
            </div>
            <input
              type="password"
              dir="ltr"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              placeholder="كلمة مرور التشفير (6 أحرف+)"
              aria-label="كلمة مرور تشفير النسخة الاحتياطية"
              className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="button"
              disabled={isBusy || backupPassphrase.trim().length < 6}
              onClick={() => void handleDownloadBackup()}
              data-testid="create-encrypted-backup-btn"
              className="w-full min-h-[40px] rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>إنشاء وتنزيل (.nitrobak)</span>
            </button>
          </div>

          {/* Restore Backup */}
          <div className="rounded-2xl hud-subpanel p-3 space-y-2">
            <div className="text-xs font-black text-purple-700 dark:text-[#D8B4FE]">
              استعادة نسخة احتياطية مشفرة
            </div>
            <input
              ref={restoreFileRef}
              type="file"
              accept=".nitrobak,application/json,application/octet-stream"
              className="hidden"
              onChange={(e) => void handleRestoreFilePick(e)}
            />
            <button
              type="button"
              onClick={() => restoreFileRef.current?.click()}
              data-testid="pick-backup-file-btn"
              className="w-full min-h-[40px] rounded-xl hud-action-tile text-xs font-extrabold text-slate-800 dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
              <span>
                {pendingRestoreFileName
                  ? `ملف جاهز: ${pendingRestoreFileName}`
                  : 'اختيار ملف (.nitrobak)'}
              </span>
            </button>

            {pendingRestoreRaw && (
              <div className="space-y-2 pt-1">
                <input
                  type="password"
                  dir="ltr"
                  value={restorePassphrase}
                  onChange={(e) => setRestorePassphrase(e.target.value)}
                  placeholder="أدخل كلمة مرور فك التشفير"
                  aria-label="كلمة مرور فك تشفير النسخة"
                  className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isBusy || restorePassphrase.trim().length < 6}
                  onClick={() => void handleConfirmRestore()}
                  data-testid="confirm-restore-backup-btn"
                  className="w-full min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  تأكيد فك التشفير والاستعادة
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Safe One-Time Legacy Migration Panel */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                ترحيل البيانات التاريخية السحابية (مرة واحدة)
              </h3>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                فحص المجموعات القديمة ونقلها لهاتف المدير MT بدون حذف تلقائي
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={legacyBusy}
              onClick={async () => {
                setLegacyBusy(true);
                setFeedback(null);
                try {
                  setLegacyCounts(await onInspectLegacyCounts());
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'تعذر فحص المجموعات القديمة',
                  });
                } finally {
                  setLegacyBusy(false);
                }
              }}
              data-testid="inspect-legacy-counts-btn"
              className="h-8 px-2.5 rounded-xl hud-action-tile text-[10.5px] font-bold text-blue-700 dark:text-[#93C5FD] cursor-pointer"
            >
              فحص المجموعات القديمة
            </button>
            <button
              type="button"
              disabled={legacyBusy}
              onClick={async () => {
                setLegacyBusy(true);
                setFeedback(null);
                try {
                  const res = await onRunLegacyMigration();
                  setMigrationReport(res);
                  setLegacyCounts(res.preCounts);
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'فشل الترحيل المحلي',
                  });
                } finally {
                  setLegacyBusy(false);
                }
              }}
              data-testid="run-legacy-migration-btn"
              className="h-8 px-2.5 rounded-xl hud-cta-primary text-[10.5px] font-black cursor-pointer"
            >
              ترحيل آمن للمركز المحلي
            </button>
          </div>
        </div>

        {legacyCounts && (
          <div className="rounded-xl hud-subpanel p-3 text-[11px] grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">العملاء</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.users}</div>
            </div>
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">أيام الاستهلاك</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.dailyUsage}</div>
            </div>
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">الكروت</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.vouchers}</div>
            </div>
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">الفائزون</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.gameWinners}</div>
            </div>
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">المحادثات</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.chatThreads}</div>
            </div>
            <div>
              <div className="text-slate-600 dark:text-[#9CA8C7]">الرسائل</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{legacyCounts.chatMessages}</div>
            </div>
          </div>
        )}

        {migrationReport && (
          <div className="rounded-xl hud-subpanel border-purple-500/35 dark:border-[#C084FC]/35 p-3 space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-slate-900 dark:text-white">
                تقرير التحقق من الترحيل:
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  migrationReport.matched
                    ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                }`}
              >
                {migrationReport.matched ? 'تطابق كامل ومؤكد' : 'يوجد تباين'}
              </span>
            </div>
            {migrationReport.errors.length > 0 && (
              <p className="text-rose-700 dark:text-rose-300">{migrationReport.errors.join(' · ')}</p>
            )}
            <button
              type="button"
              disabled={!migrationReport.matched || legacyBusy}
              onClick={async () => {
                setLegacyBusy(true);
                try {
                  const res = await onCleanupLegacyFirestore();
                  setMigrationReport((prev) =>
                    prev ? { ...prev, legacyCleanupExecuted: true } : prev
                  );
                  setFeedback({
                    type: 'ok',
                    text: `تم حذف ${res.deletedDocsCount} وثيقة تشغيلية قديمة من السحابة مع الإبقاء التام على ملفات المصادقة.`,
                  });
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'تعذر تنظيف السجلات السحابية',
                  });
                } finally {
                  setLegacyBusy(false);
                }
              }}
              data-testid="cleanup-legacy-firestore-btn"
              className="h-8 px-3 rounded-xl bg-amber-500/15 dark:bg-amber-500/18 border border-amber-500/45 dark:border-amber-400/50 text-amber-800 dark:text-amber-200 text-[10.5px] font-black cursor-pointer disabled:opacity-40"
            >
              تنظيف السجلات التشغيلية القديمة من Firestore (بعد التأكد)
            </button>
          </div>
        )}
      </div>

      {/* 6. Database Operations Log */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-purple-600 dark:text-[#D8B4FE]" />
          <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            سجل عمليات قاعدة البيانات ({dbOpsLogs.length})
          </h3>
        </div>
        {dbOpsLogs.length === 0 ? (
          <div className="rounded-xl hud-subpanel p-3 text-center text-[11px] text-slate-600 dark:text-[#9CA8C7]">
            لا توجد عمليات تنظيف أو نسخ احتياطي مسجلة بعد.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {dbOpsLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl hud-subpanel p-2.5 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-slate-900 dark:text-white">
                    {opTypeLabelAr(log.operationType)}
                  </span>
                  <span className="font-mono text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                    {formatDateTimeAr(log.executedAtMillis)}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-[#9CA8C7]">{log.details || log.reason}</p>
                <div className="flex flex-wrap gap-2 text-[10px] font-mono text-purple-700 dark:text-[#C084FC]">
                  <span>
                    قبل: {formatBytesCompact(log.sizeBeforeBytes)} → بعد:{' '}
                    {formatBytesCompact(log.sizeAfterBytes)}
                  </span>
                  {log.freedBytes > 0 && (
                    <span className="text-emerald-700 dark:text-emerald-300">
                      مُحرّر: {formatBytesCompact(log.freedBytes)}
                    </span>
                  )}
                  {log.deletedRecordsCount > 0 && (
                    <span className="text-amber-700 dark:text-amber-300">
                      السجلات المحذوفة: {log.deletedRecordsCount}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 6B. Advertising Data Consumption & Storage Analytics */}
      <div
        data-testid="ad-analytics-panel"
        className="rounded-[22px] hud-glass-panel p-4 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[#9E7835] dark:text-[#D4B274]" />
                <span>استهلاك بيانات الإعلانات</span>
              </h3>
              <p className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                {adAnalytics?.transferTrackingNoteAr ||
                  'تُحسب مساحة التخزين السحابي من ملفات Storage ويُحتسب النقل من التحميلات غير المخزنة مؤقتاً.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-600 dark:text-[#9CA8C7]">
              آخر تحديث: {formatDateTimeAr(adAnalytics?.lastUpdatedMillis ?? 0)}
            </span>
            {onRefreshAdAnalytics && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onRefreshAdAnalytics()}
                data-testid="refresh-ad-analytics-btn"
                className="h-8 px-2.5 rounded-xl hud-action-tile text-[10.5px] font-extrabold text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                <span>تحديث الإحصائيات</span>
              </button>
            )}
          </div>
        </div>

        {/* 5 Timeframe Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: 'اليوم' },
              { id: '7d', label: 'آخر 7 أيام' },
              { id: '30d', label: 'آخر 30 يوماً' },
              { id: 'month', label: 'هذا الشهر' },
              { id: 'all', label: 'إجمالي الاستخدام' },
            ] as Array<{ id: AdAnalyticsPeriod; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeAdAnalyticsPeriod?.(tab.id)}
              data-testid={`ad-analytics-period-${tab.id}`}
              className={`h-8 px-3 rounded-xl text-[11px] font-bold cursor-pointer transition-all ${
                adAnalyticsPeriod === tab.id
                  ? 'hud-tab-active'
                  : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 7 KPI Cards */}
        <div
          data-testid="ad-analytics-kpis"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"
        >
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">التخزين السحابي المستخدم</div>
            <div dir="ltr" className="font-mono font-black text-purple-700 dark:text-[#C084FC] text-right tabular-nums">
              {formatAdBytes(adAnalytics?.storageUsedBytes ?? 0)}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">إجمالي حجم الصور المرفوعة</div>
            <div dir="ltr" className="font-mono font-black text-emerald-700 dark:text-emerald-300 text-right tabular-nums">
              {formatAdBytes(adAnalytics?.imageStorageBytes ?? 0)}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">إجمالي حجم الفيديوهات المرفوعة</div>
            <div dir="ltr" className="font-mono font-black text-[#9E7835] dark:text-[#E8C98F] text-right tabular-nums">
              {formatAdBytes(adAnalytics?.videoStorageBytes ?? 0)}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">نقل وتحميل العملاء (فترة)</div>
            <div dir="ltr" className="font-mono font-black text-amber-700 dark:text-amber-300 text-right tabular-nums">
              {formatAdBytes(adAnalytics?.downloadedTransferBytes ?? 0)}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">عدد مشاهدات الإعلانات</div>
            <div className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
              {adAnalytics?.totalViews ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">الإعلانات المفعّلة</div>
            <div className="font-mono font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              {adAnalytics?.activeAdsCount ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">الإعلانات المؤرشفة</div>
            <div className="font-mono font-black text-slate-700 dark:text-slate-300 tabular-nums">
              {adAnalytics?.archivedAdsCount ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">مكتملة / متخطاة / نقاط نيترو</div>
            <div className="font-mono font-black tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-300">{adAnalytics?.totalCompletedViews ?? 0}</span>
              <span className="text-slate-400 dark:text-[#64748B]"> / </span>
              <span className="text-rose-700 dark:text-rose-300">{adAnalytics?.totalSkippedViews ?? 0}</span>
              <span className="text-slate-400 dark:text-[#64748B]"> / </span>
              <span className="text-[#9E7835] dark:text-[#E8C98F]">{adAnalytics?.totalAttemptsGranted ?? 0}</span>
            </div>
          </div>
        </div>

        {/* Per-Ad Consumption Breakdown Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-[10.5px] text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]">
                <th className="py-1.5 px-2 font-bold">اسم الإعلان</th>
                <th className="py-1.5 px-2 font-bold">النوع</th>
                <th className="py-1.5 px-2 font-bold">حجم الملف</th>
                <th className="py-1.5 px-2 font-bold">المشاهدات</th>
                <th className="py-1.5 px-2 font-bold">البيانات المحمّلة</th>
                <th className="py-1.5 px-2 font-bold">مكتمل / تخطي</th>
                <th className="py-1.5 px-2 font-bold">نقاط نيترو الممنوحة</th>
              </tr>
            </thead>
            <tbody>
              {!adAnalytics || adAnalytics.perAdRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-3 text-center text-slate-600 dark:text-[#9CA8C7]">
                    لا توجد بيانات استهلاك إعلانات مسجلة في هذه الفترة بعد.
                  </td>
                </tr>
              ) : (
                adAnalytics.perAdRows.map((row) => (
                  <tr
                    key={row.adId}
                    className="border-b border-slate-200/70 dark:border-white/[0.04] hover:bg-slate-100/60 dark:hover:bg-white/[0.02]"
                  >
                    <td className="py-1.5 px-2 font-bold text-slate-900 dark:text-white">
                      {row.adTitle}
                      {row.isArchived && (
                        <span className="mr-1 text-[9px] text-amber-700 dark:text-amber-300">(مؤرشف)</span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-blue-700 dark:text-[#93C5FD]">{row.adType}</td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-slate-700 dark:text-slate-200 text-right tabular-nums">
                      {formatAdBytes(row.fileSizeBytes)}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-slate-900 dark:text-white tabular-nums">
                      {row.viewsCount}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-amber-700 dark:text-amber-300 text-right tabular-nums">
                      {formatAdBytes(row.downloadedBytes)}
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-300">{row.completedViews}</span>
                      <span className="text-slate-400 dark:text-[#64748B]"> / </span>
                      <span className="text-rose-700 dark:text-rose-300">{row.skippedViews}</span>
                    </td>
                    <td className="py-1.5 px-2 font-mono font-bold text-[#9E7835] dark:text-[#E8C98F] tabular-nums">
                      +{row.attemptsGranted}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 7. Danger Zone: Full Database Reset */}
      <div className="rounded-[22px] hud-glass-panel border-rose-500/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-rose-700 dark:text-rose-200">
                منطقة الخطر · تصفير قاعدة البيانات بالكامل
              </h3>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                يتطلب إعادة التحقق من حساب MT + إقرار التحذير + كتابة عبارة التأكيد الدقيقة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setResetPanelOpen((v) => !v)}
            data-testid="toggle-db-reset-wizard-btn"
            className="min-h-[38px] px-3.5 rounded-xl bg-rose-500/15 dark:bg-rose-500/20 border border-rose-500/45 dark:border-rose-500/50 text-xs font-black text-rose-800 dark:text-rose-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {resetPanelOpen ? 'إخفاء المعالج' : 'تصفير قاعدة البيانات'}
          </button>
        </div>

        {resetPanelOpen && (
          <div
            data-testid="db-reset-wizard"
            className="rounded-2xl bg-rose-500/10 dark:bg-rose-950/35 border border-rose-500/40 dark:border-rose-500/45 p-3.5 space-y-3"
          >
            <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>
                تحذير نهائي: سيؤدي هذا الإجراء إلى مسح بيانات العملاء، الجوائز، الفائزين، الرسائل وسجلات الاستهلاك المحلية نهائياً ورفع حقبة المزامنة (resetEpoch) لمنع إعادة حقنها من هواتف العملاء. يُنصح بإنشاء نسخة احتياطية مشفرة قبل المتابعة.
              </span>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={resetWarningAck}
                onChange={(e) => setResetWarningAck(e.target.checked)}
                data-testid="reset-warning-checkbox"
              />
              <span>أقر بفهمي التام لحذف البيانات نهائياً واطلعت على التحذير.</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                dir="ltr"
                value={resetMtPassword}
                onChange={(e) => setResetMtPassword(e.target.value)}
                placeholder="كلمة سر حساب MT لإعادة التحقق"
                aria-label="كلمة سر حساب المدير MT لإعادة التحقق"
                className="flex-1 min-w-[180px] min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleVerifyPasswordForReset()}
                data-testid="verify-mt-password-reset-btn"
                className="min-h-[38px] px-3 rounded-xl hud-action-tile text-xs font-black text-slate-800 dark:text-white cursor-pointer"
              >
                {resetReauthVerified ? 'تم التحقق ✓' : 'تحقق من الهوية'}
              </button>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-rose-800 dark:text-rose-200">
                اكتب العبارة الدقيقة:{' '}
                <code dir="ltr" className="font-mono text-rose-900 dark:text-white bg-rose-100 dark:bg-black/40 px-1.5 py-0.5 rounded">
                  {RESET_CONFIRMATION_PHRASE}
                </code>
              </label>
              <input
                type="text"
                dir="ltr"
                value={resetPhraseInput}
                onChange={(e) => setResetPhraseInput(e.target.value)}
                placeholder={RESET_CONFIRMATION_PHRASE}
                aria-label="عبارة تأكيد تصفير قاعدة البيانات"
                data-testid="reset-phrase-input"
                className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleConfirmReset()}
              data-testid="execute-master-reset-btn"
              className="w-full min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
            >
              تأكيد وتنفيذ تصفير قاعدة البيانات
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-3.5 py-2.5 text-xs font-bold border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/40 dark:border-emerald-400/45 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 dark:border-rose-400/45 text-rose-800 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}
