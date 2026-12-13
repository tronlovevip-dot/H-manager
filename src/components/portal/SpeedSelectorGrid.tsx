import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Check,
  Gauge,
  Leaf,
  Rocket,
  UserCog,
  Zap,
} from 'lucide-react';
import type { SpeedOption } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';
import { HudAudio } from '../../utils/hudAudioEngine';
import {
  computeSpeedShiftVibration,
  type SpeedShiftVibrationProfile,
} from '../../utils/hudThemeLogic';

interface SpeedSelectorGridProps {
  speedOptions: SpeedOption[];
  selectedSpeedValue: string;
  onSelectSpeed: (value: string) => void;
}

interface SpeedHudProfile {
  dialNumber: string;
  dialUnit: string;
  hudModeLabel: string;
  shortTitle: string;
  shortRate: string;
  profileTitleAr: string;
  speedRateAr: string;
  suitableFor: string;
  levelPercent: number;
  levelLabel: string;
}

function getSpeedHudProfile(opt?: SpeedOption): SpeedHudProfile {
  const name = opt?.name ?? '';
  const value = opt?.value ?? '';
  const lower = `${name} ${value}`.toLowerCase();

  if (
    lower.includes('manager') ||
    lower.includes('إدارة') ||
    lower.includes('أدارة') ||
    value === ''
  ) {
    return {
      dialNumber: 'VIP',
      dialUnit: 'Mbps',
      hudModeLabel: 'MANAGER PRIORITY MODE',
      shortTitle: 'الإدارة',
      shortRate: 'VIP',
      profileTitleAr: 'وضع الإدارة الخاص',
      speedRateAr: 'أولوية قصوى مفتوحة',
      suitableFor: 'إدارة الشبكة والوصول الكامل',
      levelPercent: 100,
      levelLabel: 'LEVEL VIP',
    };
  }

  if (
    lower.includes('eco') ||
    lower.includes('512') ||
    lower.includes('اقتصادي') ||
    lower === '1m/1m'
  ) {
    return {
      dialNumber: '1',
      dialUnit: 'Mbps',
      hudModeLabel: 'ECO SAVER MODE',
      shortTitle: 'اقتصادي',
      shortRate: '1M',
      profileTitleAr: 'السرعة الاقتصادية',
      speedRateAr: '512K - 1 Mbps',
      suitableFor: 'التصفح الخفيف وواتساب بأعلى توفير للرصيد',
      levelPercent: 20,
      levelLabel: 'LEVEL 01',
    };
  }

  if (
    lower.includes('slow') ||
    lower.includes('1m-2m') ||
    lower.includes('بطي') ||
    lower === '1m/2m'
  ) {
    return {
      dialNumber: '2',
      dialUnit: 'Mbps',
      hudModeLabel: 'SLOW CRUISE MODE',
      shortTitle: 'بطيئ',
      shortRate: '2M',
      profileTitleAr: 'السرعة البطيئة المتوازنة',
      speedRateAr: '1 - 2 Mbps',
      suitableFor: 'التواصل الاجتماعي ويوتيوب 480p بتوفير ممتاز',
      levelPercent: 38,
      levelLabel: 'LEVEL 02',
    };
  }

  if (
    lower.includes('normal') ||
    lower.includes('2m-4m') ||
    lower.includes('متوسط') ||
    lower === '2m/4m'
  ) {
    return {
      dialNumber: '4',
      dialUnit: 'Mbps',
      hudModeLabel: 'NORMAL DRIVE MODE',
      shortTitle: 'متوسط',
      shortRate: '4M',
      profileTitleAr: 'السرعة المتوسطة القياسية',
      speedRateAr: '2 - 4 Mbps',
      suitableFor: 'مشاهدة HD ومكالمات الفيديو بسلاسة',
      levelPercent: 58,
      levelLabel: 'LEVEL 03',
    };
  }

  if (
    lower.includes('high') ||
    lower.includes('4m-8m') ||
    lower.includes('عالي') ||
    lower === '4m/8m'
  ) {
    return {
      dialNumber: '8',
      dialUnit: 'Mbps',
      hudModeLabel: 'HIGH SPORT MODE',
      shortTitle: 'عالي',
      shortRate: '8M',
      profileTitleAr: 'السرعة العالية الفائقة',
      speedRateAr: '4 - 8 Mbps',
      suitableFor: 'البث المباشر Full HD والألعاب الأونلاين',
      levelPercent: 80,
      levelLabel: 'LEVEL 04',
    };
  }

  if (
    lower.includes('nitro') ||
    lower.includes('بلا حدود') ||
    lower === '0m/0m'
  ) {
    return {
      dialNumber: '∞',
      dialUnit: 'Mbps',
      hudModeLabel: 'NITRO SPEED MODE',
      shortTitle: 'نيترو',
      shortRate: 'MAX',
      profileTitleAr: 'سرعة نيترو بلا حدود',
      speedRateAr: 'أقصى سرعة على الشبكة',
      suitableFor: 'بث 4K والتحميل الفائق بأعلى استجابة',
      levelPercent: 100,
      levelLabel: 'LEVEL MAX',
    };
  }

  const matches = value.match(/(\d+)/g);
  const maxMbps = matches && matches.length > 0 ? Number(matches[matches.length - 1]) : 4;
  const clamped = Math.max(1, Math.min(99, maxMbps));
  const pct = Math.min(100, Math.max(20, Math.round((clamped / 12) * 100)));

  return {
    dialNumber: `${clamped}`,
    dialUnit: 'Mbps',
    hudModeLabel: 'CUSTOM SPEED MODE',
    shortTitle: (name.split('/')[0] || 'مخصص').slice(0, 10),
    shortRate: `${clamped}M`,
    profileTitleAr: name.split('/')[0] || 'سرعة مخصصة',
    speedRateAr: value || `${clamped} Mbps`,
    suitableFor: 'مخصصة وفق إعدادات الشبكة',
    levelPercent: pct,
    levelLabel: 'CUSTOM',
  };
}

