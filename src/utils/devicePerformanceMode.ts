export interface DeviceCapabilityHints {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  prefersReducedMotion?: boolean;
}

/**
 * Automatically enables a lighter glass-rendering path on budget Android phones
 * (<= 4 GB RAM or <= 4 CPU cores) or when reduced motion is requested,
 * reducing stacked GPU backdrop-blur passes without changing visual structure.
 */
export function shouldEnableLiteGlassMode(hints: DeviceCapabilityHints): boolean {
  if (hints.prefersReducedMotion) return true;
  if (
    typeof hints.deviceMemory === 'number' &&
    Number.isFinite(hints.deviceMemory) &&
    hints.deviceMemory > 0 &&
    hints.deviceMemory <= 4
  ) {
    return true;
  }
  if (
    typeof hints.hardwareConcurrency === 'number' &&
    Number.isFinite(hints.hardwareConcurrency) &&
    hints.hardwareConcurrency > 0 &&
    hints.hardwareConcurrency <= 4
  ) {
    return true;
  }
  return false;
}

export function applyDevicePerformanceModeAttribute(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = shouldEnableLiteGlassMode({
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    prefersReducedMotion,
  });
  if (lite) {
    document.documentElement.setAttribute('data-nitro-perf', 'lite');
  } else {
    document.documentElement.removeAttribute('data-nitro-perf');
  }
  return lite;
}
