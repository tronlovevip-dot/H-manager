import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Flame,
  X,
} from 'lucide-react';
import type { HudToastItem } from '../../utils/hudThemeLogic';

interface HudToastStackProps {
  toasts: HudToastItem[];
  onDismiss: (id: string) => void;
  onActionClick?: (toast: HudToastItem) => void;
}

export function HudToastStack({
  toasts,
  onDismiss,
  onActionClick,
}: HudToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      dir="rtl"
      role="region"
      aria-label="تنبيهات النظام والرصيد"
      data-testid="hud-toast-stack"
      className="fixed nitro-safe-fixed-top left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-20px)] max-w-[440px] flex flex-col gap-2 pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const isCritical = toast.severity === 'critical';
          const isSuccess = toast.severity === 'success';

          const cardSeverityClass = isCritical
            ? 'hud-toast-critical'
            : isSuccess
            ? 'hud-toast-success'
            : 'hud-toast-warning';

          const badgeColorClass = isCritical
            ? 'bg-rose-500/12 dark:bg-rose-500/20 border-rose-500/35 dark:border-rose-400/50 text-rose-700 dark:text-rose-200'
            : isSuccess
            ? 'bg-emerald-500/12 dark:bg-emerald-500/20 border-emerald-500/35 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-200'
            : 'bg-violet-500/12 dark:bg-[#8B5CF6]/25 border-violet-500/35 dark:border-[#C084FC]/55 text-violet-700 dark:text-[#E9D5FF]';

          const iconBoxClass = isCritical
            ? 'bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/40 dark:border-rose-400/55 text-rose-600 dark:text-rose-300 shadow-[0_0_14px_rgba(225,29,72,0.22)] dark:shadow-[0_0_16px_rgba(244,63,94,0.45)]'
            : isSuccess
            ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/40 dark:border-emerald-400/55 text-emerald-600 dark:text-emerald-300 shadow-[0_0_14px_rgba(5,150,105,0.22)] dark:shadow-[0_0_16px_rgba(16,185,129,0.45)]'
            : 'bg-violet-500/15 dark:bg-[#7C3AED]/25 border-violet-500/40 dark:border-[#C084FC]/55 text-violet-600 dark:text-[#E9D5FF] shadow-[0_0_14px_rgba(109,40,217,0.22)] dark:shadow-[0_0_16px_rgba(168,85,247,0.48)]';

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              role="alert"
              aria-live="assertive"
              data-testid={`hud-toast-${toast.category}`}
              className={`pointer-events-auto rounded-[22px] hud-toast-card ${cardSeverityClass} p-3.5 text-right`}
            >
              {/* Top Neon Specular Hairline */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-8 top-0 h-px ${
                  isCritical
                    ? 'bg-gradient-to-r from-transparent via-rose-500 dark:via-rose-400 to-transparent'
                    : isSuccess
                    ? 'bg-gradient-to-r from-transparent via-emerald-500 dark:via-emerald-400 to-transparent'
                    : 'hud-top-hairline'
                }`}
              />

              <div className="flex items-start gap-3">
                {/* Neon Alert Icon Orb */}
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxClass}`}
                >
                  {toast.category === 'QUOTA_EXHAUSTED' ? (
                    <Flame className="w-5 h-5" />
                  ) : toast.category === 'TIME_EXPIRING' ||
                    toast.category === 'TIME_EXPIRED' ? (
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
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[9px] font-mono font-bold tracking-wider ${badgeColorClass}`}
                    >
                      {toast.badgeEn}
                    </span>

                    {toast.metricBadge && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.12] text-[9.5px] font-mono font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {toast.metricBadge}
                      </span>
                    )}
                  </div>

                  <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-snug">
                    {toast.titleAr}
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
                    {toast.messageAr}
                  </p>

                  {toast.actionLabelAr && onActionClick && (
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onActionClick(toast)}
                        data-testid={`hud-toast-action-${toast.category}`}
                        className={`min-h-[32px] px-3 py-1 rounded-xl text-[10.5px] font-extrabold cursor-pointer transition-all ${
                          isCritical
                            ? 'bg-rose-600/15 dark:bg-rose-500/25 border border-rose-500/45 dark:border-rose-400/60 text-rose-700 dark:text-rose-100 hover:bg-rose-600/25 dark:hover:bg-rose-500/35'
                            : 'bg-violet-600/15 dark:bg-[#7C3AED]/30 border border-violet-500/45 dark:border-[#C084FC]/65 text-violet-800 dark:text-white hover:bg-violet-600/25 dark:hover:bg-[#7C3AED]/45'
                        }`}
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
                  className="min-w-[32px] min-h-[32px] rounded-xl bg-slate-900/5 dark:bg-white/[0.05] hover:bg-slate-900/10 dark:hover:bg-white/[0.12] border border-slate-900/10 dark:border-white/[0.10] flex items-center justify-center text-slate-500 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
