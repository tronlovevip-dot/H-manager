import type { AmbientMeshMood } from './ambientMeshLogic';
import type { ThemeMode } from './themeMode';

export interface OpticalRibbonPalette {
  /** Base veil tint behind ribbons */
  baseCenter: string;
  baseEdge: string;
  /** 3 layered liquid-aurora ribbon gradients [start, mid, end] */
  ribbons: ReadonlyArray<{
    stops: readonly [string, string, string];
    spineColor: string;
    widthRatio: number;
    baseYRatio: number;
    amplitudeRatio: number;
    speed: number;
    phase: number;
    tilt: number;
  }>;
  /** Subtle curved fiber-optic harmonic filaments */
  filamentColor: string;
  filamentHighlight: string;
  /** Drifting optical bokeh orbs that create tangible glass refraction */
  bokehColors: readonly [string, string, string];
  /** Composite mode for ribbons ('screen' on obsidian, 'source-over' on daylight) */
  blendMode: 'screen' | 'source-over';
}

export interface RibbonSamplePoint {
  x: number;
  y: number;
}

export interface BokehOrbState {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  colorIndex: 0 | 1 | 2;
  /** Crisp specular orb vs soft deep-field orb */
  crisp: boolean;
}

/**
 * Deterministic curated optical palettes calibrated for NITRO Liquid Glass refraction.
 * Dark mode keeps a true deep obsidian canvas (#030408) with sculptural cyan/indigo/sapphire
 * silk ribbons; Light mode uses sunlit alabaster with sapphire/periwinkle satin waves so
 * translucent glass containers visibly bend and diffuse moving light behind them.
 */
