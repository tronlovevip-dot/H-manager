import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeCyberDecodeFrame } from '../../utils/cyberSignatureLogic';

interface CyberEngineerSignatureProps {
  developerName: string;
  compact?: boolean;
}

const AUTO_CYCLE_INTERVAL_MS = 3800;
const NORMAL_SWEEP_DURATION_MS = 1080;
const OVERDRIVE_SWEEP_DURATION_MS = 680;

const DEFAULT_SIGNATURE_NAME = 'Eng.MT / م. محمد طه';
const DEFAULT_SIGNATURE_ROLE = 'مصمم التطبيق / مبرمج الشبكات';
const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

type FooterTechId =
  | 'html'
  | 'kotlin'
  | 'network'
  | 'android'
  | 'python'
  | 'mikrotik'
  | 'graphics'
  | 'cgi3d'
  | 'montage';

const FOOTER_TECH_STACK: ReadonlyArray<{ id: FooterTechId; label: string; colorClass: string }> = [
  { id: 'html', label: 'HTML', colorClass: 'cyber-sig-tech-html' },
  { id: 'kotlin', label: 'Kotlin', colorClass: 'cyber-sig-tech-kotlin' },
  { id: 'network', label: 'Network', colorClass: 'cyber-sig-tech-network' },
  { id: 'android', label: 'Android', colorClass: 'cyber-sig-tech-android' },
  { id: 'python', label: 'Python', colorClass: 'cyber-sig-tech-python' },
  { id: 'mikrotik', label: 'MikroTik', colorClass: 'cyber-sig-tech-mikrotik' },
  { id: 'graphics', label: 'Graphics', colorClass: 'cyber-sig-tech-graphics' },
  { id: 'cgi3d', label: '3D CGI', colorClass: 'cyber-sig-tech-cgi3d' },
  { id: 'montage', label: 'Montage', colorClass: 'cyber-sig-tech-montage' },
];

function FooterTechIcon({ id }: { id: FooterTechId }) {
  switch (id) {
    case 'html':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M5.2 4.2 1.8 8l3.4 3.8M10.8 4.2 14.2 8l-3.4 3.8M9 3.2 7 12.8" />
        </svg>
      );
    case 'kotlin':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M2.2 2.2h11.6L8 8l5.8 5.8H2.2V2.2Z" />
        </svg>
      );
    case 'network':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <circle cx="8" cy="3.2" r="1.7" />
          <circle cx="3.2" cy="12.4" r="1.7" />
          <circle cx="12.8" cy="12.4" r="1.7" />
          <path d="M8 4.9v2.8M8 7.7 4.4 11M8 7.7l3.6 3.3" />
        </svg>
      );
    case 'android':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M3.2 11.2a4.8 4.8 0 0 1 9.6 0H3.2Z" />
          <path d="M5.5 6.8 4.2 4.6M10.5 6.8l1.3-2.2" />
          <circle cx="6.2" cy="9.2" r="0.55" fill="currentColor" stroke="none" />
          <circle cx="9.8" cy="9.2" r="0.55" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'python':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M8 2.2H5.6a1.8 1.8 0 0 0-1.8 1.8v1.6h4.2V7H4.2A1.8 1.8 0 0 0 2.4 8.8v1.4A1.8 1.8 0 0 0 4.2 12H5.6" />
          <path d="M8 13.8h2.4a1.8 1.8 0 0 0 1.8-1.8v-1.6H8V9h3.8a1.8 1.8 0 0 0 1.8-1.8V5.8A1.8 1.8 0 0 0 11.8 4h-1.4" />
          <circle cx="6.2" cy="4" r="0.55" fill="currentColor" stroke="none" />
          <circle cx="9.8" cy="12" r="0.55" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'mikrotik':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <rect x="2.2" y="9.2" width="11.6" height="4.2" rx="1.2" />
          <path d="M5 9.2V6.4M11 9.2V6.4M3.5 4.8a2.2 2.2 0 0 1 3 0M9.5 4.8a2.2 2.2 0 0 1 3 0" />
          <circle cx="5.2" cy="11.3" r="0.55" fill="currentColor" stroke="none" />
          <circle cx="8" cy="11.3" r="0.55" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'graphics':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M8 2.2a5.8 5.8 0 1 0 0 11.6c1 0 1.5-.6 1.5-1.3 0-.5-.3-.9-.3-1.3 0-.6.5-1 1.1-1h1.3A2.4 2.4 0 0 0 14 7.8C14 4.6 11.3 2.2 8 2.2Z" />
          <circle cx="5.5" cy="7.2" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="7.6" cy="5.2" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="10.4" cy="6.2" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'cgi3d':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <path d="M8 2 13.4 5v6L8 14 2.6 11V5L8 2Z" />
          <path d="M2.6 5 8 8l5.4-3M8 8v6" />
        </svg>
      );
    case 'montage':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" className="cyber-sig-tech-icon" aria-hidden="true">
          <rect x="2.2" y="3" width="11.6" height="10" rx="1.4" />
          <path d="M5.2 3v10M10.8 3v10M2.2 6.3h3M2.2 9.7h3M10.8 6.3h3M10.8 9.7h3" />
        </svg>
      );
  }
}

