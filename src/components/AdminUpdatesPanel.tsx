import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Edit3,
  FlaskConical,
  GitBranch,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { ActiveOtaUpdateConfig, OtaUpdateRecord } from '../types/ota';
import {
  approveAndPublishUpdate,
  clearActiveUpdate,
  createPendingUpdate,
  deleteInactiveUpdate,
  isOtaLocalDemoModeActive,
  rejectPendingUpdate,
  rollbackToUpdate,
  setOtaLocalDemoModeEnabled,
  subscribeActiveUpdate,
  subscribeAppUpdates,
  updateActiveUpdateApkUrl,
  updateActiveUpdateComment,
  updateActiveUpdateMandatory,
} from '../services/updatesRepository';
import {
  canDeleteOtaUpdate,
  canRollbackToOtaUpdate,
  computeNextDeploymentVersion,
} from '../utils/otaLogic';
import {
  fetchLatestGithubOtaRelease,
  getSavedGithubOtaRepo,
  saveGithubOtaRepo,
} from '../services/githubOtaSync';
import { findMatchingExistingOtaUpdate } from '../utils/githubOtaParser';
import { AndroidBridge } from '../utils/androidBridge';

function isProductionBuild(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: { PROD?: boolean } })?.env;
    return Boolean(metaEnv?.PROD);
  } catch {
    return false;
  }
}

function formatArabicDateTime(millis: number): string {
  if (!millis || !Number.isFinite(millis)) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(millis));
  } catch {
    return new Date(millis).toLocaleString();
  }
}

function formatStatusLabel(
  status: OtaUpdateRecord['status'],
  isActive: boolean
): { label: string; colorClass: string } {
  if (isActive) {
    return {
      label: 'نشط حالياً',
      colorClass: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (status === 'pending') {
    return {
      label: 'بانتظار الموافقة',
      colorClass: 'text-amber-700 dark:text-amber-300',
    };
  }
  if (status === 'published') {
    return {
      label: 'منشور سابقاً',
      colorClass: 'text-sky-700 dark:text-[#00E5FF]',
    };
  }
  return {
    label: 'مرفوض',
    colorClass: 'text-rose-700 dark:text-rose-300',
  };
}

function generateDeterministicHex64(seed: number): string {
  const base = Math.abs(seed).toString(16);
  return base.repeat(Math.ceil(64 / base.length)).slice(0, 64);
}

function formatAdminUpdateError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw.trim()) return fallback;

  let extracted = raw.trim();
  if (extracted.startsWith('{')) {
    try {
      const parsed = JSON.parse(extracted) as { error?: unknown };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        extracted = parsed.error.trim();
      }
    } catch {
      // Keep original text if not JSON
    }
  }

  const lower = extracted.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return 'صلاحيات حساب الإدارة غير مكتملة لتنفيذ هذه العملية. تأكد من تسجيل الدخول بحساب المدير.';
  }
  if (lower.includes('unauthenticated')) {
    return 'انتهت جلسة تسجيل الدخول. يرجى إعادة تسجيل الدخول بحساب المدير.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch')
  ) {
    return 'تعذر الاتصال بالخادم حالياً. تحقق من الاتصال بالإنترنت وحاول مجدداً.';
  }
  if (extracted.startsWith('{')) {
    return fallback;
  }
  return extracted;
}