export function getOpticalBackdropPalette(
  mood: AmbientMeshMood,
  theme: ThemeMode
): OpticalRibbonPalette {
  if (theme === 'light') {
    if (mood === 'vip') {
      return {
        baseCenter: '#F9FAFE',
        baseEdge: '#EDF1FA',
        ribbons: [
          {
            stops: ['rgba(234,179,8,0.24)', 'rgba(212,163,66,0.42)', 'rgba(180,128,42,0.22)'],
            spineColor: 'rgba(255, 248, 224, 0.78)',
            widthRatio: 0.34,
            baseYRatio: 0.24,
            amplitudeRatio: 0.12,
            speed: 0.32,
            phase: 0.4,
            tilt: -0.14,
          },
          {
            stops: ['rgba(99,102,241,0.22)', 'rgba(79,70,229,0.32)', 'rgba(139,92,246,0.22)'],
            spineColor: 'rgba(238, 242, 255, 0.68)',
            widthRatio: 0.38,
            baseYRatio: 0.58,
            amplitudeRatio: 0.14,
            speed: 0.24,
            phase: 2.3,
            tilt: 0.11,
          },
          {
            stops: ['rgba(139,92,246,0.20)', 'rgba(217,169,78,0.32)', 'rgba(139,92,246,0.20)'],
            spineColor: 'rgba(255, 251, 235, 0.64)',
            widthRatio: 0.28,
            baseYRatio: 0.80,
            amplitudeRatio: 0.10,
            speed: 0.38,
            phase: 4.1,
            tilt: -0.09,
          },
        ],
        filamentColor: 'rgba(169, 131, 60, 0.18)',
        filamentHighlight: 'rgba(217, 169, 78, 0.34)',
        bokehColors: [
          'rgba(212,163,66,0.36)',
          'rgba(99,102,241,0.26)',
          'rgba(139,92,246,0.28)',
        ],
        blendMode: 'source-over',
      };
    }

    if (mood === 'alert') {
      return {
        baseCenter: '#FAF9FC',
        baseEdge: '#F0F1F8',
        ribbons: [
          {
            stops: ['rgba(245,158,11,0.22)', 'rgba(234,88,12,0.34)', 'rgba(244,63,94,0.20)'],
            spineColor: 'rgba(255, 240, 220, 0.70)',
            widthRatio: 0.34,
            baseYRatio: 0.26,
            amplitudeRatio: 0.12,
            speed: 0.34,
            phase: 0.6,
            tilt: -0.12,
          },
          {
            stops: ['rgba(109,40,217,0.18)', 'rgba(192,132,252,0.28)', 'rgba(99,102,241,0.20)'],
            spineColor: 'rgba(224, 242, 254, 0.65)',
            widthRatio: 0.36,
            baseYRatio: 0.64,
            amplitudeRatio: 0.13,
            speed: 0.25,
            phase: 2.5,
            tilt: 0.10,
          },
          {
            stops: ['rgba(245,158,11,0.18)', 'rgba(251,146,60,0.28)', 'rgba(217,119,6,0.18)'],
            spineColor: 'rgba(254, 243, 199, 0.62)',
            widthRatio: 0.26,
            baseYRatio: 0.84,
            amplitudeRatio: 0.09,
            speed: 0.39,
            phase: 4.4,
            tilt: -0.08,
          },
        ],
        filamentColor: 'rgba(217, 119, 6, 0.16)',
        filamentHighlight: 'rgba(245, 158, 11, 0.30)',
        bokehColors: [
          'rgba(245,158,11,0.30)',
          'rgba(139,92,246,0.24)',
          'rgba(244,63,94,0.20)',
        ],
        blendMode: 'source-over',
      };
    }

    // Light default & active: luminous sapphire, cerulean aqua & soft indigo silk waves
    const boost = mood === 'active' ? 1.15 : 1;
    return {
      baseCenter: '#F8FAFF',
      baseEdge: '#EAEFF9',
      ribbons: [
        {
          stops: [
            'rgba(192,132,252,0.26)',
            `rgba(139,92,246,${(0.40 * boost).toFixed(2)})`,
            'rgba(99,102,241,0.24)',
          ],
          spineColor: 'rgba(255, 255, 255, 0.82)',
          widthRatio: 0.34,
          baseYRatio: 0.23,
          amplitudeRatio: 0.12,
          speed: 0.34,
          phase: 0.35,
          tilt: -0.14,
        },
        {
          stops: [
            'rgba(129,140,248,0.24)',
            'rgba(99,102,241,0.36)',
            'rgba(139,92,246,0.24)',
          ],
          spineColor: 'rgba(238, 242, 255, 0.72)',
          widthRatio: 0.38,
          baseYRatio: 0.56,
          amplitudeRatio: 0.14,
          speed: 0.25,
          phase: 2.15,
          tilt: 0.12,
        },
        {
          stops: [
            'rgba(139,92,246,0.24)',
            'rgba(109,40,217,0.34)',
            'rgba(99,102,241,0.22)',
          ],
          spineColor: 'rgba(224, 242, 254, 0.68)',
          widthRatio: 0.30,
          baseYRatio: 0.80,
          amplitudeRatio: 0.11,
          speed: 0.39,
          phase: 4.05,
          tilt: -0.09,
        },
      ],
      filamentColor: 'rgba(109, 40, 217, 0.18)',
      filamentHighlight: 'rgba(99, 102, 241, 0.28)',
      bokehColors: [
        'rgba(139,92,246,0.34)',
        'rgba(99,102,241,0.30)',
        'rgba(139,92,246,0.30)',
      ],
      blendMode: 'source-over',
    };
  }

  // Dark Obsidian Modes
  if (mood === 'vip') {
    return {
      baseCenter: '#070912',
      baseEdge: '#020306',
      ribbons: [
        {
          stops: ['rgba(230,194,122,0.24)', 'rgba(212,175,55,0.44)', 'rgba(123,92,255,0.24)'],
          spineColor: 'rgba(255, 242, 206, 0.64)',
          widthRatio: 0.34,
          baseYRatio: 0.24,
          amplitudeRatio: 0.12,
          speed: 0.32,
          phase: 0.5,
          tilt: -0.14,
        },
        {
          stops: ['rgba(91,53,213,0.26)', 'rgba(123,92,255,0.42)', 'rgba(212,175,55,0.24)'],
          spineColor: 'rgba(216, 204, 255, 0.52)',
          widthRatio: 0.40,
          baseYRatio: 0.56,
          amplitudeRatio: 0.14,
          speed: 0.24,
          phase: 2.4,
          tilt: 0.12,
        },
        {
          stops: ['rgba(192,132,252,0.20)', 'rgba(230,194,122,0.34)', 'rgba(91,53,213,0.22)'],
          spineColor: 'rgba(243, 217, 153, 0.52)',
          widthRatio: 0.30,
          baseYRatio: 0.80,
          amplitudeRatio: 0.11,
          speed: 0.37,
          phase: 4.2,
          tilt: -0.10,
        },
      ],
      filamentColor: 'rgba(230, 194, 122, 0.20)',
      filamentHighlight: 'rgba(255, 238, 194, 0.38)',
      bokehColors: [
        'rgba(230,194,122,0.44)',
        'rgba(123,92,255,0.38)',
        'rgba(192,132,252,0.34)',
      ],
      blendMode: 'screen',
    };
  }

  if (mood === 'alert') {
    return {
      baseCenter: '#08070F',
      baseEdge: '#020306',
      ribbons: [
        {
          stops: ['rgba(245,158,11,0.24)', 'rgba(234,88,12,0.40)', 'rgba(244,63,94,0.22)'],
          spineColor: 'rgba(254, 215, 170, 0.56)',
          widthRatio: 0.34,
          baseYRatio: 0.25,
          amplitudeRatio: 0.12,
          speed: 0.36,
          phase: 0.7,
          tilt: -0.12,
        },
        {
          stops: ['rgba(124,58,237,0.22)', 'rgba(91,53,213,0.36)', 'rgba(245,158,11,0.22)'],
          spineColor: 'rgba(253, 186, 116, 0.46)',
          widthRatio: 0.38,
          baseYRatio: 0.58,
          amplitudeRatio: 0.13,
          speed: 0.26,
          phase: 2.6,
          tilt: 0.11,
        },
        {
          stops: ['rgba(109,40,217,0.20)', 'rgba(139,92,246,0.30)', 'rgba(245,158,11,0.20)'],
          spineColor: 'rgba(186, 230, 253, 0.44)',
          widthRatio: 0.28,
          baseYRatio: 0.82,
          amplitudeRatio: 0.10,
          speed: 0.40,
          phase: 4.5,
          tilt: -0.09,
        },
      ],
      filamentColor: 'rgba(245, 158, 11, 0.18)',
      filamentHighlight: 'rgba(253, 186, 116, 0.36)',
      bokehColors: [
        'rgba(245,158,11,0.40)',
        'rgba(244,63,94,0.30)',
        'rgba(192,132,252,0.30)',
      ],
      blendMode: 'screen',
    };
  }

  // Dark default & active: Deep Obsidian + Liquid Electric Cyan + Royal Violet + Sapphire Aurora
  const activeBoost = mood === 'active' ? 1.15 : 1;
  return {
    baseCenter: '#060A16',
    baseEdge: '#020306',
    ribbons: [
      {
        stops: [
          'rgba(139,92,246,0.26)',
          `rgba(192,132,252,${(0.44 * activeBoost).toFixed(2)})`,
          'rgba(99,102,241,0.26)',
        ],
        spineColor: 'rgba(206, 253, 255, 0.68)',
        widthRatio: 0.34,
        baseYRatio: 0.24,
        amplitudeRatio: 0.12,
        speed: 0.34,
        phase: 0.3,
        tilt: -0.15,
      },
      {
        stops: [
          'rgba(91,53,213,0.28)',
          'rgba(123,92,255,0.46)',
          'rgba(139,92,246,0.28)',
        ],
        spineColor: 'rgba(224, 214, 255, 0.54)',
        widthRatio: 0.42,
        baseYRatio: 0.56,
        amplitudeRatio: 0.14,
        speed: 0.24,
        phase: 2.1,
        tilt: 0.13,
      },
      {
        stops: [
          'rgba(109,40,217,0.26)',
          `rgba(139,92,246,${(0.42 * activeBoost).toFixed(2)})`,
          'rgba(109,74,255,0.26)',
        ],
        spineColor: 'rgba(196, 244, 255, 0.56)',
        widthRatio: 0.32,
        baseYRatio: 0.80,
        amplitudeRatio: 0.11,
        speed: 0.39,
        phase: 4.1,
        tilt: -0.10,
      },
    ],
    filamentColor: 'rgba(192, 132, 252, 0.20)',
    filamentHighlight: 'rgba(165, 243, 252, 0.42)',
    bokehColors: [
      'rgba(192,132,252,0.46)',
      'rgba(123,92,255,0.44)',
      'rgba(139,92,246,0.40)',
    ],
    blendMode: 'screen',
  };
}

