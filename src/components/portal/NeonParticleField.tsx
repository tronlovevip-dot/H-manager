import { useEffect, useRef, useState } from 'react';
import {
  computeParticleEdgeFade,
  createParticleSeeds,
  getResponsiveParticleCount,
  stepParticle,
  type NeonParticle,
  type ParticleLuminosityTier,
} from '../../utils/particleFieldLogic';

import type { ThemeMode } from '../../utils/themeMode';

interface NeonParticleFieldProps {
  themeMode?: ThemeMode;
}

const SPRITE_SIZES: Record<ParticleLuminosityTier, number> = {
  orb: 128,
  star: 96,
  spark: 64,
};

function createGlowSprite(
  color: string,
  tier: ParticleLuminosityTier,
  isDark: boolean
): HTMLCanvasElement {
  const size = SPRITE_SIZES[tier];
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;

  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  const half = size / 2;
  // Feather strictly inside 94% radius so sprite edges never show square clipping
  const outerRadius = half * 0.94;
  const grad = sctx.createRadialGradient(half, half, 0, half, half, outerRadius);

  if (tier === 'orb') {
    // Silky, pure-color ambient bokeh glow (no harsh white center blob) that refracts cleanly behind frosted glass
    if (isDark) {
      grad.addColorStop(0.0, `rgba(${color}, 0.68)`);
      grad.addColorStop(0.24, `rgba(${color}, 0.44)`);
      grad.addColorStop(0.54, `rgba(${color}, 0.16)`);
      grad.addColorStop(0.82, `rgba(${color}, 0.04)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    } else {
      grad.addColorStop(0.0, `rgba(${color}, 0.42)`);
      grad.addColorStop(0.32, `rgba(${color}, 0.22)`);
      grad.addColorStop(0.68, `rgba(${color}, 0.07)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    }
  } else if (tier === 'star') {
    // Refined crystal starlight node: tiny pinpoint core blending seamlessly into saturated brand hue
    if (isDark) {
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
      grad.addColorStop(0.10, `rgba(${color}, 0.92)`);
      grad.addColorStop(0.32, `rgba(${color}, 0.46)`);
      grad.addColorStop(0.66, `rgba(${color}, 0.12)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    } else {
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(0.16, `rgba(${color}, 0.72)`);
      grad.addColorStop(0.48, `rgba(${color}, 0.22)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    }
  } else {
    // Delicate drifting luminous ember
    if (isDark) {
      grad.addColorStop(0.0, 'rgba(248, 250, 255, 0.92)');
      grad.addColorStop(0.18, `rgba(${color}, 0.80)`);
      grad.addColorStop(0.52, `rgba(${color}, 0.20)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    } else {
      grad.addColorStop(0.0, `rgba(${color}, 0.74)`);
      grad.addColorStop(0.38, `rgba(${color}, 0.26)`);
      grad.addColorStop(1.0, `rgba(${color}, 0)`);
    }
  }

  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, size, size);
  return sprite;
}

export function NeonParticleField({ themeMode = 'dark' }: NeonParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [particleCount, setParticleCount] = useState<number>(() =>
    typeof window !== 'undefined'
      ? getResponsiveParticleCount(window.innerWidth)
      : 32
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const isDark = themeMode === 'dark';
    const reduceMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let particles: NeonParticle[] = [];
    let rafId = 0;
    let resizeTimer = 0;
    let lastTs = performance.now();

    // Offscreen pre-rendered glow sprite cache: zero runtime shadowBlur & zero per-frame gradients
    const spriteCache = new Map<string, HTMLCanvasElement>();
    const getSprite = (color: string, tier: ParticleLuminosityTier): HTMLCanvasElement => {
      const key = `${tier}:${color}`;
      let sprite = spriteCache.get(key);
      if (!sprite) {
        sprite = createGlowSprite(color, tier, isDark);
        spriteCache.set(key, sprite);
      }
      return sprite;
    };

    const configureCanvas = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const nextCount = getResponsiveParticleCount(width);
      setParticleCount(nextCount);
      particles = createParticleSeeds(nextCount, width, height, themeMode);
    };

    const drawFrame = (stepScale: number, animate: boolean) => {
      ctx.clearRect(0, 0, width, height);
      // 'screen' preserves rich luminous hue saturation in dark mode without blowing out to harsh flat white
      ctx.globalCompositeOperation = isDark ? 'screen' : 'source-over';

      for (let i = 0; i < particles.length; i++) {
        const p = animate
          ? (particles[i] = stepParticle(particles[i], width, height, stepScale))
          : particles[i];

        const edgeFade = computeParticleEdgeFade(p.x, p.y, width, height);
        if (edgeFade <= 0.004) continue;

        const tier: ParticleLuminosityTier = p.tier ?? 'spark';
        const glowScale = p.glowScale ?? 3.6;
        const breathe =
          tier === 'orb'
            ? 0.84 + 0.16 * Math.sin(p.phase)
            : 0.76 + 0.24 * Math.sin(p.phase * 1.25);
        const alpha = Math.min(1, p.alpha * breathe * edgeFade);

        // Gentle organic horizontal drift sway for fluid, weightless motion
        const swayX = tier === 'orb' ? Math.sin(p.phase * 0.7) * 2.5 : Math.sin(p.phase) * 1.2;
        const drawX = p.x + swayX;
        const drawY = p.y;

        // GPU-accelerated texture blit from high-res pre-rendered offscreen glow sprite
        const sprite = getSprite(p.color, tier);
        const drawRadius = p.radius * glowScale * (tier === 'orb' ? 0.94 + 0.06 * breathe : 1);
        const drawDiameter = drawRadius * 2;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, drawX - drawRadius, drawY - drawRadius, drawDiameter, drawDiameter);
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    const handleResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        configureCanvas();
        if (reduceMotionQuery?.matches) {
          drawFrame(1, false);
        }
      }, 120);
    };

    configureCanvas();

    if (reduceMotionQuery?.matches) {
      drawFrame(1, false);
      window.addEventListener('resize', handleResize);
      return () => {
        window.clearTimeout(resizeTimer);
        window.removeEventListener('resize', handleResize);
        spriteCache.clear();
      };
    }

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(48, Math.max(8, now - lastTs));
      drawFrame(dt / 16.6667, true);
      lastTs = now;
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastTs = performance.now();
        if (!rafId) {
          rafId = window.requestAnimationFrame(tick);
        }
      }
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearTimeout(resizeTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      spriteCache.clear();
    };
  }, [themeMode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="hud-particle-canvas"
      data-particle-count={particleCount}
      className="pointer-events-none fixed inset-0 z-0 w-full h-full opacity-60 dark:opacity-95"
    />
  );
}