function renderTierIcon(name: string, value: string, active: boolean) {
  const lower = `${name} ${value}`.toLowerCase();
  const cls = `w-3.5 h-3.5 shrink-0 transition-colors ${
    active ? 'text-white dark:text-[#E9D5FF]' : 'text-slate-500 dark:text-[#94A3B8]'
  }`;

  if (lower.includes('manager') || lower.includes('إدارة') || lower.includes('أدارة')) {
    return <UserCog className={cls} />;
  }
  if (lower.includes('eco') || lower.includes('512') || lower.includes('اقتصادي')) {
    return <Leaf className={cls} />;
  }
  if (lower.includes('slow') || lower.includes('1m-2m') || lower.includes('بطي')) {
    return <Gauge className={cls} />;
  }
  if (lower.includes('normal') || lower.includes('2m-4m') || lower.includes('متوسط')) {
    return <Activity className={cls} />;
  }
  if (lower.includes('high') || lower.includes('4m-8m') || lower.includes('عالي')) {
    return <Rocket className={cls} />;
  }
  return <Zap className={cls} />;
}

/**
 * Angles (in degrees clockwise from 12 o'clock) distributing N interactive speed nodes
 * evenly around the speedometer arc [-128° to +128°].
 */
function getOrbitAngles(count: number): number[] {
  if (count <= 1) return [0];
  if (count === 2) return [-60, 60];
  if (count === 3) return [-90, 0, 90];
  if (count === 4) return [-112, -38, 38, 112];
  if (count === 5) return [-122, -62, 0, 62, 122];
  if (count === 6) return [-126, -78, -28, 28, 78, 126];
  return Array.from({ length: count }, (_, idx) => -128 + (idx / (count - 1)) * 256);
}

