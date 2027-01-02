import { memo, useId, type CSSProperties } from 'react';
import { CheckCircle2, Clock, Gift } from 'lucide-react';
import type { NitroScratchCardPublicView } from '../../types/nitroFeatures';
import {
  buildLossShatterShards,
  type NitroEffectsPerformanceProfile,
} from '../../utils/nitroScratchCanvasLogic';
import { NitroCardsBrandLogo } from './NitroCardsBrandLogo';

export interface NitroScratchCardTileProps {
  card: NitroScratchCardPublicView;
  slotNumber: number; // 1..6
  disabled: boolean;
  isShattering: boolean;
  isDisintegrated: boolean;
  perf: NitroEffectsPerformanceProfile;
  onSelectCard: (cardId: string) => void;
  onInspectWonCard: (card: Extract<NitroScratchCardPublicView, { status: 'REVEALED' }>) => void;
}

export const NitroScratchCardTile = memo(function NitroScratchCardTile({
  card,
  slotNumber,
  disabled,
  isShattering,
  isDisintegrated,
  perf,
  onSelectCard,
  onInspectWonCard,
}: NitroScratchCardTileProps) {
  const uidPrefix = useId().replace(/:/g, '');
  const ringGradId = `ring-${uidPrefix}`;
  const crestGradId = `crest-${uidPrefix}`;
  const boltGradId = `bolt-${uidPrefix}`;

  // 1. Preserved Dissolve & Luminous Shard Disintegration («انميشن التلاشي» after closing a LOSS card)
  if (isShattering) {
    const shards = buildLossShatterShards(perf.shatterShardCount);
    return (
      <div
        data-testid={`nitro-card-shattering-${card.cardIndex}`}
        aria-live="polite"
        className="relative aspect-[4/5] min-h-[132px] sm:min-h-[168px] w-full rounded-2xl overflow-visible select-none pointer-events-none"
      >
        <div className="nitro-card-dissolve-fade nitro-card-shell absolute inset-0 rounded-2xl border border-purple-300/35" />
        {shards.map((shard) => (
          <span
            key={shard.id}
            className="nitro-loss-shard absolute block rounded-[3px]"
            style={
              {
                left: `${shard.startXPercent}%`,
                top: `${shard.startYPercent}%`,
                width: `${shard.sizePx}px`,
                height: `${shard.sizePx}px`,
                backgroundColor: shard.color,
                boxShadow: `0 0 10px ${shard.color}`,
                animationDelay: `${shard.delayMs}ms`,
                '--shard-dx': `${shard.dxPx}px`,
                '--shard-dy': `${shard.dyPx}px`,
                '--shard-rot': `${shard.rotateDeg}deg`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    );
  }

  // 2. Permanently dissolved slot after a LOSS card faded out
  if (
    card.status === 'REVEALED' &&
    card.outcome === 'LOSS' &&
    isDisintegrated
  ) {
    return (
      <div
        data-testid={`nitro-card-spent-${card.cardIndex}`}
        aria-label={`البطاقة ${slotNumber} تم فتحها — حظ أوفر`}
        className="relative aspect-[4/5] min-h-[132px] sm:min-h-[168px] w-full rounded-2xl border border-dashed border-slate-400/25 dark:border-purple-400/20 bg-slate-900/[0.04] dark:bg-[#0B0D1F]/55 flex flex-col items-center justify-center p-2 text-center select-none"
      >
        <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400/80">
          تم فتحها
        </span>
        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5">
          حظ أوفر
        </span>
      </div>
    );
  }

  // 3. Revealed WIN or PENDING_STOCK card (stays cleanly viewable, never re-playable)
  if (card.status === 'REVEALED' && card.isWinner) {
    const isDelivered = card.outcome === 'WIN' && Boolean(card.prizeCode);
    return (
      <button
        type="button"
        data-testid={`nitro-card-won-${card.cardIndex}`}
        onClick={() => onInspectWonCard(card)}
        className={`relative aspect-[4/5] min-h-[132px] sm:min-h-[168px] w-full rounded-2xl p-2.5 flex flex-col items-center justify-between text-center overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-transform duration-200 hover:-translate-y-0.5 ${
          isDelivered
            ? 'bg-gradient-to-br from-[#143B4B] via-[#1E1B4B] to-[#3F1973] border-[1.5px] border-amber-400/80 shadow-[0_0_24px_-6px_rgba(251,191,36,0.55)]'
            : 'bg-gradient-to-br from-[#143B4B] via-[#1E1B4B] to-[#3F1973] border-[1.5px] border-purple-400/75 shadow-[0_0_22px_-6px_rgba(192,132,252,0.48)]'
        }`}
      >
        <div className="w-full flex items-center justify-between gap-1 text-[9px] font-black tracking-wider text-amber-300/95">
          <NitroCardsBrandLogo size="card" />
          {isDelivered ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-purple-300 shrink-0" />
          )}
        </div>

        <div className="flex flex-col items-center gap-1 my-auto min-w-0 w-full">
          <span
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center ${
              isDelivered
                ? 'bg-amber-400/18 text-amber-300 border border-amber-300/45'
                : 'bg-purple-400/15 text-purple-300 border border-purple-300/40'
            }`}
          >
            <Gift className="w-4 h-4" />
          </span>
          <span className="text-[10px] sm:text-[11px] font-black text-white leading-tight truncate max-w-full">
            {card.prizeProfile || 'جائزة نيترو'}
          </span>
          {isDelivered && card.maskedPrizeCode ? (
            <span
              dir="ltr"
              className="text-[9px] sm:text-[10px] font-mono font-bold text-amber-200 tracking-tight whitespace-nowrap truncate max-w-full"
            >
              {card.maskedPrizeCode}
            </span>
          ) : (
            <span className="text-[9px] font-bold text-purple-200/90">
              محفوظة للتسليم
            </span>
          )}
        </div>

        <span className="text-[9.5px] font-extrabold text-amber-200/95 whitespace-nowrap">
          {isDelivered ? 'عرض الكود' : 'التفاصيل'}
        </span>
      </button>
    );
  }

  // 4. Revealed LOSS fallback slot
  if (card.status === 'REVEALED' && card.outcome === 'LOSS') {
    return (
      <div
        data-testid={`nitro-card-loss-${card.cardIndex}`}
        className="relative aspect-[4/5] min-h-[132px] sm:min-h-[168px] w-full rounded-2xl border border-dashed border-slate-400/25 dark:border-purple-400/20 bg-slate-900/[0.04] dark:bg-[#0B0D1F]/55 flex flex-col items-center justify-center p-2 text-center select-none"
      >
        <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400/80">
          تم فتحها
        </span>
        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5">
          حظ أوفر
        </span>
      </div>
    );
  }

  // 5. HIDDEN Card: Redesigned Luxury 3D NITRO Vault Collector Card
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={`nitro-card-hidden-${card.cardIndex}`}
      aria-label={`بطاقة نيترو رقم ${slotNumber} — اضغط للاختيار والكشف`}
      onClick={() => onSelectCard(card.cardId)}
      className={`nitro-card-shell nitro-card-shell-interactive relative aspect-[4/5] min-h-[132px] sm:min-h-[168px] w-full rounded-2xl p-2 sm:p-2.5 flex flex-col justify-between overflow-hidden select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300 ${
        disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {/* Top specular glass rim highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-3 top-0 h-[1.5px] bg-gradient-to-r from-[#C084FC]/80 via-white/70 to-[#D4B274]/70"
      />

      {/* Precision Geometric Collector Frame + Central NITRO Prism Emblem */}
      <svg
        aria-hidden="true"
        viewBox="0 0 180 225"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <defs>
          <linearGradient id={ringGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#C084FC" stopOpacity="0.92" />
            <stop offset="50%" stopColor="#D8B4FE" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#D4B274" stopOpacity="0.92" />
          </linearGradient>
          <radialGradient id={crestGradId} cx="50%" cy="46%" r="50%">
            <stop offset="0%" stopColor="#C084FC" stopOpacity="0.28" />
            <stop offset="60%" stopColor="#7C3AED" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#05070B" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={boltGradId} x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="50%" stopColor="#C084FC" />
            <stop offset="100%" stopColor="#E8C98F" />
          </linearGradient>
        </defs>

        {/* Fine inner chamfered border frame */}
        <rect
          x="10"
          y="10"
          width="160"
          height="205"
          rx="14"
          fill="none"
          stroke={`url(#${ringGradId})`}
          strokeOpacity="0.28"
          strokeWidth="1"
        />

        {/* Corner precision brackets */}
        <path
          d="M 18 32 L 18 20 Q 18 18 20 18 L 32 18 M 148 18 L 160 18 Q 162 18 162 20 L 162 32 M 18 193 L 18 205 Q 18 207 20 207 L 32 207 M 148 207 L 160 207 Q 162 207 162 205 L 162 193"
          fill="none"
          stroke="rgba(165, 243, 252, 0.45)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Ambient central radial energy halo */}
        <circle cx="90" cy="108" r="64" fill={`url(#${crestGradId})`} />

        {/* Faceted outer diamond + orbital ring */}
        <polygon
          points="90,52 138,108 90,164 42,108"
          fill="rgba(15, 23, 42, 0.36)"
          stroke={`url(#${ringGradId})`}
          strokeOpacity="0.58"
          strokeWidth="1.35"
        />
        <circle
          cx="90"
          cy="108"
          r="34"
          fill="rgba(9, 13, 34, 0.72)"
          stroke={`url(#${ringGradId})`}
          strokeWidth="1.5"
        />
        <circle
          cx="90"
          cy="108"
          r="27"
          fill="none"
          stroke="rgba(255, 255, 255, 0.16)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Crisp NITRO Lightning Emblem */}
        <polygon
          points="94,88 76,111 89,111 84,129 104,105 91,105"
          fill={`url(#${boltGradId})`}
          stroke="rgba(255, 255, 255, 0.75)"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      </svg>

      {/* Subtle holographic sheen sweep */}
      {perf.enableShimmer && (
        <span
          aria-hidden="true"
          className="nitro-foil-sheen-sweep pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 opacity-30"
        />
      )}

      {/* Top row: crisp NITRO brand logo + tabular slot index */}
      <div className="relative z-10 w-full flex items-center justify-between gap-1 px-1 pt-0.5">
        <NitroCardsBrandLogo size="card" />
        <span className="text-[8.5px] sm:text-[9.5px] font-mono font-bold text-[#E8C98F]/90 tabular-nums drop-shadow-[0_1px_5px_rgba(0,0,0,0.85)]">
          #{slotNumber}
        </span>
      </div>

      {/* Bottom centered crisp single-line action label */}
      <div className="relative z-10 w-full flex items-center justify-center pb-1">
        <span className="nitro-vault-cta-chip inline-flex items-center justify-center px-2.5 py-0.5 sm:px-3.5 sm:py-1 rounded-lg">
          <span className="text-[9.5px] sm:text-[11px] font-black text-white whitespace-nowrap">
            اختر البطاقة
          </span>
        </span>
      </div>
    </button>
  );
});
