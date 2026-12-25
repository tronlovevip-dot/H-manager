import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import { AndroidBridge } from '../utils/androidBridge';
import {
  clampNoirPercent,
  NOIR_MOTION,
  type NoirAccentTone,
} from './nitroNoirTokens';

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/* --------------------------------------------------------------------------
   1. NoirButton — Automotive Console / Fintech Precision Action
   -------------------------------------------------------------------------- */

export type NoirButtonVariant = 'primary' | 'gold' | 'titanium' | 'ghost' | 'danger';
export type NoirButtonSize = 'sm' | 'md' | 'lg';

export interface NoirButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: NoirButtonVariant;
  size?: NoirButtonSize;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  haptic?: 'light' | 'medium' | 'none';
  fullWidth?: boolean;
}

const BUTTON_VARIANT_CLASS: Record<NoirButtonVariant, string> = {
  primary: 'nn-btn-primary',
  gold: 'nn-btn-gold',
  titanium: 'nn-btn-titanium',
  ghost: 'nn-btn-ghost',
  danger: 'nn-btn-danger',
};

const BUTTON_SIZE_CLASS: Record<NoirButtonSize, string> = {
  sm: 'min-h-[38px] px-3 text-xs rounded-[12px]',
  md: 'min-h-[44px] px-4 text-[13.5px]',
  lg: 'min-h-[50px] px-5 text-sm rounded-[16px]',
};

export const NoirButton = forwardRef<HTMLButtonElement, NoirButtonProps>(
  function NoirButton(
    {
      variant = 'primary',
      size = 'md',
      leadingIcon,
      trailingIcon,
      haptic = 'light',
      fullWidth = false,
      onClick,
      className,
      children,
      type = 'button',
      ...rest
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        onClick={(e) => {
          if (haptic !== 'none') {
            AndroidBridge.haptic(haptic);
          }
          onClick?.(e);
        }}
        className={cx(
          'nn-btn',
          BUTTON_VARIANT_CLASS[variant],
          BUTTON_SIZE_CLASS[size],
          fullWidth && 'w-full',
          className
        )}
        {...rest}
      >
        {leadingIcon && <span className="shrink-0">{leadingIcon}</span>}
        <span className="truncate">{children}</span>
        {trailingIcon && <span className="shrink-0">{trailingIcon}</span>}
      </button>
    );
  }
);

/* --------------------------------------------------------------------------
   2. NoirSwitch — Precision Hardware / Automotive Toggle Switch
   -------------------------------------------------------------------------- */

export interface NoirSwitchProps {
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label: string;
  description?: string;
  tone?: 'cyan' | 'gold';
  disabled?: boolean;
  testId?: string;
  className?: string;
}

export function NoirSwitch({
  checked,
  onChange,
  label,
  description,
  tone = 'cyan',
  disabled = false,
  testId,
  className,
}: NoirSwitchProps) {
  const labelId = useId();
  const descId = useId();

  return (
    <div
      className={cx(
        'flex items-center justify-between gap-3 py-1.5',
        disabled && 'opacity-50',
        className
      )}
    >
      <div className="min-w-0 space-y-0.5 text-right">
        <span id={labelId} className="nn-type-title block truncate">
          {label}
        </span>
        {description && (
          <span id={descId} className="nn-type-caption block leading-relaxed">
            {description}
          </span>
        )}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        data-checked={checked ? 'true' : 'false'}
        data-tone={tone}
        data-testid={testId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          AndroidBridge.haptic('light');
          onChange(!checked);
        }}
        className="nn-switch-track focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nn-cyan)]"
      >
        <span
          aria-hidden="true"
          className={cx(
            'nn-switch-thumb',
            checked ? '-translate-x-[24px] rtl:-translate-x-[24px] ltr:translate-x-[24px]' : 'translate-x-0'
          )}
        >
          <span className="nn-switch-diode" />
        </span>
      </button>
    </div>
  );
}

/* --------------------------------------------------------------------------
   3. NoirProgressBar — Automotive Telemetry Progress Gauge
   -------------------------------------------------------------------------- */

export interface NoirProgressBarProps {
  value: number;
  label?: string;
  readout?: string;
  tone?: Exclude<NoirAccentTone, 'violet'>;
  showTicks?: boolean;
  className?: string;
}

const METER_TONE_CLASS: Record<Exclude<NoirAccentTone, 'violet'>, string> = {
  cyan: '',
  gold: 'nn-meter-fill-gold',
  emerald: 'nn-meter-fill-emerald',
  crimson: 'nn-meter-fill-crimson',
};

