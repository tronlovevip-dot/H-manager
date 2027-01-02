import { memo, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import {
  getAmbientPoolProfile,
  normalizeAmbientMood,
  type AmbientMeshMood,
} from '../utils/ambientMeshLogic';
import {
  computeBokehField,
  computeRibbonSamplePoints,
  getOpticalBackdropPalette,
  type OpticalRibbonPalette,
  type RibbonSamplePoint,
} from '../utils/opticalGlassBackdrop';
import type { ThemeMode } from '../utils/themeMode';

export interface AmbientMeshBackgroundProps {
  /** Contextual atmospheric mood that smoothly transitions over 900ms */
  mood?: AmbientMeshMood;
  /** Active light/dark theme mode for OLED-safe contrast calibration */
  themeMode?: ThemeMode;
  /** Optional additional class names for custom compositions */
  className?: string;
}

function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  points: readonly RibbonSamplePoint[]
): void {
  if (points.length < 2) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) * 0.5;
    const midY = (points[i].y + points[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

function drawAuroraSilkLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  palette: OpticalRibbonPalette,
  liteMode: boolean
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.save();

  // Tiny canvas-space Gaussian blur (4px on a ~200px canvas = ~24px optical silk softness at <1ms cost)
  if ('filter' in ctx) {
    ctx.filter = liteMode ? 'blur(2.5px)' : 'blur(4px)';
  }
  ctx.globalCompositeOperation = palette.blendMode;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ribbonSegments = liteMode ? 8 : 10;

  // Sculptural Liquid-Aurora Silk Ribbons (zero stroke banding)
  for (let rIdx = 0; rIdx < palette.ribbons.length; rIdx += 1) {
    const ribbon = palette.ribbons[rIdx];
    const centerPoints = computeRibbonSamplePoints({
      width,
      height,
      timeSec,
      baseYRatio: ribbon.baseYRatio,
      amplitudeRatio: ribbon.amplitudeRatio,
      speed: ribbon.speed,
      phase: ribbon.phase,
      tilt: ribbon.tilt,
      segments: ribbonSegments,
    });

    const baseBandPx = Math.max(24, height * ribbon.widthRatio);
    const breath = 0.93 + 0.07 * Math.sin(timeSec * ribbon.speed * 0.6 + ribbon.phase);
    const bandPx = baseBandPx * breath;

    const flowGrad = ctx.createLinearGradient(-width * 0.08, 0, width * 1.08, 0);
    flowGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    flowGrad.addColorStop(0.18, ribbon.stops[0]);
    flowGrad.addColorStop(0.5, ribbon.stops[1]);
    flowGrad.addColorStop(0.82, ribbon.stops[2]);
    flowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    const coreGrad = ctx.createLinearGradient(0, 0, width, 0);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    coreGrad.addColorStop(0.24, ribbon.stops[1]);
    coreGrad.addColorStop(0.54, ribbon.spineColor);
    coreGrad.addColorStop(0.82, ribbon.stops[1]);
    coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    // Wide luminous silk veil
    ctx.beginPath();
    traceSmoothCurve(ctx, centerPoints);
    ctx.strokeStyle = flowGrad;
    ctx.lineWidth = bandPx * 1.1;
    ctx.globalAlpha = 0.56;
    ctx.stroke();

    // Inner bright chromatic core
    ctx.beginPath();
    traceSmoothCurve(ctx, centerPoints);
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = bandPx * 0.38;
    ctx.globalAlpha = 0.44;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Deep-Field Soft Bokeh Blooms (smooth photographic glow behind frosted glass)
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }
  const orbs = computeBokehField({ width, height, timeSec, liteMode });
  for (let i = 0; i < orbs.length; i += 1) {
    const orb = orbs[i];
    if (orb.crisp || orb.alpha <= 0.01) continue;
    const color = palette.bokehColors[orb.colorIndex];

    ctx.save();
    ctx.globalAlpha = orb.alpha * 0.92;
    const radGrad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
    radGrad.addColorStop(0, color);
    radGrad.addColorStop(0.45, color);
    radGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = radGrad;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

function drawOpticalDetailLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  palette: OpticalRibbonPalette,
  liteMode: boolean
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.save();

  ctx.globalCompositeOperation = palette.blendMode;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ribbonSegments = liteMode ? 8 : 12;

  // Razor-fine specular silk crests that stay tack-sharp outside glass and visibly frost inside glass
  for (let rIdx = 0; rIdx < palette.ribbons.length; rIdx += 1) {
    const ribbon = palette.ribbons[rIdx];
    const centerPoints = computeRibbonSamplePoints({
      width,
      height,
      timeSec,
      baseYRatio: ribbon.baseYRatio,
      amplitudeRatio: ribbon.amplitudeRatio,
      speed: ribbon.speed,
      phase: ribbon.phase,
      tilt: ribbon.tilt,
      segments: ribbonSegments,
    });

    const crestGrad = ctx.createLinearGradient(0, 0, width, 0);
    crestGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    crestGrad.addColorStop(0.22, ribbon.stops[1]);
    crestGrad.addColorStop(0.55, ribbon.spineColor);
    crestGrad.addColorStop(0.84, ribbon.stops[1]);
    crestGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.beginPath();
    traceSmoothCurve(ctx, centerPoints);
    ctx.strokeStyle = crestGrad;
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.42;
    ctx.stroke();
  }

  // Precision Fiber-Optic Harmonic Wave Threads (guilloché optical depth)
  const filamentCount = liteMode ? 3 : 5;
  const edgeFadeGrad = ctx.createLinearGradient(0, 0, width, 0);
  edgeFadeGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  edgeFadeGrad.addColorStop(0.16, palette.filamentColor);
  edgeFadeGrad.addColorStop(0.5, palette.filamentHighlight);
  edgeFadeGrad.addColorStop(0.84, palette.filamentColor);
  edgeFadeGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.lineWidth = 0.85;
  for (let f = 0; f < filamentCount; f += 1) {
    const ratio = 0.18 + (f / Math.max(1, filamentCount - 1)) * 0.64;
    const pts = computeRibbonSamplePoints({
      width,
      height,
      timeSec,
      baseYRatio: ratio,
      amplitudeRatio: 0.065 + (f % 2) * 0.025,
      speed: 0.28 + f * 0.055,
      phase: f * 1.18 + 0.6,
      tilt: f % 2 === 0 ? -0.10 : 0.09,
      segments: ribbonSegments,
    });

    ctx.beginPath();
    traceSmoothCurve(ctx, pts);
    ctx.strokeStyle = edgeFadeGrad;
    ctx.globalAlpha = f % 2 === 0 ? 0.68 : 0.42;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Crisp Micro Specular Starlight Glints (near-field bokeh accents)
  const orbs = computeBokehField({ width, height, timeSec, liteMode });
  for (let i = 0; i < orbs.length; i += 1) {
    const orb = orbs[i];
    if (!orb.crisp || orb.alpha <= 0.01) continue;
    const color = palette.bokehColors[orb.colorIndex];

    ctx.save();
    ctx.globalAlpha = orb.alpha * 0.78;
    const radGrad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
    radGrad.addColorStop(0, palette.filamentHighlight);
    radGrad.addColorStop(0.28, color);
    radGrad.addColorStop(0.68, 'rgba(0, 0, 0, 0)');
    radGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = radGrad;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * AmbientMeshBackground — Architectural Liquid-Aurora & Optical Glass Refraction Backdrop
 *
 * Mounted once behind the root app shell (`fixed inset-0 -z-10 pointer-events-none overflow-hidden`).
 * Combines:
 *  1. Deep Obsidian (#030408) / Sunlit Alabaster (#F3F5FC) neutral base canvas
 *  2. 4 contextual CSS depth pools (driven by `ambientMeshLogic`)
 *  3. Dual-layer 2D Canvas Optical Engine:
 *     - Low-resolution canvas-blurred aurora & deep-bokeh layer (zero stroke banding, <1ms draw)
 *     - Full-DPR sharp fiber-optic harmonic filaments & starlight glints that visibly frost inside glass
 *  4. Edge vignette + subtle micro-grain overlay.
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
  const opticalPalette = useMemo(
    () => getOpticalBackdropPalette(safeMood, themeMode),
    [safeMood, themeMode]
  );

  const auroraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef<OpticalRibbonPalette>(opticalPalette);
  paletteRef.current = opticalPalette;

  useEffect(() => {
    const auroraCanvas = auroraCanvasRef.current;
    const detailCanvas = detailCanvasRef.current;
    if (!auroraCanvas || !detailCanvas || typeof window === 'undefined') return;
    const auroraCtx = auroraCanvas.getContext('2d', { alpha: true });
    const detailCtx = detailCanvas.getContext('2d', { alpha: true });
    if (!auroraCtx || !detailCtx) return;

    const isLite =
      document.documentElement.getAttribute('data-nitro-perf') === 'lite';
    const reducedMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 800;
    let dpr = Math.min(window.devicePixelRatio || 1, isLite ? 1 : 1.5);
    const auroraScale = 0.16;
    let auroraW = Math.max(140, Math.round(width * auroraScale));
    let auroraH = Math.max(160, Math.round(height * auroraScale));

    const resizeCanvases = () => {
      width = Math.max(320, window.innerWidth || 1280);
      height = Math.max(480, window.innerHeight || 800);
      dpr = Math.min(window.devicePixelRatio || 1, isLite ? 1 : 1.5);

      auroraW = Math.max(140, Math.round(width * auroraScale));
      auroraH = Math.max(160, Math.round(height * auroraScale));
      auroraCanvas.width = auroraW;
      auroraCanvas.height = auroraH;
      auroraCtx.setTransform(1, 0, 0, 1, 0, 0);

      detailCanvas.width = Math.round(width * dpr);
      detailCanvas.height = Math.round(height * dpr);
      detailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvases();

    // Start at a photogenic mid-flow phase (2.2s) so initial paint immediately showcases refraction
    let elapsedSec = 2.2;
    let lastTimestamp = performance.now();
    let rafId = 0;
    let lastDrawTimestamp = 0;
    const minFrameIntervalMs = isLite ? 60 : 40;

    const renderBothLayers = () => {
      const activePalette = paletteRef.current;
      drawAuroraSilkLayer(auroraCtx, auroraW, auroraH, elapsedSec, activePalette, isLite);
      drawOpticalDetailLayer(detailCtx, width, height, elapsedSec, activePalette, isLite);
    };

    // Draw immediately on mount (zero blank frames)
    renderBothLayers();

    const prefersReducedMotion = () => Boolean(reducedMotionQuery?.matches);

    const tick = (now: number) => {
      if (document.hidden || prefersReducedMotion()) {
        rafId = 0;
        return;
      }

      if (now - lastDrawTimestamp >= minFrameIntervalMs) {
        const dtSec = Math.min(0.08, Math.max(0, (now - lastTimestamp) / 1000));
        elapsedSec += dtSec;
        lastTimestamp = now;
        lastDrawTimestamp = now;
        renderBothLayers();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId || document.hidden || prefersReducedMotion()) return;
      lastTimestamp = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        renderBothLayers();
        startLoop();
      }
    };

    let resizeRaf = 0;
    const handleResize = () => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        resizeCanvases();
        renderBothLayers();
      });
    };

    const handleReducedMotionChange = () => {
      if (prefersReducedMotion()) {
        stopLoop();
        renderBothLayers();
      } else {
        startLoop();
      }
    };

    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    reducedMotionQuery?.addEventListener?.('change', handleReducedMotionChange);

    startLoop();

    return () => {
      stopLoop();
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', handleReducedMotionChange);
    };
  }, []);

  // Re-render static frame immediately when theme or mood updates (crucial for reduced-motion)
  useEffect(() => {
    const auroraCanvas = auroraCanvasRef.current;
    const detailCanvas = detailCanvasRef.current;
    if (!auroraCanvas || !detailCanvas) return;
    const auroraCtx = auroraCanvas.getContext('2d', { alpha: true });
    const detailCtx = detailCanvas.getContext('2d', { alpha: true });
    if (!auroraCtx || !detailCtx) return;

    const isLite =
      document.documentElement.getAttribute('data-nitro-perf') === 'lite';
    const dpr = Math.min(window.devicePixelRatio || 1, isLite ? 1 : 1.5);
    const width = Math.max(320, Math.round(detailCanvas.width / dpr));
    const height = Math.max(480, Math.round(detailCanvas.height / dpr));
    drawAuroraSilkLayer(
      auroraCtx,
      Math.max(140, auroraCanvas.width),
      Math.max(160, auroraCanvas.height),
      2.2,
      opticalPalette,
      isLite
    );
    drawOpticalDetailLayer(detailCtx, width, height, 2.2, opticalPalette, isLite);
  }, [opticalPalette]);

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh-background"
      data-ambient-mood={safeMood}
      data-ambient-theme={themeMode}
      className={`ambient-mesh-root fixed inset-0 -z-10 pointer-events-none overflow-hidden select-none ${className}`}
    >
      {/* True Deep Obsidian #030408 / Sunlit Alabaster #F3F5FC Base Canvas */}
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

      {/* Layer A: Low-Res Canvas-Blurred Liquid-Aurora & Deep-Field Bokeh Canvas (Zero Banding) */}
      <canvas
        ref={auroraCanvasRef}
        data-testid="ambient-aurora-canvas"
        className="ambient-aurora-canvas absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer B: Full-DPR Crisp Fiber-Optic Harmonic Wave Threads & Starlight Glints */}
      <canvas
        ref={detailCanvasRef}
        data-testid="ambient-optical-canvas"
        className="ambient-optical-canvas absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Subtle Radial Vignette */}
      <div className="ambient-mesh-vignette absolute inset-0" />

      {/* Micro-Grain Overlay (opacity 0.035) */}
      <div data-ambient-grain="true" className="ambient-mesh-grain absolute inset-0" />
    </div>
  );
});

export default AmbientMeshBackground;
