import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import type { ActiveOtaUpdateConfig } from '../types/ota';
import { subscribeActiveUpdate } from '../services/updatesRepository';
import {
  confirmBootHealth,
  downloadAndApplyUpdate,
  getCurrentInstalledDeploymentVersion,
  getNativeAndroidVersionCode,
  hasNativeAndroidHostBridge,
  initializeOtaBootGuard,
  isNativeOtaRuntime,
} from '../services/otaUpdater';
import {
  evaluateOtaClientDecision,
  resolveMandatoryUpdateGatePolicy,
} from '../utils/otaLogic';
import type { OtaProgressEvent } from '../utils/otaEngineLogic';
import { AndroidBridge } from '../utils/androidBridge';

interface MandatoryUpdateGateProps {
  children: ReactNode;
}

export function MandatoryUpdateGate({ children }: MandatoryUpdateGateProps) {
  const [activeUpdate, setActiveUpdate] = useState<ActiveOtaUpdateConfig | null>(null);
  const [localDeploymentVersion, setLocalDeploymentVersion] = useState<number>(() =>
    getCurrentInstalledDeploymentVersion()
  );
  const [localNativeVersionCode] = useState<number>(() =>
    getNativeAndroidVersionCode()
  );
  const [subscriptionEpoch, setSubscriptionEpoch] = useState(0);

  const [isUpdating, setIsUpdating] = useState(false);
  const [progress, setProgress] = useState<OtaProgressEvent | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Mandatory OTA updates are strictly disabled on plain web browsers.
  // Inside native Android apps:
  // - NativeUpdater / Capacitor hosts run automated OTA ZIP updates + boot guard.
  // - AndroidBridge WebView hosts subscribe to `config/active_update` and display
  //   mandatory updates immediately, directing users to the HTTPS APK upgrade link.
  const hasAutomatedOtaEngine = useMemo(() => isNativeOtaRuntime(), []);
  const hasAndroidHost = useMemo(() => hasNativeAndroidHostBridge(), []);
  const canCheckForUpdates = hasAutomatedOtaEngine || hasAndroidHost;

  // 1. Arm Boot Health Handshake on mount (only on hosts with automated OTA ZIP switching)
  useEffect(() => {
    if (!hasAutomatedOtaEngine) return;
    let cancelled = false;

    async function runBootHandshake() {
      try {
        const bootResult = await initializeOtaBootGuard(() => {
          if (!cancelled) {
            setLocalDeploymentVersion(getCurrentInstalledDeploymentVersion());
          }
        });
        if (!cancelled) {
          setLocalDeploymentVersion(bootResult.currentDeploymentVersion);
        }
        // App mounted cleanly -> confirm boot health within the 10-second handshake window
        if (!cancelled && bootResult.status === 'pending_boot_armed') {
          await confirmBootHealth();
          if (!cancelled) {
            setLocalDeploymentVersion(getCurrentInstalledDeploymentVersion());
          }
        }
      } catch {
        // Boot guard failure must never crash the main application shell
      }
    }

    void runBootHandshake();
    return () => {
      cancelled = true;
    };
  }, [hasAutomatedOtaEngine]);

  // 2. Listen for OTA version updates in the same tab (native Android hosts only)
  useEffect(() => {
    if (!canCheckForUpdates || typeof window === 'undefined') return;
    const onDemoChanged = () => {
      setLocalDeploymentVersion(getCurrentInstalledDeploymentVersion());
      setSubscriptionEpoch((n) => n + 1);
    };
    window.addEventListener('nitro-ota-demo-changed', onDemoChanged);
    return () => {
      window.removeEventListener('nitro-ota-demo-changed', onDemoChanged);
    };
  }, [canCheckForUpdates]);

  // 3. Subscribe live to `config/active_update` (native Android hosts only; never Web)
  useEffect(() => {
    if (!canCheckForUpdates) {
      setActiveUpdate(null);
      return;
    }
    const unsubscribe = subscribeActiveUpdate(
      (config) => {
        setActiveUpdate(config);
      },
      () => {
        // Keep the existing app usable if offline or unreachable
      }
    );
    return () => {
      unsubscribe();
    };
  }, [canCheckForUpdates, subscriptionEpoch]);

  const decision = useMemo(
    () =>
      evaluateOtaClientDecision(
        {
          deploymentVersion: localDeploymentVersion,
          nativeVersionCode: localNativeVersionCode,
        },
        activeUpdate
      ),
    [localDeploymentVersion, localNativeVersionCode, activeUpdate]
  );

  const policy = useMemo(
    () =>
      resolveMandatoryUpdateGatePolicy({
        hasAutomatedOtaEngine,
        hasNativeAndroidHostBridge: hasAndroidHost,
        decision,
        activeApkUrl: activeUpdate?.apkUrl,
      }),
    [hasAutomatedOtaEngine, hasAndroidHost, decision, activeUpdate?.apkUrl]
  );

  const shouldBlockForNativeApk = decision.action === 'NATIVE_APK_UPDATE_REQUIRED';
  const shouldBlockForOtaBundle = policy.mode === 'ota_auto';
  const shouldUseExternalApkAction =
    policy.mode === 'apk_external' || policy.mode === 'apk_missing_notice';
  const isGateVisible = policy.isGateVisible;

  // Prevent Escape key dismissal while mandatory gate is active
  useEffect(() => {
    if (!isGateVisible || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isGateVisible]);

  async function handleStartOtaUpdate() {
    if (!activeUpdate || isUpdating) return;
    setIsUpdating(true);
    setUpdateError(null);
    setProgress({
      stage: 'downloading',
      percent: 0,
      messageAr: 'جاري بدء عملية التحديث...',
    });

    try {
      const result = await downloadAndApplyUpdate(activeUpdate, (evt) => {
        setProgress(evt);
      });

      if (result.simulated) {
        await confirmBootHealth();
        setLocalDeploymentVersion(getCurrentInstalledDeploymentVersion());
        setIsUpdating(false);
        setProgress(null);
        return;
      }

      if (result.requiresReload && typeof window !== 'undefined') {
        setTimeout(() => {
          window.location.reload();
        }, 450);
      } else {
        setLocalDeploymentVersion(getCurrentInstalledDeploymentVersion());
        setIsUpdating(false);
      }
    } catch (err) {
      setIsUpdating(false);
      setUpdateError(
        err instanceof Error
          ? err.message
          : 'تعذر إكمال التحديث الإجباري. يرجى التحقق من الاتصال والمحاولة مجدداً.'
      );
    }
  }

  function handleOpenApkUpgrade() {
    const apkUrl = activeUpdate?.apkUrl?.trim();
    if (!apkUrl || !apkUrl.startsWith('https://')) {
      setUpdateError('رابط ملف التحديث الأساسي (APK) غير متوفر حالياً. يرجى التواصل مع الدعم.');
      return;
    }
    AndroidBridge.openExternalUrl(apkUrl);
  }

  return (
    <>
      {children}

      {isGateVisible && activeUpdate && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mandatory-ota-title"
          aria-describedby="mandatory-ota-description"
          data-testid="mandatory-update-gate"
          className="fixed inset-0 z-[9999] flex items-center justify-center nitro-safe-modal bg-slate-950/85 backdrop-blur-md"
        >
          <div
            dir="rtl"
            className="w-full max-w-md rounded-[24px] hud-glass-panel border-emerald-500/35 dark:border-[#00E5FF]/38 text-slate-900 dark:text-white p-6 space-y-5"
          >
            {/* Header */}
            <div className="flex items-start gap-3.5">
              <div
                className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
                  shouldBlockForNativeApk
                    ? 'bg-amber-500/14 border-amber-500/40 text-amber-600 dark:text-amber-300'
                    : 'bg-emerald-500/14 border-emerald-500/40 text-emerald-600 dark:text-emerald-300'
                }`}
              >
                {shouldBlockForNativeApk ? (
                  <Smartphone className="w-6 h-6" />
                ) : (
                  <CloudDownload className="w-6 h-6" />
                )}
              </div>

              <div className="min-w-0 space-y-1">
                <h2
                  id="mandatory-ota-title"
                  className="text-base sm:text-lg font-black leading-snug text-slate-900 dark:text-white"
                >
                  {shouldBlockForNativeApk
                    ? 'يلزم تحديث التطبيق الأساسي (APK)'
                    : 'يتوفر تحديث إجباري جديد'}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                  <span>
                    الإصدار <span className="font-mono">v{activeUpdate.versionName}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    النشر <span className="font-mono">#{activeUpdate.deploymentVersion}</span>
                  </span>
                  {shouldBlockForNativeApk && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        <span className="font-mono">APK</span> مطلوب:{' '}
                        <span className="font-mono">{activeUpdate.minNativeVersionCode}</span>{' '}
                        (الحالي:{' '}
                        <span className="font-mono">{localNativeVersionCode}</span>)
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Admin comment / Release notes */}
            <div
              id="mandatory-ota-description"
              data-testid="mandatory-update-comment"
              className="rounded-2xl hud-subpanel p-3.5 space-y-1"
            >
              <div className="text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7]">
                ملاحظات الإدارة حول هذا التحديث
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                {activeUpdate.comment ||
                  'تحديث إجباري لتحسين الأمان واستقرار الاتصال بالشبكة.'}
              </p>
            </div>

            {/* Progress bar (OTA ZIP flow) */}
            {shouldBlockForOtaBundle && progress && (
              <div
                data-testid="mandatory-update-progress"
                className="space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                    {progress.messageAr}
                  </span>
                  <span className="font-mono font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                    {progress.percent}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                  <div
                    role="progressbar"
                    aria-valuenow={progress.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-sky-500 transition-[width] duration-200"
                    style={{ width: `${Math.max(0, Math.min(100, progress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Error display */}
            {updateError && (
              <div
                role="alert"
                data-testid="mandatory-update-error"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 flex items-start gap-2 text-xs font-bold text-rose-700 dark:text-rose-200"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{updateError}</span>
              </div>
            )}

            {/* Primary Mandatory Action */}
            {shouldUseExternalApkAction ? (
              <div className="space-y-2.5">
                <p className="text-xs text-amber-800 dark:text-amber-200/90 leading-relaxed flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {policy.hasHttpsApkUrl
                      ? shouldBlockForNativeApk
                        ? 'إصدار التطبيق المثبت على جهازك أقدم من الحد الأدنى المتوافق مع هذا التحديث، لذا يجب ترقية ملف التطبيق الأساسي أولاً.'
                        : 'يتطلب تثبيت هذا التحديث تنزيل حزمة التطبيق الجديدة (APK) وتثبيتها على جهازك.'
                      : 'هذا التحديث إجباري ولكن الإدارة لم تُرفق رابط تنزيل مباشر (APK) لهذا الإصدار بعد. يرجى التواصل مع الدعم الفني.'}
                  </span>
                </p>

                <button
                  type="button"
                  data-testid="mandatory-apk-update-btn"
                  disabled={!policy.hasHttpsApkUrl}
                  onClick={handleOpenApkUpgrade}
                  className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>
                    {shouldBlockForNativeApk
                      ? 'تحديث التطبيق الأساسي (APK)'
                      : 'تنزيل وتثبيت التحديث (APK)'}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="mandatory-ota-update-now-btn"
                disabled={isUpdating}
                onClick={() => void handleStartOtaUpdate()}
                className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-70"
              >
                {isUpdating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>جاري تطبيق التحديث...</span>
                  </>
                ) : updateError ? (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>إعادة محاولة التحديث</span>
                  </>
                ) : (
                  <>
                    <CloudDownload className="w-4 h-4 shrink-0" />
                    <span>تحديث الآن</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