export function NoirProgressBar({
  value,
  label,
  readout,
  tone = 'cyan',
  showTicks = true,
  className,
}: NoirProgressBarProps) {
  const safePercent = clampNoirPercent(value);

  return (
    <div className={cx('space-y-2', className)}>
      {(label || readout) && (
        <div className="flex items-center justify-between gap-2">
          {label ? <span className="nn-type-caption">{label}</span> : <span />}
          <span dir="ltr" className="nn-type-telemetry text-xs">
            {readout ?? `${safePercent}%`}
          </span>
        </div>
      )}

      <div
        role="progressbar"
        aria-valuenow={Math.round(safePercent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? 'مؤشر التقدم'}
        className="nn-meter-track"
      >
        {showTicks && <span aria-hidden="true" className="nn-meter-ticks" />}
        <div
          style={{ width: `${safePercent}%` }}
          className={cx('nn-meter-fill', METER_TONE_CLASS[tone])}
        >
          {safePercent > 3 && <span aria-hidden="true" className="nn-meter-tip" />}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   4. NoirSegmentedControl — Precision Sliding Metallic Selector
   -------------------------------------------------------------------------- */

export interface NoirSegmentOption<T extends string> {
  id: T;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
}

export interface NoirSegmentedControlProps<T extends string> {
  options: ReadonlyArray<NoirSegmentOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  layoutId?: string;
  className?: string;
}

export function NoirSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  layoutId,
  className,
}: NoirSegmentedControlProps<T>) {
  const autoId = useId();
  const indicatorId = layoutId ?? `nn-seg-${autoId}`;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      className={cx('nn-segmented-rail w-full', className)}
    >
      {options.map((opt) => {
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-active={isActive ? 'true' : 'false'}
            onClick={() => {
              if (opt.id === value) return;
              AndroidBridge.haptic('light');
              onChange(opt.id);
            }}
            className="nn-segmented-item inline-flex items-center justify-center gap-1.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nn-cyan)]"
          >
            {isActive && (
              <motion.span
                layoutId={indicatorId}
                transition={NOIR_MOTION.springNav}
                aria-hidden="true"
                className="nn-segmented-indicator"
              />
            )}
            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
            <span className="truncate">{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                dir="ltr"
                className="nn-type-telemetry text-[10px] opacity-80 shrink-0"
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
   5. NoirOptionMenu — Bespoke Luxury Selection List / Command Menu
   -------------------------------------------------------------------------- */

export interface NoirMenuOption<T extends string> {
  id: T;
  title: string;
  subtitle?: string;
  meta?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface NoirOptionMenuProps<T extends string> {
  options: ReadonlyArray<NoirMenuOption<T>>;
  selectedId?: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  className?: string;
}

export function NoirOptionMenu<T extends string>({
  options,
  selectedId,
  onSelect,
  ariaLabel,
  className,
}: NoirOptionMenuProps<T>) {
  return (
    <div
      role="listbox"
      aria-label={ariaLabel}
      className={cx('space-y-1.5', className)}
    >
      {options.map((opt) => {
        const isSelected = selectedId === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            data-selected={isSelected ? 'true' : 'false'}
            disabled={opt.disabled}
            onClick={() => {
              if (opt.disabled) return;
              AndroidBridge.haptic('light');
              onSelect(opt.id);
            }}
            className="nn-option-row text-right disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nn-cyan)]"
          >
            {isSelected && <span aria-hidden="true" className="nn-option-rail" />}

            <div className="flex items-center gap-3 min-w-0">
              {opt.icon && (
                <span className="w-9 h-9 rounded-[11px] bg-[var(--nn-surface-recessed)] border border-[var(--nn-titanium-mid)] flex items-center justify-center shrink-0 text-[var(--nn-cyan)]">
                  {opt.icon}
                </span>
              )}
              <div className="min-w-0">
                <div className="nn-type-title truncate">{opt.title}</div>
                {opt.subtitle && (
                  <div className="nn-type-caption truncate">{opt.subtitle}</div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {opt.meta && (
                <span dir="ltr" className="nn-type-telemetry text-xs">
                  {opt.meta}
                </span>
              )}
              {isSelected && (
                <span className="w-5 h-5 rounded-full bg-[var(--nn-cyan-soft)] border border-[var(--nn-cyan-border)] flex items-center justify-center text-[var(--nn-cyan)]">
                  <Check className="w-3 h-3" strokeWidth={2.8} />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
   6. NoirInput — Recessed Obsidian / Titanium Input Chassis
   -------------------------------------------------------------------------- */

export interface NoirInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingSlot?: ReactNode;
  containerClassName?: string;
}

export const NoirInput = forwardRef<HTMLInputElement, NoirInputProps>(
  function NoirInput(
    {
      label,
      hint,
      error,
      leadingIcon,
      trailingSlot,
      containerClassName,
      className,
      id,
      ...rest
    },
    ref
  ) {
    const autoId = useId();
    const inputId = id ?? autoId;

    return (
      <div className={cx('space-y-1.5', containerClassName)}>
        {label && (
          <label htmlFor={inputId} className="nn-type-caption block">
            {label}
          </label>
        )}

        <div
          className={cx(
            'nn-input-shell',
            error && 'border-[var(--nn-crimson)]'
          )}
        >
          {leadingIcon && (
            <span className="text-[var(--nn-ink-muted)] shrink-0">
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            className={cx('nn-input-field', className)}
            {...rest}
          />
          {trailingSlot && <span className="shrink-0">{trailingSlot}</span>}
        </div>

        {error ? (
          <p role="alert" className="text-xs font-semibold text-[var(--nn-crimson)]">
            {error}
          </p>
        ) : hint ? (
          <p className="nn-type-caption">{hint}</p>
        ) : null}
      </div>
    );
  }
);