function normalizeSignatureName(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'MOHAMMED TAHA') {
    return DEFAULT_SIGNATURE_NAME;
  }
  return trimmed;
}

export const CyberEngineerSignature: React.FC<CyberEngineerSignatureProps> = ({
  developerName,
  compact = false,
}) => {
  const cleanName = useMemo(
    () => normalizeSignatureName(developerName),
    [developerName]
  );

  // Split bilingual "Eng.MT / م. محمد طه" into a Latin cipher-animated prefix and a connected Arabic run
  const signatureParts = useMemo(() => {
    const slashIdx = cleanName.indexOf('/');
    if (slashIdx > 0 && ARABIC_CHAR_RE.test(cleanName.slice(slashIdx + 1))) {
      const latinPart = cleanName.slice(0, slashIdx).trim();
      const arabicPart = cleanName.slice(slashIdx + 1).trim();
      if (latinPart && !ARABIC_CHAR_RE.test(latinPart) && arabicPart) {
        return { mode: 'bilingual' as const, latinPart, arabicPart };
      }
    }
    if (ARABIC_CHAR_RE.test(cleanName)) {
      return { mode: 'arabicOnly' as const, latinPart: '', arabicPart: cleanName };
    }
    return { mode: 'latinOnly' as const, latinPart: cleanName, arabicPart: '' };
  }, [cleanName]);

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

  const decodeTarget = signatureParts.latinPart || cleanName;
  const frame = useMemo(
    () => computeCyberDecodeFrame(decodeTarget, sweepProgress, stepTick, reducedMotion),
    [decodeTarget, sweepProgress, stepTick, reducedMotion]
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
  const isArabicEnergized = frame.isSweeping && frame.beamProgress >= 0.42 && frame.beamProgress <= 0.96;

  return (
    <button
      type="button"
      dir="ltr"
      onClick={handleInteractiveSurge}
      onMouseEnter={handleInteractiveSurge}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label={`${cleanName} — ${DEFAULT_SIGNATURE_ROLE}`}
      data-testid={compact ? 'cyber-engineer-signature-compact' : 'cyber-engineer-signature'}
      data-sweeping={frame.isSweeping ? 'true' : 'false'}
      data-overdrive={isOverdrive ? 'true' : 'false'}
      className={`cyber-sig-stage group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 rounded-lg ${
        compact ? 'cyber-sig-compact' : ''
      } ${isOverdrive ? 'cyber-sig-overdrive' : ''}`}
    >
      {/* Screen-reader clean canonical text */}
      <span className="sr-only">
        {cleanName} — {DEFAULT_SIGNATURE_ROLE}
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

        {/* Primary kinetic plasma name: Latin cipher glyphs + connected Arabic word run */}
        <span className="cyber-sig-name-core">
          {signatureParts.mode !== 'arabicOnly' &&
            frame.cells.map((cell, idx) =>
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

          {signatureParts.mode === 'bilingual' && (
            <span className="cyber-sig-divider" aria-hidden="true">
              /
            </span>
          )}

          {signatureParts.arabicPart && (
            <span
              dir="rtl"
              className={`cyber-sig-arabic-run ${
                isArabicEnergized ? 'cyber-sig-arabic-energized' : ''
              }`}
            >
              {signatureParts.arabicPart}
            </span>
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

      {!compact && (
        <>
          <span
            aria-hidden="true"
            dir="rtl"
            className="cyber-sig-role"
            data-testid="cyber-engineer-role"
          >
            {DEFAULT_SIGNATURE_ROLE}
          </span>

          <span
            aria-hidden="true"
            dir="ltr"
            className="cyber-sig-tech-row"
            data-testid="cyber-engineer-tech-stack"
          >
            {FOOTER_TECH_STACK.map((item, idx) => (
              <React.Fragment key={item.id}>
                <span className={`cyber-sig-tech-item ${item.colorClass}`}>
                  <FooterTechIcon id={item.id} />
                  <span>{item.label}</span>
                </span>
                {idx < FOOTER_TECH_STACK.length - 1 && (
                  <span className="cyber-sig-tech-dot" aria-hidden="true">
                    ·
                  </span>
                )}
              </React.Fragment>
            ))}
          </span>
        </>
      )}
    </button>
  );
};