export function AdminUpdatesPanel() {
  const isProd = isProductionBuild();
  const [demoMode, setDemoMode] = useState<boolean>(() =>
    isProd ? false : isOtaLocalDemoModeActive()
  );
  const [updates, setUpdates] = useState<OtaUpdateRecord[]>([]);
  const [activeUpdate, setActiveUpdate] = useState<ActiveOtaUpdateConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Per-pending-update draft comments and mandatory toggles keyed by update ID
  const [pendingCommentDrafts, setPendingCommentDrafts] = useState<
    Record<string, string>
  >({});
  const [pendingMandatoryDrafts, setPendingMandatoryDrafts] = useState<
    Record<string, boolean>
  >({});
  const [pendingApkUrlDrafts, setPendingApkUrlDrafts] = useState<
    Record<string, string>
  >({});

  // Inline editing of the active update comment & APK link
  const [isEditingActiveComment, setIsEditingActiveComment] = useState(false);
  const [activeCommentDraft, setActiveCommentDraft] = useState('');
  const [isEditingActiveApk, setIsEditingActiveApk] = useState(false);
  const [activeApkDraft, setActiveApkDraft] = useState('');
  const [confirmClearActive, setConfirmClearActive] = useState(false);

  // Inline confirmation state for rollback & delete (avoids window.confirm)
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [rollbackCommentDraft, setRollbackCommentDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Free Starter-Tier GitHub Releases sync input
  const [githubRepoInput, setGithubRepoInput] = useState<string>(() =>
    getSavedGithubOtaRepo()
  );

  useEffect(() => {
    setIsLoading(true);
    setErrorMsg(null);
    let updatesLoaded = false;
    let activeLoaded = false;

    const finishIfReady = () => {
      if (updatesLoaded && activeLoaded) {
        setIsLoading(false);
      }
    };

    const unsubUpdates = subscribeAppUpdates(
      (list) => {
        setUpdates(list);
        updatesLoaded = true;
        finishIfReady();
      },
      (err) => {
        setErrorMsg(
          formatAdminUpdateError(err, 'تعذر مزامنة سجل التحديثات من الخادم.')
        );
        updatesLoaded = true;
        finishIfReady();
      }
    );

    const unsubActive = subscribeActiveUpdate(
      (active) => {
        setActiveUpdate(active);
        activeLoaded = true;
        finishIfReady();
      },
      (err) => {
        setErrorMsg(
          formatAdminUpdateError(err, 'تعذر قراءة التحديث النشط حالياً.')
        );
        activeLoaded = true;
        finishIfReady();
      }
    );

    return () => {
      unsubUpdates();
      unsubActive();
    };
  }, [demoMode]);

  const pendingUpdates = useMemo(
    () => updates.filter((u) => u.status === 'pending'),
    [updates]
  );

  const historyUpdates = useMemo(
    () => updates.filter((u) => u.status !== 'pending'),
    [updates]
  );

  function notifySuccess(message: string) {
    setErrorMsg(null);
    setFeedbackMsg(message);
    AndroidBridge.haptic('success');
  }

  function notifyError(err: unknown, fallback: string) {
    const msg = formatAdminUpdateError(err, fallback);
    setFeedbackMsg(null);
    setErrorMsg(msg);
    AndroidBridge.haptic('error');
  }

  function handleToggleDemoMode(nextEnabled: boolean) {
    if (isProd) return;
    try {
      setOtaLocalDemoModeEnabled(nextEnabled);
      setDemoMode(isOtaLocalDemoModeActive());
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        nextEnabled
          ? 'تم تفعيل وضع المعاينة المحلي (التطوير فقط) لتجربة دورة التحديثات.'
          : 'تم العودة للاتصال المباشر بقاعدة بيانات Firestore.'
      );
    } catch (err) {
      notifyError(err, 'تعذر تبديل وضع المعاينة المحلي.');
    }
  }

  async function handleSimulateGithubUpdate() {
    if (isProd) return;
    setBusyId('simulate-github');
    try {
      if (!isOtaLocalDemoModeActive()) {
        setOtaLocalDemoModeEnabled(true);
        setDemoMode(true);
      }
      const nextVer = computeNextDeploymentVersion(updates, activeUpdate);
      const patch = nextVer;
      const simulated = await createPendingUpdate({
        versionName: `1.${Math.floor(patch / 10)}.${patch % 10}`,
        zipUrl: `https://releases.nitro5gnet.example/ota/nitro-bundle-v${nextVer}.zip`,
        sha256: generateDeterministicHex64(10000 + nextVer * 7919),
        minNativeVersionCode: 1,
        apkUrl: `https://releases.nitro5gnet.example/apk/nitro-5g-net-v1.apk`,
        comment: `تحسينات أداء وإصلاحات أمنية جديدة من GitHub (النشر #${nextVer})`,
        mandatory: true,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        `تمت محاكاة وصول التحديث الجديد v${simulated.versionName} (النشر #${simulated.deploymentVersion}) من GitHub.`
      );
    } catch (err) {
      notifyError(err, 'تعذر محاكاة وصول تحديث جديد.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleFetchGithubRelease() {
    setBusyId('fetch-github');
    try {
      const fetched = await fetchLatestGithubOtaRelease(githubRepoInput);
      const savedSlug = saveGithubOtaRepo(fetched.repoSlug);
      setGithubRepoInput(savedSlug);

      const existing = findMatchingExistingOtaUpdate(updates, fetched.input);
      if (existing) {
        if (existing.status === 'pending') {
          notifySuccess(
            `التحديث v${existing.versionName} (النشر #${existing.deploymentVersion}) موجود بالفعل بانتظار موافقتك أدناه.`
          );
          return;
        }
        if (existing.status === 'published') {
          notifySuccess(
            `آخر إصدار على GitHub (v${fetched.input.versionName}) مسجّل ومنشور مسبقاً برقم نشر #${existing.deploymentVersion}.`
          );
          return;
        }
        throw new Error(
          `آخر إصدار على GitHub (v${fetched.input.versionName}) تم رفضه مسبقاً (النشر #${existing.deploymentVersion}). ادفع تحديثاً جديداً على GitHub لإصدار حزمة جديدة.`
        );
      }

      const created = await createPendingUpdate(fetched.input);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        `تم جلب التحديث v${created.versionName} (النشر #${created.deploymentVersion}) من GitHub وإضافته لقائمة الانتظار.`
      );
    } catch (err) {
      notifyError(err, 'تعذر جلب التحديث الأخير من GitHub Releases.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveAndPublish(item: OtaUpdateRecord) {
    setBusyId(item.id);
    try {
      const draftComment =
        pendingCommentDrafts[item.id] !== undefined
          ? pendingCommentDrafts[item.id].trim()
          : item.comment.trim();
      const draftMandatory =
        pendingMandatoryDrafts[item.id] !== undefined
          ? pendingMandatoryDrafts[item.id]
          : item.mandatory;
      const draftApkUrl =
        pendingApkUrlDrafts[item.id] !== undefined
          ? pendingApkUrlDrafts[item.id].trim()
          : item.apkUrl;

      const res = await approveAndPublishUpdate(item.id, {
        comment: draftComment || item.comment,
        mandatory: draftMandatory,
        ...(pendingApkUrlDrafts[item.id] !== undefined ? { apkUrl: draftApkUrl } : {}),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        draftMandatory
          ? `تمت الموافقة ونشر الإصدار ${res.record.versionName} (النشر #${res.record.deploymentVersion}) كتحديث إجباري نشط.`
          : `تمت الموافقة ونشر الإصدار ${res.record.versionName} (النشر #${res.record.deploymentVersion}) كتحديث اختياري نشط.`
      );
    } catch (err) {
      notifyError(err, 'فشل نشر التحديث. يرجى المحاولة مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectPending(item: OtaUpdateRecord) {
    setBusyId(item.id);
    try {
      const reason = pendingCommentDrafts[item.id]?.trim();
      await rejectPendingUpdate(item.id, reason || undefined);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        `تم رفض التحديث ${item.versionName} (النشر #${item.deploymentVersion}) بنجاح.`
      );
    } catch (err) {
      notifyError(err, 'تعذر رفض التحديث المحدد.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveActiveComment() {
    setBusyId('active-comment');
    try {
      await updateActiveUpdateComment(activeCommentDraft);
      setIsEditingActiveComment(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess('تم تحديث تعليق الإصدار النشط ومزامنته مع العملاء.');
    } catch (err) {
      notifyError(err, 'تعذر حفظ تعليق التحديث النشط.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActiveMandatory() {
    if (!activeUpdate) return;
    const nextMandatory = !activeUpdate.mandatory;
    setBusyId('active-mandatory');
    try {
      await updateActiveUpdateMandatory(nextMandatory);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        nextMandatory
          ? 'تم تفعيل إلزامية التحديث النشط لدى جميع العملاء.'
          : 'تم إيقاف التحديث الإجباري وتحويل الإصدار النشط إلى اختياري.'
      );
    } catch (err) {
      notifyError(
        err,
        nextMandatory
          ? 'تعذر تفعيل التحديث الإجباري.'
          : 'تعذر إيقاف التحديث الإجباري.'
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveActiveApkUrl(nextUrl: string) {
    setBusyId('active-apk');
    try {
      await updateActiveUpdateApkUrl(nextUrl);
      setIsEditingActiveApk(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        nextUrl.trim()
          ? 'تم حفظ رابط حزمة APK للتحديث النشط ومزامنته مع أجهزة أندرويد.'
          : 'تمت إزالة حزمة APK وإيقاف التثبيت الإجباري تلقائياً.'
      );
    } catch (err) {
      notifyError(err, 'تعذر تحديث رابط حزمة APK.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearActiveUpdate() {
    setBusyId('clear-active');
    try {
      await clearActiveUpdate();
      setConfirmClearActive(false);
      setIsEditingActiveComment(false);
      setIsEditingActiveApk(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess('تم إلغاء وإزالة التحديث النشط والتثبيت الإجباري بنجاح.');
    } catch (err) {
      notifyError(err, 'تعذر إلغاء التحديث النشط.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmRollback(item: OtaUpdateRecord) {
    setBusyId(item.id);
    try {
      const res = await rollbackToUpdate(item.id, {
        comment: rollbackCommentDraft.trim() || undefined,
      });
      setConfirmRollbackId(null);
      setRollbackCommentDraft('');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        `تم التراجع الآمن إلى ${item.versionName} عبر إنشاء النشر الجديد #${res.record.deploymentVersion} بنجاح.`
      );
    } catch (err) {
      notifyError(err, 'تعذر تنفيذ التراجع الآمن.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete(item: OtaUpdateRecord) {
    setBusyId(item.id);
    try {
      await deleteInactiveUpdate(item.id);
      setConfirmDeleteId(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nitro-ota-demo-changed'));
      }
      notifySuccess(
        `تم حذف سجل التحديث غير النشط ${item.versionName} (النشر #${item.deploymentVersion}).`
      );
    } catch (err) {
      notifyError(err, 'تعذر حذف سجل التحديث.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      data-testid="admin-updates-panel"
      aria-label="إدارة التحديثات الهوائية الإجبارية"
      className="space-y-4"
    >
      {/* Header & Dev-only Local Demo Mode Controls */}
      <div className="rounded-[20px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/14 dark:bg-emerald-500/18 border border-emerald-500/35 dark:border-emerald-400/40 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
              <CloudDownload className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                نظام التحديثات الهوائية الإجبارية (OTA)
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                مراجعة تحديثات GitHub، النشر الذري، تعديل التعليقات، والتراجع الآمن
              </p>
            </div>
          </div>

          {!isProd && (
            <div
              data-testid="ota-dev-demo-controls"
              className="flex flex-wrap items-center gap-2 shrink-0"
            >
              <button
                type="button"
                data-testid="ota-toggle-demo-mode-btn"
                onClick={() => handleToggleDemoMode(!demoMode)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  demoMode
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100/80 dark:bg-white/[0.06] border-slate-300/70 dark:border-white/[0.1] text-slate-700 dark:text-slate-300'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                <span>{demoMode ? 'وضع المعاينة المحلي: مفعل' : 'وضع المعاينة المحلي'}</span>
              </button>

              <button
                type="button"
                data-testid="ota-simulate-github-btn"
                disabled={busyId === 'simulate-github'}
                onClick={() => void handleSimulateGithubUpdate()}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-[#00E5FF]/20 dark:hover:bg-[#00E5FF]/30 border border-sky-500/50 dark:border-[#00E5FF]/45 text-white dark:text-[#00E5FF] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {busyId === 'simulate-github' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <GitBranch className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>محاكاة وصول تحديث من GitHub</span>
              </button>
            </div>
          )}
        </div>

        {/* Summary KPI line (clean unboxed metrics) */}
        <div className="pt-2.5 border-t border-slate-200/70 dark:border-white/[0.07] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-[#9CA8C7] tabular-nums">
          <span>
            الإصدار النشط:{' '}
            <strong
              className={`text-slate-900 dark:text-white ${
                activeUpdate ? 'font-mono' : ''
              }`}
            >
              {activeUpdate
                ? `v${activeUpdate.versionName} (#${activeUpdate.deploymentVersion})`
                : 'لا يوجد'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            بانتظار الموافقة:{' '}
            <strong className="text-amber-700 dark:text-amber-300 font-mono">
              {pendingUpdates.length}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            إجمالي السجل:{' '}
            <strong className="text-slate-900 dark:text-white font-mono">
              {updates.length}
            </strong>
          </span>
        </div>

        {/* Free Starter-Tier GitHub Releases Client Sync */}
        <div
          data-testid="ota-github-sync-section"
          className="pt-3 border-t border-slate-200/70 dark:border-white/[0.07] space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="ota-github-repo-input"
              className="text-xs font-extrabold text-slate-800 dark:text-slate-200"
            >
              جلب التحديثات مباشرة من GitHub Releases (الخطة المجانية)
            </label>
            <span className="text-[11px] text-slate-500 dark:text-[#9CA8C7]">
              يسجّل الإصدار بحساب المدير دون الحاجة لترقية Firebase
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              id="ota-github-repo-input"
              data-testid="ota-github-repo-input"
              type="text"
              dir="ltr"
              value={githubRepoInput}
              onChange={(e) => setGithubRepoInput(e.target.value)}
              placeholder="owner/repo (مثال: tronlo/nitro-hotspot)"
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/95 dark:bg-[#0B1222]/90 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
            <button
              type="button"
              data-testid="ota-fetch-github-btn"
              disabled={busyId === 'fetch-github'}
              onClick={() => void handleFetchGithubRelease()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {busyId === 'fetch-github' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 shrink-0" />
              )}
              <span>فحص وجلب آخر تحديث</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback / Error banners */}
      {feedbackMsg && (
        <div
          role="status"
          data-testid="ota-admin-feedback"
          className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 dark:bg-emerald-500/14 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          data-testid="ota-admin-error"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 dark:bg-rose-500/14 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-300" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Pending GitHub Updates Approval Banner */}
      {pendingUpdates.length > 0 && (
        <div className="space-y-3" data-testid="ota-pending-updates-section">
          {pendingUpdates.map((item) => {
            const commentValue =
              pendingCommentDrafts[item.id] !== undefined
                ? pendingCommentDrafts[item.id]
                : item.comment;
            const isItemBusy = busyId === item.id;

            return (
              <div
                key={item.id}
                data-testid={`ota-pending-card-${item.id}`}
                className="rounded-[20px] border border-amber-500/45 dark:border-amber-400/45 bg-amber-50/85 dark:bg-amber-500/[0.08] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        وصل تحديث جديد من GitHub وبانتظار موافقتك
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-700 dark:text-amber-100/80 tabular-nums">
                        <span>
                          الإصدار <span className="font-mono">v{item.versionName}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          النشر <span className="font-mono">#{item.deploymentVersion}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          أدنى <span className="font-mono">APK: {item.minNativeVersionCode}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">SHA-256: {item.sha256.slice(0, 12)}…</span>
                      </div>
                    </div>
                  </div>

                  <span className="text-[11px] text-slate-600 dark:text-amber-200/80 tabular-nums whitespace-nowrap">
                    {formatArabicDateTime(item.createdAt)}
                  </span>
                </div>

                {/* Admin comment input */}
                <div className="space-y-1.5">
                  <label
                    htmlFor={`ota-comment-${item.id}`}
                    className="block text-xs font-bold text-slate-800 dark:text-slate-200"
                  >
                    تعليق المدير (يظهر للعملاء في نافذة التحديث الإجباري):
                  </label>
                  <textarea
                    id={`ota-comment-${item.id}`}
                    data-testid={`ota-pending-comment-input-${item.id}`}
                    rows={2}
                    maxLength={500}
                    value={commentValue}
                    onChange={(e) =>
                      setPendingCommentDrafts((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="اكتب ملاحظات الإصدار أو أسباب التحديث الإجباري..."
                    className="w-full rounded-xl border border-amber-500/35 dark:border-white/[0.14] bg-white/95 dark:bg-[#0B1222]/90 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  />
                </div>

                {/* Optional direct HTTPS APK URL input */}
                <div className="space-y-1.5">
                  <label
                    htmlFor={`ota-apk-${item.id}`}
                    className="block text-xs font-bold text-slate-800 dark:text-slate-200"
                  >
                    رابط حزمة أندرويد المباشر (APK — مطلوب للتثبيت الإجباري على أندرويد):
                  </label>
                  <input
                    id={`ota-apk-${item.id}`}
                    type="url"
                    dir="ltr"
                    value={
                      pendingApkUrlDrafts[item.id] !== undefined
                        ? pendingApkUrlDrafts[item.id]
                        : item.apkUrl || ''
                    }
                    onChange={(e) =>
                      setPendingApkUrlDrafts((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="https://github.com/.../releases/download/.../NITRO-net.apk"
                    className="w-full min-h-[40px] rounded-xl border border-amber-500/35 dark:border-white/[0.14] bg-white/95 dark:bg-[#0B1222]/90 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  />
                </div>

                {/* Mandatory vs optional toggle before publishing */}
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid={`ota-pending-mandatory-toggle-${item.id}`}
                    checked={pendingMandatoryDrafts[item.id] ?? item.mandatory}
                    onChange={(e) =>
                      setPendingMandatoryDrafts((prev) => ({
                        ...prev,
                        [item.id]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                  />
                  <span>
                    نشر كتحديث إجباري (إيقاف الخيار يجعله اختيارياً دون حجب التطبيق)
                  </span>
                </label>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid={`ota-approve-publish-btn-${item.id}`}
                    disabled={isItemBusy}
                    onClick={() => void handleApproveAndPublish(item)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    {isItemBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {(pendingMandatoryDrafts[item.id] ?? item.mandatory)
                        ? 'موافقة ونشر إجباري'
                        : 'موافقة ونشر اختياري'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid={`ota-reject-btn-${item.id}`}
                    disabled={isItemBusy}
                    onClick={() => void handleRejectPending(item)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600/12 hover:bg-rose-600/20 dark:bg-rose-500/18 dark:hover:bg-rose-500/28 border border-rose-500/40 text-rose-700 dark:text-rose-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>رفض التحديث</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Currently Active Update Card with Inline Comment Editing */}
      <div
        data-testid="ota-active-update-card"
        className="rounded-[20px] hud-subpanel border-emerald-500/30 dark:border-emerald-400/30 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              التحديث النشط حالياً لدى العملاء
            </h4>
          </div>

          {activeUpdate && !isEditingActiveComment && !isEditingActiveApk && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ota-toggle-active-mandatory-btn"
                disabled={busyId === 'active-mandatory'}
                onClick={() => void handleToggleActiveMandatory()}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap border transition-colors disabled:opacity-60 ${
                  activeUpdate.mandatory
                    ? 'bg-rose-600/12 hover:bg-rose-600/20 dark:bg-rose-500/18 dark:hover:bg-rose-500/28 border-rose-500/40 text-rose-700 dark:text-rose-200'
                    : 'bg-emerald-600/12 hover:bg-emerald-600/20 dark:bg-emerald-500/18 dark:hover:bg-emerald-500/28 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                }`}
              >
                {busyId === 'active-mandatory' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {activeUpdate.mandatory
                    ? 'إيقاف التحديث الإجباري'
                    : 'تفعيل التحديث الإجباري'}
                </span>
              </button>

              <button
                type="button"
                data-testid="ota-edit-active-apk-btn"
                onClick={() => {
                  setActiveApkDraft(activeUpdate.apkUrl || '');
                  setIsEditingActiveApk(true);
                  setConfirmClearActive(false);
                }}
                className="min-h-[34px] px-3 py-1 rounded-xl hud-action-tile text-[11px] font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>{activeUpdate.apkUrl ? 'تعديل/إزالة APK' : 'إرفاق رابط APK'}</span>
              </button>

              <button
                type="button"
                data-testid="ota-edit-active-comment-btn"
                onClick={() => {
                  setActiveCommentDraft(activeUpdate.comment);
                  setIsEditingActiveComment(true);
                  setConfirmClearActive(false);
                }}
                className="min-h-[34px] px-3 py-1 rounded-xl hud-action-tile text-[11px] font-bold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                <span>تعديل التعليق</span>
              </button>

              <button
                type="button"
                data-testid="ota-clear-active-open-btn"
                disabled={busyId === 'clear-active'}
                onClick={() => setConfirmClearActive((v) => !v)}
                className="min-h-[34px] px-3 py-1 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 dark:bg-rose-500/16 dark:hover:bg-rose-500/26 border border-rose-500/35 text-rose-700 dark:text-rose-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>إلغاء التحديث النشط</span>
              </button>
            </div>
          )}
        </div>

        {activeUpdate ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-[#9CA8C7] tabular-nums">
              <span className="font-bold font-mono text-emerald-700 dark:text-emerald-300">
                v{activeUpdate.versionName}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                النشر <span className="font-mono">#{activeUpdate.deploymentVersion}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                أدنى <span className="font-mono">APK: {activeUpdate.minNativeVersionCode}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  activeUpdate.mandatory
                    ? 'font-bold text-rose-700 dark:text-rose-300'
                    : 'font-bold text-emerald-700 dark:text-emerald-300'
                }
              >
                {activeUpdate.mandatory ? 'إجباري (نشط للأندرويد فقط)' : 'اختياري (الإجباري متوقف)'}
              </span>
              <span aria-hidden="true">·</span>
              {activeUpdate.apkUrl ? (
                <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#00E5FF]">
                  <Smartphone className="w-3.5 h-3.5" />
                  رابط APK مرفق
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-bold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  لا توجد حزمة APK مرفقة (لن يُحجب العملاء)
                </span>
              )}
            </div>

            {confirmClearActive && (
              <div
                data-testid="ota-clear-active-confirm-box"
                className="rounded-xl border border-rose-500/40 bg-rose-500/8 dark:bg-rose-500/12 p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <p className="text-[11px] font-bold text-rose-900 dark:text-rose-200">
                  تأكيد إلغاء وإزالة التحديث النشط الحالي وإيقاف التثبيت الإجباري لدى جميع العملاء؟
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="ota-clear-active-confirm-btn"
                    disabled={busyId === 'clear-active'}
                    onClick={() => void handleClearActiveUpdate()}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {busyId === 'clear-active' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>تأكيد الإلغاء</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearActive(false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.12] text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    تراجع
                  </button>
                </div>
              </div>
            )}

            {isEditingActiveApk && (
              <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/6 p-3">
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  رابط حزمة APK المباشر (HTTPS) — اتركه فارغاً أو اضغط «إزالة حزمة APK» لإلغاء الحزمة وإيقاف التثبيت الإجباري تلقائياً:
                </label>
                <input
                  type="url"
                  dir="ltr"
                  data-testid="ota-active-apk-input"
                  value={activeApkDraft}
                  onChange={(e) => setActiveApkDraft(e.target.value)}
                  placeholder="https://github.com/.../releases/download/android-apk-latest/NITRO-net.apk"
                  className="w-full min-h-[40px] rounded-xl border border-amber-500/40 bg-white dark:bg-[#0B1222] px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="ota-save-active-apk-btn"
                    disabled={busyId === 'active-apk'}
                    onClick={() => void handleSaveActiveApkUrl(activeApkDraft)}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {busyId === 'active-apk' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>حفظ رابط APK</span>
                  </button>
                  {activeUpdate.apkUrl && (
                    <button
                      type="button"
                      data-testid="ota-remove-active-apk-btn"
                      disabled={busyId === 'active-apk'}
                      onClick={() => void handleSaveActiveApkUrl('')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/40 text-rose-700 dark:text-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إزالة حزمة APK وإيقاف الإجباري</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEditingActiveApk(false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.12] text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {isEditingActiveComment ? (
              <div className="space-y-2">
                <textarea
                  data-testid="ota-active-comment-textarea"
                  rows={2}
                  maxLength={500}
                  value={activeCommentDraft}
                  onChange={(e) => setActiveCommentDraft(e.target.value)}
                  className="w-full rounded-xl border border-sky-500/40 dark:border-[#00E5FF]/40 bg-white dark:bg-[#0B1222] px-3 py-2 text-xs text-slate-900 dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="ota-save-active-comment-btn"
                    disabled={busyId === 'active-comment'}
                    onClick={() => void handleSaveActiveComment()}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {busyId === 'active-comment' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>حفظ التعليق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingActiveComment(false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.12] text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            ) : (
              <p
                data-testid="ota-active-comment-text"
                className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-100/70 dark:bg-white/[0.04] rounded-xl px-3 py-2.5"
              >
                {activeUpdate.comment || 'لا يوجد تعليق مسجل لهذا الإصدار.'}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
            لا يوجد تحديث نشط منشور في <code className="font-mono">config/active_update</code> حتى الآن.
          </p>
        )}
      </div>

      {/* Release History List */}
      <div
        data-testid="ota-history-section"
        className="rounded-[20px] hud-glass-panel p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              سجل الإصدارات السابقة والتراجع الآمن
            </h4>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-[#9CA8C7] tabular-nums">
            <span className="font-mono">{historyUpdates.length}</span> إصدار
          </span>
        </div>

        {isLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#9CA8C7]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جاري تحميل سجل التحديثات...</span>
          </div>
        ) : historyUpdates.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-[#9CA8C7]">
            لا توجد إصدارات منشورة أو مرفوضة في السجل بعد.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
            {historyUpdates.map((item) => {
              const isActive = activeUpdate?.activeUpdateId === item.id;
              const statusMeta = formatStatusLabel(item.status, isActive);
              const rollbackGuard = canRollbackToOtaUpdate(item, activeUpdate);
              const deleteGuard = canDeleteOtaUpdate(item.id, activeUpdate);
              const isItemBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  data-testid={`ota-history-row-${item.id}`}
                  className="py-3 first:pt-1 last:pb-1 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-black font-mono text-slate-900 dark:text-white tabular-nums">
                          v{item.versionName}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                          النشر <span className="font-mono">#{item.deploymentVersion}</span>
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className={`font-extrabold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                        {item.rollbackFromDeploymentVersion && (
                          <>
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                            <span className="text-[11px] text-violet-700 dark:text-violet-300">
                              تراجع آمن من النشر{' '}
                              <span className="font-mono">
                                #{item.rollbackFromDeploymentVersion}
                              </span>
                            </span>
                          </>
                        )}
                      </div>

                      <p className="text-xs text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
                        {item.comment || '—'}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-[#9CA8C7] tabular-nums">
                        <span>{formatArabicDateTime(item.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          أدنى <span className="font-mono">APK: {item.minNativeVersionCode}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">SHA: {item.sha256.slice(0, 10)}…</span>
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {rollbackGuard.allowed && (
                        <button
                          type="button"
                          data-testid={`ota-rollback-open-btn-${item.id}`}
                          disabled={isItemBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setConfirmRollbackId(
                              confirmRollbackId === item.id ? null : item.id
                            );
                            setRollbackCommentDraft(
                              `تراجع آمن إلى النسخة المستقرة ${item.versionName} (النشر #${item.deploymentVersion})`
                            );
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 dark:bg-amber-400/16 dark:hover:bg-amber-400/25 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>تراجع آمن</span>
                        </button>
                      )}

                      {deleteGuard.allowed ? (
                        <button
                          type="button"
                          data-testid={`ota-delete-open-btn-${item.id}`}
                          disabled={isItemBusy}
                          onClick={() => {
                            setConfirmRollbackId(null);
                            setConfirmDeleteId(
                              confirmDeleteId === item.id ? null : item.id
                            );
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 dark:bg-rose-500/16 dark:hover:bg-rose-500/26 border border-rose-500/35 text-rose-700 dark:text-rose-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>حذف</span>
                        </button>
                      ) : (
                        <span
                          data-testid={`ota-active-protected-label-${item.id}`}
                          className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 px-2 py-1"
                        >
                          محمي (نشط)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Inline Rollback Confirmation */}
                  {confirmRollbackId === item.id && (
                    <div
                      data-testid={`ota-rollback-confirm-box-${item.id}`}
                      className="rounded-xl border border-amber-500/40 bg-amber-500/8 dark:bg-amber-400/10 p-3 space-y-2"
                    >
                      <p className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                        سيتم إنشاء إصدار نشر جديد برقم أعلى تلقائياً يشير لنفس حزمة{' '}
                        <span className="font-mono">v{item.versionName}</span> مع الاحتفاظ بكامل السجل السابق.
                      </p>
                      <input
                        type="text"
                        maxLength={500}
                        value={rollbackCommentDraft}
                        onChange={(e) => setRollbackCommentDraft(e.target.value)}
                        className="w-full rounded-lg border border-amber-500/35 bg-white dark:bg-[#0B1222] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`ota-rollback-confirm-btn-${item.id}`}
                          disabled={isItemBusy}
                          onClick={() => void handleConfirmRollback(item)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {isItemBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>تأكيد التراجع الآمن</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRollbackId(null)}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.12] text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Delete Confirmation */}
                  {confirmDeleteId === item.id && (
                    <div
                      data-testid={`ota-delete-confirm-box-${item.id}`}
                      className="rounded-xl border border-rose-500/40 bg-rose-500/8 dark:bg-rose-500/12 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <p className="text-[11px] font-bold text-rose-900 dark:text-rose-200">
                        تأكيد حذف سجل التحديث غير النشط{' '}
                        <span className="font-mono">
                          v{item.versionName} (#{item.deploymentVersion})
                        </span>
                        ؟
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`ota-delete-confirm-btn-${item.id}`}
                          disabled={isItemBusy}
                          onClick={() => void handleConfirmDelete(item)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {isItemBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>حذف نهائي</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/[0.12] text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
