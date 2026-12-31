import type { Transition, Variants } from 'motion/react';

/**
 * PHASE 4 — "WEIGHTED LUXURY" MOTION LANGUAGE
 *
 * Shared GPU-only motion tokens (`transform`, `opacity`, `clip-path`).
 * Decisive deceleration curves with zero cartoonish bounce.
 */

export const CINEMATIC_EASE = [0.22, 1, 0.36, 1] as const;
export const SHEET_EASE = [0.16, 1, 0.3, 1] as const;

export const LUXURY_SPRING: Transition = {
  type: 'spring',
  stiffness: 280,
  damping: 32,
  mass: 0.9,
};

export const ROUTE_DURATION_SEC = 0.38;
export const SHEET_DURATION_SEC = 0.42;
export const STAGGER_STEP_SEC = 0.045;
export const MAX_STAGGER_DELAY_SEC = 0.27;

/**
 * Computes a tight 45ms stagger delay capped at 270ms so long lists
 * feel crisp and immediate rather than sluggish.
 */
export function getStaggerDelay(index: number): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.floor(index) * STAGGER_STEP_SEC, MAX_STAGGER_DELAY_SEC);
}

export const ROUTE_TRANSITION_VARIANTS: Variants = {
  initial: {
    opacity: 0,
    y: 10,
    scale: 0.985,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: ROUTE_DURATION_SEC,
      ease: CINEMATIC_EASE,
    },
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.992,
    transition: {
      duration: 0.22,
      ease: CINEMATIC_EASE,
    },
  },
};

export const ROUTE_REDUCED_VARIANTS: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.16, ease: 'easeOut' },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.12, ease: 'easeOut' },
  },
};

/**
 * Brief Hero Focus Pull — strictly reserved for hero header/title elements.
 * Never apply to long lists or scrolling content cards.
 */
export const HERO_FOCUS_PULL_VARIANTS: Variants = {
  initial: {
    opacity: 0,
    filter: 'blur(4px)',
    y: 6,
  },
  animate: {
    opacity: 1,
    filter: 'blur(0px)',
    y: 0,
    transition: {
      duration: 0.44,
      ease: CINEMATIC_EASE,
    },
  },
};

export const HERO_FOCUS_REDUCED_VARIANTS: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.18, ease: 'easeOut' },
  },
};

export const MODAL_DEPTH_RECESS = {
  active: {
    scale: 0.965,
    opacity: 0.65,
    transition: {
      duration: SHEET_DURATION_SEC,
      ease: SHEET_EASE,
    },
  },
  rest: {
    scale: 1,
    opacity: 1,
    transition: {
      duration: 0.34,
      ease: CINEMATIC_EASE,
    },
  },
} as const;

export const SHEET_BACKDROP_VARIANTS: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.24, ease: CINEMATIC_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.18, ease: CINEMATIC_EASE },
  },
};

export const SHEET_PANEL_VARIANTS: Variants = {
  initial: {
    opacity: 0,
    y: 22,
    scale: 0.975,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: LUXURY_SPRING,
  },
  exit: {
    opacity: 0,
    y: 16,
    scale: 0.98,
    transition: {
      duration: 0.2,
      ease: SHEET_EASE,
    },
  },
};

export const TACTILE_TAP = {
  scale: 0.97,
  transition: { duration: 0.12, ease: SHEET_EASE },
} as const;

export const SHARED_PILL_LAYOUT_IDS = {
  bottomNav: 'nitro-bottom-nav-active-pill',
  bottomNavBeam: 'bottom-nav-active-beam',
  consumptionHub: 'nitro-consumption-hub-active-pill',
  speedTier: 'nitro-speed-tier-active-pill',
} as const;