/**
 * Computes smooth organic wave sample points spanning across the viewport (with horizontal bleed)
 * so liquid aurora ribbons glide seamlessly behind frosted glass containers.
 */
export function computeRibbonSamplePoints(params: {
  width: number;
  height: number;
  timeSec: number;
  baseYRatio: number;
  amplitudeRatio: number;
  speed: number;
  phase: number;
  tilt: number;
  segments?: number;
}): RibbonSamplePoint[] {
  const {
    width,
    height,
    timeSec,
    baseYRatio,
    amplitudeRatio,
    speed,
    phase,
    tilt,
    segments = 10,
  } = params;

  const safeSegments = Math.max(4, Math.min(24, Math.floor(segments)));
  const bleedX = width * 0.14;
  const totalSpan = width + bleedX * 2;
  const baseY = height * baseYRatio;
  const amp = height * amplitudeRatio;

  const points: RibbonSamplePoint[] = [];
  for (let i = 0; i <= safeSegments; i += 1) {
    const u = i / safeSegments; // 0..1
    const x = -bleedX + u * totalSpan;
    const tiltOffset = (u - 0.5) * height * tilt;
    const primaryWave = Math.sin(u * Math.PI * 2.1 + timeSec * speed + phase) * amp;
    const harmonicWave =
      Math.cos(u * Math.PI * 3.6 - timeSec * speed * 0.65 + phase * 1.4) * (amp * 0.42);
    const breathWave = Math.sin(timeSec * speed * 0.45 + phase) * (amp * 0.28);

    points.push({
      x,
      y: baseY + tiltOffset + primaryWave + harmonicWave + breathWave,
    });
  }

  return points;
}

