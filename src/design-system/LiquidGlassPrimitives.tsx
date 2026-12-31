import {
  createContext,
  useContext,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import {
  buildGlassButtonClasses,
  buildGlassPillClasses,
  buildGlassSheetClasses,
  buildGlassSurfaceClasses,
  getNextGlassBlurDepth,
  shouldDisableNestedGlassBlur,
  type GlassAccent,
  type GlassButtonSize,
  type GlassRadius,
  type GlassSheetPlacement,
  type GlassTier,
} from '../utils/liquidGlassLogic';

/**
 * Tracks active blurred glass ancestor depth so Android WebViews never stack
 * more than 2 live `backdrop-filter` surfaces on top of each other.
 */
const GlassDepthContext = createContext<number>(0);

export function useGlassBlurDepth(): number {
  return useContext(GlassDepthContext);
}

export type GlassSurfaceElement =
  | 'div'
  | 'section'
  | 'article'
  | 'header'
  | 'nav'
  | 'aside';

export interface GlassSurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: GlassSurfaceElement;
  tier?: GlassTier;
  accent?: GlassAccent;
  radius?: GlassRadius;
  specular?: boolean;
  interactive?: boolean;
  /** Enable subtle pointer/touch specular sheen — reserve for hero cards only */
  interactiveSheen?: boolean;
  disableBlur?: boolean;
  children?: ReactNode;
}

export function GlassSurface({
  as: Tag = 'div',
  tier = 1,
  accent = 'none',
  radius,
  specular = true,
  interactive = false,
  interactiveSheen = false,
  disableBlur = false,
  className = '',
  children,
  ...rest
}: GlassSurfaceProps) {
  const ancestorDepth = useGlassBlurDepth();
  const blurDisabled = shouldDisableNestedGlassBlur(ancestorDepth, disableBlur);
  const nextDepth = getNextGlassBlurDepth(ancestorDepth, blurDisabled);

  const classes = buildGlassSurfaceClasses({
    tier,
    accent,
    radius,
    specular,
    interactive,
    interactiveSheen,
    ancestorBlurDepth: ancestorDepth,
    disableBlur,
    className,
  });

  return (
    <GlassDepthContext.Provider value={nextDepth}>
      <Tag
        data-glass-tier={tier}
        data-glass-accent={accent !== 'none' ? accent : undefined}
        className={classes}
        {...rest}
      >
        {children}
      </Tag>
    </GlassDepthContext.Provider>
  );
}

export interface GlassButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  tier?: GlassTier;
  accent?: GlassAccent;
  size?: GlassButtonSize;
  radius?: Extract<GlassRadius, 'control' | 'pill'>;
  fullWidth?: boolean;
  specular?: boolean;
  interactiveSheen?: boolean;
  disableBlur?: boolean;
}

export function GlassButton({
  tier = 3,
  accent = 'cyan',
  size = 'md',
  radius = 'control',
  fullWidth = false,
  specular = true,
  interactiveSheen = true,
  disableBlur = false,
  type = 'button',
  className = '',
  children,
  ...rest
}: GlassButtonProps) {
  const ancestorDepth = useGlassBlurDepth();

  const classes = buildGlassButtonClasses({
    tier,
    accent,
    size,
    radius,
    fullWidth,
    specular,
    interactiveSheen,
    ancestorBlurDepth: ancestorDepth,
    disableBlur,
    className,
  });

  return (
    <button
      type={type}
      data-glass-tier={tier}
      data-glass-accent={accent !== 'none' ? accent : undefined}
      className={classes}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface GlassPillProps extends HTMLAttributes<HTMLElement> {
  as?: 'span' | 'button' | 'div';
  active?: boolean;
  accent?: GlassAccent;
  interactiveSheen?: boolean;
  disableBlur?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  children?: ReactNode;
}

export function GlassPill({
  as = 'span',
  active = false,
  accent,
  interactiveSheen,
  disableBlur = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}: GlassPillProps) {
  const ancestorDepth = useGlassBlurDepth();
  const isButton = as === 'button';

  const classes = buildGlassPillClasses({
    active,
    accent,
    interactive: isButton,
    interactiveSheen,
    ancestorBlurDepth: ancestorDepth,
    disableBlur,
    className,
  });

  if (isButton) {
    return (
      <button
        type={type}
        disabled={disabled}
        aria-pressed={active}
        data-glass-tier={active ? 3 : 1}
        data-glass-active={active ? 'true' : undefined}
        className={classes}
        {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        {children}
      </button>
    );
  }

  const Tag = as;
  return (
    <Tag
      data-glass-tier={active ? 3 : 1}
      data-glass-active={active ? 'true' : undefined}
      className={classes}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export interface GlassSheetProps extends HTMLAttributes<HTMLDivElement> {
  placement?: GlassSheetPlacement;
  accent?: GlassAccent;
  specular?: boolean;
  showHandle?: boolean;
  disableBlur?: boolean;
  children?: ReactNode;
}

export function GlassSheet({
  placement = 'floating',
  accent = 'none',
  specular = true,
  showHandle,
  disableBlur = false,
  className = '',
  children,
  ...rest
}: GlassSheetProps) {
  const ancestorDepth = useGlassBlurDepth();
  const blurDisabled = shouldDisableNestedGlassBlur(ancestorDepth, disableBlur);
  const nextDepth = getNextGlassBlurDepth(ancestorDepth, blurDisabled);
  const shouldRenderHandle = showHandle ?? placement === 'bottom';

  const classes = buildGlassSheetClasses({
    placement,
    accent,
    specular,
    ancestorBlurDepth: ancestorDepth,
    disableBlur,
    className,
  });

  return (
    <GlassDepthContext.Provider value={nextDepth}>
      <div
        data-glass-tier={2}
        data-glass-sheet={placement}
        className={classes}
        {...rest}
      >
        {shouldRenderHandle && (
          <div
            aria-hidden="true"
            className="mx-auto mb-3 mt-1 h-1 w-10 rounded-full bg-slate-900/18 dark:bg-white/22"
          />
        )}
        {children}
      </div>
    </GlassDepthContext.Provider>
  );
}
