import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeCyberDecodeFrame } from '../../utils/cyberSignatureLogic';

interface CyberEngineerSignatureProps {
  developerName: string;
  compact?: boolean;
}

const AUTO_CYCLE_INTERVAL_MS = 3800;
const NORMAL_SWEEP_DURATION_MS = 1080;
const OVERDRIVE_SWEEP_DURATION_MS = 680;

export const CyberEngineerSignature: React.FC<CyberEngineerSignatureProps> = ({
  developerName,
  compact = false,
}) => {
  const cleanName = useMemo(
    () => (developerName || 'MOHAMMED TAHA').trim() || 'MOHAMMED TAHA',
    [developerName]
  );

  const [reducedMotion, setReducedMotion] = useState(false);
  const [sweepProgress, setSweepProgress] = useState(-1);
  const [stepTick, setStepTick] = useState(0);
  const [isOverdrive, setIsOverdrive] = useState(false);
  const [pointerPct, setPointerPct] = useState<number | null>(null);

  const rafRef = useRef<number | null>(null);
  const overdriveTimerRef = useRef<number | null>(null);
  const sweepActiveRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const stopSweep = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    sweepActiveRef.current = false;
  }, []);

  const triggerCyberSweep = useCallback(
    (overdrive = false) => {
      if (reducedMotion) return;
      stopSweep();
      sweepActiveRef.current = true;

      if (overdrive) {
        setIsOverdrive(true);
        if (overdriveTimerRef.current !== null) {
          window.clearTimeout(overdriveTimerRef.current);
        }
        overdriveTimerRef.current = window.setTimeout(() => {
          setIsOverdrive(false);
        }, OVERDRIVE_SWEEP_DURATION_MS + 220);
      }

      const duration = overdrive ? OVERDRIVE_SWEEP_DURATION_MS : NORMAL_SWEEP_DURATION_MS;
      const startTime = performance.now();
      let lastTick = -1;

      const animate = (now: number) => {
        const elapsed = now - startTime;
        const p = Math.min(1, elapsed / duration);
        // Smooth ease-in-out sweep so wavefront accelerates across center and locks cleanly
        const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        const nextTick = Math.floor(elapsed / 36);

        if (nextTick !== lastTick) {
          lastTick = nextTick;
          setStepTick((prev) => prev + 1);
        }
        setSweepProgress(eased);

        if (p < 1) {
          rafRef.current = requestAnimationFrame(animate);
        } else {
          sweepActiveRef.current = false;
          rafRef.current = null;
          setSweepProgress(-1);
        }
      };

      rafRef.current = requestAnimationFrame(animate);
    },
    [reducedMotion, stopSweep]
  );

  // Launch an initial cybernetic lock-in sweep shortly after mount, then repeat periodically
  useEffect(() => {
    if (reducedMotion) {
      stopSweep();
      setSweepProgress(-1);
      return;
    }

    const initialTimer = window.setTimeout(() => {
      triggerCyberSweep(false);
    }, 260);

    const intervalId = window.setInterval(() => {
      if (!sweepActiveRef.current) {
        triggerCyberSweep(false);
      }
    }, AUTO_CYCLE_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      if (overdriveTimerRef.current !== null) {
        window.clearTimeout(overdriveTimerRef.current);
      }
      stopSweep();
    };
  }, [reducedMotion, stopSweep, triggerCyberSweep]);

  const frame = useMemo(
    () => computeCyberDecodeFrame(cleanName, sweepProgress, stepTick, reducedMotion),
    [cleanName, sweepProgress, stepTick, reducedMotion]
  );

  const handleInteractiveSurge = useCallback(() => {
    triggerCyberSweep(true);
  }, [triggerCyberSweep]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (reducedMotion) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      setPointerPct(Math.round(pct * 10) / 10);
    },
    [reducedMotion]
  );

  const handlePointerLeave = useCallback(() => {
    setPointerPct(null);
  }, []);

  const beamPct = Math.round(frame.beamProgress * 1000) / 10;

  return (
    <button
      type="button"
      dir="ltr"
      onClick={handleInteractiveSurge}
      onMouseEnter={handleInteractiveSurge}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label={`Developed by ${cleanName}`}
      data-testid={compact ? 'cyber-engineer-signature-compact' : 'cyber-engineer-signature'}
      data-sweeping={frame.isSweeping ? 'true' : 'false'}
      data-overdrive={isOverdrive ? 'true' : 'false'}
      className={`cyber-sig-stage group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-lg ${
        compact ? 'cyber-sig-compact' : ''
      } ${isOverdrive ? 'cyber-sig-overdrive' : ''}`}
    >
      {/* Screen-reader clean canonical text */}
      <span className="sr-only">Developed by {cleanName}</span>

      <span aria-hidden="true" className="cyber-sig-lead">
        Developed by
      </span>

      <span
        aria-hidden="true"
        className="cyber-sig-holo-wrap"
        data-testid={compact ? 'cyber-engineer-name-compact' : 'cyber-engineer-name'}
        style={
          pointerPct !== null
            ? ({ ['--cyber-pointer-x' as string]: `${pointerPct}%` } as React.CSSProperties)
            : undefined
        }
      >
        {/* 4-corner architectural cybernetic tactical reticle (zero logo) */}
        <span className="cyber-sig-corner cyber-sig-corner-tl" />
        <span className="cyber-sig-corner cyber-sig-corner-tr" />
        <span className="cyber-sig-corner cyber-sig-corner-bl" />
        <span className="cyber-sig-corner cyber-sig-corner-br" />

        {/* Subtle holographic scanline mesh + ambient plasma breath */}
        <span className="cyber-sig-scanmesh" />
        <span className="cyber-sig-ambient-aura" />

        {/* Real-time interactive pointer-tracking holographic prism glint */}
        {pointerPct !== null && <span className="cyber-sig-pointer-prism" />}

        {/* Moving radial plasma bloom locked to the laser scanner wavefront */}
        {frame.isSweeping && (
          <span
            className="cyber-sig-beam-bloom"
            style={{ left: `${beamPct}%` }}
          />
        )}

        {/* Primary kinetic plasma character matrix with per-glyph pixel-exact chromatic RGB glitch */}
        <span className="cyber-sig-name-core">
          {frame.cells.map((cell, idx) =>
            cell.isSpace ? (
              <span key={idx} className="cyber-sig-space">
                {'\u00A0'}
              </span>
            ) : (
              <span
                key={idx}
                data-char={cell.displayChar}
                style={{ ['--glyph-idx' as string]: idx }}
                className={`cyber-sig-glyph ${
                  cell.phase === 'decoding'
                    ? 'cyber-sig-glyph-decoding'
                    : cell.phase === 'energized'
                      ? 'cyber-sig-glyph-energized'
                      : ''
                }`}
              >
                {cell.displayChar}
              </span>
            )
          )}
        </span>

        {/* Ionized micro-pixel sparks trailing the laser wavefront */}
        {frame.sparks.map((spark) => (
          <span
            key={spark.id}
            className="cyber-sig-spark"
            style={{
              left: `${spark.leftPct}%`,
              top: `calc(50% + ${spark.offsetY}px)`,
              width: `${spark.sizePx}px`,
              height: `${spark.sizePx}px`,
              opacity: spark.opacity,
            }}
          />
        ))}

        {/* Synchronized vertical plasma laser scanner beam */}
        {frame.isSweeping && (
          <span
            className="cyber-sig-laser"
            style={{ left: `${beamPct}%` }}
          />
        )}

        {/* Dual-phase neural signal trace underline */}
        <span className="cyber-sig-trace">
          <span className="cyber-sig-trace-packet" />
        </span>
      </span>
    </button>
  );
};
