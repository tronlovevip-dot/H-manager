import { useEffect, useRef, useState, type CSSProperties } from 'react';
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
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SPLASH_APP_FEATURES.map((f) => [f.id, true]))
  );
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const featureRefs = useRef<Record<string, HTMLDivElement | null>>({});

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

  // Scroll-aware micro-reveal observer for compact viewports where content scrolls
  useEffect(() => {
    const rootEl = scrollContainerRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;

    const hasVerticalScroll = rootEl.scrollHeight > rootEl.clientHeight + 8;
    if (!hasVerticalScroll) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setRevealedIds((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const entry of entries) {
            const id = entry.target.getAttribute('data-feature-id');
            if (id && entry.isIntersecting && !next[id]) {
              next[id] = true;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root: rootEl, threshold: 0.2 }
    );

    const initialMap: Record<string, boolean> = {};
    const rootRect = rootEl.getBoundingClientRect();
    for (const feature of SPLASH_APP_FEATURES) {
      const node = featureRefs.current[feature.id];
      if (!node) {
        initialMap[feature.id] = true;
        continue;
      }
      const rect = node.getBoundingClientRect();
      const inView = rect.top < rootRect.bottom - 12;
      initialMap[feature.id] = inView;
      if (!inView) {
        observer.observe(node);
      }
    }
    setRevealedIds(initialMap);

    return () => observer.disconnect();
  }, []);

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
      {/* Layer 1: Calibrated Obsidian-Navy Atmospheric Depth & Dual-Tone Ambient Lighting */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Base architectural obsidian-to-midnight radial depth stage */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_88%_58%_at_50%_18%,rgba(16,25,54,0.82)_0%,rgba(7,10,22,0.95)_56%,#04060E_100%)]" />
        {/* Restrained dual-tone ambient light fields (Cyan top-right, Magenta-Violet bottom-left) */}
        <div className="nitro-splash-aurora-cyan absolute -top-[20%] -right-[16%] w-[min(620px,108vw)] h-[min(620px,108vw)] rounded-full bg-[radial-gradient(circle_at_center,rgba(0,229,255,0.16)_0%,rgba(59,130,246,0.07)_40%,transparent_72%)] blur-3xl" />
        <div className="nitro-splash-aurora-magenta absolute -bottom-[22%] -left-[16%] w-[min(620px,108vw)] h-[min(620px,108vw)] rounded-full bg-[radial-gradient(circle_at_center,rgba(236,72,153,0.15)_0%,rgba(139,92,246,0.08)_42%,transparent_74%)] blur-3xl" />
        {/* Soft optical horizon depth wash behind the editorial content plane (no card box) */}
        <div className="absolute inset-x-0 bottom-0 h-[56%] bg-[radial-gradient(ellipse_95%_75%_at_50%_100%,rgba(14,20,42,0.52)_0%,transparent_76%)]" />
        {/* Architectural hairline grid fading cleanly into obsidian */}
        <div className="absolute inset-0 opacity-[0.045] [background-image:linear-gradient(to_right,rgba(148,163,184,0.38)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.38)_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(ellipse_70%_58%_at_50%_40%,#000_18%,transparent_84%)]" />

        {/* Layer 2: Precision Geometric Circuit Traces & RF Signal Telemetry Backdrop */}
        <svg
          data-testid="nitro-splash-circuit-layer"
          viewBox="0 0 1200 1600"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 w-full h-full opacity-[0.26] [mask-image:radial-gradient(ellipse_96%_92%_at_50%_46%,rgba(0,0,0,0.38)_0%,#000_56%,transparent_98%)]"
        >
          <defs>
            <linearGradient id="nitroCircuitCyan" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.62" />
              <stop offset="55%" stopColor="#6366F1" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#00E5FF" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="nitroCircuitMagenta" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#EC4899" stopOpacity="0.58" />
              <stop offset="55%" stopColor="#8B5CF6" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#EC4899" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="nitroPulseCyan" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#818CF8" stopOpacity="0.3" />
            </linearGradient>
            <linearGradient id="nitroPulseMagenta" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#F472B6" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.28" />
            </linearGradient>
          </defs>

          {/* Upper-Right Precision Chamfered PCB Bus Traces (Visible on both Mobile Portrait & Desktop) */}
          <g fill="none" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M 1210 110 L 920 110 L 868 162 L 868 292 L 814 346"
              stroke="url(#nitroCircuitCyan)"
            />
            <path
              d="M 1210 110 L 920 110 L 868 162 L 868 292 L 814 346"
              stroke="url(#nitroPulseCyan)"
              strokeWidth="1.35"
              className="nitro-splash-trace-pulse-cyan"
            />
            <path
              d="M 1210 176 L 948 176 L 904 220 L 904 374 L 856 422"
              stroke="url(#nitroCircuitCyan)"
              opacity="0.68"
            />
            <path
              d="M 822 0 L 822 84 L 774 132"
              stroke="url(#nitroCircuitCyan)"
              opacity="0.52"
            />
            {/* Micro PCB Vias */}
            <circle cx="814" cy="346" r="3" fill="#050712" stroke="#00E5FF" strokeOpacity="0.6" />
            <circle cx="856" cy="422" r="2.5" fill="#050712" stroke="#38BDF8" strokeOpacity="0.48" />
            <circle cx="774" cy="132" r="2.4" fill="#050712" stroke="#00E5FF" strokeOpacity="0.48" />
          </g>

          {/* Upper-Left Subtle Signal Traces & Coordinate Crosshairs (Portrait-Safe Corridor) */}
          <g fill="none" stroke="url(#nitroCircuitCyan)" strokeWidth="0.95" opacity="0.5">
            <path d="M -10 172 L 296 172 L 348 224 L 348 334 L 386 372" />
            <circle cx="386" cy="372" r="2.6" fill="#050712" stroke="#38BDF8" strokeOpacity="0.5" />
            <path d="M 304 114 L 320 114 M 312 106 L 312 122" strokeOpacity="0.45" />
            <path d="M 878 486 L 894 486 M 886 478 L 886 494" strokeOpacity="0.4" />
          </g>

          {/* Subtle Concentric Communication Wave Arcs Radiating Behind Center Axis */}
          <g fill="none" strokeWidth="0.85" opacity="0.36">
            <path
              d="M 356 270 A 275 275 0 0 1 844 270"
              stroke="url(#nitroCircuitCyan)"
              strokeDasharray="6 10"
            />
            <path
              d="M 294 340 A 345 345 0 0 1 906 340"
              stroke="url(#nitroCircuitMagenta)"
              strokeDasharray="3 12"
            />
          </g>

          {/* Lower-Left Precision Chamfered Circuit Bus Traces (Magenta-Violet Spectrum, Portrait-Safe) */}
          <g fill="none" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M -10 1396 L 288 1396 L 342 1342 L 342 1218 L 392 1168"
              stroke="url(#nitroCircuitMagenta)"
            />
            <path
              d="M -10 1396 L 288 1396 L 342 1342 L 342 1218 L 392 1168"
              stroke="url(#nitroPulseMagenta)"
              strokeWidth="1.35"
              className="nitro-splash-trace-pulse-magenta"
            />
            <path
              d="M -10 1464 L 322 1464 L 378 1408 L 378 1308"
              stroke="url(#nitroCircuitMagenta)"
              opacity="0.65"
            />
            <circle cx="392" cy="1168" r="3" fill="#050712" stroke="#EC4899" strokeOpacity="0.6" />
            <circle cx="378" cy="1308" r="2.5" fill="#050712" stroke="#A855F7" strokeOpacity="0.48" />
          </g>

          {/* Lower-Right Architectural Corner Trace */}
          <g fill="none" stroke="url(#nitroCircuitMagenta)" strokeWidth="0.95" opacity="0.46">
            <path d="M 1210 1412 L 908 1412 L 856 1360 L 856 1268" />
            <circle cx="856" cy="1268" r="2.5" fill="#050712" stroke="#F472B6" strokeOpacity="0.5" />
          </g>
        </svg>
      </div>

      {/* Top Breathing Safe-Area Spacer */}
      <div className="relative z-10 shrink-0 h-[max(0.75rem,var(--nitro-safe-top))]" />

      {/* Center Stage: Untouched Monumental Logo Anchor + Refined Editorial Intro + 3 Service Pillars */}
      <div
        ref={scrollContainerRef}
        className="nitro-splash-scroll-hide relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col items-center justify-center px-5 sm:px-8 w-full max-w-5xl mx-auto py-2"
      >
        {/* Precision Orbital Signal Emblem + Official NITRO Logo Stage (Dimensions & Position Strictly Preserved) */}
        <div className="relative flex items-center justify-center mb-4 sm:mb-6 shrink-0">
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
            className="nitro-splash-halo-pulse pointer-events-none absolute w-[184px] h-[184px] sm:w-[224px] sm:h-[224px] rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.20)_0%,rgba(168,85,247,0.14)_46%,transparent_75%)] blur-2xl"
          />

          {/* Official NITRO Circuit Emblem (Zero-Clip Aspect-Calibrated Container — Strictly Untouched) */}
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
                className="text-4xl font-black tracking-[0.22em] bg-gradient-to-r from-[#00D9F5] via-[#E2E8F0] to-[#D4B274] bg-clip-text text-transparent"
              >
                NITRO
              </span>
            )}
            {/* Soft Circularly-Masked Prismatic Light Sheen Glide */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 rounded-full overflow-hidden"
            >
              <span className="nitro-splash-sheen-sweep block h-full w-1/2 -ml-1/2 bg-gradient-to-r from-transparent via-cyan-200/18 to-transparent blur-md skew-x-[-20deg]" />
            </span>
          </div>
        </div>

        {/* Masked Editorial Brand Intro — Tightened Proportions & High-Clarity Arabic Hierarchy */}
        <div className="text-center max-w-2xl mx-auto space-y-1.5 sm:space-y-2 mb-5 sm:mb-7 shrink-0">
          <div className="overflow-hidden">
            <div className="nitro-splash-text-rise-1 inline-flex items-center justify-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-px w-5 sm:w-7 bg-gradient-to-l from-cyan-400/70 to-transparent"
              />
              <p className="text-[12px] sm:text-[13px] font-semibold tracking-[0.03em] text-[#7BEFFF]">
                {SPLASH_BRAND_COPY.eyebrowAr}
              </p>
              <span
                aria-hidden="true"
                className="h-px w-5 sm:w-7 bg-gradient-to-r from-pink-400/65 to-transparent"
              />
            </div>
          </div>

          <div className="overflow-hidden">
            <h1 className="nitro-splash-text-rise-2 text-[29px] sm:text-[42px] font-black leading-[1.16] tracking-[-0.015em] bg-gradient-to-b from-white via-[#F4F7FF] to-[#CBD8F2] bg-clip-text text-transparent [text-wrap:balance]">
              {SPLASH_BRAND_COPY.headlineAr}
            </h1>
          </div>

          <div className="overflow-hidden">
            <p className="nitro-splash-text-rise-3 text-[13px] sm:text-[15px] font-medium leading-[1.68] text-[#C8D4EA] max-w-[34ch] sm:max-w-xl mx-auto [text-wrap:balance]">
              {SPLASH_BRAND_COPY.taglineAr}
            </p>
          </div>
        </div>

        {/* App Services & Features Showcase — Unified Cyan-Magenta Hairline System & Technical Numeral Typography (No Glass Cards) */}
        <div
          data-testid="nitro-splash-features"
          className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-5 md:gap-7 shrink-0"
        >
          {SPLASH_APP_FEATURES.map((feature, index) => {
            const isHighlighted = activeFeatureIdx === index;
            const isRevealed = revealedIds[feature.id] !== false;
            const staggerClass =
              index === 0
                ? 'nitro-splash-feature-1'
                : index === 1
                ? 'nitro-splash-feature-2'
                : 'nitro-splash-feature-3';

            return (
              <div
                key={feature.id}
                ref={(el) => {
                  featureRefs.current[feature.id] = el;
                }}
                data-feature-id={feature.id}
                data-testid={`nitro-splash-feature-${feature.id}`}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={`${staggerClass} relative text-right px-0.5 sm:px-1 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  isRevealed
                    ? isHighlighted
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-100 translate-y-0'
                    : 'opacity-0 translate-y-3'
                }`}
              >
                {/* Unified Architectural Section Divider (Cyan -> Violet -> Magenta Calculated Gradient) */}
                <div
                  aria-hidden="true"
                  className="relative h-px w-full mb-3 sm:mb-3.5 overflow-hidden bg-gradient-to-l from-[#00E5FF]/28 via-[#8B5CF6]/16 to-[#EC4899]/20"
                >
                  <span
                    className={`block h-full w-full origin-right bg-gradient-to-l from-[#00E5FF] via-[#8B5CF6] to-[#EC4899] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      isHighlighted ? 'scale-x-100 opacity-95' : 'scale-x-[0.14] opacity-75'
                    }`}
                  />
                </div>

                {/* Calibrated Edge-Less Ambient Optical Depth Wash for Active Pillar (Zero Box/Glass Borders) */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 top-0 h-20 bg-[radial-gradient(ellipse_78%_95%_at_92%_0%,rgba(0,229,255,0.08)_0%,rgba(236,72,153,0.035)_52%,transparent_80%)] transition-opacity duration-500 ${
                    isHighlighted ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {/* Editorial 2-Part Technical Index + Arabic Content Lockup */}
                <div className="relative flex items-start gap-3 sm:gap-3.5 md:flex-col md:gap-2.5 pt-0.5">
                  {/* Sculpted Luxury Technical Index Numeral (01 / 02 / 03) */}
                  <div className="shrink-0 flex flex-col items-center md:flex-row md:items-center md:gap-2.5 pt-0.5 md:pt-0">
                    <span
                      dir="ltr"
                      data-testid={`nitro-splash-index-${feature.indexLabel}`}
                      className={`font-mono text-[21px] sm:text-[24px] leading-none font-semibold tracking-[0.06em] tabular-nums select-none transition-all duration-500 ${
                        isHighlighted
                          ? 'bg-gradient-to-b from-[#72F4FF] via-[#B4DCFF] to-[#DFB0FF] bg-clip-text text-transparent'
                          : 'text-[#7688AA]'
                      }`}
                    >
                      {feature.indexLabel}
                    </span>
                    {/* Precision Micro Hairline Accent Under/Beside Numeral */}
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 md:mt-0 h-[1.5px] w-4 md:w-6 transition-all duration-500 ${
                        isHighlighted
                          ? 'bg-gradient-to-l from-[#00E5FF] to-[#EC4899]/80 opacity-90'
                          : 'bg-white/15 opacity-60'
                      }`}
                    />
                  </div>

                  {/* Fine Vertical Structural Divider (Mobile Horizontal Lockup) */}
                  <span
                    aria-hidden="true"
                    className={`nitro-splash-pillar-vrule shrink-0 self-stretch w-px my-0.5 transition-colors duration-500 ${
                      isHighlighted
                        ? 'bg-gradient-to-b from-[#00E5FF]/55 via-[#8B5CF6]/25 to-transparent'
                        : 'bg-gradient-to-b from-white/14 to-transparent'
                    }`}
                  />

                  {/* High-Contrast Arabic Title & Description */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2
                      className={`text-[14.5px] sm:text-[15.5px] font-extrabold leading-snug tracking-[-0.005em] transition-colors duration-500 ${
                        isHighlighted ? 'text-white' : 'text-[#E7EEFC]'
                      }`}
                    >
                      {feature.titleAr}
                    </h2>
                    <p
                      className={`text-[12.5px] sm:text-[13px] leading-[1.68] font-normal transition-colors duration-500 ${
                        isHighlighted ? 'text-[#C8D4EA]' : 'text-[#9BA8C4]'
                      }`}
                    >
                      {feature.descriptionAr}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Precision Timeline Filament & Quiet Brand Signature */}
      <footer className="relative z-10 shrink-0 w-full max-w-md mx-auto px-5 sm:px-6 pt-2.5 pb-[calc(1.15rem+var(--nitro-safe-bottom))] space-y-2.5">
        <div
          aria-hidden="true"
          className="relative h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]"
        >
          <span className="nitro-splash-progress-fill block h-full w-full origin-right bg-gradient-to-l from-[#00E5FF] via-[#818CF8] to-[#EC4899]" />
        </div>
        <div className="flex items-center justify-between text-[11.5px] font-medium text-[#A8B6D0]">
          <span>{SPLASH_BRAND_COPY.footerLabelAr}</span>
          <span
            dir="ltr"
            className="font-mono text-[10.5px] font-semibold tracking-[0.22em] text-[#7D8EAE]"
          >
            NITRO
          </span>
        </div>
      </footer>
    </div>
  );
}
