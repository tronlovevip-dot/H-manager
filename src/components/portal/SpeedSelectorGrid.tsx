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
import { LUXURY_SPRING, SHARED_PILL_LAYOUT_IDS } from '../../lib/motion';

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
  const isVip = lower.includes('manager') || lower.includes('إدارة') || lower.includes('أدارة') || value === '';
  const cls = `w-3.5 h-3.5 shrink-0 transition-colors ${
    active
      ? isVip
        ? 'text-[#06070B]'
        : 'text-sky-700 dark:text-[#00D9F5]'
      : 'text-slate-500 dark:text-[#9AA3B5]'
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

  const stageRef = useRef<HTMLDivElement | null>(null);
  const shakeAnimRef = useRef<Animation | null>(null);
  const badgeTimerRef = useRef<number | null>(null);
  const lastSelectedRef = useRef<string>(selectedSpeedValue);
  const prevLevelRef = useRef<number>(telemetry.levelPercent);

  const [pulseKey, setPulseKey] = useState(0);
  const [isShiftBadgeVisible, setIsShiftBadgeVisible] = useState(false);
  const [vibrationProfile, setVibrationProfile] =
    useState<SpeedShiftVibrationProfile>(() =>
      computeSpeedShiftVibration({
        prevLevelPercent: telemetry.levelPercent,
        nextLevelPercent: telemetry.levelPercent,
      })
    );

  function triggerStageVibration(vib: SpeedShiftVibrationProfile) {
    setVibrationProfile(vib);
    setPulseKey((k) => k + 1);

    setIsShiftBadgeVisible(true);
    if (badgeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(badgeTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      badgeTimerRef.current = window.setTimeout(() => {
        setIsShiftBadgeVisible(false);
        badgeTimerRef.current = null;
      }, 1700);
    }

    const stageEl = stageRef.current;
    if (!stageEl || typeof stageEl.animate !== 'function') return;

    shakeAnimRef.current?.cancel();
    const framesCount = vib.keyframesX.length;
    const keyframes: Keyframe[] = vib.keyframesX.map((x, idx) => {
      const y = vib.keyframesY[idx] ?? 0;
      const rot = vib.keyframesRotate[idx] ?? 0;
      const scale = vib.keyframesScale[idx] ?? 1;
      return {
        offset: framesCount > 1 ? idx / (framesCount - 1) : 0,
        transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
      };
    });

    shakeAnimRef.current = stageEl.animate(keyframes, {
      duration: vib.durationMs,
      easing: 'ease-out',
      fill: 'none',
    });
  }

  useEffect(() => {
    return () => {
      shakeAnimRef.current?.cancel();
      if (badgeTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(badgeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (lastSelectedRef.current === selectedSpeedValue) return;
    lastSelectedRef.current = selectedSpeedValue;

    const nextOpt = visibleSpeeds.find((opt) => opt.value === selectedSpeedValue);
    if (!nextOpt) return;
    const nextProfile = getSpeedHudProfile(nextOpt);
    const vib = computeSpeedShiftVibration({
      prevLevelPercent: prevLevelRef.current,
      nextLevelPercent: nextProfile.levelPercent,
    });
    prevLevelRef.current = nextProfile.levelPercent;
    triggerStageVibration(vib);
  }, [selectedSpeedValue, visibleSpeeds]);

  function handleSpeedNodeSelect(nextOpt: SpeedOption) {
    const nextProfile = getSpeedHudProfile(nextOpt);
    const vib = computeSpeedShiftVibration({
      prevLevelPercent: prevLevelRef.current,
      nextLevelPercent: nextProfile.levelPercent,
    });
    prevLevelRef.current = nextProfile.levelPercent;
    lastSelectedRef.current = nextOpt.value;
    triggerStageVibration(vib);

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
    <div className="space-y-2 pt-2.5" data-testid="speed-selector-grid">
      <div aria-hidden="true" className="nn-hairline-divider mb-2" />
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 text-xs font-bold px-1">
        <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-[#F6F8FC]">
          <Gauge className="w-4 h-4 text-[#B68D40] dark:text-[#D4B274]" />
          <span>اختار سرعة الإنترنت</span>
        </span>
        <span className="text-[#9E7835] dark:text-[#E8C98F] inline-flex items-center gap-1 truncate max-w-[60%]">
          <Check className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-[#00D9F5]" />
          <span className="truncate">{selectedSpeedObj?.name}</span>
        </span>
      </div>

      {/* Automotive Chronometer Speedometer Stage */}
      <div
        data-testid="speed-selector-transparent-stage"
        className="relative bg-transparent border-0 shadow-none text-slate-900 dark:text-[#F6F8FC] px-1 pt-1 pb-0"
      >
        <div
          ref={stageRef}
          dir="ltr"
          data-testid="speedometer-vibration-stage"
          data-vibration-tier={vibrationProfile.tier}
          data-vibration-direction={vibrationProfile.direction}
          className="relative mx-auto w-full max-w-[308px] md:max-w-[316px] h-[226px] md:h-[238px] flex items-center justify-center select-none will-change-transform"
        >
          {/* Subtle outer orbit guide ring linking the speed nodes */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[176px] h-[176px] md:w-[192px] md:h-[192px] rounded-full border border-dashed border-slate-400/35 dark:border-[#9CA7B8]/22"
          />

          {/* Orbiting Interactive Speed Nodes */}
          {visibleSpeeds.map((opt, idx) => {
            const active = opt.value === selectedSpeedValue;
            const isVip = opt.value === '';
            const profile = getSpeedHudProfile(opt);
            const angleDeg = orbitAngles[idx] ?? 0;
            const rad = ((angleDeg - 90) * Math.PI) / 180;

            const rxPct = 40.5;
            const ryPct = 41.0;
            const leftPct = 50 + rxPct * Math.cos(rad);
            const topPct = 50 + ryPct * Math.sin(rad);

            return (
              <button
                key={`${opt.value}__${idx}`}
                type="button"
                aria-label={opt.name}
                title={opt.name}
                aria-pressed={active}
                onClick={() => handleSpeedNodeSelect(opt)}
                style={{
                  left: `${leftPct.toFixed(2)}%`,
                  top: `${topPct.toFixed(2)}%`,
                }}
                className={`group absolute -translate-x-1/2 -translate-y-1/2 z-20 min-h-[32px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-full flex items-center gap-1 sm:gap-1.5 cursor-pointer transition-[color,border-color,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D9F5] ${
                  active
                    ? isVip
                      ? 'text-[#06070B] scale-[1.06]'
                      : 'text-slate-900 dark:text-[#F4F6FB] scale-[1.05]'
                    : 'hud-glass-chip text-slate-700 dark:text-[#D5DCE8] hover:border-[#00D9F5]/55'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={SHARED_PILL_LAYOUT_IDS.speedTier}
                    aria-hidden="true"
                    transition={LUXURY_SPRING}
                    className={`pointer-events-none absolute inset-0 rounded-full ${
                      isVip
                        ? 'nn-btn-gold shadow-[0_8px_22px_-6px_rgba(212,175,55,0.58)]'
                        : 'bg-[linear-gradient(145deg,rgba(255,255,255,0.95)_0%,rgba(224,244,254,0.88)_100%)] dark:bg-[linear-gradient(145deg,rgba(0,217,245,0.22)_0%,rgba(2,132,199,0.20)_55%,rgba(12,46,86,0.55)_100%)] border border-sky-500/45 dark:border-[#00D9F5]/55 shadow-[0_6px_16px_-8px_rgba(2,132,199,0.35),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_0_20px_-6px_rgba(0,217,245,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]'
                    }`}
                  />
                )}
                <span className="relative z-10 inline-flex shrink-0">
                  {renderTierIcon(opt.name, opt.value, active)}
                </span>
                <div className="relative z-10 flex items-center gap-1 whitespace-nowrap leading-none">
                  <span className="text-[9.5px] sm:text-[11px] font-bold">
                    {profile.shortTitle}
                  </span>
                  <span
                    className={`text-[8.5px] sm:text-[10px] font-mono font-bold tabular-nums ${
                      active
                        ? isVip
                          ? 'text-[#06070B]/80'
                          : 'text-sky-700 dark:text-[#00F3FF]'
                        : 'text-slate-500 dark:text-[#9AA3B5]'
                    }`}
                  >
                    {profile.shortRate}
                  </span>
                </div>
              </button>
            );
          })}

          {/* Center Circular Machined Chronometer Gauge */}
          <div className="relative w-[124px] h-[124px] md:w-[136px] md:h-[136px] rounded-full flex items-center justify-center">
            {/* Glow pulse confirmation ring on speed change */}
            <span
              key={pulseKey}
              aria-hidden="true"
              className={`pointer-events-none absolute -inset-1.5 rounded-full border animate-[ping_0.75s_cubic-bezier(0,0,0.2,1)_1] opacity-0 ${
                vibrationProfile.direction === 'deceleration'
                  ? 'border-[#00D9F5]/75'
                  : vibrationProfile.tier === 'nitro'
                  ? 'border-[#D4B274] border-2'
                  : 'border-[#00D9F5]/65'
              }`}
            />

            {/* Machined Obsidian + Titanium Double Chronometer Bezel */}
            <div className="absolute inset-0 rounded-full border-2 border-slate-300/90 dark:border-[#9CA7B8]/40 shadow-[0_14px_30px_-8px_rgba(15,23,42,0.22),inset_0_2px_10px_rgba(0,168,204,0.10)] dark:shadow-[0_16px_38px_-10px_rgba(0,0,0,0.92),0_0_26px_-10px_rgba(0,217,245,0.35),inset_0_1px_14px_rgba(255,255,255,0.06)] bg-[radial-gradient(circle_at_center,#FFFFFF_0%,#F1F4FA_72%,#E2E8F0_100%)] dark:bg-[radial-gradient(circle_at_center,#141B2D_0%,#0B0F1A_68%,#06070B_100%)]" />
            <div className="absolute inset-[6px] rounded-full border border-[#D4B274]/35 dark:border-[#D4B274]/28" />

            {/* SVG Gauge Arc + Ticks + Precision Electric Cyan/Gold Needle */}
            <svg viewBox="0 0 260 260" className="absolute inset-0 w-full h-full">
              <defs>
                <linearGradient id="hudArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#00A8CC" />
                  <stop offset="55%" stopColor="#00D9F5" />
                  <stop offset="100%" stopColor="#D4B274" />
                </linearGradient>
                <linearGradient id="hudNeedleGrad" x1="50%" y1="100%" x2="50%" y2="0%">
                  <stop offset="0%" stopColor="#00D9F5" stopOpacity="0" />
                  <stop offset="55%" stopColor="#00D9F5" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="#E8C98F" stopOpacity="1" />
                </linearGradient>
                <filter id="hudNeonGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.2" result="blur" />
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
                          ? '#D4B274'
                          : '#00D9F5'
                        : 'var(--hud-gauge-tick)'
                    }
                    strokeOpacity={isLit ? 1 : 0.42}
                    strokeWidth={tick.isMajor ? 2.4 : 1.3}
                    strokeLinecap="round"
                    style={{
                      WebkitTransition: 'stroke 320ms ease, stroke-opacity 320ms ease',
                      transition: 'stroke 320ms ease, stroke-opacity 320ms ease',
                    }}
                  />
                );
              })}

              {/* Precision Animated Cyan-Gold Needle */}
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
                  opacity="0.30"
                />
                <line
                  x1="130"
                  y1="56"
                  x2="130"
                  y2="16"
                  stroke="#00D9F5"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  filter="url(#hudNeonGlow)"
                />
                <line
                  x1="130"
                  y1="44"
                  x2="130"
                  y2="16"
                  stroke="#E8C98F"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </g>
            </svg>

            {/* Center Speed Readout: Big Number + Mbps + Mode Subtitle */}
            <div className="relative z-10 flex flex-col items-center justify-center text-center px-2 pt-0.5">
              <div className="flex items-baseline justify-center gap-0.5">
                <span className="text-[30px] sm:text-[36px] font-black leading-none tracking-tight text-slate-900 dark:text-[#F6F8FC] tabular-nums dark:drop-shadow-[0_0_16px_rgba(0,217,245,0.35)] transition-all duration-300">
                  {telemetry.dialNumber}
                </span>
                <span className="text-[9.5px] sm:text-[10px] font-mono font-bold text-sky-700 dark:text-[#00D9F5]">
                  {telemetry.dialUnit}
                </span>
              </div>

              <span className="mt-1 px-2 py-0.5 rounded-full bg-[#D4B274]/14 border border-[#D4B274]/35 text-[6.5px] sm:text-[7.5px] font-mono font-bold tracking-[0.10em] text-[#8D6A2A] dark:text-[#E8C98F] max-w-[100px] sm:max-w-[114px] truncate">
                {telemetry.hudModeLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Quiet Contextual Guidance Caption / Dynamic Shift Surge Status */}
        <div
          data-testid="speed-tier-guidance"
          className="mt-0.5 flex items-center justify-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9AA3B5] text-center px-2 min-h-[18px]"
        >
          {isShiftBadgeVisible && pulseKey > 0 ? (
            <span
              data-testid="speed-shift-status-badge"
              className={`font-extrabold whitespace-nowrap transition-opacity duration-200 ${
                vibrationProfile.tier === 'nitro'
                  ? 'text-[#9E7835] dark:text-[#E8C98F]'
                  : vibrationProfile.direction === 'deceleration'
                  ? 'text-sky-700 dark:text-[#67E8F9]'
                  : 'text-sky-700 dark:text-[#00D9F5]'
              }`}
            >
              {vibrationProfile.statusBadgeAr}
            </span>
          ) : (
            <>
              <span className="font-bold text-[#9E7835] dark:text-[#E8C98F] whitespace-nowrap">
                {telemetry.profileTitleAr}
              </span>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span className="truncate">{telemetry.suitableFor}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
