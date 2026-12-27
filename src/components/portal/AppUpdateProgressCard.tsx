import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  clampUpdatePercent,
  formatUpdateTransferBytes,
  isActiveInstallStage,
  resolveUpdateChangelogItems,
  type AppUpdateProgressState,
} from '../../utils/appUpdateProgressLogic';
import { AndroidBridge } from '../../utils/androidBridge';

interface AppUpdateProgressCardProps {
  state: AppUpdateProgressState;
  isAdmin?: boolean;
  isMinimized?: boolean;
  onToggleMinimized?: (minimized: boolean) => void;
  onStartInstall?: () => void;
  onApplyNow?: () => void;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export function AppUpdateProgressCard({
  state,
  isAdmin = false,
  isMinimized = false,
  onToggleMinimized,
  onStartInstall,
  onApplyNow,
  onRetry,
  onDismiss,
}: AppUpdateProgressCardProps) {
  const percent = clampUpdatePercent(state.percent);
  const isInstalling = isActiveInstallStage(state.stage);
  const isReady = state.stage === 'READY';
  const isError = state.stage === 'ERROR';
  const isAvailable = state.stage === 'AVAILABLE';
  const transferLabel = formatUpdateTransferBytes(
    state.downloadedBytes,
    state.totalBytes
  );
  const changelogItems = resolveUpdateChangelogItems(state);
  const versionPrefixAr = state.buildNumber ? 'البناء' : state.version ? 'الإصدار' : '';
  const versionCode = state.buildNumber
    ? `#${state.buildNumber}`
    : state.version
    ? `v${state.version}`
    : 'إصدار جديد';

  if (isMinimized) {
    return (
      <section
        dir="rtl"
        role="region"
        aria-label="تقدم تثبيت التحديث"
        data-testid="app-update-progress-card"
        data-update-stage={state.stage}
        data-minimized="true"
        className="relative rounded-2xl hud-glass-panel nn-surface-smoked px-3.5 py-2.5 overflow-hidden border border-sky-500/30 dark:border-[#00D9F5]/30"
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                isReady
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : isError
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : 'bg-sky-500/12 dark:bg-[#00D9F5]/14 border-sky-500/35 dark:border-[#00D9F5]/35 text-sky-700 dark:text-[#00D9F5]'
              }`}
            >
              {isReady ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : isError ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-[#F4F7FB] truncate">
                  {state.title}
                </span>
                <span
                  dir="ltr"
                  data-testid="app-update-percent-value"
                  className="text-xs font-black font-mono tabular-nums text-sky-700 dark:text-[#00D9F5] shrink-0"
                >
                  {percent}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="نسبة تقدم تثبيت التحديث"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                data-testid="app-update-progress-bar"
                className="h-1.5 w-full rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                    isReady
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : isError
                      ? 'bg-rose-500'
                      : isAdmin
                      ? 'bg-gradient-to-l from-[#D4B274] to-[#00D9F5]'
                      : 'bg-gradient-to-l from-sky-500 to-cyan-400 dark:from-[#00D9F5] dark:to-[#38BDF8]'
                  }`}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              AndroidBridge.haptic('light');
              onToggleMinimized?.(false);
            }}
            aria-label="توسيع تفاصيل التحديث"
            data-testid="app-update-expand-btn"
            className="min-h-[38px] min-w-[38px] rounded-xl nn-header-chip text-slate-700 dark:text-[#CBD5E1] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      dir="rtl"
      role="region"
      aria-label="تحديث تطبيق نيترو"
      data-testid="app-update-progress-card"
      data-update-stage={state.stage}
      data-minimized="false"
      className={`relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden border ${
        isReady
          ? 'border-emerald-500/40 dark:border-emerald-400/35'
          : isError
          ? 'border-rose-500/40 dark:border-rose-400/35'
          : isAdmin
          ? 'border-amber-500/35 dark:border-[#D4B274]/35'
          : 'border-sky-500/35 dark:border-[#00D9F5]/35'
      }`}
    >
      <div
        aria-hidden="true"
        className={isAdmin || isReady ? 'nn-hairline-top-gold' : 'nn-hairline-top-cyan'}
      />

      {/* Top Header: Title, Clean Metadata, and Tabular Percentage */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              isReady
                ? 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : isError
                ? 'bg-rose-500/14 dark:bg-rose-500/18 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : isAdmin
                ? 'bg-amber-500/14 dark:bg-[#D4B274]/16 border-amber-500/40 dark:border-[#D4B274]/40 text-amber-800 dark:text-[#EAD2A2]'
                : 'bg-sky-500/12 dark:bg-[#00D9F5]/14 border-sky-500/35 dark:border-[#00D9F5]/35 text-sky-700 dark:text-[#00D9F5]'
            }`}
          >
            {isReady ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : isError ? (
              <AlertTriangle className="w-5 h-5" />
            ) : isInstalling ? (
              <RefreshCw className="w-5 h-5 animate-spin" />
            ) : (
              <Download className="w-5 h-5" />
            )}
          </span>

          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-black text-slate-900 dark:text-[#F4F7FB] truncate">
              {state.title}
            </h3>
            <div className="flex items-center flex-wrap gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-[#8E9BB0]">
              <span className="inline-flex items-center gap-1">
                {versionPrefixAr && <span>{versionPrefixAr}</span>}
                <span className="font-mono tabular-nums" dir="ltr">
                  {versionCode}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{isAdmin ? 'تحديث لوحة الإدارة والنظام' : 'تحديث مباشر لتطبيق نيترو'}</span>
              {transferLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums" dir="ltr">
                    {transferLabel}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            dir="ltr"
            data-testid="app-update-percent-value"
            className={`text-base sm:text-lg font-black font-mono tabular-nums leading-none ${
              isReady
                ? 'text-emerald-700 dark:text-emerald-300'
                : isError
                ? 'text-rose-700 dark:text-rose-300'
                : isAdmin
                ? 'text-amber-800 dark:text-[#EAD2A2]'
                : 'text-sky-700 dark:text-[#00D9F5]'
            }`}
          >
            {percent}%
          </span>

          {onToggleMinimized && (
            <button
              type="button"
              onClick={() => {
                AndroidBridge.haptic('light');
                onToggleMinimized(true);
              }}
              aria-label="تصغير شريط التحديث"
              data-testid="app-update-minimize-btn"
              className="min-h-[36px] min-w-[36px] rounded-xl nn-header-chip text-slate-600 dark:text-[#9AA5BC] flex items-center justify-center cursor-pointer"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          )}

          {!isInstalling && onDismiss && (
            <button
              type="button"
              onClick={() => {
                AndroidBridge.haptic('light');
                onDismiss();
              }}
              aria-label="إغلاق إشعار التحديث"
              data-testid="app-update-dismiss-btn"
              className="min-h-[36px] min-w-[36px] rounded-xl nn-header-chip text-slate-600 dark:text-[#9AA5BC] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Percentage Fill Progress Bar + Live Stage Status */}
      <div className="space-y-1.5">
        <div
          role="progressbar"
          aria-label="نسبة تقدم تثبيت التحديث"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          data-testid="app-update-progress-bar"
          className="relative h-2.5 w-full rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-hidden"
        >
          <div
            data-testid="app-update-progress-fill"
            className={`h-full rounded-full transition-[width] duration-300 ease-out ${
              isReady
                ? 'bg-gradient-to-l from-emerald-500 to-teal-400 dark:from-emerald-400 dark:to-teal-300'
                : isError
                ? 'bg-rose-500'
                : isAdmin
                ? 'bg-gradient-to-l from-[#D4B274] via-amber-400 to-[#00D9F5]'
                : 'bg-gradient-to-l from-sky-600 via-sky-400 to-cyan-300 dark:from-[#00D9F5] dark:via-sky-400 dark:to-[#38BDF8]'
            }`}
            style={{ width: `${percent}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
          <span
            data-testid="app-update-stage-label"
            className={
              isError
                ? 'text-rose-700 dark:text-rose-300'
                : isReady
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-slate-700 dark:text-[#CBD5E1]'
            }
          >
            {isError && state.errorMessage ? state.errorMessage : state.stageLabelAr}
          </span>
          <span
            dir="ltr"
            className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-[#8E9BB0] shrink-0"
          >
            {percent}% / 100%
          </span>
        </div>
      </div>

      {/* What is being updated or added */}
      <div
        data-testid="app-update-changelog-box"
        className="rounded-xl nn-surface-midnight p-3 space-y-1.5 border border-slate-200/75 dark:border-white/[0.06]"
      >
        <div className="text-[11px] font-black text-slate-800 dark:text-[#E2E8F0]">
          ما يتم تحديثه وإضافته في هذا الإصدار:
        </div>
        {state.summary && !changelogItems.includes(state.summary) && (
          <p className="text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
            {state.summary}
          </p>
        )}
        <ul className="space-y-1 text-[11.5px] font-medium text-slate-700 dark:text-[#CBD5E1] leading-relaxed list-disc list-inside">
          {changelogItems.map((item, idx) => (
            <li key={`${idx}-${item.slice(0, 24)}`}>{item}</li>
          ))}
        </ul>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center justify-end gap-2 flex-wrap pt-0.5">
        {isAvailable && onStartInstall && (
          <>
            {onDismiss && (
              <button
                type="button"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onDismiss();
                }}
                className="min-h-[42px] px-3.5 rounded-xl nn-header-chip text-xs font-bold text-slate-700 dark:text-[#CBD5E1] cursor-pointer whitespace-nowrap"
              >
                لاحقاً
              </button>
            )}
            <button
              type="button"
              data-testid="app-update-start-install-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                onStartInstall();
              }}
              className="min-h-[42px] px-4 rounded-xl nn-btn nn-btn-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>تثبيت التحديث الآن</span>
            </button>
          </>
        )}

        {isInstalling && (
          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8E9BB0]">
            جاري التثبيت في الخلفية — يمكنك متابعة استخدام التطبيق بشكل طبيعي
          </span>
        )}

        {isReady && onApplyNow && (
          <>
            {onDismiss && (
              <button
                type="button"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onDismiss();
                }}
                className="min-h-[42px] px-3.5 rounded-xl nn-header-chip text-xs font-bold text-slate-700 dark:text-[#CBD5E1] cursor-pointer whitespace-nowrap"
              >
                لاحقاً
              </button>
            )}
            <button
              type="button"
              data-testid="app-update-apply-now-btn"
              onClick={onApplyNow}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة التشغيل وتطبيق التحديث</span>
            </button>
          </>
        )}

        {isError && onRetry && (
          <button
            type="button"
            data-testid="app-update-retry-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onRetry();
            }}
            className="min-h-[40px] px-4 rounded-xl nn-btn nn-btn-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            <span>إعادة المحاولة</span>
          </button>
        )}
      </div>
    </section>
  );
}