export function SpeedSelectorGrid({
  speedOptions,
  selectedSpeedValue,
  onSelectSpeed,
}: SpeedSelectorGridProps) {
  const visibleSpeeds = useMemo(
    () => speedOptions.filter((opt) => opt.visible),
    [speedOptions]
  );

  const selectedIndex = Math.max(
    0,
    visibleSpeeds.findIndex((opt) => opt.value === selectedSpeedValue)
  );
  const selectedSpeedObj = visibleSpeeds[selectedIndex] ?? visibleSpeeds[0];
  const telemetry = useMemo(
    () => getSpeedHudProfile(selectedSpeedObj),
    [selectedSpeedObj]
  );

  const [pulseKey, setPulseKey] = useState(0);
  const prevLevelRef = useRef<number>(telemetry.levelPercent);
  const [vibrationProfile, setVibrationProfile] =
    useState<SpeedShiftVibrationProfile>(() =>
      computeSpeedShiftVibration({
        prevLevelPercent: telemetry.levelPercent,
        nextLevelPercent: telemetry.levelPercent,
      })
    );

  useEffect(() => {
    setPulseKey((k) => k + 1);
  }, [selectedSpeedValue]);

  function handleSpeedNodeSelect(nextOpt: SpeedOption) {
    const nextProfile = getSpeedHudProfile(nextOpt);
    const vib = computeSpeedShiftVibration({
      prevLevelPercent: prevLevelRef.current,
      nextLevelPercent: nextProfile.levelPercent,
    });
    prevLevelRef.current = nextProfile.levelPercent;
    setVibrationProfile(vib);
    setPulseKey((k) => k + 1);

    HudAudio.playSpeedShift(vib.direction, nextProfile.levelPercent);

    if (vib.tier === 'nitro' || vib.tier === 'heavy') {
      AndroidBridge.haptic('heavy');
    } else if (vib.tier === 'medium') {
      AndroidBridge.haptic('medium');
    } else {
      AndroidBridge.haptic('light');
    }

    onSelectSpeed(nextOpt.value);
  }

  const orbitAngles = useMemo(
    () => getOrbitAngles(visibleSpeeds.length),
    [visibleSpeeds.length]
  );

  // Needle points directly to the selected node's angle on the dial perimeter
  const activeAngleDeg = orbitAngles[selectedIndex] ?? 0;

  // Progress arc geometry along the dial SVG (viewBox 0 0 260 260, center 130, 130)
  const arcRadius = 112;
  const startDeg = -132;
  const totalSweepDeg = 264;
  const activeRatio = Math.max(
    0.04,
    Math.min(1, (activeAngleDeg - startDeg) / totalSweepDeg)
  );

  const circumference = 2 * Math.PI * arcRadius;
  const maxArcLength = circumference * (totalSweepDeg / 360);
  const activeArcLength = maxArcLength * activeRatio;

  // Tick marks around the dial [-132° .. +132°]
  const ticks = useMemo(() => {
    const count = 33;
    return Array.from({ length: count }, (_, idx) => {
      const ratio = idx / (count - 1);
      const deg = -132 + ratio * 264;
      const isMajor = idx % 4 === 0;
      return { deg, isMajor, ratio };
    });
  }, []);

  return (
    <div className="space-y-1.5 pt-2 editorial-divider" data-testid="speed-selector-grid">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 text-xs font-bold px-1">
        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          <Gauge className="w-4 h-4 text-violet-600 dark:text-[#A78BFA]" />
          <span>اختار سرعة الإنترنت</span>
        </span>
        <span className="text-violet-700 dark:text-[#C4B5FD] inline-flex items-center gap-1 truncate max-w-[60%]">
          <Check className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-[#60A5FA]" />
          <span className="truncate">{selectedSpeedObj?.name}</span>
        </span>
      </div>

      {/* Backgroundless Speedometer Stage */}
      <div
        data-testid="speed-selector-transparent-stage"
        className="relative bg-transparent border-0 shadow-none text-slate-900 dark:text-white px-1 pt-1 pb-0"
      >
        <motion.div
          key={`speed-vib-${pulseKey}`}
          dir="ltr"
          data-testid="speedometer-vibration-stage"
          data-vibration-tier={vibrationProfile.tier}
          data-vibration-direction={vibrationProfile.direction}
          animate={
            pulseKey > 1
              ? {
                  x: vibrationProfile.keyframesX,
                  y: vibrationProfile.keyframesY,
                  rotate: vibrationProfile.keyframesRotate,
                  scale: vibrationProfile.keyframesScale,
                }
              : undefined
          }
          transition={{
            duration: vibrationProfile.durationMs / 1000,
            ease: 'easeOut',
          }}
          className="relative mx-auto w-full max-w-[308px] md:max-w-[316px] h-[226px] md:h-[238px] flex items-center justify-center select-none"
        >
          {/* Subtle outer orbit guide ring linking the speed nodes */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[176px] h-[176px] md:w-[192px] md:h-[192px] rounded-full border border-dashed border-violet-500/30 dark:border-[#A855F7]/25"
          />

          {/* Orbiting Interactive Speed Nodes */}
          {visibleSpeeds.map((opt, idx) => {
            const active = opt.value === selectedSpeedValue;
            const profile = getSpeedHudProfile(opt);
            const angleDeg = orbitAngles[idx] ?? 0;
            const rad = ((angleDeg - 90) * Math.PI) / 180;

            const rxPct = 40.5;
            const ryPct = 41.0;
            const leftPct = 50 + rxPct * Math.cos(rad);
            const topPct = 50 + ryPct * Math.sin(rad);

            return (
              <button
                key={opt.name}
                type="button"
                aria-label={opt.name}
                title={opt.name}
                aria-pressed={active}
                onClick={() => handleSpeedNodeSelect(opt)}
                style={{
                  left: `${leftPct.toFixed(2)}%`,
                  top: `${topPct.toFixed(2)}%`,
                }}
                className={`group absolute -translate-x-1/2 -translate-y-1/2 z-20 min-h-[32px] sm:min-h-[36px] px-2 sm:px-3 py-1 rounded-full flex items-center gap-1 sm:gap-1.5 cursor-pointer transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                  active
                    ? 'bg-gradient-to-r from-[#6D28D9] via-[#7C3AED] to-[#4F46E5] dark:from-[#7C3AED]/95 dark:via-[#9333EA]/95 dark:to-[#6366F1]/95 text-white border border-violet-300 dark:border-[#E9D5FF]/80 shadow-[0_6px_18px_rgba(109,40,217,0.42)] dark:shadow-[0_0_20px_rgba(168,85,247,0.75),inset_0_1px_0_rgba(255,255,255,0.35)] scale-[1.05]'
                    : 'bg-white/94 dark:bg-[#0B0E22]/88 backdrop-blur-md text-slate-700 dark:text-[#CBD5E1] border border-indigo-500/20 dark:border-white/[0.12] shadow-sm dark:shadow-none hover:border-violet-500/55 dark:hover:border-[#A855F7]/65 hover:text-slate-950 dark:hover:text-white hover:shadow-[0_6px_14px_rgba(109,40,217,0.18)] dark:hover:shadow-[0_0_14px_rgba(168,85,247,0.35)]'
                }`}
              >
                <span className="inline-flex shrink-0">
                  {renderTierIcon(opt.name, opt.value, active)}
                </span>
                <div className="flex items-center gap-1 whitespace-nowrap leading-none">
                  <span className="text-[9.5px] sm:text-[11px] font-bold">
                    {profile.shortTitle}
                  </span>
                  <span
                    className={`text-[8.5px] sm:text-[10px] font-mono font-bold tabular-nums ${
                      active ? 'text-violet-100 dark:text-[#E9D5FF]' : 'text-sky-700 dark:text-[#60A5FA]'
                    }`}
                  >
                    {profile.shortRate}
                  </span>
                </div>
              </button>
            );
          })}

          {/* Center Circular Speedometer Gauge */}
          <div className="relative w-[124px] h-[124px] md:w-[136px] md:h-[136px] rounded-full flex items-center justify-center">
            {/* Glow pulse confirmation ring on speed change (scaled by vibration tier) */}
            <span
              key={pulseKey}
              aria-hidden="true"
              className={`pointer-events-none absolute -inset-1.5 rounded-full border animate-[ping_0.75s_cubic-bezier(0,0,0.2,1)_1] opacity-0 ${
                vibrationProfile.direction === 'deceleration'
                  ? 'border-sky-500/75 dark:border-[#60A5FA]/75'
                  : vibrationProfile.tier === 'nitro'
                  ? 'border-fuchsia-500 dark:border-[#F0ABFC] border-2'
                  : 'border-violet-600/70 dark:border-[#A855F7]/70'
              }`}
            />

            {/* Double Purple Circular Bezel */}
            <div className="absolute inset-0 rounded-full border-2 border-violet-600/70 dark:border-[#9333EA]/90 shadow-[0_12px_28px_-6px_rgba(109,40,217,0.26),inset_0_2px_10px_rgba(124,58,237,0.12)] dark:shadow-[0_0_28px_rgba(168,85,247,0.55),inset_0_0_22px_rgba(124,58,237,0.35)] bg-[radial-gradient(circle_at_center,#FFFFFF_0%,#EEF2FF_72%,#E0E7FF_100%)] dark:bg-[radial-gradient(circle_at_center,#12142F_0%,#070815_70%,#04050D_100%)]" />
            <div className="absolute inset-[6px] rounded-full border border-violet-400/40 dark:border-[#C084FC]/40" />

            {/* SVG Gauge Arc + Ticks + Animated Purple Needle */}
            <svg viewBox="0 0 260 260" className="absolute inset-0 w-full h-full">
              <defs>
                <linearGradient id="hudArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#4F46E5" />
                  <stop offset="50%" stopColor="#7C3AED" />
                  <stop offset="100%" stopColor="#C026D3" />
                </linearGradient>
                <linearGradient id="hudNeedleGrad" x1="50%" y1="100%" x2="50%" y2="0%">
                  <stop offset="0%" stopColor="#7C3AED" stopOpacity="0" />
                  <stop offset="55%" stopColor="#8B5CF6" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#D946EF" stopOpacity="1" />
                </linearGradient>
                <filter id="hudNeonGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Base inactive track arc */}
              <circle
                cx="130"
                cy="130"
                r={arcRadius}
                fill="none"
                stroke="var(--hud-gauge-track-strong)"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${maxArcLength} ${circumference}`}
                transform="rotate(138 130 130)"
              />

              {/* Animated active gauge arc growing up to selected level */}
              <circle
                cx="130"
                cy="130"
                r={arcRadius}
                fill="none"
                stroke="url(#hudArcGrad)"
                strokeWidth="5.5"
                strokeLinecap="round"
                filter="url(#hudNeonGlow)"
                strokeDasharray={`${activeArcLength} ${circumference}`}
                transform="rotate(138 130 130)"
                style={{
                  WebkitTransition: 'stroke-dasharray 520ms cubic-bezier(0.22, 1, 0.36, 1)',
                  transition: 'stroke-dasharray 520ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />

              {/* Radial perimeter tick graduations */}
              {ticks.map((tick, idx) => {
                const rad = ((tick.deg - 90) * Math.PI) / 180;
                const rOuter = 102;
                const rInner = tick.isMajor ? 90 : 95;
                const x1 = 130 + rInner * Math.cos(rad);
                const y1 = 130 + rInner * Math.sin(rad);
                const x2 = 130 + rOuter * Math.cos(rad);
                const y2 = 130 + rOuter * Math.sin(rad);
                const isLit = tick.ratio <= activeRatio + 0.015;
                return (
                  <line
                    key={idx}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={
                      isLit
                        ? tick.isMajor
                          ? 'var(--hud-accent-violet)'
                          : '#A855F7'
                        : 'var(--hud-gauge-tick)'
                    }
                    strokeOpacity={isLit ? 1 : 0.45}
                    strokeWidth={tick.isMajor ? 2.4 : 1.3}
                    strokeLinecap="round"
                    style={{
                      WebkitTransition: 'stroke 320ms ease, stroke-opacity 320ms ease',
                      transition: 'stroke 320ms ease, stroke-opacity 320ms ease',
                    }}
                  />
                );
              })}

              {/* Smooth Animated Purple Needle */}
              <g
                style={{
                  WebkitTransform: `rotate(${activeAngleDeg}deg)`,
                  transform: `rotate(${activeAngleDeg}deg)`,
                  WebkitTransformOrigin: '130px 130px',
                  transformOrigin: '130px 130px',
                  transformBox: 'view-box',
                  WebkitTransition: 'transform 540ms cubic-bezier(0.22, 1, 0.36, 1)',
                  transition: 'transform 540ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                <path
                  d="M 122 24 L 138 24 L 133 88 L 127 88 Z"
                  fill="url(#hudNeedleGrad)"
                  opacity="0.35"
                />
                <line
                  x1="130"
                  y1="56"
                  x2="130"
                  y2="16"
                  stroke="#9333EA"
                  strokeWidth="4"
                  strokeLinecap="round"
                  filter="url(#hudNeonGlow)"
                />
                <line
                  x1="130"
                  y1="44"
                  x2="130"
                  y2="16"
                  stroke="var(--hud-dot-stroke)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            </svg>

            {/* Center Speed Readout: Big Number + Mbps + Mode Subtitle */}
            <div className="relative z-10 flex flex-col items-center justify-center text-center px-2 pt-0.5">
              <div className="flex items-baseline justify-center gap-0.5">
                <span className="text-[30px] sm:text-[36px] font-black leading-none tracking-tight text-slate-900 dark:text-white tabular-nums dark:drop-shadow-[0_0_16px_rgba(168,85,247,0.65)] transition-all duration-300">
                  {telemetry.dialNumber}
                </span>
                <span className="text-[9.5px] sm:text-[10px] font-mono font-bold text-sky-700 dark:text-[#93C5FD]">
                  {telemetry.dialUnit}
                </span>
              </div>

              <span className="mt-1 px-1.5 py-0.5 rounded-full bg-violet-600/12 dark:bg-[#7C3AED]/20 border border-violet-500/35 dark:border-[#C084FC]/40 text-[6.5px] sm:text-[7.5px] font-mono font-bold tracking-[0.10em] text-violet-800 dark:text-[#E9D5FF] max-w-[100px] sm:max-w-[114px] truncate dark:shadow-[0_0_10px_rgba(168,85,247,0.3)]">
                {telemetry.hudModeLabel}
              </span>
            </div>
          </div>
        </motion.div>

        {/* Quiet Contextual Guidance Caption for Selected Tier */}
        <div
          data-testid="speed-tier-guidance"
          className="mt-0.5 flex items-center justify-center gap-1.5 text-[11px] text-slate-600 dark:text-[#B4C0DC] text-center px-2"
        >
          <span className="font-bold text-violet-700 dark:text-[#C4B5FD] whitespace-nowrap">
            {telemetry.profileTitleAr}
          </span>
          <span aria-hidden="true" className="opacity-45">
            ·
          </span>
          <span className="truncate">{telemetry.suitableFor}</span>
        </div>
      </div>
    </div>
  );
}
