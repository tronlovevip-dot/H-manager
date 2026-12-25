import type { HTMLAttributes, ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  NOIR_MOTION,
  type NoirAccentTone,
  type NoirSurfaceVariant,
} from './nitroNoirTokens';

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export interface NoirScopeProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  asStage?: boolean;
}

/**
 * Activates the isolated NITRO NOIR token scope exclusively for its subtree.
 * Never wrap protected sections (Rewards Hub, Nitro Scratch Cards, Match Predictions) inside NoirScope.
 */
export function NoirScope({
  children,
  asStage = false,
  className,
  ...rest
}: NoirScopeProps) {
  return (
    <div
      data-noir-scope="true"
      className={cx(asStage && 'nn-stage', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface NoirProtectedBoundaryProps extends HTMLAttributes<HTMLDivElement> {
  domain: 'rewards-hub' | 'nitro-scratch-cards' | 'match-predictions' | 'nitro-brand-logo';
  children: ReactNode;
}

/**
 * Explicit isolation boundary marker for protected sections & the NITRO brand logo.
 * Guarantees zero Noir token overrides penetrate protected visuals.
 */
export function NoirProtectedBoundary({
  domain,
  children,
  className,
  ...rest
}: NoirProtectedBoundaryProps) {
  return (
    <div
      data-noir-protected="true"
      data-noir-protected-domain={domain}
      className={className}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface NoirSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: NoirSurfaceVariant;
  ridge?: 'none' | 'cyan' | 'gold' | 'violet';
  ambientHalo?: 'none' | 'cyan' | 'gold';
  layeredIndex?: number;
  animateEntrance?: boolean;
  children: ReactNode;
}

const SURFACE_CLASS_MAP: Record<NoirSurfaceVariant, string> = {
  smoked: 'nn-surface-smoked',
  midnight: 'nn-surface-midnight',
  titanium: 'nn-surface-titanium',
  floating: 'nn-surface-floating',
  open: 'nn-surface-open',
};

/**
 * Multi-layered NITRO NOIR architectural surface supporting smoked glass,
 * deep midnight plates, brushed titanium modules, floating decks, and open bands.
 */
export function NoirSurface({
  variant = 'smoked',
  ridge = 'none',
  ambientHalo = 'none',
  layeredIndex = 0,
  animateEntrance = false,
  className,
  children,
  ...rest
}: NoirSurfaceProps) {
  const surfaceClass = cx(
    SURFACE_CLASS_MAP[variant],
    variant !== 'open' && 'overflow-hidden',
    className
  );

  const innerLayers = (
    <>
      {ambientHalo !== 'none' && (
        <span
          aria-hidden="true"
          className={cx(
            'nn-ambient-halo',
            ambientHalo === 'gold' && 'nn-ambient-halo-gold'
          )}
        />
      )}
      {ridge !== 'none' && (
        <span
          aria-hidden="true"
          className={cx(
            'nn-specular-ridge',
            ridge === 'gold' && 'nn-specular-ridge-gold',
            ridge === 'violet' && 'nn-specular-ridge-violet'
          )}
        />
      )}
      <div className="relative z-10">{children}</div>
    </>
  );

  if (animateEntrance) {
    const preset = NOIR_MOTION.layeredEntrance(layeredIndex);
    return (
      <motion.div
        initial={preset.initial}
        animate={preset.animate}
        transition={preset.transition}
        className={surfaceClass}
        {...(rest as Record<string, unknown>)}
      >
        {innerLayers}
      </motion.div>
    );
  }

  return (
    <div className={surfaceClass} {...rest}>
      {innerLayers}
    </div>
  );
}

export interface NoirSectionHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  showDivider?: boolean;
  className?: string;
}

export function NoirSectionHeader({
  eyebrow,
  title,
  description,
  action,
  showDivider = false,
  className,
}: NoirSectionHeaderProps) {
  return (
    <div className={cx('space-y-2.5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {eyebrow && (
            <div dir="ltr" className="nn-type-eyebrow inline-block">
              {eyebrow}
            </div>
          )}
          <h2 className="nn-type-headline truncate">{title}</h2>
          {description && <p className="nn-type-body">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {showDivider && <div className="nn-hairline-divider" aria-hidden="true" />}
    </div>
  );
}

export interface NoirMetricReadoutProps {
  label: string;
  value: string | number;
  unit?: string;
  sublabel?: string;
  tone?: NoirAccentTone;
  align?: 'start' | 'center';
  className?: string;
}

const SIGNAL_DOT_TONE: Record<NoirAccentTone, string> = {
  cyan: 'bg-[var(--nn-cyan)] shadow-[0_0_8px_var(--nn-cyan)]',
  gold: 'bg-[var(--nn-gold-bright)] shadow-[0_0_8px_var(--nn-gold)]',
  violet: 'bg-[var(--nn-violet-bright)] shadow-[0_0_8px_var(--nn-violet)]',
  emerald: 'bg-[var(--nn-emerald)] shadow-[0_0_8px_var(--nn-emerald)]',
  crimson: 'bg-[var(--nn-crimson)] shadow-[0_0_8px_var(--nn-crimson)]',
};

/**
 * Open-layer luxury telemetry readout (avoids repetitive boxed KPI tiles).
 */
export function NoirMetricReadout({
  label,
  value,
  unit,
  sublabel,
  tone = 'cyan',
  align = 'start',
  className,
}: NoirMetricReadoutProps) {
  return (
    <div
      className={cx(
        'flex flex-col gap-1',
        align === 'center' ? 'items-center text-center' : 'items-start text-right',
        className
      )}
    >
      <span className="inline-flex items-center gap-1.5 nn-type-caption">
        <span
          aria-hidden="true"
          className={cx('w-1.5 h-1.5 rounded-full shrink-0', SIGNAL_DOT_TONE[tone])}
        />
        <span>{label}</span>
      </span>

      <div dir="ltr" className="inline-flex items-baseline gap-1.5">
        <span className="nn-type-telemetry text-xl sm:text-2xl">{value}</span>
        {unit && (
          <span className="nn-type-caption font-mono uppercase tracking-wider">
            {unit}
          </span>
        )}
      </div>

      {sublabel && <span className="nn-type-caption opacity-85">{sublabel}</span>}
    </div>
  );
}

export function NoirHairlineDivider({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('nn-hairline-divider', className)} />;
}
