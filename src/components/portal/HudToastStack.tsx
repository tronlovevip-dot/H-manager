import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Flame,
  Gauge,
  Loader2,
  LogIn,
  MoonStar,
  X,
  Zap,
} from 'lucide-react';
import { normalizeCardInput } from '../../utils/hotspotLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import type { HudToastItem } from '../../utils/hudThemeLogic';
import {
  NITRO_NOTIFICATION_BRAND_TITLE_AR,
  NOTIFICATION_ACTION_DISABLE_LABEL_AR,
  NOTIFICATION_ACTION_SNOOZE_LABEL_AR,
} from '../../utils/notificationSnoozeLogic';

interface HudToastStackProps {
  toasts: HudToastItem[];
  onDismiss: (id: string) => void;
  onActionClick?: (toast: HudToastItem) => void;
  onSnooze12h?: () => void;
  onOpenDisableGuide?: () => void;
  quickLoginOpen?: boolean;
  activeSpeedLabel?: string;
  isQuickLoginConnecting?: boolean;
  onQuickLoginSubmit?: (
    code: string
  ) => Promise<{ ok: boolean; errorMessage?: string }>;
  onCloseQuickLogin?: () => void;
}

function getArabicCategoryLabel(category: HudToastItem['category']): string {
  switch (category) {
    case 'QUOTA_EXHAUSTED':
      return 'نفاد الرصيد';
    case 'QUOTA_LOW':
      return 'تنبيه الرصيد';
    case 'TIME_EXPIRED':
      return 'انتهت المدة';
    case 'TIME_EXPIRING':
      return 'تنبيه الوقت';
    default:
      return 'إشعار النظام';
  }
}

