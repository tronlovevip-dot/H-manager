export interface NeonParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  color: string;
  phase: number;
}

const HUD_NEON_COLORS = [
  '168, 85, 247',  // Purple Neon
  '192, 132, 252', // Lavender Glow
  '96, 165, 250',  // Electric Blue
  '56, 189, 248',  // Cyan HUD Accent
] as const;

const HUD_DAYLIGHT_COLORS = [
  '109, 40, 217',  // Deep Violet
  '124, 58, 237',  // Rich Purple
  '37, 99, 235',   // Royal Cobalt
  '2, 132, 199',   // Crisp Sky Blue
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

  return Array.from({ length: safeCount }, (_, idx) => {
    const r1 = deterministicUnit(idx + 1);
    const r2 = deterministicUnit(idx + 101);
    const r3 = deterministicUnit(idx + 211);
    const r4 = deterministicUnit(idx + 317);
    const r5 = deterministicUnit(idx + 433);

    return {
      x: r1 * safeW,
      y: r2 * safeH,
      vx: (r3 - 0.5) * 0.28,
      vy: -0.14 - r4 * 0.24,
      radius: 1.0 + r5 * 1.4,
      alpha: 0.22 + r3 * 0.34,
      color: palette[idx % palette.length],
      phase: r2 * Math.PI * 2,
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
    phase: (particle.phase + 0.02 * clampedScale) % (Math.PI * 2),
  };
}
