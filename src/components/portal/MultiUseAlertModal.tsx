import { motion } from 'motion/react';
import { Ban, CheckCircle2, LogOut, ShieldAlert, X } from 'lucide-react';
import type { MultiUseIncidentRecord } from '../../types/nitroFeatures';
import { toArabicBytes } from '../../utils/hotspotLogic';

interface MultiUseAlertModalProps {
  incident: MultiUseIncidentRecord | null;
  isBusy: boolean;
  onAction: (
    action: 'DISMISSED' | 'ALLOWED' | 'KICKED' | 'BLOCKED'
  ) => Promise<void> | void;
}

export function MultiUseAlertModal({
  incident,
  isBusy,
  onAction,
}: MultiUseAlertModalProps) {
  if (!incident) return null;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="تنبيه استخدام متعدد للبطاقة"
      data-testid="multi-use-alert-modal"
      className="fixed inset-0 z-[72] flex items-center justify-center bg-slate-900/55 dark:bg-[#050712]/86 nitro-safe-modal backdrop-blur-md p-3 sm:p-4"
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        className="relative w-full max-w-sm rounded-[24px] hud-glass-panel p-5 shadow-2xl space-y-4 overflow-hidden"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-amber-500/70 to-transparent"
        />

        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl bg-amber-500/15 dark:bg-amber-400/15 border border-amber-500/40 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              تنبيه الاستخدام المتعدد للبطاقة
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              يقوم المستخدم{' '}
              <span className="font-black text-amber-700 dark:text-amber-300">
                {incident.otherActorName}
              </span>{' '}
              باستخدام بطاقتك ({incident.maskedCode}) حالياً من جلسة أخرى.
            </p>
          </div>
        </div>

        {(incident.ownerBytesUsed > 0 || incident.otherBytesUsed > 0) && (
          <div className="rounded-xl hud-subpanel p-3 text-xs space-y-1 tabular-nums">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                استهلاكك: {toArabicBytes(incident.ownerBytesUsed)}
              </span>
              <span className="font-black text-purple-700 dark:text-[#C084FC]">
                {incident.ownerPercent}%
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {incident.otherActorName}: {toArabicBytes(incident.otherBytesUsed)}
              </span>
              <span className="font-black text-[#9E7835] dark:text-[#E8C98F]">
                {incident.otherPercent}%
              </span>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={isBusy}
            data-testid="multi-use-action-allow"
            onClick={() => void onAction('ALLOWED')}
            className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>السماح</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="multi-use-action-kick"
            onClick={() => void onAction('KICKED')}
            className="w-full min-h-[46px] px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>منع (تسجيل خروج)</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="multi-use-action-block"
            onClick={() => void onAction('BLOCKED')}
            className="w-full min-h-[46px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/45 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
          >
            <Ban className="w-4 h-4 shrink-0" />
            <span>حظر من البطاقة نهائياً</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="multi-use-action-dismiss"
            onClick={() => void onAction('DISMISSED')}
            className="w-full min-h-[44px] px-4 rounded-xl hud-subpanel hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4 shrink-0" />
            <span>إغلاق وحفظ للمراجعة لاحقاً</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