export function HudToastStack({
  toasts,
  onDismiss,
  onActionClick,
  onSnooze12h,
  onOpenDisableGuide,
  quickLoginOpen = false,
  activeSpeedLabel,
  isQuickLoginConnecting = false,
  onQuickLoginSubmit,
  onCloseQuickLogin,
}: HudToastStackProps) {
  const [quickCode, setQuickCode] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!quickLoginOpen) {
      setQuickError(null);
    }
  }, [quickLoginOpen]);

  const showQuickLogin = Boolean(quickLoginOpen && onQuickLoginSubmit);
  if (toasts.length === 0 && !showQuickLogin) return null;

  const hasExpirationToast = toasts.some(
    (t) =>
      t.quickLoginEnabled ||
      t.category === 'QUOTA_EXHAUSTED' ||
      t.category === 'TIME_EXPIRED'
  );

  const handlePasteClipboard = async () => {
    const clip = await AndroidBridge.readClipboardText();
    if (clip.status === 'ok' && clip.text) {
      const normalized = normalizeCardInput(clip.text, {
        removeWhiteSpaces: true,
        toArabicNumbers: true,
      });
      if (normalized) {
        setQuickCode(normalized);
        setQuickError(null);
        AndroidBridge.haptic('light');
        inputRef.current?.focus();
        return;
      }
    }
    AndroidBridge.haptic('error');
    setQuickError(
      clip.status === 'empty'
        ? 'الحافظة فارغة — يرجى نسخ رقم الكرت أو إدخاله يدوياً'
        : 'تعذر قراءة الحافظة تلقائياً — يرجى لصق الرقم داخل الحقل'
    );
    inputRef.current?.focus();
  };

  const handleSubmitQuickLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onQuickLoginSubmit || isQuickLoginConnecting) return;
    setQuickError(null);
    const res = await onQuickLoginSubmit(quickCode);
    if (res.ok) {
      setQuickCode('');
      setQuickError(null);
    } else {
      setQuickError(res.errorMessage || 'تعذر تجديد الدخول بالكرت المدخل');
      inputRef.current?.focus();
    }
  };

  return (
    <div
      dir="rtl"
      role="region"
      aria-label="تنبيهات النظام والرصيد والدخول السريع"
      data-testid="hud-toast-stack"
      className="fixed nitro-safe-fixed-top left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-20px)] max-w-[440px] max-h-[calc(100dvh-28px)] overflow-y-auto flex flex-col gap-2.5 pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const isCritical = toast.severity === 'critical';
          const isSuccess = toast.severity === 'success';
          const isTimeCategory =
            toast.category === 'TIME_EXPIRING' || toast.category === 'TIME_EXPIRED';
          const isQuotaCategory =
            toast.category === 'QUOTA_LOW' || toast.category === 'QUOTA_EXHAUSTED';

          const cardSeverityClass = isCritical
            ? 'hud-toast-critical'
            : isSuccess
            ? 'hud-toast-success'
            : 'hud-toast-warning';

          const accentLabelClass = isCritical
            ? 'text-rose-700 dark:text-rose-300'
            : isSuccess
            ? 'text-emerald-700 dark:text-emerald-300'
            : isTimeCategory
            ? 'text-violet-700 dark:text-[#C084FC]'
            : 'text-sky-700 dark:text-[#00E5FF]';

          const iconBoxClass = isCritical
            ? 'bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/40 dark:border-rose-400/55 text-rose-600 dark:text-rose-300'
            : isSuccess
            ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/40 dark:border-emerald-400/55 text-emerald-600 dark:text-emerald-300'
            : isTimeCategory
            ? 'bg-violet-500/15 dark:bg-[#7C3AED]/25 border-violet-500/40 dark:border-[#C084FC]/55 text-violet-700 dark:text-[#E9D5FF]'
            : 'bg-sky-500/15 dark:bg-[#00E5FF]/15 border-sky-500/40 dark:border-[#00E5FF]/50 text-sky-700 dark:text-[#00E5FF]';

          const actionButtonClass = isCritical
            ? 'bg-rose-600 hover:bg-rose-700 text-white'
            : isTimeCategory
            ? 'bg-violet-600 hover:bg-violet-700 dark:bg-[#8B5CF6] dark:hover:bg-violet-500 text-white'
            : 'bg-sky-600 hover:bg-sky-700 text-white dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950';

          const hideRedundantAction =
            showQuickLogin &&
            (toast.quickLoginEnabled ||
              toast.category === 'QUOTA_EXHAUSTED' ||
              toast.category === 'TIME_EXPIRED');

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              role="alert"
              aria-live="assertive"
              data-testid={`hud-toast-${toast.category}`}
              className={`pointer-events-auto relative rounded-[22px] hud-toast-card ${cardSeverityClass} p-3.5 sm:p-4 text-right overflow-hidden shrink-0`}
            >
              {/* Top Specular Severity Accent */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-6 top-0 h-[2px] ${
                  isCritical
                    ? 'bg-gradient-to-r from-transparent via-rose-500 dark:via-rose-400 to-transparent'
                    : isSuccess
                    ? 'bg-gradient-to-r from-transparent via-emerald-500 dark:via-emerald-400 to-transparent'
                    : isTimeCategory
                    ? 'bg-gradient-to-r from-transparent via-violet-500 dark:via-[#C084FC] to-transparent'
                    : 'bg-gradient-to-r from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent'
                }`}
              />

              <div className="flex items-start gap-3">
                {/* Alert Icon Orb */}
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxClass}`}
                >
                  {toast.category === 'QUOTA_EXHAUSTED' ? (
                    <Flame className="w-5 h-5" />
                  ) : isQuotaCategory ? (
                    <Gauge className="w-5 h-5" />
                  ) : isTimeCategory ? (
                    <Clock className="w-5 h-5" />
                  ) : isSuccess ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : isCritical ? (
                    <AlertTriangle className="w-5 h-5" />
                  ) : (
                    <BellRing className="w-5 h-5" />
                  )}
                </div>

                {/* Toast Content */}
                <div className="flex-1 min-w-0 space-y-1">
                  {/* Large Prominent Brand Heading */}
                  <div
                    data-testid="hud-toast-brand-header"
                    className="text-base sm:text-[17px] font-black text-slate-900 dark:text-white leading-tight tracking-tight"
                  >
                    {NITRO_NOTIFICATION_BRAND_TITLE_AR}
                  </div>

                  {/* Alert Metadata & Consumed/Duration Metric Underneath */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
                    <span className={accentLabelClass}>
                      {getArabicCategoryLabel(toast.category)}
                    </span>
                    {toast.metricBadge && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-slate-400 dark:text-white/30"
                        >
                          ·
                        </span>
                        <span
                          data-testid={`hud-toast-metric-${toast.category}`}
                          className="font-sans font-black text-slate-900 dark:text-white tabular-nums"
                        >
                          {toast.metricBadge}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="text-xs sm:text-[13px] font-black text-slate-800 dark:text-slate-100 leading-snug">
                    {toast.titleAr}
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
                    {toast.messageAr}
                  </p>

                  {toast.actionLabelAr && onActionClick && !hideRedundantAction && (
                    <div className="pt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onActionClick(toast)}
                        data-testid={`hud-toast-action-${toast.category}`}
                        className={`min-h-[44px] px-4 rounded-xl text-xs font-black cursor-pointer transition-colors whitespace-nowrap ${actionButtonClass}`}
                      >
                        {toast.actionLabelAr}
                      </button>
                    </div>
                  )}
                </div>

                {/* Dismiss Button */}
                <button
                  type="button"
                  aria-label="إغلاق التنبيه"
                  onClick={() => onDismiss(toast.id)}
                  data-testid={`hud-toast-dismiss-${toast.category}`}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-900/5 dark:bg-white/[0.06] hover:bg-slate-900/10 dark:hover:bg-white/[0.14] border border-slate-900/10 dark:border-white/[0.10] flex items-center justify-center text-slate-600 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mandatory Drop-Down Action Row: Disable Notifications / Temporary Snooze (12h) */}
              {(onOpenDisableGuide || onSnooze12h) && (
                <div className="mt-3 pt-2.5 border-t border-slate-900/10 dark:border-white/[0.10] grid grid-cols-2 gap-2">
                  {onOpenDisableGuide && (
                    <button
                      type="button"
                      onClick={() => {
                        onDismiss(toast.id);
                        onOpenDisableGuide();
                      }}
                      data-testid={`hud-toast-disable-${toast.category}`}
                      className="min-h-[44px] px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 dark:bg-rose-500/14 dark:hover:bg-rose-500/24 border border-rose-500/30 dark:border-rose-400/35 text-rose-700 dark:text-rose-200 text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <BellOff className="w-3.5 h-3.5 shrink-0" />
                      <span>{NOTIFICATION_ACTION_DISABLE_LABEL_AR}</span>
                    </button>
                  )}
                  {onSnooze12h && (
                    <button
                      type="button"
                      onClick={onSnooze12h}
                      data-testid={`hud-toast-snooze-${toast.category}`}
                      className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-900/12 dark:border-white/[0.12] text-slate-700 dark:text-[#E2E8F0] text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <MoonStar className="w-3.5 h-3.5 shrink-0" />
                      <span>{NOTIFICATION_ACTION_SNOOZE_LABEL_AR}</span>
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          );
        })}

        {showQuickLogin && (
          <motion.form
            key="hud-quick-login-panel"
            layout
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            onSubmit={handleSubmitQuickLogin}
            noValidate
            data-testid="quick-login-panel"
            aria-label="الدخول السريع لتجديد الباقة"
            className="pointer-events-auto relative rounded-[22px] hud-toast-card border border-sky-500/45 dark:border-[#00E5FF]/50 shadow-[0_18px_40px_-14px_rgba(2,132,199,0.28)] dark:shadow-[0_0_28px_-8px_rgba(0,229,255,0.42),0_20px_42px_-16px_rgba(0,0,0,0.92)] p-3.5 sm:p-4 text-right overflow-hidden shrink-0"
          >
            {/* Cyan-to-Violet Specular Accent Strip */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-[2px] bg-gradient-to-r from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent"
            />

            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/15 border border-sky-500/35 dark:border-[#00E5FF]/45 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-white leading-tight">
                    الدخول السريع
                  </h3>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-600 dark:text-[#CBD5E1] leading-snug">
                    {activeSpeedLabel
                      ? `تجديد الباقة بالسرعة الحالية: ${activeSpeedLabel}`
                      : hasExpirationToast
                      ? 'أدخل كرتاً آخر بالسرعة الحالية لتجديد الباقة فوراً'
                      : 'أدخل رقم الكرت لتجديد الدخول بالسرعة الحالية'}
                  </p>
                </div>
              </div>

              {onCloseQuickLogin && (
                <button
                  type="button"
                  onClick={onCloseQuickLogin}
                  aria-label="إغلاق الدخول السريع"
                  data-testid="quick-login-close-btn"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-900/5 dark:bg-white/[0.06] hover:bg-slate-900/10 dark:hover:bg-white/[0.14] border border-slate-900/10 dark:border-white/[0.10] flex items-center justify-center text-slate-600 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="mt-3 space-y-2.5">
              <div>
                <label htmlFor="quick-login-voucher-input" className="sr-only">
                  رقم الكرت الجديد
                </label>
                <div
                  className={`relative rounded-2xl hud-input-chassis flex items-center px-3 min-h-[48px] transition-colors ${
                    quickError ? 'border-rose-500/80 dark:border-rose-400/80' : ''
                  }`}
                >
                  <input
                    ref={inputRef}
                    id="quick-login-voucher-input"
                    data-testid="quick-login-input"
                    type="text"
                    dir="ltr"
                    inputMode="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={isQuickLoginConnecting}
                    value={quickCode}
                    onChange={(e) => {
                      const normalized = normalizeCardInput(e.target.value, {
                        removeWhiteSpaces: true,
                        toArabicNumbers: true,
                      });
                      setQuickCode(normalized);
                      if (quickError) setQuickError(null);
                    }}
                    placeholder="أدخل رقم الكرت الجديد"
                    className="w-full bg-transparent text-base font-mono font-bold tracking-[0.06em] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 placeholder:font-sans placeholder:tracking-normal placeholder:text-sm text-center focus:outline-none disabled:opacity-60"
                  />
                  {quickCode.length > 0 && !isQuickLoginConnecting && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCode('');
                        setQuickError(null);
                        inputRef.current?.focus();
                      }}
                      aria-label="مسح رقم الكرت"
                      data-testid="quick-login-clear-btn"
                      className="min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {quickError && (
                <div
                  role="alert"
                  aria-live="polite"
                  data-testid="quick-login-error"
                  className="text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2 leading-snug"
                >
                  {quickError}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  disabled={isQuickLoginConnecting}
                  data-testid="quick-login-paste-btn"
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.07] dark:hover:bg-white/[0.13] border border-slate-900/15 dark:border-white/[0.14] text-slate-800 dark:text-slate-100 text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <ClipboardPaste className="w-4 h-4 shrink-0" />
                  <span>لصق</span>
                </button>

                <button
                  type="submit"
                  disabled={isQuickLoginConnecting}
                  data-testid="quick-login-submit-btn"
                  className="flex-1 min-h-[44px] px-4 rounded-xl hud-cta-primary text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-70"
                >
                  {isQuickLoginConnecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>جاري التجديد...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4 shrink-0" />
                      <span>تجديد الدخول</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}