const BOKEH_SEEDS: ReadonlyArray<{
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  radiusPx: number;
  alpha: number;
  phase: number;
  colorIndex: 0 | 1 | 2;
  crisp: boolean;
}> = [
  // Deep luminous glass-refraction bokeh orbs (large soft halos that glide right behind cards)
  { x0: 0.18, y0: 0.20, vx: 0.011, vy: 0.007, radiusPx: 118, alpha: 0.46, phase: 0.2, colorIndex: 0, crisp: false },
  { x0: 0.78, y0: 0.24, vx: -0.009, vy: 0.008, radiusPx: 136, alpha: 0.44, phase: 1.4, colorIndex: 1, crisp: false },
  { x0: 0.52, y0: 0.46, vx: 0.008, vy: -0.006, radiusPx: 148, alpha: 0.40, phase: 2.8, colorIndex: 2, crisp: false },
  { x0: 0.26, y0: 0.72, vx: 0.010, vy: -0.007, radiusPx: 124, alpha: 0.42, phase: 3.9, colorIndex: 1, crisp: false },
  { x0: 0.80, y0: 0.76, vx: -0.011, vy: -0.005, radiusPx: 130, alpha: 0.44, phase: 5.1, colorIndex: 0, crisp: false },
  { x0: 0.42, y0: 0.16, vx: -0.007, vy: 0.009, radiusPx: 96, alpha: 0.36, phase: 1.1, colorIndex: 2, crisp: false },
  // Medium-crisp optical droplets that look razor-sharp outside glass and frost inside glass
  { x0: 0.12, y0: 0.36, vx: 0.016, vy: -0.009, radiusPx: 34, alpha: 0.52, phase: 0.6, colorIndex: 0, crisp: true },
  { x0: 0.86, y0: 0.38, vx: -0.014, vy: 0.010, radiusPx: 28, alpha: 0.48, phase: 2.0, colorIndex: 2, crisp: true },
  { x0: 0.64, y0: 0.28, vx: -0.012, vy: 0.012, radiusPx: 22, alpha: 0.55, phase: 3.3, colorIndex: 0, crisp: true },
  { x0: 0.34, y0: 0.58, vx: 0.015, vy: 0.008, radiusPx: 30, alpha: 0.48, phase: 4.7, colorIndex: 1, crisp: true },
  { x0: 0.72, y0: 0.64, vx: -0.013, vy: -0.011, radiusPx: 26, alpha: 0.50, phase: 5.6, colorIndex: 0, crisp: true },
  { x0: 0.22, y0: 0.86, vx: 0.014, vy: -0.008, radiusPx: 24, alpha: 0.46, phase: 1.8, colorIndex: 2, crisp: true },
  // Delicate micro specular glints
  { x0: 0.48, y0: 0.32, vx: 0.018, vy: -0.010, radiusPx: 10, alpha: 0.68, phase: 0.9, colorIndex: 0, crisp: true },
  { x0: 0.60, y0: 0.74, vx: -0.016, vy: -0.009, radiusPx: 9, alpha: 0.62, phase: 2.7, colorIndex: 2, crisp: true },
  { x0: 0.30, y0: 0.44, vx: 0.015, vy: 0.011, radiusPx: 8, alpha: 0.64, phase: 4.2, colorIndex: 1, crisp: true },
  { x0: 0.84, y0: 0.54, vx: -0.017, vy: -0.008, radiusPx: 11, alpha: 0.62, phase: 5.4, colorIndex: 0, crisp: true },
];

