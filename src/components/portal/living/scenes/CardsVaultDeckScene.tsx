import { useId } from 'react';
import type { OpticalSceneContext } from '../NitroLivingLayer';

/**
 * Motif 2 — "بطائق نيترو": Layered Titanium Foil Deck.
 * Three precision-aligned metallic glass cards floating in the upper-left corner,
 * with delicate holographic foil sweep and smooth wallet fan-out on hover/press.
 * Zero static text/numbers, zero cartoons, zero collision with right-aligned Arabic content.
 */
export interface CardsVaultDeckSceneProps extends OpticalSceneContext {
  variant?: 'scene' | 'icon';
}

export function CardsVaultDeckScene({
  isHovered,
  isPressed,
  isPulsing,
  isPaused,
  prefersReducedMotion,
  variant = 'scene',
}: CardsVaultDeckSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const active = isHovered || isPressed || isPulsing;
  const isIcon = variant === 'icon';

  return (
    <div
      data-testid={isIcon ? 'interactive-icon-nitro-cards' : undefined}
      className={
        isIcon
          ? `nitro-icon-slot nitro-optical-cards nitro-icon-cards ${
              active ? 'nitro-motif-active' : ''
            } ${isPaused ? 'nitro-optical-paused' : ''} ${
              prefersReducedMotion ? 'nitro-optical-reduced' : ''
            }`
          : `nitro-motif-anchor nitro-motif-cards ${
              active ? 'nitro-motif-active' : ''
            }`
      }
    >
      {/* Subtle circular halo behind the titanium deck */}
      <svg
        viewBox="0 0 140 120"
        fill="none"
        className="w-full h-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`cards-halo-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.28" />
            <stop offset="65%" stopColor="var(--opt-secondary)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={isIcon ? '70' : '66'} cy={isIcon ? '60' : '58'} r={isIcon ? '54' : '56'} fill={`url(#cards-halo-${uid})`} />
        <circle
          cx={isIcon ? '70' : '66'}
          cy={isIcon ? '60' : '58'}
          r={isIcon ? '48' : '48'}
          stroke="var(--opt-primary)"
          strokeOpacity={isIcon ? '0.24' : '0.14'}
          strokeWidth="1"
          strokeDasharray="4 6"
          className="nitro-opt-spin-slow"
        />
      </svg>

      {/* Precision 3-card metallic fan deck */}
      <div className={isIcon ? 'nitro-vault-deck nitro-vault-deck-icon' : 'nitro-vault-deck'}>
        {/* Back Card — Structural Violet Titanium */}
        <div className="nitro-vault-card nitro-vault-card-back">
          <svg viewBox="0 0 64 90" fill="none" className="w-full h-full">
            <defs>
              <linearGradient id={`vc-b-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--opt-secondary)" stopOpacity="0.55" />
                <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0.18" />
              </linearGradient>
            </defs>
            <rect
              x="1"
              y="1"
              width="62"
              height="88"
              rx="10"
              fill="var(--opt-card-back-bg)"
              stroke={`url(#vc-b-${uid})`}
              strokeWidth="1.2"
            />
            {/* Minimalist architectural corner ticks */}
            <path d="M9 16 V10 H15" stroke="var(--opt-secondary)" strokeOpacity="0.48" strokeWidth="1" strokeLinecap="round" />
            <path d="M55 74 V80 H49" stroke="var(--opt-primary)" strokeOpacity="0.42" strokeWidth="1" strokeLinecap="round" />
            <circle cx="32" cy="45" r="11" stroke="var(--opt-secondary)" strokeOpacity="0.35" strokeWidth="1" />
            <polygon points="32,37 39,45 32,53 25,45" fill="var(--opt-secondary)" fillOpacity="0.28" />
          </svg>
        </div>

        {/* Middle Card — Dual Spectrum Holographic Plate */}
        <div className="nitro-vault-card nitro-vault-card-mid">
          <svg viewBox="0 0 64 90" fill="none" className="w-full h-full">
            <defs>
              <linearGradient id={`vc-m-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.68" />
                <stop offset="100%" stopColor="var(--opt-secondary)" stopOpacity="0.38" />
              </linearGradient>
            </defs>
            <rect
              x="1"
              y="1"
              width="62"
              height="88"
              rx="10"
              fill="var(--opt-card-mid-bg)"
              stroke={`url(#vc-m-${uid})`}
              strokeWidth="1.25"
            />
            <line x1="12" y1="22" x2="52" y2="22" stroke="var(--opt-primary)" strokeOpacity="0.22" strokeWidth="0.9" />
            <line x1="12" y1="68" x2="52" y2="68" stroke="var(--opt-secondary)" strokeOpacity="0.22" strokeWidth="0.9" />
            <path
              d="M32 30 L36.5 40.5 L47 45 L36.5 49.5 L32 60 L27.5 49.5 L17 45 L27.5 40.5 Z"
              fill="var(--opt-primary)"
              fillOpacity="0.24"
              stroke="var(--opt-primary)"
              strokeOpacity="0.72"
              strokeWidth="1"
            />
          </svg>
          <span className="nitro-vault-foil-sweep nitro-vault-foil-delay" />
        </div>

        {/* Front Card — Precision Flagship Foil Card (Abstract EMV Chip + Guilloché Arc) */}
        <div className="nitro-vault-card nitro-vault-card-front">
          <svg viewBox="0 0 64 90" fill="none" className="w-full h-full">
            <defs>
              <linearGradient id={`vc-f-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.88" />
                <stop offset="50%" stopColor="var(--opt-secondary)" stopOpacity="0.52" />
                <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0.78" />
              </linearGradient>
              <linearGradient id={`vc-f-fill-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--opt-card-front-a)" />
                <stop offset="100%" stopColor="var(--opt-card-front-b)" />
              </linearGradient>
            </defs>
            <rect
              x="1"
              y="1"
              width="62"
              height="88"
              rx="10"
              fill={`url(#vc-f-fill-${uid})`}
              stroke={`url(#vc-f-${uid})`}
              strokeWidth="1.35"
            />
            {/* Minimal geometric chip silhouette */}
            <rect
              x="12"
              y="14"
              width="14"
              height="10"
              rx="2.5"
              fill="var(--opt-primary)"
              fillOpacity="0.18"
              stroke="var(--opt-primary)"
              strokeOpacity="0.62"
              strokeWidth="0.9"
            />
            <line x1="12" y1="19" x2="26" y2="19" stroke="var(--opt-primary)" strokeOpacity="0.45" strokeWidth="0.75" />
            <line x1="19" y1="14" x2="19" y2="24" stroke="var(--opt-primary)" strokeOpacity="0.45" strokeWidth="0.75" />

            {/* Clean guilloché orbit arcs */}
            <circle cx="48" cy="70" r="24" stroke="var(--opt-primary)" strokeOpacity="0.18" strokeWidth="0.85" />
            <circle cx="48" cy="70" r="16" stroke="var(--opt-secondary)" strokeOpacity="0.22" strokeWidth="0.85" />

            {/* Central crisp emblem */}
            <polygon
              points="32,37 40,46 32,55 24,46"
              fill="var(--opt-primary)"
              fillOpacity="0.30"
              stroke="var(--opt-primary)"
              strokeOpacity="0.92"
              strokeWidth="1.15"
            />
            <circle cx="32" cy="46" r="2.2" fill="var(--opt-primary)" />

            {/* Subtle signal notch bars (bottom) */}
            <rect x="13" y="72" width="16" height="2.2" rx="1.1" fill="var(--opt-primary)" fillOpacity="0.45" />
            <rect x="13" y="76.5" width="9" height="1.8" rx="0.9" fill="var(--opt-secondary)" fillOpacity="0.38" />
          </svg>
          <span className="nitro-vault-foil-sweep" />
        </div>
      </div>
    </div>
  );
}
