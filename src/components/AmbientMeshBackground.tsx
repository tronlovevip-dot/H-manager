import { memo, useMemo, type CSSProperties } from 'react';
import {
  getAmbientPoolProfile,
  normalizeAmbientMood,
  type AmbientMeshMood,
} from '../utils/ambientMeshLogic';
import type { ThemeMode } from '../utils/themeMode';

export interface AmbientMeshBackgroundProps {
  /** Contextual atmospheric mood that smoothly transitions over 900ms */
  mood?: AmbientMeshMood;
  /** Active light/dark theme mode for OLED-safe contrast calibration */
  themeMode?: ThemeMode;
  /** Optional additional class names for custom compositions */
  className?: string;
}

/**
 * AmbientMeshBackground — High-Visibility Optical Mesh Gradient Engine
 *
 * Mounted once behind the root app shell (`fixed inset-0 -z-10 pointer-events-none overflow-hidden`).
 * True deep obsidian `#020206` base canvas + 4 large heavily blurred CSS light orbs:
 *   1. Top-Right: Electric Cyan `#00E5FF` (opacity 0.42, w-[75vw] h-[55vw])
 *   2. Center-Left: Royal Violet `#7C3AED` (opacity 0.46, w-[80vw] h-[65vw])
 *   3. Bottom-Center/Right: Deep Sapphire `#0284C7` (opacity 0.32)
 *   4. Upper-Center/VIP: Warm Champagne Gold `#E6B84F` (opacity 0.22)
 * Plus subtle radial edge vignette and static inline SVG grain (opacity 0.035).
 */
export const AmbientMeshBackground = memo(function AmbientMeshBackground({
  mood = 'default',
  themeMode = 'dark',
  className = '',
}: AmbientMeshBackgroundProps) {
  const safeMood = normalizeAmbientMood(mood);
  const profile = useMemo(
    () => getAmbientPoolProfile(safeMood, themeMode),
    [safeMood, themeMode]
  );

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh-background"
      data-ambient-mood={safeMood}
      data-ambient-theme={themeMode}
      className={`ambient-mesh-root fixed inset-0 -z-10 pointer-events-none overflow-hidden select-none ${className}`}
    >
      {/* True Deep Obsidian #020306 Base Canvas */}
      <div className="ambient-mesh-canvas absolute inset-0" />

      {/* Orb 1 — Top-Right: Electric Cyan (--accent-cyan) */}
      <div
        data-ambient-pool="a"
        className="ambient-mesh-pool-wrap ambient-mesh-pool-a-wrap"
        style={{ '--pool-base-opacity': profile.poolA } as CSSProperties}
      >
        <div className="ambient-mesh-pool ambient-mesh-pool-a" />
      </div>

      {/* Orb 2 — Center-Left: Royal Violet (--accent-violet) */}
      <div
        data-ambient-pool="b"
        className="ambient-mesh-pool-wrap ambient-mesh-pool-b-wrap"
        style={{ '--pool-base-opacity': profile.poolB } as CSSProperties}
      >
        <div className="ambient-mesh-pool ambient-mesh-pool-b" />
      </div>

      {/* Orb 3 — Bottom-Center/Right: Deep Sapphire */}
      <div
        data-ambient-pool="c"
        className="ambient-mesh-pool-wrap ambient-mesh-pool-c-wrap"
        style={{ '--pool-base-opacity': profile.poolC } as CSSProperties}
      >
        <div className="ambient-mesh-pool ambient-mesh-pool-c" />
      </div>

      {/* Orb 4 — Upper-Center/VIP Accent: Champagne Gold (--accent-gold) */}
      <div
        data-ambient-pool="d"
        className="ambient-mesh-pool-wrap ambient-mesh-pool-d-wrap"
        style={{ '--pool-base-opacity': profile.poolD } as CSSProperties}
      >
        <div className="ambient-mesh-pool ambient-mesh-pool-d">
          <div
            className="ambient-mesh-tint ambient-mesh-tint-vip"
            style={{ opacity: safeMood === 'vip' ? 1 : 0 }}
          />
          <div
            className="ambient-mesh-tint ambient-mesh-tint-active"
            style={{ opacity: safeMood === 'active' ? 1 : 0 }}
          />
          <div
            className="ambient-mesh-tint ambient-mesh-tint-alert"
            style={{ opacity: safeMood === 'alert' ? 1 : 0 }}
          />
        </div>
      </div>

      {/* Subtle Radial Vignette */}
      <div className="ambient-mesh-vignette absolute inset-0" />

      {/* Inline SVG Grain Overlay (opacity 0.035) */}
      <div data-ambient-grain="true" className="ambient-mesh-grain absolute inset-0" />
    </div>
  );
});

export default AmbientMeshBackground;
