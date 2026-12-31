export type GlassTier = 1 | 2 | 3;
export type GlassAccent = 'none' | 'cyan' | 'gold' | 'violet';
export type GlassRadius = 'shell' | 'card' | 'control' | 'pill';
export type GlassButtonSize = 'sm' | 'md' | 'lg';
export type GlassSheetPlacement = 'bottom' | 'center' | 'floating';

export const MAX_GLASS_BLUR_DEPTH = 2;

export interface GlassClassOptions {
  tier?: GlassTier;
  accent?: GlassAccent;
  radius?: GlassRadius;
  specular?: boolean;
  interactive?: boolean;
  interactiveSheen?: boolean;
  /** Number of blurred glass ancestors already above this node (caps live blur at 2) */
  ancestorBlurDepth?: number;
  disableBlur?: boolean;
  className?: string;
}

export function shouldDisableNestedGlassBlur(
  ancestorBlurDepth = 0,
  explicitDisable = false
): boolean {
  if (explicitDisable) return true;
  if (!Number.isFinite(ancestorBlurDepth)) return false;
  return ancestorBlurDepth >= MAX_GLASS_BLUR_DEPTH;
}

export function getNextGlassBlurDepth(
  ancestorBlurDepth = 0,
  blurDisabled = false
): number {
  const safeDepth = Number.isFinite(ancestorBlurDepth)
    ? Math.max(0, Math.floor(ancestorBlurDepth))
    : 0;
  return blurDisabled ? safeDepth : Math.min(MAX_GLASS_BLUR_DEPTH, safeDepth + 1);
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function buildGlassSurfaceClasses(options: GlassClassOptions = {}): string {
  const {
    tier = 1,
    accent = 'none',
    radius = tier === 2 ? 'shell' : tier === 3 ? 'control' : 'card',
    specular = true,
    interactive = false,
    interactiveSheen = false,
    ancestorBlurDepth = 0,
    disableBlur = false,
    className,
  } = options;

  const noBlur = shouldDisableNestedGlassBlur(ancestorBlurDepth, disableBlur);

  return joinClasses(
    `glass-tier-${tier}`,
    `glass-radius-${radius}`,
    accent !== 'none' && `glass-accent-${accent}`,
    specular && 'glass-specular-edge',
    interactive && 'glass-interactive',
    interactiveSheen && 'glass-sheen',
    noBlur && 'glass-no-blur',
    className
  );
}

const BUTTON_SIZE_CLASSES: Record<GlassButtonSize, string> = {
  sm: 'min-h-[38px] px-3.5 py-2 text-xs gap-1.5',
  md: 'min-h-[44px] px-4.5 py-2.5 text-sm gap-2',
  lg: 'min-h-[50px] px-6 py-3 text-[15px] gap-2.5',
};

export function buildGlassButtonClasses(options: {
  tier?: GlassTier;
  accent?: GlassAccent;
  size?: GlassButtonSize;
  radius?: Extract<GlassRadius, 'control' | 'pill'>;
  fullWidth?: boolean;
  specular?: boolean;
  interactiveSheen?: boolean;
  ancestorBlurDepth?: number;
  disableBlur?: boolean;
  className?: string;
} = {}): string {
  const {
    tier = 3,
    accent = 'cyan',
    size = 'md',
    radius = 'control',
    fullWidth = false,
    specular = true,
    interactiveSheen = true,
    ancestorBlurDepth = 0,
    disableBlur = false,
    className,
  } = options;

  return buildGlassSurfaceClasses({
    tier,
    accent,
    radius,
    specular,
    interactive: true,
    interactiveSheen,
    ancestorBlurDepth,
    disableBlur,
    className: joinClasses(
      'inline-flex items-center justify-center font-bold tracking-normal select-none disabled:opacity-45 disabled:pointer-events-none',
      BUTTON_SIZE_CLASSES[size],
      fullWidth && 'w-full',
      className
    ),
  });
}

export function buildGlassPillClasses(options: {
  active?: boolean;
  accent?: GlassAccent;
  interactive?: boolean;
  interactiveSheen?: boolean;
  ancestorBlurDepth?: number;
  disableBlur?: boolean;
  className?: string;
} = {}): string {
  const {
    active = false,
    accent = active ? 'cyan' : 'none',
    interactive = false,
    interactiveSheen = active && interactive,
    ancestorBlurDepth = 0,
    disableBlur = false,
    className,
  } = options;

  return buildGlassSurfaceClasses({
    tier: active ? 3 : 1,
    accent,
    radius: 'pill',
    specular: true,
    interactive,
    interactiveSheen,
    ancestorBlurDepth,
    disableBlur,
    className: joinClasses(
      'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-bold leading-none select-none',
      className
    ),
  });
}

const SHEET_PLACEMENT_CLASSES: Record<GlassSheetPlacement, string> = {
  bottom: 'rounded-t-[var(--r-shell,28px)] rounded-b-none border-b-0',
  center: 'glass-radius-shell',
  floating: 'glass-radius-shell',
};

export function buildGlassSheetClasses(options: {
  placement?: GlassSheetPlacement;
  accent?: GlassAccent;
  specular?: boolean;
  ancestorBlurDepth?: number;
  disableBlur?: boolean;
  className?: string;
} = {}): string {
  const {
    placement = 'floating',
    accent = 'none',
    specular = true,
    ancestorBlurDepth = 0,
    disableBlur = false,
    className,
  } = options;

  return buildGlassSurfaceClasses({
    tier: 2,
    accent,
    radius: 'shell',
    specular,
    interactive: false,
    interactiveSheen: false,
    ancestorBlurDepth,
    disableBlur,
    className: joinClasses(SHEET_PLACEMENT_CLASSES[placement], className),
  });
}
