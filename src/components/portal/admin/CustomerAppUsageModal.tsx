import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  CloudDownload,
  Copy,
  HardDrive,
  Info,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminCustomerRecord,
  AdminLocalCustomerAppUsageRecord,
  CustomerAppUsagePeriodKey,
  CustomerAppUsagePullRequest,
} from '../../../types/nitroFeatures';
import {
  checkCustomerAppUsagePullRequestStatus,
  deleteLocalCustomerAppUsageRecord,
  fetchAndPurgeCustomerAppUsageFromCloud,
  loadLocalCustomerAppUsageRecord,
  requestCustomerAppUsageRefresh,
  retryPendingCloudAppUsageDelete,
  subscribeAdminCustomerAppUsageSnapshot,
} from '../../../services/customerAppUsageService';
import {
  buildCustomerAppUsageSummaryText,
  formatSnapshotTimestampAr,
} from '../../../utils/customerAppUsageLogic';
import { toArabicBytes } from '../../../utils/hotspotLogic';

interface CustomerAppUsageModalProps {
  customer: AdminCustomerRecord | null;
  onClose: () => void;
  onLocalRecordChanged?: (
    uid: string,
    record: AdminLocalCustomerAppUsageRecord | null
  ) => void;
}

type FeedbackNotice = {
  tone: 'ok' | 'info' | 'warn' | 'err';
  text: string;
};

