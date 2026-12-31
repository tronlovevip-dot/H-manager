import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CINEMATIC_EASE,
  getStaggerDelay,
  HERO_FOCUS_PULL_VARIANTS,
  HERO_FOCUS_REDUCED_VARIANTS,
  MODAL_DEPTH_RECESS,
  ROUTE_REDUCED_VARIANTS,
  ROUTE_TRANSITION_VARIANTS,
  SHEET_EASE,
} from '../../lib/motion';

export interface CinematicRouteStageProps {
  routeKey: string;
  className?: string;
  children: ReactNode;
}

/**
 * Wraps an active route view with a GPU-only weighted cross-fade +
 * translateY(10px) + micro scale(0.985 -> 1) settle (380ms).
 * Automatically simplifies to a gentle fade under prefers-reduced-motion.
 */
export function CinematicRouteStage({
  routeKey,
  className = '',
  children,
}: CinematicRouteStageProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      key={routeKey}
      data-motion-route={routeKey}
      variants={prefersReduced ? ROUTE_REDUCED_VARIANTS : ROUTE_TRANSITION_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface HeroFocusHeadingProps {
  as?: 'h1' | 'h2' | 'div';
  className?: string;
  children: ReactNode;
}

/**
 * Brief Hero Focus Pull (`blur(4px) -> blur(0px)` + opacity) strictly for
 * hero headers/titles. Never use on scrolling lists or content cards.
 */
export function HeroFocusHeading({
  as = 'h1',
  className = '',
  children,
}: HeroFocusHeadingProps) {
  const prefersReduced = useReducedMotion();
  const variants = prefersReduced
    ? HERO_FOCUS_REDUCED_VARIANTS
    : HERO_FOCUS_PULL_VARIANTS;

  if (as === 'h2') {
    return (
      <motion.h2
        variants={variants}
        initial="initial"
        animate="animate"
        className={className}
      >
        {children}
      </motion.h2>
    );
  }

  if (as === 'div') {
    return (
      <motion.div
        variants={variants}
        initial="initial"
        animate="animate"
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.h1
      variants={variants}
      initial="initial"
      animate="animate"
      className={className}
    >
      {children}
    </motion.h1>
  );
}

export interface StaggeredRevealProps {
  index?: number;
  className?: string;
  children: ReactNode;
}

/**
 * Tight 45ms staggered entrance (capped at 270ms total) for cards/rows.
 */
export function StaggeredReveal({
  index = 0,
  className = '',
  children,
}: StaggeredRevealProps) {
  const prefersReduced = useReducedMotion();
  const delay = prefersReduced ? 0 : getStaggerDelay(index);

  return (
    <motion.div
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.99 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: prefersReduced ? 0.16 : 0.36,
        delay,
        ease: CINEMATIC_EASE,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface DepthRecessShellProps {
  recessed: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Subtly recesses the background app shell (`scale: 0.965`, `opacity: 0.65`)
 * with a gentle dim scrim when a modal or sheet is open.
 *
 * IMPORTANT: Always wrap ONLY scrollable in-flow content — never wrap
 * `position: fixed` overlays or bottom docks inside a transformed ancestor.
 */
export function DepthRecessShell({
  recessed,
  className = '',
  children,
}: DepthRecessShellProps) {
  const prefersReduced = useReducedMotion();

  return (
    <>
      <motion.div
        data-depth-recessed={recessed ? 'true' : 'false'}
        animate={
          recessed
            ? prefersReduced
              ? { opacity: 0.72 }
              : MODAL_DEPTH_RECESS.active
            : prefersReduced
            ? { opacity: 1 }
            : MODAL_DEPTH_RECESS.rest
        }
        style={{
          transformOrigin: 'center top',
          willChange: recessed ? 'transform, opacity' : 'auto',
        }}
        className={className}
      >
        {children}
      </motion.div>

      <motion.div
        aria-hidden="true"
        data-depth-scrim={recessed ? 'true' : 'false'}
        initial={false}
        animate={{ opacity: recessed ? 1 : 0 }}
        transition={{ duration: recessed ? 0.28 : 0.22, ease: SHEET_EASE }}
        className="pointer-events-none fixed inset-0 z-30 bg-[#020306]/35"
      />
    </>
  );
}