function wrapUnit(value: number): number {
  const m = value % 1;
  return m < 0 ? m + 1 : m;
}

/**
 * Evaluates smoothly drifting optical bokeh orbs for a given viewport and elapsed time.
 * Uses seamless modular wrapping + organic orbital sway so orbs never pop abruptly.
 */
export function computeBokehField(params: {
  width: number;
  height: number;
  timeSec: number;
  liteMode?: boolean;
}): BokehOrbState[] {
  const { width, height, timeSec, liteMode = false } = params;
  const count = liteMode ? 10 : BOKEH_SEEDS.length;
  const minDim = Math.max(320, Math.min(width, height));
  const scaleFactor = Math.min(1.25, Math.max(0.75, minDim / 640));

  const orbs: BokehOrbState[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = BOKEH_SEEDS[i];
    const uX = wrapUnit(seed.x0 + seed.vx * timeSec + Math.sin(timeSec * 0.28 + seed.phase) * 0.035);
    const uY = wrapUnit(seed.y0 + seed.vy * timeSec + Math.cos(timeSec * 0.24 + seed.phase) * 0.035);
    const pulse = 0.82 + 0.18 * Math.sin(timeSec * 0.65 + seed.phase);

    // Soft edge fade so wrapping across viewport boundaries is invisible
    const edgeFadeX = Math.min(1, uX / 0.12, (1 - uX) / 0.12);
    const edgeFadeY = Math.min(1, uY / 0.12, (1 - uY) / 0.12);
    const edgeAlpha = Math.max(0, Math.min(edgeFadeX, edgeFadeY));

    orbs.push({
      x: uX * width,
      y: uY * height,
      radius: seed.radiusPx * scaleFactor * (0.94 + 0.06 * pulse),
      alpha: seed.alpha * pulse * edgeAlpha,
      colorIndex: seed.colorIndex,
      crisp: seed.crisp,
    });
  }

  return orbs;
}