async function copyTextRobust(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for Android WebView or restricted clipboard contexts
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CustomerAppUsageModal({
  customer,
  onClose,
  onLocalRecordChanged,
}: CustomerAppUsageModalProps) {
  const [localRecord, setLocalRecord] =
    useState<AdminLocalCustomerAppUsageRecord | null>(null);
  const [pullRequest, setPullRequest] =
    useState<CustomerAppUsagePullRequest | null>(null);
  const [period, setPeriod] = useState<CustomerAppUsagePeriodKey>('today');
  const [initializing, setInitializing] = useState(false);
  const [fetchingCloud, setFetchingCloud] = useState(false);
  const [requestingRefresh, setRequestingRefresh] = useState(false);
  const [retryingCloudDelete, setRetryingCloudDelete] = useState(false);
  const [confirmDeleteLocal, setConfirmDeleteLocal] = useState(false);
  const [deletingLocal, setDeletingLocal] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackNotice | null>(null);

  const loadInitialState = useCallback(
    async (uid: string) => {
      setInitializing(true);
      setFeedback(null);
      setConfirmDeleteLocal(false);
      setCopiedSummary(false);
      try {
        const [savedLocal, pendingReq] = await Promise.all([
          loadLocalCustomerAppUsageRecord(uid),
          checkCustomerAppUsagePullRequestStatus(uid),
        ]);
        setLocalRecord(savedLocal);
        setPullRequest(pendingReq);

        // If a previous fetch saved locally but cloud deletion failed, silently retry cleanup now
        if (
          savedLocal?.pendingCloudDelete &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          try {
            const cleaned = await retryPendingCloudAppUsageDelete(uid);
            if (cleaned) {
              setLocalRecord(cleaned);
              onLocalRecordChanged?.(uid, cleaned);
            }
          } catch {
            // Keep pendingCloudDelete banner visible so Admin can retry manually
          }
        }
      } catch (err) {
        setFeedback({
          tone: 'err',
          text:
            err instanceof Error
              ? err.message
              : 'تعذر قراءة التقرير المحفوظ محلياً.',
        });
      } finally {
        setInitializing(false);
      }
    },
    [onLocalRecordChanged]
  );

  useEffect(() => {
    if (!customer?.uid) {
      setLocalRecord(null);
      setPullRequest(null);
      setFeedback(null);
      setInitializing(false);
      return;
    }
    setPeriod('today');
    void loadInitialState(customer.uid);
  }, [customer?.uid, loadInitialState]);

  const handleFetchAndPurge = useCallback(async () => {
    if (!customer?.uid || fetchingCloud) return;
    setFetchingCloud(true);
    setFeedback(null);
    setConfirmDeleteLocal(false);
    try {
      const result = await fetchAndPurgeCustomerAppUsageFromCloud({
        uid: customer.uid,
        customerName: customer.fullName || 'مشترك نيترو',
        customerPhone: customer.phone || '',
      });
      if (result.status === 'NO_CLOUD_SNAPSHOT') {
        setFeedback({
          tone: 'info',
          text: 'لا توجد لقطة استهلاك جديدة في السحابة حالياً. اضغط «طلب تحديث فوري» ليقوم هاتف العميل برفع التقرير عند فتح التطبيق.',
        });
        return;
      }
      setLocalRecord(result.record);
      setPullRequest(null);
      onLocalRecordChanged?.(customer.uid, result.record);

      if (result.status === 'FETCHED_AND_PURGED') {
        setFeedback({
          tone: 'ok',
          text: 'تم جلب التقرير وحفظه في ذاكرة هاتفك وحذف النسخة السحابية نهائياً.',
        });
      } else {
        setFeedback({
          tone: 'warn',
          text:
            result.cloudDeleteError ||
            'تم حفظ التقرير محلياً بنجاح، لكن تعذر حذف النسخة السحابية مؤقتاً — يمكنك إعادة المحاولة أدناه.',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر جلب بيانات الاستهلاك من السحابة حالياً.',
      });
    } finally {
      setFetchingCloud(false);
    }
  }, [customer, fetchingCloud, onLocalRecordChanged]);

  const handleFetchAndPurgeRef = useRef(handleFetchAndPurge);
  handleFetchAndPurgeRef.current = handleFetchAndPurge;

  // Automatically fetch, persist locally, and purge cloud snapshot the moment customer uploads it
  useEffect(() => {
    const uid = customer?.uid?.trim();
    if (!uid) return;
    let disposed = false;
    let autoFetching = false;
    const unsub = subscribeAdminCustomerAppUsageSnapshot(uid, () => {
      if (disposed || autoFetching) return;
      autoFetching = true;
      void handleFetchAndPurgeRef.current().finally(() => {
        autoFetching = false;
      });
    });
    return () => {
      disposed = true;
      unsub();
    };
  }, [customer?.uid]);

  const handleRequestRefresh = useCallback(async () => {
    if (!customer?.uid || requestingRefresh) return;
    setRequestingRefresh(true);
    setFeedback(null);
    try {
      const req = await requestCustomerAppUsageRefresh(customer.uid);
      setPullRequest(req);
      setFeedback({
        tone: 'ok',
        text: 'تم إرسال طلب تحديث فوري. سيصل التقرير تلقائياً هنا فور استلام هاتف العميل للطلب ورفعه.',
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر إرسال طلب التحديث الفوري.',
      });
    } finally {
      setRequestingRefresh(false);
    }
  }, [customer?.uid, requestingRefresh]);

  const handleRetryCloudDelete = useCallback(async () => {
    if (!customer?.uid || retryingCloudDelete) return;
    setRetryingCloudDelete(true);
    setFeedback(null);
    try {
      const cleaned = await retryPendingCloudAppUsageDelete(customer.uid);
      if (cleaned) {
        setLocalRecord(cleaned);
        onLocalRecordChanged?.(customer.uid, cleaned);
        setFeedback({
          tone: 'ok',
          text: 'تم حذف النسخة السحابية بنجاح وبقيت النسخة المحلية في ذاكرة هاتفك فقط.',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر حذف النسخة السحابية حالياً.',
      });
    } finally {
      setRetryingCloudDelete(false);
    }
  }, [customer?.uid, retryingCloudDelete, onLocalRecordChanged]);

  const handleCopySummary = useCallback(async () => {
    if (!customer || !localRecord) return;
    const summaryText = buildCustomerAppUsageSummaryText({
      customerName: customer.fullName || localRecord.customerName,
      period,
      record: localRecord,
    });
    const ok = await copyTextRobust(summaryText);
    if (ok) {
      setCopiedSummary(true);
      setFeedback({
        tone: 'ok',
        text: 'تم نسخ ملخص التقرير الجاهز — يمكنك لصقه وإرساله للعميل عبر واتساب أو الرسائل.',
      });
      window.setTimeout(() => setCopiedSummary(false), 2600);
    } else {
      setFeedback({
        tone: 'err',
        text: 'تعذر النسخ التلقائي إلى الحافظة في هذا المتصفح.',
      });
    }
  }, [customer, localRecord, period]);

  const handleDeleteLocal = useCallback(async () => {
    if (!customer?.uid || deletingLocal) return;
    setDeletingLocal(true);
    setFeedback(null);
    try {
      await deleteLocalCustomerAppUsageRecord(customer.uid);
      setLocalRecord(null);
      setConfirmDeleteLocal(false);
      onLocalRecordChanged?.(customer.uid, null);
      setFeedback({
        tone: 'info',
        text: 'تم مسح التقرير المحفوظ من ذاكرة هاتفك.',
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error ? err.message : 'تعذر حذف النسخة المحلية.',
      });
    } finally {
      setDeletingLocal(false);
    }
  }, [customer?.uid, deletingLocal, onLocalRecordChanged]);

  const activeSummary = useMemo(() => {
    if (!localRecord) return null;
    return period === 'today' ? localRecord.today : localRecord.last7Days;
  }, [localRecord, period]);

  if (!customer || typeof document === 'undefined') return null;

  const storageStatusText = !localRecord
    ? 'غير محفوظ محلياً بعد'
    : localRecord.pendingCloudDelete
      ? 'محفوظ بذاكرة هاتفك · حذف السحابة قيد الإكمال'
      : 'محفوظ بذاكرة هاتفك · محذوف من السحابة';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-app-usage-modal-title"
      data-testid="customer-app-usage-modal"
      dir="rtl"
      className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 nitro-safe-modal"
    >
      <div className="w-full max-w-xl rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-3.5 max-h-[90dvh] overflow-hidden flex flex-col shadow-[0_24px_64px_-12px_rgba(2,6,23,0.72)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-purple-500/14 dark:bg-[#C084FC]/16 border border-purple-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0 mt-0.5">
              <BarChart3 className="w-5 h-5" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-bold text-purple-700 dark:text-[#C084FC]">
                استهلاك التطبيقات عبر Wi-Fi
              </div>
              <h4
                id="customer-app-usage-modal-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug truncate"
              >
                {customer.fullName || 'مشترك نيترو'}
              </h4>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                <span dir="ltr" className="font-mono tabular-nums">
                  {customer.phone || '—'}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  data-testid="customer-app-usage-storage-status"
                  className={
                    localRecord && !localRecord.pendingCloudDelete
                      ? 'font-bold text-emerald-700 dark:text-emerald-300'
                      : localRecord?.pendingCloudDelete
                        ? 'font-bold text-amber-700 dark:text-amber-300'
                        : 'text-slate-600 dark:text-[#9CA8C7]'
                  }
                >
                  {storageStatusText}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة استهلاك التطبيقات"
            data-testid="close-customer-app-usage-modal-btn"
            className="min-w-[40px] min-h-[40px] rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={fetchingCloud || initializing}
            onClick={() => void handleFetchAndPurge()}
            data-testid="fetch-purge-customer-usage-btn"
            className="min-h-[44px] px-3.5 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {fetchingCloud ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <CloudDownload className="w-4 h-4 shrink-0" />
            )}
            <span>
              {fetchingCloud
                ? 'جاري الجلب والحذف السحابي...'
                : 'جلب أحدث بيانات وحذف السحابية'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={requestingRefresh || initializing}
              onClick={() => void handleRequestRefresh()}
              data-testid="request-refresh-customer-usage-btn"
              className="min-h-[44px] px-2.5 rounded-xl hud-action-tile text-amber-700 dark:text-amber-300 text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {requestingRefresh ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <BellRing className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">طلب تحديث فوري</span>
            </button>

            <button
              type="button"
              disabled={!localRecord}
              onClick={() => void handleCopySummary()}
              data-testid="copy-customer-usage-summary-btn"
              className={`min-h-[44px] px-2.5 rounded-xl text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
                copiedSummary
                  ? 'bg-emerald-500/18 border border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                  : 'hud-action-tile text-purple-700 dark:text-[#C084FC]'
              }`}
            >
              {copiedSummary ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {copiedSummary ? 'تم النسخ' : 'نسخ الملخص'}
              </span>
            </button>
          </div>
        </div>

        {/* Pending Pull Request Info Line */}
        {pullRequest && (
          <div
            data-testid="customer-app-usage-pull-request-banner"
            className="rounded-xl border border-purple-500/35 dark:border-[#C084FC]/35 bg-purple-500/10 dark:bg-[#C084FC]/10 px-3 py-2 flex items-center gap-2 text-[11px] text-purple-800 dark:text-[#D8B4FE]"
          >
            <Info className="w-4 h-4 shrink-0 text-purple-600 dark:text-[#C084FC]" />
            <span className="leading-relaxed">
              يوجد طلب تحديث فوري بانتظار استجابة هاتف العميل (أُرسل:{' '}
              <span className="font-mono tabular-nums font-bold">
                {formatSnapshotTimestampAr(pullRequest.requestedAtMillis)}
              </span>
              ).
            </span>
          </div>
        )}

        {/* Pending Cloud Delete Retry Banner */}
        {localRecord?.pendingCloudDelete && (
          <div
            data-testid="customer-app-usage-pending-delete-banner"
            className="rounded-xl border border-amber-500/45 bg-amber-500/12 dark:bg-amber-500/15 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="font-bold">
                التقرير محفوظ محلياً لكن بقي حذف النسخة السحابية.
              </span>
            </div>
            <button
              type="button"
              disabled={retryingCloudDelete}
              onClick={() => void handleRetryCloudDelete()}
              data-testid="retry-cloud-delete-usage-btn"
              className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-60"
            >
              {retryingCloudDelete ? 'جاري الحذف...' : 'إكمال حذف السحابة'}
            </button>
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            data-testid="customer-app-usage-feedback"
            className={`rounded-xl px-3 py-2 text-[11.5px] font-bold border flex items-start gap-2 ${
              feedback.tone === 'ok'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                : feedback.tone === 'warn'
                  ? 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                  : feedback.tone === 'info'
                    ? 'bg-purple-500/12 dark:bg-purple-500/15 border-purple-500/40 text-purple-800 dark:text-[#D8B4FE]'
                    : 'bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            {feedback.tone === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : feedback.tone === 'info' ? (
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
        )}

        {/* Main Scrollable Content */}
        <div className="overflow-y-auto space-y-3 pe-1 flex-1 min-h-0">
          {initializing ? (
            <div
              data-testid="customer-app-usage-loading"
              className="rounded-2xl hud-subpanel p-8 flex flex-col items-center justify-center gap-2.5 text-center"
            >
              <Loader2 className="w-6 h-6 animate-spin text-purple-600 dark:text-[#C084FC]" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                جاري فحص التقرير المحفوظ بذاكرة الهاتف...
              </p>
            </div>
          ) : !localRecord || !activeSummary ? (
            <div
              data-testid="customer-app-usage-empty"
              className="rounded-2xl hud-subpanel p-6 flex flex-col items-center justify-center gap-2.5 text-center"
            >
              <span className="w-12 h-12 rounded-2xl bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/70 dark:border-white/[0.1] flex items-center justify-center text-slate-500 dark:text-[#9CA8C7]">
                <HardDrive className="w-6 h-6" />
              </span>
              <div className="space-y-1 max-w-sm">
                <p className="text-xs font-black text-slate-900 dark:text-white">
                  لا يوجد تقرير استهلاك محفوظ في ذاكرة هاتفك لهذا العميل
                </p>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                  اضغط «جلب أحدث بيانات وحذف السحابية» لسحب آخر لقطة مرفوعة من تطبيق العميل وحفظها في هاتفك فقط، أو أرسل «طلب تحديث فوري» لتحديثها عند فتح العميل للتطبيق.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Period Segmented Control + Snapshot Timestamps */}
              <div className="space-y-2">
                <div
                  role="tablist"
                  aria-label="فترة استهلاك التطبيقات"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100/90 dark:bg-black/30 border border-slate-200/80 dark:border-white/[0.08]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={period === 'today'}
                    data-testid="usage-period-today"
                    onClick={() => setPeriod('today')}
                    className={`min-h-[40px] rounded-lg text-xs font-black cursor-pointer transition-all ${
                      period === 'today'
                        ? 'hud-tab-active border border-purple-500/45 dark:border-[#C084FC]/45'
                        : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    اليوم ({localRecord.today.apps.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={period === 'last7Days'}
                    data-testid="usage-period-last7Days"
                    onClick={() => setPeriod('last7Days')}
                    className={`min-h-[40px] rounded-lg text-xs font-black cursor-pointer transition-all ${
                      period === 'last7Days'
                        ? 'hud-tab-active border border-purple-500/45 dark:border-[#C084FC]/45'
                        : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    آخر 7 أيام ({localRecord.last7Days.apps.length})
                  </button>
                </div>

                {/* Timestamps Metadata Strip */}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-slate-600 dark:text-[#9CA8C7] px-1">
                  <span>
                    التقاط العميل:{' '}
                    <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatSnapshotTimestampAr(localRecord.capturedAtMillis)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    حُفظ بهاتفك:{' '}
                    <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatSnapshotTimestampAr(localRecord.fetchedAtMillis)}
                    </strong>
                  </span>
                  {localRecord.cloudDeletedAtMillis && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                        حُذف سحابياً
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* KPI Totals Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl hud-subpanel p-2.5 space-y-0.5">
                  <div className="text-[10px] font-bold text-slate-500 dark:text-[#7E8BB0]">
                    الإجمالي (Wi-Fi)
                  </div>
                  <div
                    data-testid="customer-usage-total-bytes"
                    className="text-sm font-mono font-black text-purple-700 dark:text-[#C084FC] tabular-nums"
                  >
                    {toArabicBytes(activeSummary.totalBytes)}
                  </div>
                </div>
                <div className="rounded-xl hud-subpanel p-2.5 space-y-0.5">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-[#7E8BB0]">
                    <ArrowDownToLine className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    <span>التحميل</span>
                  </div>
                  <div className="text-sm font-mono font-black text-slate-900 dark:text-white tabular-nums">
                    {toArabicBytes(activeSummary.totalRxBytes)}
                  </div>
                </div>
                <div className="rounded-xl hud-subpanel p-2.5 space-y-0.5">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-[#7E8BB0]">
                    <ArrowUpFromLine className="w-3 h-3 text-[#9E7835] dark:text-[#D4B274]" />
                    <span>الرفع</span>
                  </div>
                  <div className="text-sm font-mono font-black text-slate-900 dark:text-white tabular-nums">
                    {toArabicBytes(activeSummary.totalTxBytes)}
                  </div>
                </div>
              </div>

              {/* Top 15 Apps List */}
              {activeSummary.apps.length === 0 ? (
                <div
                  data-testid="customer-app-usage-period-empty"
                  className="rounded-2xl hud-subpanel p-5 text-center text-xs text-slate-600 dark:text-[#9CA8C7]"
                >
                  لم يُسجَّل استهلاك بارز للتطبيقات خلال هذه الفترة.
                </div>
              ) : (
                <div
                  data-testid="customer-app-usage-list"
                  className="rounded-2xl hud-subpanel divide-y divide-slate-200/75 dark:divide-white/[0.06] overflow-hidden"
                >
                  {activeSummary.apps.map((app, index) => {
                    const barWidth = Math.min(
                      100,
                      Math.max(2, Number(app.sharePercent) || 0)
                    );
                    const isHeavy = index === 0 && app.sharePercent >= 30;
                    return (
                      <div
                        key={`${app.packageName}-${index}`}
                        data-testid={`customer-usage-app-row-${index}`}
                        className="p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-lg text-[11px] font-mono font-black tabular-nums flex items-center justify-center shrink-0 mt-0.5 ${
                                isHeavy
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35'
                                  : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-700 dark:text-[#CBD5E1]'
                              }`}
                            >
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                {app.appName}
                              </div>
                              <div
                                dir="ltr"
                                className="text-[10px] font-mono text-slate-500 dark:text-[#7E8BB0] truncate text-right"
                              >
                                {app.packageName}
                              </div>
                            </div>
                          </div>

                          <div className="text-left shrink-0">
                            <div className="text-xs font-mono font-black text-slate-900 dark:text-white tabular-nums">
                              {toArabicBytes(app.totalBytes)}
                            </div>
                            <div className="text-[10.5px] font-mono font-bold text-purple-700 dark:text-[#C084FC] tabular-nums">
                              {app.sharePercent}%
                            </div>
                          </div>
                        </div>

                        <div className="h-1.5 rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isHeavy
                                ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                                : 'bg-gradient-to-r from-purple-500 to-purple-400 dark:from-[#C084FC] dark:to-[#C084FC]'
                            }`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>

                        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 dark:text-[#7E8BB0] tabular-nums">
                          <span>تحميل: {toArabicBytes(app.rxBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>رفع: {toArabicBytes(app.txBytes)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08]">
          {localRecord ? (
            confirmDeleteLocal ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deletingLocal}
                  onClick={() => void handleDeleteLocal()}
                  data-testid="confirm-delete-local-usage-btn"
                  className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-60"
                >
                  {deletingLocal ? 'جاري المسح...' : 'تأكيد المسح المحلي'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteLocal(false)}
                  className="min-h-[38px] px-2.5 rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] text-[11px] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteLocal(true)}
                data-testid="delete-local-usage-btn"
                className="min-h-[38px] px-3 rounded-xl hud-action-tile hud-action-tile-danger text-rose-600 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح النسخة المحلية</span>
              </button>
            )
          ) : (
            <span className="text-[10.5px] text-slate-500 dark:text-[#7E8BB0]">
              تُحذف البيانات سحابياً فور حفظها في هاتفك
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
