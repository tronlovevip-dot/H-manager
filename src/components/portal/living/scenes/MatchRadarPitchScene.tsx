import { useId } from 'react';
import type { OpticalSceneContext } from '../NitroLivingLayer';

/**
 * Motif 3 — "توقعات المباريات": Architectural Tactical Radar Pitch.
 * Clean broadcast-style blueprint pitch geometry + concentric radar arcs +
 * calm rotating sonar sector + subtle telemetry ping markers.
 * Anchored cleanly in the upper-left corner — strictly opposite the 100% static Trophy box.
 */
export interface MatchRadarPitchSceneProps extends OpticalSceneContext {
  variant?: 'scene' | 'icon';
}

export function MatchRadarPitchScene({
  isHovered,
  isPressed,
  isPulsing,
  isPaused,
  prefersReducedMotion,
  variant = 'scene',
}: MatchRadarPitchSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const active = isHovered || isPressed || isPulsing;
  const isIcon = variant === 'icon';

  return (
    <div
      data-testid={isIcon ? 'interactive-icon-match-predictions' : undefined}
      className={
        isIcon
          ? `nitro-icon-slot nitro-optical-matches nitro-icon-matches ${
              active ? 'nitro-motif-active' : ''
            } ${isPaused ? 'nitro-optical-paused' : ''} ${
              prefersReducedMotion ? 'nitro-optical-reduced' : ''
            }`
          : `nitro-motif-anchor nitro-motif-matches ${
              active ? 'nitro-motif-active' : ''
            }`
      }
    >
      <svg
        viewBox={isIcon ? '4 6 158 126' : '0 0 180 150'}
        fill="none"
        className="w-full h-full"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`match-halo-${uid}`} cx={isIcon ? '50%' : '42%'} cy={isIcon ? '50%' : '46%'} r="54%">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity={isIcon ? '0.28' : '0.22'} />
            <stop offset="60%" stopColor="var(--opt-secondary)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`match-line-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity={isIcon ? '0.88' : '0.56'} />
            <stop offset="72%" stopColor="var(--opt-secondary)" stopOpacity={isIcon ? '0.68' : '0.24'} />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity={isIcon ? '0.62' : '0.03'} />
          </linearGradient>
          <linearGradient id={`match-sonar-${uid}`} x1="0" y1="0" x2="1" y2="0.6">
            <stop offset="0%" stopColor="var(--opt-primary)" stopOpacity={isIcon ? '0.46' : '0.34'} />
            <stop offset="100%" stopColor="var(--opt-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Soft ambient wash (radial gradient only — zero blur filter) */}
        <circle cx={isIcon ? '83' : '76'} cy={isIcon ? '69' : '70'} r="70" fill={`url(#match-halo-${uid})`} />

        {/* Architectural blueprint tactical pitch */}
        <g stroke={`url(#match-line-${uid})`} strokeWidth={isIcon ? '2.2' : '1.05'}>
          {/* Outer pitch frame */}
          <rect x="12" y="14" width="142" height="110" rx="10" strokeOpacity={isIcon ? '0.9' : '0.72'} />
          {/* Midfield line */}
          <line x1="83" y1="14" x2="83" y2="124" strokeDasharray={isIcon ? '4 4' : '3 4'} strokeOpacity={isIcon ? '0.82' : '0.68'} />
          {/* Center circle & kickoff point */}
          <circle cx="83" cy="69" r="24" strokeOpacity={isIcon ? '0.88' : '0.72'} />
          <circle cx="83" cy="69" r="42" strokeOpacity="0.32" strokeDasharray="4 6" />
          {/* Left penalty box & 6-yard box */}
          <rect x="12" y="38" width="28" height="62" rx="2" strokeOpacity={isIcon ? '0.85' : '0.68'} />
          <rect x="12" y="53" width="12" height="32" rx="1.5" strokeOpacity={isIcon ? '0.72' : '0.56'} />
          {/* Penalty D-arc */}
          <path d="M40 54 A18 18 0 0 1 40 84" strokeOpacity={isIcon ? '0.76' : '0.62'} />
          {/* Right penalty box */}
          <path d="M154 38 H126 V100 H154" strokeOpacity={isIcon ? '0.76' : '0.3'} />
          {isIcon && (
            <path d="M154 53 H142 V85 H154" strokeOpacity="0.62" />
          )}
          {/* Subtle calibration corner ticks */}
          <path d="M6 22 V10 H18" stroke="var(--opt-primary)" strokeOpacity="0.68" strokeLinecap="round" />
          <path d="M6 116 V128 H18" stroke="var(--opt-primary)" strokeOpacity="0.48" strokeLinecap="round" />
        </g>

        {/* Smooth rotating broadcast radar sonar sweep anchored on the center circle */}
        <g className="nitro-opt-sonar-sweep">
          <path
            d="M83 69 L126 42 A50 50 0 0 1 131 72 Z"
            fill={`url(#match-sonar-${uid})`}
          />
          <line
            x1="83"
            y1="69"
            x2="126"
            y2="42"
            stroke="var(--opt-primary)"
            strokeOpacity="0.58"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </g>

        {/* Center diamond kickoff reticle */}
        <g className="nitro-opt-core-breathe">
          <circle cx="83" cy="69" r="3" fill="var(--opt-primary)" />
          <circle cx="83" cy="69" r="8" stroke="var(--opt-primary)" strokeOpacity="0.45" strokeWidth="0.9" />
        </g>

        {/* Clean tactical trajectory arc connecting two calm telemetry nodes */}
        <path
          d="M34 86 Q64 46 102 60"
          stroke="var(--opt-secondary)"
          strokeOpacity="0.42"
          strokeWidth="1"
          strokeDasharray="3 4"
          strokeLinecap="round"
        />

        {/* Node 1 — Penalty box pulse */}
        <g transform="translate(34 86)">
          <circle cx="0" cy="0" r="8" stroke="var(--opt-primary)" strokeOpacity="0.5" strokeWidth="1" className="nitro-opt-ping-a" />
          <circle cx="0" cy="0" r="2.6" fill="var(--opt-primary)" />
        </g>

        {/* Node 2 — Midfield target pulse */}
        <g transform="translate(102 60)">
          <circle cx="0" cy="0" r="8" stroke="var(--opt-secondary)" strokeOpacity="0.5" strokeWidth="1" className="nitro-opt-ping-b" />
          <circle cx="0" cy="0" r="2.5" fill="var(--opt-secondary)" />
        </g>
      </svg>
    </div>
  );
}
