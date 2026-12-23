import { useId } from 'react';
import type { OpticalSceneContext } from '../NitroLivingLayer';

/**
 * Motif 1 — "رصيد نقاط نيترو": Kinetic Orbital Energy Core.
 * Precision concentric chronograph rings, calibrated hairline ticks,
 * faceted diamond core, and a serene orbital node seated in the left open space.
 * Pure vector geometry, GPU-only transform/opacity, zero text or heavy blur filters.
 */
export interface BalanceOrbitalSceneProps extends OpticalSceneContext {
  variant?: 'scene' | 'icon';
}

export function BalanceOrbitalScene({
  isHovered,
  isPressed,
  isPulsing,
  isPaused,
  prefersReducedMotion,
  variant = 'scene',
}: BalanceOrbitalSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const active = isHovered || isPressed || isPulsing;
  const isIcon = variant === 'icon';

  const ticks = Array.from({ length: 12 }, (_, i) => i * 30);

  return (
    <div
      data-testid={isIcon ? 'interactive-icon-balance' : undefined}
      className={
        isIcon
          ? `nitro-icon-slot nitro-optical-balance nitro-icon-balance ${
              active ? 'nitro-motif-active' : ''
            } ${isPaused ? 'nitro-optical-paused' : ''} ${
              prefersReducedMotion ? 'nitro-optical-reduced' : ''
            }`
          : `nitro-motif-anchor nitro-motif-balance ${
              active ? 'nitro-motif-active' : ''
            }`
      }
    >
      <svg
        viewBox="0 0 180 180"
        fill="none"
        className="w-full h-full"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`bal-core-aura-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.28" />
            <stop offset="52%" stopColor="var(--opt-secondary)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`bal-ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.72" />
            <stop offset="50%" stopColor="var(--opt-secondary)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0.62" />
          </linearGradient>
          <linearGradient id={`bal-prism-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity="0.95" />
            <stop offset="100%" stopColor="var(--opt-secondary)" stopOpacity="0.58" />
          </linearGradient>
        </defs>

        {/* Soft volumetric halo (radial gradient only — zero blur filter) */}
        <circle cx="90" cy="90" r="82" fill={`url(#bal-core-aura-${uid})`} />

        {/* Subtle static reference ring */}
        <circle
          cx="90"
          cy="90"
          r="76"
          stroke="var(--opt-primary)"
          strokeOpacity="0.12"
          strokeWidth="0.9"
        />

        {/* Outer chronograph dial ticks (slow clockwise rotation) */}
        <g className="nitro-opt-spin-slow">
          <circle
            cx="90"
            cy="90"
            r="68"
            stroke={`url(#bal-ring-${uid})`}
            strokeWidth="1.1"
            strokeDasharray="18 14 4 14"
            strokeLinecap="round"
          />
          {ticks.map((deg) => (
            <line
              key={deg}
              x1="90"
              y1="20"
              x2="90"
              y2={deg % 90 === 0 ? '27' : '24'}
              stroke="var(--opt-primary)"
              strokeOpacity={deg % 90 === 0 ? '0.52' : '0.24'}
              strokeWidth={deg % 90 === 0 ? '1.3' : '0.9'}
              strokeLinecap="round"
              transform={`rotate(${deg} 90 90)`}
            />
          ))}
        </g>

        {/* Middle counter-rotating precision arc + orbital satellite dot */}
        <g className="nitro-opt-spin-reverse">
          <circle
            cx="90"
            cy="90"
            r="51"
            stroke="var(--opt-secondary)"
            strokeOpacity="0.44"
            strokeWidth="1.1"
            strokeDasharray="48 36 16 32"
            strokeLinecap="round"
          />
          <circle cx="90" cy="39" r="3.4" fill="var(--opt-primary)" />
          <circle cx="90" cy="39" r="6.8" stroke="var(--opt-primary)" strokeOpacity="0.32" strokeWidth="1" />
        </g>

        {/* Inner micro-ring */}
        <g className="nitro-opt-spin-inner">
          <circle
            cx="90"
            cy="90"
            r="34"
            stroke="var(--opt-primary)"
            strokeOpacity="0.34"
            strokeWidth="0.9"
            strokeDasharray="6 6"
          />
          <circle cx="124" cy="90" r="2.2" fill="var(--opt-secondary)" />
        </g>

        {/* Central faceted geometric diamond prism */}
        <g className="nitro-opt-core-breathe">
          <polygon
            points="90,66 111,90 90,114 69,90"
            fill="var(--opt-core-fill)"
            stroke={`url(#bal-prism-${uid})`}
            strokeWidth="1.35"
          />
          <polygon
            points="90,74 103,90 90,106 77,90"
            fill="var(--opt-primary)"
            fillOpacity="0.16"
            stroke="var(--opt-primary)"
            strokeOpacity="0.58"
            strokeWidth="0.85"
          />
          <line
            x1="90"
            y1="66"
            x2="90"
            y2="114"
            stroke="var(--opt-primary)"
            strokeOpacity="0.28"
            strokeWidth="0.75"
          />
          <line
            x1="69"
            y1="90"
            x2="111"
            y2="90"
            stroke="var(--opt-primary)"
            strokeOpacity="0.28"
            strokeWidth="0.75"
          />
          <circle cx="90" cy="90" r="2.8" fill="var(--opt-primary)" />
        </g>
      </svg>
    </div>
  );
}
