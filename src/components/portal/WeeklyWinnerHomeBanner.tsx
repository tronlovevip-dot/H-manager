import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Gift, Sparkles, Trophy, X } from 'lucide-react';
import type {
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerShowcaseConfig,
} from '../../types/nitroFeatures';
import { formatDataVolumeMbGb } from '../../utils/topConsumersLogic';
import {
  formatWeekRangeLabelAr,
  shouldDisplayWeeklyWinnerOnHome,
} from '../../utils/weeklyWinnerRewardsLogic';
import { AndroidBridge } from '../../utils/androidBridge';

interface WeeklyWinnerHomeBannerProps {
  showcase: WeeklyWinnerShowcaseConfig | null | undefined;
}

/**
 * Compact, celebratory Weekly Winner card positioned directly under the
 * "Stop Google Updates" (`DataSaverModule`) button on the Home screen.
 * Displays ONLY public display name, formatted weekly consumption, and week range.
 */
export function WeeklyWinnerHomeBanner({ showcase }: WeeklyWinnerHomeBannerProps) {
  if (!shouldDisplayWeeklyWinnerOnHome(showcase) || !showcase) {
    return null;
  }

  const weekLabel = formatWeekRangeLabelAr(showcase.startYmd, showcase.endYmd) || showcase.weekId;
  const isJointTie = showcase.isJointTie || showcase.winners.length > 1;
  const winnerNames = showcase.winners.map((w) => w.customerName).join(' • ');
  const topBytes = showcase.winners[0]?.totalBytes ?? 0;

  return (
    <motion.section
      aria-label="الفائز الأسبوعي"
      data-testid="home-weekly-winner-banner"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="mt-2.5 mx-auto w-full max-w-md rounded-2xl border border-amber-500/35 dark:border-amber-400/30 bg-white/90 dark:bg-[#0D1326]/85 backdrop-blur-md px-4 py-3 shadow-sm dark:shadow-[0_12px_28px_-14px_rgba(245,158,11,0.38)]"
    >
      <div className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="w-10 h-10 rounded-xl bg-amber-500/15 dark:bg-amber-400/15 border border-amber-500/35 dark:border-amber-400/35 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-300"
        >
          <Trophy className="w-5 h-5" strokeWidth={2.2} />
        </div>

        <div className="min-w-0 flex-1 text-right">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
            <span>{isJointTie ? 'فائزا الأسبوع المشتركان' : 'الفائز الأسبوعي'}</span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
              ·
            </span>
            <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
              {weekLabel}
            </span>
          </div>

          <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-white truncate">
            {winnerNames}
          </p>

          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <span>الأعلى استهلاكاً</span>
            <span aria-hidden="true">·</span>
            <span
              dir="ltr"
              className="font-mono tabular-nums font-extrabold text-amber-700 dark:text-amber-300"
            >
              {formatDataVolumeMbGb(topBytes)}
            </span>
          </p>
        </div>
      </div>
    </motion.section>
  );
}

interface WinnerPrizeNoticeCardProps {
  delivery: WeeklyWinnerDeliveryRecord;
  onUsePrizeCode: (code: string) => void;
  onAcknowledge: (deliveryId: string) => Promise<void> | void;
}

/**
 * Private celebratory card rendered ONLY for the winning subscriber when an
 * automatic weekly prize code has been delivered to their account.
 */
export function WinnerPrizeNoticeCard({
  delivery,
  onUsePrizeCode,
  onAcknowledge,
}: WinnerPrizeNoticeCardProps) {
  const [copied, setCopied] = useState(false);
  const [ackBusy, setAckBusy] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(delivery.prizeCode);
    } catch {
      // Fallback ignored if clipboard blocked
    }
    AndroidBridge.haptic('success');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function handleAck() {
    if (ackBusy) return;
    setAckBusy(true);
    try {
      await onAcknowledge(delivery.deliveryId);
    } finally {
      setAckBusy(false);
    }
  }

  const weekLabel =
    formatWeekRangeLabelAr(delivery.startYmd, delivery.endYmd) || delivery.weekId;

  return (
    <motion.section
      aria-label="جائزة الفائز الأسبوعي"
      data-testid="winner-prize-delivery-card"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="mt-2.5 mx-auto w-full max-w-md rounded-2xl border border-emerald-500/40 dark:border-emerald-400/35 bg-white/95 dark:bg-[#0B1722]/90 backdrop-blur-md p-4 shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            aria-hidden="true"
            className="w-10 h-10 rounded-xl bg-emerald-500/15 dark:bg-emerald-400/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0"
          >
            <Gift className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 text-right">
            <p className="text-xs font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>تهانينا! فزت بجائزة الفائز الأسبوعي</span>
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
              {delivery.giftLabel} · {weekLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleAck}
          disabled={ackBusy}
          aria-label="تم الاستلام وإغلاق الإشعار"
          title="تم الاستلام"
          className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30 px-3.5 py-2.5">
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
          كود الجائزة
        </span>
        <span
          dir="ltr"
          className="font-mono tabular-nums text-base font-black tracking-wider text-slate-900 dark:text-emerald-300 select-all"
        >
          {delivery.prizeCode}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.06] text-slate-800 dark:text-slate-100 text-xs font-extrabold px-3 py-2 flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>تم النسخ</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              <span>نسخ الكود</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            AndroidBridge.haptic('success');
            onUsePrizeCode(delivery.prizeCode);
          }}
          className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-black px-3 py-2 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <span>استخدام الكرت الآن</span>
        </button>
      </div>
    </motion.section>
  );
}
