import type { PortalSubRoute } from '../types/nitroFeatures';
import type { ThemeMode } from './themeMode';

export type AmbientMeshMood = 'default' | 'vip' | 'alert' | 'active';

export interface AmbientPoolOpacityProfile {
  /** Pool A: Top-right RTL electric cyan focal pool */
  poolA: number;
  /** Pool B: Center-left deep royal violet ambient pool */
  poolB: number;
  /** Pool C: Bottom molten champagne gold whisper pool */
  poolC: number;
  /** Pool D: Contextual mood-driven tint pool */
  poolD: number;
  /** Pool D radial gradient token (dark or daylight calibrated) */
  poolDTint: string;
}

export interface AmbientMoodContext {
  activeRoute: PortalSubRoute;
  isConnected: boolean;
  isBlocked?: boolean;
  hasActiveError?: boolean;
}

export const AMBIENT_MOOD_TRANSITION_MS = 900;

export const AMBIENT_DRIFT_DURATIONS_SEC = {
  poolA: 18,
  poolB: 24,
  poolC: 20,
  poolD: 16,
} as const;

export const AMBIENT_GRAIN_OPACITY = 0.035;

const VIP_ROUTES: ReadonlySet<PortalSubRoute> = new Set([
  'rewards',
  'games',
  'admin',
]);

/**
 * Pure contextual mood resolver for `<AmbientMeshBackground />`.
 * Priority: alert (block/error) > vip (Nitro Gifts, Games, Admin) > active (live session) > default.
 */
export function resolveAmbientMood(context: AmbientMoodContext): AmbientMeshMood {
  if (context.isBlocked || context.hasActiveError) {
    return 'alert';
  }
  if (VIP_ROUTES.has(context.activeRoute)) {
    return 'vip';
  }
  if (context.isConnected) {
    return 'active';
  }
  return 'default';
}

export function normalizeAmbientMood(raw: unknown): AmbientMeshMood {
  if (raw === 'vip' || raw === 'alert' || raw === 'active') {
    return raw;
  }
  return 'default';
}

/**
 * Unified Obsidian + Deep Midnight Indigo (#3B1E8A @ 0.18) ambient depth profile.
 * Gold (#E6C27A) is strictly isolated to the VIP/Rewards ("هدايا نيترو") mood.
 */
export function getAmbientPoolProfile(
  mood: AmbientMeshMood,
  themeMode: ThemeMode = 'dark'
): AmbientPoolOpacityProfile {
  const isLight = themeMode === 'light';

  switch (mood) {
    case 'vip':
      return {
        poolA: isLight ? 0.14 : 0.14,
        poolB: isLight ? 0.14 : 0.18,
        poolC: isLight ? 0.10 : 0.10,
        poolD: isLight ? 0.24 : 0.28,
        poolDTint: isLight
          ? 'radial-gradient(circle at 50% 50%, rgba(230, 194, 122, 0.36) 0%, rgba(212, 175, 55, 0.12) 45%, transparent 74%)'
          : 'radial-gradient(circle at 50% 50%, #E6C27A 0%, rgba(230, 194, 122, 0.38) 46%, transparent 78%)',
      };
    case 'active':
      return {
        poolA: isLight ? 0.20 : 0.20,
        poolB: isLight ? 0.14 : 0.18,
        poolC: isLight ? 0.12 : 0.12,
        poolD: isLight ? 0.10 : 0.10,
        poolDTint: isLight
          ? 'radial-gradient(circle at 50% 50%, rgba(192, 132, 252, 0.24) 0%, transparent 74%)'
          : 'radial-gradient(circle at 50% 50%, #C084FC 0%, rgba(192, 132, 252, 0.32) 44%, transparent 76%)',
      };
    case 'alert':
      return {
        poolA: isLight ? 0.10 : 0.10,
        poolB: isLight ? 0.12 : 0.14,
        poolC: isLight ? 0.08 : 0.08,
        poolD: isLight ? 0.20 : 0.22,
        poolDTint: isLight
          ? 'radial-gradient(circle at 50% 50%, rgba(245, 158, 11, 0.30) 0%, transparent 74%)'
          : 'radial-gradient(circle at 50% 50%, #F59E0B 0%, rgba(217, 119, 6, 0.36) 44%, transparent 76%)',
      };
    case 'default':
    default:
      return {
        poolA: isLight ? 0.16 : 0.14,
        poolB: isLight ? 0.14 : 0.18,
        poolC: isLight ? 0.10 : 0.10,
        poolD: isLight ? 0 : 0,
        poolDTint: 'transparent',
      };
  }
}
