import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Gift, Sparkles, X } from 'lucide-react';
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
  embedded?: boolean;
}

/** Realistic metallic gold crown rendered directly inline without a box container. */
function MetallicGoldCrown({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 20"
      fill="none"
      aria-hidden="true"
      className={`nn-gold-crown-svg shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id="nn-weekly-crown-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF4C4" />
          <stop offset="28%" stopColor="#F0CE74" />
          <stop offset="56%" stopColor="#C9983A" />
          <stop offset="82%" stopColor="#E9C362" />
          <stop offset="100%" stopColor="#9B6F23" />
        </linearGradient>
        <linearGradient id="nn-weekly-crown-band" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#9B6F23" />
          <stop offset="50%" stopColor="#FFF1BA" />
          <stop offset="100%" stopColor="#A67725" />
        </linearGradient>
      </defs>
      <path
        d="M2.2 14.8 1.2 5.4c-.08-.72.73-1.15 1.3-.7l4.3 3.45 4.45-6.6c.35-.52 1.15-.52 1.5 0l4.45 6.6 4.3-3.45c.57-.45 1.38-.02 1.3.7l-1 9.4H2.2Z"
        fill="url(#nn-weekly-crown-gold)"
        stroke="#7E5918"
        strokeWidth="0.65"
        strokeLinejoin="round"
      />
      <rect
        x="2.2"
        y="15.3"
        width="19.6"
        height="2.6"
        rx="1.1"
        fill="url(#nn-weekly-crown-band)"
        stroke="#7E5918"
        strokeWidth="0.5"
      />
      <circle cx="12" cy="1.8" r="1.25" fill="#FFF2BF" />
      <circle cx="1.6" cy="4.6" r="1" fill="#F0CE74" />
      <circle cx="22.4" cy="4.6" r="1" fill="#F0CE74" />
    </svg>
  );
}

/**
 * Compact, celebratory Weekly Winner plaque positioned directly under the
 * "Stop Google Updates" (`DataSaverModule`) button on the Home screen.
 * Displays ONLY public display name, formatted weekly consumption, and week range.
 */
export function WeeklyWinnerHomeBanner({
  showcase,
  embedded = false,
}: WeeklyWinnerHomeBannerProps) {
  if (!shouldDisplayWeeklyWinnerOnHome(showcase) || !showcase) {
    return null;
  }

  const weekLabel = formatWeekRangeLabelAr(showcase.startYmd, showcase.endYmd) || showcase.weekId;
  const isJointTie = showcase.isJointTie || showcase.winners.length > 1;
  const winnerNames = showcase.winners.map((w) => w.customerName).join(' • ');
  const topBytes = showcase.winners[0]?.totalBytes ?? 0;

  if (embedded) {
    return (
      <div className="w-full pt-3.5 pb-0.5 border-t border-slate-200/65 dark:border-white/[0.08]">
        <motion.section
          aria-label="الفائز الأسبوعي"
          data-testid="home-weekly-winner-banner"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="nn-weekly-gold-plaque relative mx-auto text-center"
        >
          <div className="flex flex-col items-center justify-center gap-1 text-center">
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs font-bold">
              <MetallicGoldCrown className="w-[16px] h-[14px] -mt-[1px]" />
              <span className="nn-gold-shimmer-text">
                {isJointTie ? 'فائزا الأسبوع المشتركان' : 'الفائز الأسبوعي'}
              </span>
              <span aria-hidden="true" className="text-slate-600/80 dark:text-slate-300/75 dark:drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]">
                ·
              </span>
              <span className="nn-gold-shimmer-text-soft font-semibold [word-spacing:0.1em]">
                {weekLabel}
              </span>
            </div>

            <p className="text-[17px] font-black tracking-[0.01em] nn-gold-shimmer-text">
              {winnerNames}
            </p>

            <p className="text-xs font-semibold flex flex-wrap items-center justify-center gap-1.5">
              <span className="nn-gold-shimmer-text-soft">الأعلى استهلاكاً</span>
              <span aria-hidden="true" className="text-slate-600/80 dark:text-slate-300/75 dark:drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]">
                ·
              </span>
              <span
                dir="ltr"
                className="nn-gold-shimmer-text tabular-nums font-extrabold tracking-[0.02em]"
              >
                {formatDataVolumeMbGb(topBytes)}
              </span>
            </p>
          </div>
        </motion.section>
      </div>
    );
  }

  return (
    <motion.section
      aria-label="الفائز الأسبوعي"
      data-testid="home-weekly-winner-banner"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="nn-weekly-gold-plaque relative overflow-hidden mt-3 mx-auto w-full max-w-md rounded-2xl px-4 py-3 text-center bg-[#EEF2F8] dark:bg-[#202431] border border-[#B68D40]/32 dark:border-[#D4AF37]/28 shadow-[-6px_-6px_14px_rgba(255,255,255,0.92),6px_8px_18px_rgba(163,177,198,0.40)] dark:shadow-[-5px_-5px_12px_rgba(255,255,255,0.03),8px_10px_22px_rgba(6,8,14,0.84)]"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-slate-400/55 dark:via-slate-200/55 to-transparent"
      />
      <div className="flex flex-col items-center justify-center gap-1 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs font-bold">
          <MetallicGoldCrown className="w-[16px] h-[14px] -mt-[1px]" />
          <span className="nn-gold-shimmer-text">
            {isJointTie ? 'فائزا الأسبوع المشتركان' : 'الفائز الأسبوعي'}
          </span>
          <span aria-hidden="true" className="text-slate-600/80 dark:text-slate-300/75 dark:drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]">
            ·
          </span>
          <span className="nn-gold-shimmer-text-soft font-semibold [word-spacing:0.1em]">
            {weekLabel}
          </span>
        </div>

        <p className="text-[17px] font-black tracking-[0.01em] nn-gold-shimmer-text">
          {winnerNames}
        </p>

        <p className="text-xs font-semibold flex flex-wrap items-center justify-center gap-1.5">
          <span className="nn-gold-shimmer-text-soft">الأعلى استهلاكاً</span>
          <span aria-hidden="true" className="text-slate-600/80 dark:text-slate-300/75 dark:drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]">
            ·
          </span>
          <span
            dir="ltr"
            className="nn-gold-shimmer-text tabular-nums font-extrabold tracking-[0.02em]"
          >
            {formatDataVolumeMbGb(topBytes)}
          </span>
        </p>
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
            className="w-10 h-10 rounded-xl bg-[#D4B274]/12 border border-[#D4B274]/22 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0"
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
