import { useEffect, useRef, useState } from 'react';
import {
  createParticleSeeds,
  getResponsiveParticleCount,
  stepParticle,
  type NeonParticle,
} from '../../utils/particleFieldLogic';

import type { ThemeMode } from '../../utils/themeMode';

interface NeonParticleFieldProps {
  themeMode?: ThemeMode;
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
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let particles: NeonParticle[] = [];
    let rafId = 0;
    let lastTs = performance.now();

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

      for (let i = 0; i < particles.length; i++) {
        const p = animate
          ? (particles[i] = stepParticle(particles[i], width, height, stepScale))
          : particles[i];

        const pulse = 0.8 + 0.2 * Math.sin(p.phase);
        const alpha = p.alpha * pulse;

        // Soft outer halo
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 3.1, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.color}, ${(alpha * 0.2).toFixed(3)})`;
        ctx.fill();

        // Subtle high-tech speed tail upward/opposite velocity
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 18, p.y - p.vy * 18);
        ctx.strokeStyle = `rgba(${p.color}, ${(alpha * 0.42).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, p.radius * 0.65);
        ctx.lineCap = 'round';
        ctx.stroke();

        // Crisp core
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.color}, ${Math.min(0.85, alpha + 0.14).toFixed(3)})`;
        ctx.fill();
      }
    };

    configureCanvas();

    if (reduceMotionQuery?.matches) {
      drawFrame(1, false);
      window.addEventListener('resize', configureCanvas);
      return () => {
        window.removeEventListener('resize', configureCanvas);
      };
    }

    const tick = (now: number) => {
      if (!document.hidden) {
        const dt = Math.min(48, Math.max(8, now - lastTs));
        drawFrame(dt / 16.6667, true);
      }
      lastTs = now;
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      lastTs = performance.now();
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', configureCanvas);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', configureCanvas);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [themeMode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="hud-particle-canvas"
      data-particle-count={particleCount}
      className="pointer-events-none fixed inset-0 z-0 w-full h-full opacity-25 dark:opacity-30"
    />
  );
}
