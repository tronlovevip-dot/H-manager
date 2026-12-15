import { useEffect, useState, type CSSProperties } from 'react';
import {
  SPLASH_APP_FEATURES,
  SPLASH_BRAND_COPY,
  SPLASH_EXIT_TRANSITION_MS,
  SPLASH_LOGO_SRC,
  SPLASH_TOTAL_DURATION_MS,
  computeSplashExitTriggerMs,
  computeSplashFeatureStepDelaysMs,
  resolveSplashActiveFeatureIndex,
} from '../utils/splashScreenLogic';

export interface NitroSplashScreenProps {
  durationMs?: number;
  onComplete: () => void;
}

export function NitroSplashScreen({
  durationMs = SPLASH_TOTAL_DURATION_MS,
  onComplete,
}: NitroSplashScreenProps) {
  const [phase, setPhase] = useState<'active' | 'exiting'>('active');
  const [activeFeatureIdx, setActiveFeatureIdx] = useState<number>(0);
  const [logoFailed, setLogoFailed] = useState<boolean>(false);

  const exitTriggerMs = computeSplashExitTriggerMs(
    durationMs,
    SPLASH_EXIT_TRANSITION_MS
  );

  useEffect(() => {
    const startTs = performance.now();
    const [stepDelay1, stepDelay2] = computeSplashFeatureStepDelaysMs(durationMs);

    const stepTimer1 = window.setTimeout(() => {
      setActiveFeatureIdx(resolveSplashActiveFeatureIndex(stepDelay1 + 50, durationMs));
    }, stepDelay1);

    const stepTimer2 = window.setTimeout(() => {
      setActiveFeatureIdx(resolveSplashActiveFeatureIndex(stepDelay2 + 50, durationMs));
    }, stepDelay2);

    const exitTimer = window.setTimeout(() => {
      setPhase('exiting');
    }, exitTriggerMs);

    const doneTimer = window.setTimeout(() => {
      const elapsed = performance.now() - startTs;
      if (elapsed >= durationMs - 60) {
        onComplete();
      } else {
        window.setTimeout(onComplete, Math.max(0, durationMs - elapsed));
      }
    }, durationMs);

    return () => {
      window.clearTimeout(stepTimer1);
      window.clearTimeout(stepTimer2);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [durationMs, exitTriggerMs, onComplete]);

  const progressStyle = {
    '--nitro-splash-total-ms': `${durationMs}ms`,
    '--nitro-splash-progress-ms': `${exitTriggerMs}ms`,
    '--nitro-splash-exit-ms': `${SPLASH_EXIT_TRANSITION_MS}ms`,
  } as CSSProperties;

  return (
    <div
      dir="rtl"
      role="status"
      aria-live="polite"
      aria-label="جاري تشغيل تطبيق شبكة نيترو"
      data-testid="nitro-splash-screen"
      data-phase={phase}
      style={progressStyle}
      className={`fixed inset-0 z-[120] flex flex-col justify-between overflow-hidden select-none bg-[#050712] text-slate-50 ${
        phase === 'exiting' ? 'nitro-splash-curtain-exit pointer-events-none' : ''
      }`}
    >
      {/* Layer 1: Subtle Atmospheric Dual-Tone Aurora (sampled from NITRO Cyan & Magenta-Violet) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="nitro-splash-aurora-cyan absolute -top-[18%] -right-[14%] w-[min(680px,115vw)] h-[min(680px,115vw)] rounded-full bg-[radial-gradient(circle_at_center,rgba(0,229,255,0.22)_0%,rgba(59,130,246,0.10)_38%,transparent_70%)] blur-3xl" />
        <div className="nitro-splash-aurora-magenta absolute -bottom-[20%] -left-[14%] w-[min(680px,115vw)] h-[min(680px,115vw)] rounded-full bg-[radial-gradient(circle_at_center,rgba(236,72,153,0.20)_0%,rgba(139,92,246,0.11)_40%,transparent_72%)] blur-3xl" />
        {/* Architectural hairline grid fading smoothly to edges */}
        <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,rgba(148,163,184,0.35)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.35)_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(ellipse_65%_55%_at_50%_42%,#000_25%,transparent_85%)]" />
      </div>

      {/* Top Breathing Safe-Area Spacer */}
      <div className="relative z-10 h-[max(1.25rem,var(--nitro-safe-top))]" />

      {/* Center Stage: Monumental Logo Anchor + Editorial Brand Intro + 3 App Service Pillars */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 sm:px-8 w-full max-w-5xl mx-auto">
        {/* Precision Orbital Signal Emblem + Logo Stage */}
        <div className="relative flex items-center justify-center mb-8 sm:mb-10">
          {/* Concentric Kinetic Signal Rings (SVG, GPU transform-only) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 360 360"
            className="pointer-events-none absolute w-[224px] h-[224px] sm:w-[268px] sm:h-[268px] opacity-90"
          >
            <defs>
              <linearGradient id="nitroSplashRingOuter" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.65" />
                <stop offset="50%" stopColor="#8B5CF6" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#F472B6" stopOpacity="0.65" />
              </linearGradient>
              <linearGradient id="nitroSplashRingInner" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.45" />
                <stop offset="55%" stopColor="#A855F7" stopOpacity="0.10" />
                <stop offset="100%" stopColor="#EC4899" stopOpacity="0.48" />
              </linearGradient>
            </defs>

            <g className="nitro-splash-orbit-cw origin-center">
              <circle
                cx="180"
                cy="180"
                r="164"
                fill="none"
                stroke="url(#nitroSplashRingOuter)"
                strokeWidth="1.1"
                strokeDasharray="110 42 26 42"
              />
            </g>

            <g className="nitro-splash-orbit-ccw origin-center">
              <circle
                cx="180"
                cy="180"
                r="138"
                fill="none"
                stroke="url(#nitroSplashRingInner)"
                strokeWidth="0.95"
                strokeDasharray="64 56"
              />
            </g>
          </svg>

          {/* Subtle Radial Backlight Halo */}
          <div
            aria-hidden="true"
            className="nitro-splash-halo-pulse pointer-events-none absolute w-[184px] h-[184px] sm:w-[224px] sm:h-[224px] rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.22)_0%,rgba(168,85,247,0.16)_46%,transparent_75%)] blur-2xl"
          />

          {/* Official NITRO Circuit Emblem (Zero-Clip Aspect-Calibrated Container) */}
          <div className="nitro-splash-logo-reveal relative w-[140px] h-[152px] sm:w-[168px] sm:h-[182px] flex items-center justify-center">
            {!logoFailed ? (
              <img
                src={SPLASH_LOGO_SRC}
                alt="شعار شبكة نيترو"
                data-testid="nitro-splash-logo"
                referrerPolicy="no-referrer"
                draggable={false}
                onError={() => setLogoFailed(true)}
                className="w-full h-full object-cover object-center drop-shadow-[0_12px_32px_rgba(56,189,248,0.28)]"
              />
            ) : (
              <span
                dir="ltr"
                className="text-4xl font-black tracking-[0.22em] bg-gradient-to-r from-cyan-300 via-violet-400 to-pink-400 bg-clip-text text-transparent"
              >
                NITRO
              </span>
            )}
            {/* Soft Circularly-Masked Prismatic Light Sheen Glide */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 rounded-full overflow-hidden"
            >
              <span className="nitro-splash-sheen-sweep block h-full w-1/2 -ml-1/2 bg-gradient-to-r from-transparent via-cyan-200/20 to-transparent blur-md skew-x-[-20deg]" />
            </span>
          </div>
        </div>

        {/* Masked Editorial Brand Intro */}
        <div className="text-center max-w-2xl mx-auto space-y-2 sm:space-y-2.5 mb-7 sm:mb-10">
          <div className="overflow-hidden">
            <p className="nitro-splash-text-rise-1 text-xs sm:text-[13px] font-semibold tracking-wide text-cyan-300/90">
              {SPLASH_BRAND_COPY.eyebrowAr}
            </p>
          </div>

          <div className="overflow-hidden">
            <h1 className="nitro-splash-text-rise-2 text-2xl sm:text-4xl font-black tracking-tight text-white [text-wrap:balance]">
              {SPLASH_BRAND_COPY.headlineAr}
            </h1>
          </div>

          <div className="overflow-hidden">
            <p className="nitro-splash-text-rise-3 text-xs sm:text-[15px] leading-relaxed text-slate-300/90 max-w-xl mx-auto [text-wrap:balance]">
              {SPLASH_BRAND_COPY.taglineAr}
            </p>
          </div>
        </div>

        {/* App Services & Features Showcase (Clean Editorial Hairline Grid — Zero Pills) */}
        <div
          data-testid="nitro-splash-features"
          className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-6 border-t border-white/10 pt-5 sm:pt-7"
        >
          {SPLASH_APP_FEATURES.map((feature, index) => {
            const isHighlighted = activeFeatureIdx === index;
            const staggerClass =
              index === 0
                ? 'nitro-splash-feature-1'
                : index === 1
                ? 'nitro-splash-feature-2'
                : 'nitro-splash-feature-3';

            return (
              <div
                key={feature.id}
                data-testid={`nitro-splash-feature-${feature.id}`}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={`${staggerClass} relative text-right px-1 sm:px-2 py-1 transition-opacity duration-500 ${
                  isHighlighted ? 'opacity-100' : 'opacity-72'
                }`}
              >
                {/* Precision Top Luminous Hairline Indicator for Active Pillar */}
                <span
                  aria-hidden="true"
                  className={`block h-[1.5px] w-full mb-2.5 sm:mb-3 transition-all duration-500 ${
                    isHighlighted
                      ? 'bg-gradient-to-l from-cyan-400 via-violet-400 to-pink-400 opacity-100'
                      : 'bg-white/10 opacity-60'
                  }`}
                />

                <div className="flex items-baseline gap-2 mb-1">
                  <span
                    dir="ltr"
                    className={`font-mono text-[11px] font-bold tabular-nums transition-colors duration-500 ${
                      isHighlighted ? 'text-cyan-300' : 'text-slate-500'
                    }`}
                  >
                    {feature.indexLabel}
                  </span>
                  <h2 className="text-[13.5px] sm:text-[15px] font-extrabold text-white leading-snug">
                    {feature.titleAr}
                  </h2>
                </div>

                <p className="text-[11.5px] sm:text-[12.5px] leading-relaxed text-slate-400">
                  {feature.descriptionAr}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Precision Timeline Filament & Quiet Brand Signature */}
      <footer className="relative z-10 w-full max-w-md mx-auto px-6 pt-3 pb-[calc(1.35rem+var(--nitro-safe-bottom))] space-y-2.5">
        <div
          aria-hidden="true"
          className="relative h-[2px] w-full overflow-hidden rounded-full bg-white/10"
        >
          <span className="nitro-splash-progress-fill block h-full w-full origin-right bg-gradient-to-l from-cyan-400 via-blue-400 via-violet-400 to-pink-400" />
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-400/90">
          <span>{SPLASH_BRAND_COPY.footerLabelAr}</span>
          <span dir="ltr" className="font-mono text-[10.5px] tracking-widest text-slate-500">
            NITRO
          </span>
        </div>
      </footer>
    </div>
  );
}
