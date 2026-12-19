export type ParticleLuminosityTier = 'spark' | 'star' | 'orb';

export interface NeonParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  color: string;
  phase: number;
  tier?: ParticleLuminosityTier;
  glowScale?: number;
}

/**
 * Harmonious NITRO 5G-NET analogous crystal spectrum (Cyan -> Sky -> Sapphire -> Violet -> Lavender)
 * Calibrated specifically for Obsidian HUD dark frosted glass without clashing hues.
 */
export const HUD_NEON_COLORS = [
  '0, 229, 255',   // NITRO Electric Cyan (--hud-accent-blue)
  '56, 189, 248',  // Luminous Sky Azure
  '99, 102, 241',  // Sapphire Indigo
  '139, 92, 246',  // NITRO Royal Violet (--hud-accent-violet)
  '167, 139, 250', // Soft Crystal Lavender (--accent-main)
] as const;

/**
 * Airy daylight crystal tones that refract softly through white frosted glass
 * without creating muddy or dark polka-dot patches on light backgrounds.
 */
export const HUD_DAYLIGHT_COLORS = [
  '56, 189, 248',  // Clear Sky Crystal
  '99, 102, 241',  // Soft Periwinkle Indigo
  '139, 92, 246',  // Airy Amethyst Glow
  '14, 165, 233',  // Daylight Cerulean
  '167, 139, 250', // Translucent Lavender
] as const;

export function getResponsiveParticleCount(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 24;
  if (viewportWidth < 480) return 24;
  if (viewportWidth < 900) return 32;
  return 44;
}

function deterministicUnit(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

export function resolveParticleTier(idx: number): ParticleLuminosityTier {
  const mod = Math.abs(Math.floor(idx)) % 8;
  // 25% soft atmospheric bokeh orbs, 37.5% jewel starlight nodes, 37.5% delicate sparks
  if (mod === 0 || mod === 4) return 'orb';
  if (mod === 1 || mod === 3 || mod === 6) return 'star';
  return 'spark';
}

/**
 * Smoothstep edge attenuation so particles gracefully fade to 0 before wrapping
 * across viewport boundaries, preventing abrupt pop-in / teleporting artifacts.
 */
export function computeParticleEdgeFade(
  x: number,
  y: number,
  width: number,
  height: number,
  fadeBandX = 40,
  fadeBandY = 56
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const distX = Math.min(x, safeW - x);
  const distY = Math.min(y, safeH - y);

  const tx = Math.max(0, Math.min(1, distX / Math.max(1, fadeBandX)));
  const ty = Math.max(0, Math.min(1, distY / Math.max(1, fadeBandY)));

  const smoothX = tx * tx * (3 - 2 * tx);
  const smoothY = ty * ty * (3 - 2 * ty);
  return smoothX * smoothY;
}

export function createParticleSeeds(
  count: number,
  width: number,
  height: number,
  themeMode: 'light' | 'dark' = 'dark'
): NeonParticle[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const safeCount = Math.max(0, Math.min(80, Math.floor(count)));
  const palette = themeMode === 'light' ? HUD_DAYLIGHT_COLORS : HUD_NEON_COLORS;
  const isLight = themeMode === 'light';

  return Array.from({ length: safeCount }, (_, idx) => {
    const r1 = deterministicUnit(idx + 1);
    const r2 = deterministicUnit(idx + 101);
    const r3 = deterministicUnit(idx + 211);
    const r4 = deterministicUnit(idx + 317);
    const r5 = deterministicUnit(idx + 433);
    const tier = resolveParticleTier(idx);

    // Keep cohesive color distribution: orbs favor deeper indigo/violet/cyan ambient glow
    const color = palette[idx % palette.length];

    if (tier === 'orb') {
      return {
        x: r1 * safeW,
        y: r2 * safeH,
        vx: (r3 - 0.5) * 0.16,
        vy: -0.09 - r4 * 0.14,
        radius: 6.0 + r5 * 3.0,
        alpha: isLight ? 0.34 + r3 * 0.16 : 0.56 + r3 * 0.22,
        color,
        phase: r2 * Math.PI * 2,
        tier,
        glowScale: 4.8,
      };
    }

    if (tier === 'star') {
      return {
        x: r1 * safeW,
        y: r2 * safeH,
        vx: (r3 - 0.5) * 0.22,
        vy: -0.15 - r4 * 0.20,
        radius: 2.0 + r5 * 1.2,
        alpha: isLight ? 0.52 + r3 * 0.20 : 0.78 + r3 * 0.18,
        color,
        phase: r2 * Math.PI * 2,
        tier,
        glowScale: 4.2,
      };
    }

    return {
      x: r1 * safeW,
      y: r2 * safeH,
      vx: (r3 - 0.5) * 0.26,
      vy: -0.18 - r4 * 0.24,
      radius: 1.25 + r5 * 0.85,
      alpha: isLight ? 0.44 + r3 * 0.20 : 0.66 + r3 * 0.22,
      color,
      phase: r2 * Math.PI * 2,
      tier,
      glowScale: 3.2,
    };
  });
}

export function stepParticle(
  particle: NeonParticle,
  width: number,
  height: number,
  deltaScale = 1
): NeonParticle {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const clampedScale = Math.max(0.1, Math.min(3, deltaScale));
  const margin = 12;

  let nx = particle.x + particle.vx * clampedScale;
  let ny = particle.y + particle.vy * clampedScale;

  if (nx < -margin) nx = safeW + margin;
  else if (nx > safeW + margin) nx = -margin;

  if (ny < -margin) ny = safeH + margin;
  else if (ny > safeH + margin) ny = -margin;

  return {
    ...particle,
    x: nx,
    y: ny,
    phase: (particle.phase + 0.018 * clampedScale) % (Math.PI * 2),
  };
}
