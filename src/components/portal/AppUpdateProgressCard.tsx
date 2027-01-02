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
        className="relative rounded-2xl hud-glass-panel nn-surface-smoked px-3 py-2 overflow-hidden border border-purple-500/30 dark:border-[#C084FC]/30"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                isReady
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : isError
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : 'bg-purple-500/12 dark:bg-[#C084FC]/14 border-purple-500/35 dark:border-[#C084FC]/35 text-purple-700 dark:text-[#C084FC]'
              }`}
            >
              {isReady ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : isError ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : isInstalling ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-black text-slate-900 dark:text-[#F4F7FB] truncate">
                  {state.title}
                </span>
                <span
                  dir="ltr"
                  data-testid="app-update-percent-value"
                  className="text-[11.5px] font-black font-mono tabular-nums text-purple-700 dark:text-[#C084FC] shrink-0"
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
                  data-testid="app-update-progress-fill"
                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                    isReady
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : isError
                      ? 'bg-rose-500'
                      : isAdmin
                      ? 'bg-gradient-to-l from-[#D4B274] to-[#C084FC]'
                      : 'bg-gradient-to-l from-purple-500 to-purple-400 dark:from-[#C084FC] dark:to-[#C084FC]'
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
            aria-label="توسيع شريط التحديث"
            data-testid="app-update-expand-btn"
            className="min-h-[34px] min-w-[34px] rounded-xl nn-header-chip text-slate-700 dark:text-[#CBD5E1] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </section>
    );
  }

  const hasActionButtons =
    (isAvailable && Boolean(onStartInstall)) ||
    (isReady && Boolean(onApplyNow)) ||
    (isError && Boolean(onRetry));

  return (
    <section
      dir="rtl"
      role="region"
      aria-label="تحديث تطبيق نيترو"
      data-testid="app-update-progress-card"
      data-update-stage={state.stage}
      data-minimized="false"
      className={`relative rounded-[18px] hud-glass-panel nn-surface-smoked px-3.5 py-2.5 space-y-2.5 overflow-hidden border ${
        isReady
          ? 'border-emerald-500/40 dark:border-emerald-400/35'
          : isError
          ? 'border-rose-500/40 dark:border-rose-400/35'
          : isAdmin
          ? 'border-amber-500/35 dark:border-[#D4B274]/35'
          : 'border-purple-500/35 dark:border-[#C084FC]/35'
      }`}
    >
      <div
        aria-hidden="true"
        className={isAdmin || isReady ? 'nn-hairline-top-gold' : 'nn-hairline-top-cyan'}
      />

      {/* Compact Header: Icon, Title, Build & Transfer Size, Percentage, Collapse */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
              isReady
                ? 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : isError
                ? 'bg-rose-500/14 dark:bg-rose-500/18 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : isAdmin
                ? 'bg-amber-500/14 dark:bg-[#D4B274]/16 border-amber-500/40 dark:border-[#D4B274]/40 text-amber-800 dark:text-[#EAD2A2]'
                : 'bg-purple-500/12 dark:bg-[#C084FC]/14 border-purple-500/35 dark:border-[#C084FC]/35 text-purple-700 dark:text-[#C084FC]'
            }`}
          >
            {isReady ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : isError ? (
              <AlertTriangle className="w-4 h-4" />
            ) : isInstalling ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </span>

          <div className="min-w-0 space-y-0.5">
            <h3 className="text-[13px] font-black text-slate-900 dark:text-[#F4F7FB] truncate leading-snug">
              {state.title}
            </h3>
            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-[#8E9BB0] leading-snug">
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                {versionPrefixAr && <span>{versionPrefixAr}</span>}
                <span className="font-mono tabular-nums" dir="ltr">
                  {versionCode}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {isAdmin ? 'تحديث لوحة الإدارة والنظام' : 'تحديث مباشر لتطبيق نيترو'}
              </span>
            </div>
            {transferLabel && (
              <div
                dir="ltr"
                data-testid="app-update-transfer-bytes"
                className="text-[10.5px] font-semibold font-mono tabular-nums text-slate-500 dark:text-[#8E9BB0] text-right"
              >
                {transferLabel}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            dir="ltr"
            data-testid="app-update-percent-value"
            className={`text-sm sm:text-base font-black font-mono tabular-nums leading-none ${
              isReady
                ? 'text-emerald-700 dark:text-emerald-300'
                : isError
                ? 'text-rose-700 dark:text-rose-300'
                : isAdmin
                ? 'text-amber-800 dark:text-[#EAD2A2]'
                : 'text-purple-700 dark:text-[#C084FC]'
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
              className="min-h-[34px] min-w-[34px] rounded-xl nn-header-chip text-slate-600 dark:text-[#9AA5BC] flex items-center justify-center cursor-pointer"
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
              className="min-h-[34px] min-w-[34px] rounded-xl nn-header-chip text-slate-600 dark:text-[#9AA5BC] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Slim Percentage Progress Bar */}
      <div
        role="progressbar"
        aria-label="نسبة تقدم تثبيت التحديث"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        data-testid="app-update-progress-bar"
        className="relative h-2 w-full rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-hidden"
      >
        <div
          data-testid="app-update-progress-fill"
          className={`h-full rounded-full transition-[width] duration-300 ease-out ${
            isReady
              ? 'bg-gradient-to-l from-emerald-500 to-purple-400 dark:from-emerald-400 dark:to-purple-300'
              : isError
              ? 'bg-rose-500'
              : isAdmin
              ? 'bg-gradient-to-l from-[#D4B274] via-amber-400 to-[#C084FC]'
              : 'bg-gradient-to-l from-purple-600 via-purple-400 to-purple-300 dark:from-[#C084FC] dark:via-purple-400 dark:to-[#C084FC]'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* Minimal Action Row (only shown when action is required: AVAILABLE / READY / ERROR) */}
      {hasActionButtons && (
        <div className="flex items-center justify-end gap-2 pt-0.5">
          {isAvailable && onStartInstall && (
            <button
              type="button"
              data-testid="app-update-start-install-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                onStartInstall();
              }}
              className="min-h-[36px] px-3.5 rounded-xl nn-btn nn-btn-primary text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تثبيت الآن</span>
            </button>
          )}

          {isReady && onApplyNow && (
            <button
              type="button"
              data-testid="app-update-apply-now-btn"
              onClick={onApplyNow}
              className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تطبيق التحديث</span>
            </button>
          )}

          {isError && onRetry && (
            <button
              type="button"
              data-testid="app-update-retry-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                onRetry();
              }}
              className="min-h-[36px] px-3.5 rounded-xl nn-btn nn-btn-primary text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
