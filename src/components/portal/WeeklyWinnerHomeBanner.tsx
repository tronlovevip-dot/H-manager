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
      className="relative mt-2.5 mx-auto w-full max-w-md rounded-2xl hud-glass-panel nn-membership-card px-4 py-3 overflow-hidden"
    >
      <span aria-hidden="true" className="nn-hairline-top-gold" />
      <div className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="w-10 h-10 rounded-xl bg-[#D4B274]/16 border border-[#D4B274]/42 flex items-center justify-center shrink-0 text-[#9E7835] dark:text-[#E8C98F]"
        >
          <Trophy className="w-5 h-5" strokeWidth={2.2} />
        </div>

        <div className="min-w-0 flex-1 text-right">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#9E7835] dark:text-[#E8C98F]">
            <span>{isJointTie ? 'فائزا الأسبوع المشتركان' : 'الفائز الأسبوعي'}</span>
            <span aria-hidden="true" className="text-slate-400 dark:text-[#7E8799]">
              ·
            </span>
            <span className="text-slate-500 dark:text-[#9AA3B5] font-medium truncate">
              {weekLabel}
            </span>
          </div>

          <p className="mt-0.5 text-sm font-black text-slate-900 dark:text-[#F6F8FC] truncate">
            {winnerNames}
          </p>

          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#9AA3B5] flex items-center gap-1.5">
            <span>الأعلى استهلاكاً</span>
            <span aria-hidden="true">·</span>
            <span
              dir="ltr"
              className="font-mono tabular-nums font-extrabold text-[#9E7835] dark:text-[#E8C98F]"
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
      className="relative mt-2.5 mx-auto w-full max-w-md rounded-2xl hud-glass-panel nn-membership-card p-4 overflow-hidden"
    >
      <span aria-hidden="true" className="nn-hairline-top-gold" />
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            aria-hidden="true"
            className="w-10 h-10 rounded-xl bg-[#D4B274]/18 border border-[#D4B274]/45 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0"
          >
            <Gift className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 text-right">
            <p className="text-xs font-black text-[#9E7835] dark:text-[#E8C98F] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>تهانينا! فزت بجائزة الفائز الأسبوعي</span>
            </p>
            <p className="text-[11px] text-slate-600 dark:text-[#9AA3B5] truncate mt-0.5">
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
          className="min-w-[40px] min-h-[40px] rounded-xl nn-header-chip flex items-center justify-center text-slate-500 dark:text-[#9AA3B5] hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl nn-surface-midnight px-3.5 py-2.5">
        <span className="text-[11px] font-bold text-slate-500 dark:text-[#9AA3B5]">
          كود الجائزة
        </span>
        <span
          dir="ltr"
          className="font-mono tabular-nums text-base font-black tracking-wider text-slate-900 dark:text-[#E8C98F] select-all"
        >
          {delivery.prizeCode}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] rounded-xl nn-btn-secondary text-xs font-extrabold px-3 py-2 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-emerald-600 dark:text-[#2FE3A7]" />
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
          className="min-h-[44px] rounded-xl nn-btn-gold text-xs font-black px-3 py-2 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>استخدام الكرت الآن</span>
        </button>
      </div>
    </motion.section>
  );
}
