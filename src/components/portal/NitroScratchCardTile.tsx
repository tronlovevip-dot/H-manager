import { memo, useId, type CSSProperties } from 'react';
import { CheckCircle2, Clock, Gift } from 'lucide-react';
import type { NitroScratchCardPublicView } from '../../types/nitroFeatures';
import {
  buildLossShatterShards,
  type NitroEffectsPerformanceProfile,
} from '../../utils/nitroScratchCanvasLogic';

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
  const foilGradId = `foil-${uidPrefix}`;
  const shadowGradId = `shadow-${uidPrefix}`;
  const cyanGemId = `cgem-${uidPrefix}`;
  const purpleGemId = `pgem-${uidPrefix}`;
  const goldGradId = `gold-${uidPrefix}`;

  // 1. Transient luminous shard disintegration (strictly after closing a LOSS card)
  if (isShattering) {
    const shards = buildLossShatterShards(perf.shatterShardCount);
    return (
      <div
        data-testid={`nitro-card-shattering-${card.cardIndex}`}
        aria-live="polite"
        className="relative aspect-[10/9] sm:aspect-[5/4] rounded-2xl overflow-visible select-none pointer-events-none"
      >
        <div className="absolute inset-0 rounded-2xl border border-teal-400/25 bg-[#120829]/40 opacity-30 transition-opacity duration-500" />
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

  // 2. Permanently vanished slot after a LOSS card disintegrated
  if (
    card.status === 'REVEALED' &&
    card.outcome === 'LOSS' &&
    isDisintegrated
  ) {
    return (
      <div
        data-testid={`nitro-card-spent-${card.cardIndex}`}
        aria-label={`البطاقة ${slotNumber} تم كشطها — حظ أوفر`}
        className="relative aspect-[10/9] sm:aspect-[5/4] rounded-2xl border border-dashed border-slate-400/25 dark:border-teal-400/20 bg-slate-900/[0.04] dark:bg-[#0D0B1E]/50 flex flex-col items-center justify-center p-2 text-center select-none"
      >
        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400/80">
          تم كشطها
        </span>
        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5">
          حظ أوفر
        </span>
      </div>
    );
  }

  // 3. Revealed WIN or PENDING_STOCK card (stays cleanly viewable, never re-scratchable)
  if (card.status === 'REVEALED' && card.isWinner) {
    const isDelivered = card.outcome === 'WIN' && Boolean(card.prizeCode);
    return (
      <button
        type="button"
        data-testid={`nitro-card-won-${card.cardIndex}`}
        onClick={() => onInspectWonCard(card)}
        className={`relative aspect-[10/9] sm:aspect-[5/4] w-full rounded-2xl p-2 flex flex-col items-center justify-between text-center overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          isDelivered
            ? 'bg-gradient-to-br from-[#174A57] via-[#262359] to-[#4B1F82] border-[1.5px] border-amber-400/80 shadow-[0_0_22px_-6px_rgba(251,191,36,0.55)]'
            : 'bg-gradient-to-br from-[#174A57] via-[#262359] to-[#4B1F82] border-[1.5px] border-teal-400/75 shadow-[0_0_20px_-6px_rgba(45,212,191,0.45)]'
        }`}
      >
        <div className="w-full flex items-center justify-between text-[9px] font-black tracking-wider text-amber-300/95">
          <span dir="ltr">NITRO</span>
          {isDelivered ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-teal-300 shrink-0" />
          )}
        </div>

        <div className="flex flex-col items-center gap-0.5 my-auto min-w-0 w-full">
          <span
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center ${
              isDelivered
                ? 'bg-amber-400/18 text-amber-300 border border-amber-300/45'
                : 'bg-teal-400/15 text-teal-300 border border-teal-300/40'
            }`}
          >
            <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </span>
          <span className="text-[9.5px] sm:text-[11px] font-black text-white leading-tight truncate max-w-full">
            {card.prizeProfile || 'جائزة نيترو'}
          </span>
          {isDelivered && card.maskedPrizeCode ? (
            <span
              dir="ltr"
              className="text-[8.5px] sm:text-[10px] font-mono font-bold text-amber-200 tracking-tight whitespace-nowrap truncate max-w-full"
            >
              {card.maskedPrizeCode}
            </span>
          ) : (
            <span className="text-[9px] font-bold text-teal-200/90">
              محفوظة للتسليم
            </span>
          )}
        </div>

        <span className="text-[9px] font-extrabold text-amber-200/95">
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
        className="relative aspect-[10/9] sm:aspect-[5/4] rounded-2xl border border-dashed border-slate-400/25 dark:border-teal-400/20 bg-slate-900/[0.04] dark:bg-[#0D0B1E]/50 flex flex-col items-center justify-center p-2 text-center select-none"
      >
        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400/80">
          تم كشطها
        </span>
        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5">
          حظ أوفر
        </span>
      </div>
    );
  }

  // 5. HIDDEN Card: authentic NITRO Scratch Card adopting the example's visual style
  //    (mint-teal -> indigo -> neon-violet glass body, brushed silver metallic scratch foil
  //     with a sleek curled peel corner, NITRO signal emblem, and glowing neon teal CTA capsule)
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={`nitro-card-hidden-${card.cardIndex}`}
      aria-label={`بطاقة نيترو رقم ${slotNumber} — اضغط للاختيار والكشط`}
      onClick={() => onSelectCard(card.cardId)}
      className={`nitro-card-shell nitro-card-shell-interactive relative aspect-[10/9] sm:aspect-[5/4] w-full rounded-2xl p-1.5 sm:p-2.5 flex flex-col justify-between overflow-hidden select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
        disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {/* Top specular glass rim highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-3 top-0 h-[1.5px] bg-gradient-to-r from-teal-200/85 via-white/75 to-violet-300/60"
      />

      {/* Ambient Orbital & Brushed Silver Scratch Foil Panel (authentic NITRO design) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 200 160"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <defs>
          <linearGradient id={foilGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="22%" stopColor="#CBD5E1" />
            <stop offset="48%" stopColor="#94A3B8" />
            <stop offset="74%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>
          <linearGradient id={shadowGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(15, 23, 42, 0.55)" />
            <stop offset="100%" stopColor="rgba(15, 23, 42, 0)" />
          </linearGradient>
          <linearGradient id={cyanGemId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
          <linearGradient id={purpleGemId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
          <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#99F6E4" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#A855F7" stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Subtle cosmic orbital ellipse curves around card background */}
        <ellipse
          cx="100"
          cy="82"
          rx="108"
          ry="44"
          transform="rotate(-14 100 82)"
          fill="none"
          stroke={`url(#${cyanGemId})`}
          strokeOpacity="0.32"
          strokeWidth="1.2"
        />
        <circle cx="28" cy="36" r="1.4" fill="#99F6E4" opacity="0.65" />
        <circle cx="174" cy="112" r="1.5" fill="#DDD6FE" opacity="0.7" />

        {/* Central Brushed Metallic Silver Scratch Zone with subtle top-right curled corner */}
        <rect
          x="18"
          y="39"
          width="164"
          height="66"
          rx="12"
          fill={`url(#${shadowGradId})`}
          transform="translate(2, 4)"
        />
        <path
          d="M 30,38 L 154,38 L 182,62 L 182,92 Q 182,104 170,104 L 30,104 Q 18,104 18,92 L 18,50 Q 18,38 30,38 Z"
          fill={`url(#${foilGradId})`}
          stroke="rgba(255,255,255,0.72)"
          strokeWidth="0.9"
        />

        {/* Fine diagonal metallic foil grain */}
        <path
          d="M 28,96 L 68,42 M 48,100 L 92,42 M 70,100 L 114,42 M 92,100 L 136,42 M 114,100 L 156,44 M 136,100 L 172,56"
          stroke="rgba(15, 23, 42, 0.14)"
          strokeWidth="1.2"
        />
        <path
          d="M 36,98 L 76,44 M 80,98 L 122,44 M 124,98 L 164,48"
          stroke="rgba(255, 255, 255, 0.52)"
          strokeWidth="1.1"
        />

        {/* Peeling corner curl revealing mysterious NITRO teal-violet glow underneath */}
        <path
          d="M 154,38 L 182,38 Q 182,38 182,50 L 182,62 Z"
          fill={`url(#${goldGradId})`}
          opacity="0.78"
        />
        <path
          d="M 154,38 Q 158,56 182,62 Q 164,58 154,38 Z"
          fill={`url(#${purpleGemId})`}
          stroke="rgba(255,255,255,0.85)"
          strokeWidth="0.7"
        />

        {/* Etched NITRO Lightning / Hotspot Signal Mark in center of foil */}
        <g transform="translate(100, 71)">
          <path
            d="M -22,-6 A 24,24 0 0,1 22,-6"
            fill="none"
            stroke="rgba(15, 23, 42, 0.25)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M -14,-1 A 15,15 0 0,1 14,-1"
            fill="none"
            stroke="rgba(15, 23, 42, 0.28)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <polygon
            points="2,-14 -8,2 -1,2 -4,14 9,-2 2,-2"
            fill="rgba(15, 23, 42, 0.36)"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
        </g>
      </svg>

      {/* Subtle animated silver sheen sweep */}
      {perf.enableShimmer && (
        <span
          aria-hidden="true"
          className="nitro-foil-sheen-sweep pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 opacity-35"
        />
      )}

      {/* Top row: crisp NITRO monogram + card number */}
      <div className="relative z-10 w-full flex items-center justify-between gap-1 px-0.5">
        <span
          dir="ltr"
          className="text-[8.5px] sm:text-[10px] font-black tracking-[0.14em] text-white/95 drop-shadow-[0_1px_5px_rgba(0,0,0,0.85)]"
        >
          NITRO
        </span>
        <span className="text-[8.5px] sm:text-[9.5px] font-mono font-bold text-teal-100 tabular-nums drop-shadow-[0_1px_5px_rgba(0,0,0,0.85)]">
          #{slotNumber}
        </span>
      </div>

      {/* Bottom centered Neon Glowing Arabic CTA capsule matching reference glow */}
      <div className="relative z-10 w-full flex items-center justify-center pb-0.5">
        <span className="nitro-scratch-pill-glow inline-flex items-center justify-center px-3 py-0.5 sm:px-4 sm:py-1 rounded-full">
          <span className="text-[9.5px] sm:text-[11px] font-black text-white whitespace-nowrap drop-shadow-[0_0_8px_rgba(94,234,212,0.85)]">
            اكشط واربح
          </span>
        </span>
      </div>
    </button>
  );
});
