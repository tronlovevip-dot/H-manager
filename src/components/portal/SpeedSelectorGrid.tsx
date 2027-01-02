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
      hudModeLabel: 'أولوية الإدارة',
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
      hudModeLabel: 'توفير اقتصادي',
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
      hudModeLabel: 'وضع متوازن',
      shortTitle: 'بطيء',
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
      hudModeLabel: 'وضع قياسي',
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
      hudModeLabel: 'وضع سريع',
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
      hudModeLabel: 'سرعة نيترو',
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
    hudModeLabel: 'سرعة مخصصة',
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
        : 'text-violet-700 dark:text-[#C4B5FD]'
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

  const cleanSelectedSummary =
    telemetry.dialNumber === 'VIP'
      ? `${telemetry.shortTitle} · VIP`
      : telemetry.dialNumber === '∞'
      ? `${telemetry.shortTitle} · بلا حدود`
      : `${telemetry.shortTitle} · ${telemetry.dialNumber} ${telemetry.dialUnit}`;

  const isSelectedVip = selectedSpeedValue === '';

  return (
    <div className="space-y-2" data-testid="speed-selector-grid">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 text-[13px] font-bold px-0.5 pb-1.5 border-b border-slate-300/45 dark:border-white/[0.06]">
        <span className="inline-flex items-center gap-1.5 text-[#1E2433] dark:text-[#F4F6FB]">
          <Gauge
            className={`w-4 h-4 ${
              isSelectedVip
                ? 'text-[#9E7835] dark:text-[#D4B274]'
                : 'text-[#7C3AED] dark:text-[#C4B5FD]'
            }`}
          />
          <span>اختر سرعة الإنترنت</span>
        </span>
        <span
          className={`inline-flex items-center gap-1 truncate max-w-[55%] ${
            isSelectedVip
              ? 'text-[#8B621A] dark:text-[#E8C98F]'
              : 'text-[#7C3AED] dark:text-[#C4B5FD]'
          }`}
        >
          <Check
            className={`w-3.5 h-3.5 shrink-0 ${
              isSelectedVip
                ? 'text-[#9E7835] dark:text-[#D4B274]'
                : 'text-[#7C3AED] dark:text-[#C4B5FD]'
            }`}
          />
          <span className="truncate">{cleanSelectedSummary}</span>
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
          className="relative mx-auto w-full max-w-[324px] md:max-w-[336px] h-[236px] md:h-[246px] flex items-center justify-center select-none will-change-transform"
        >
          {/* Subtle soft circular halo ring behind the dial */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[178px] h-[178px] md:w-[192px] md:h-[192px] rounded-full bg-[#EBF0F6] dark:bg-[#1B1E28] shadow-[-6px_-6px_14px_rgba(255,255,255,0.72),6px_6px_16px_rgba(163,177,198,0.28)] dark:shadow-[inset_0_0_24px_rgba(0,0,0,0.45)] border border-white/50 dark:border-white/[0.03]"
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
                className={`group absolute -translate-x-1/2 -translate-y-1/2 z-20 min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-full flex items-center gap-1.5 cursor-pointer transition-[color,border-color,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                  active
                    ? isVip
                      ? 'text-[#06070B] scale-[1.06]'
                      : 'text-[#6D28D9] dark:text-[#F5F3FF] scale-[1.05]'
                    : 'hud-glass-chip text-[#334155] dark:text-[#CBD5E1] hover:border-[#A78BFA]/55'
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
                        : 'bg-[linear-gradient(145deg,#F3EEFF_0%,#E3D9FF_100%)] dark:bg-[linear-gradient(145deg,rgba(49,33,89,0.92)_0%,rgba(28,24,48,0.96)_100%)] border-[1.5px] border-[#7C3AED]/65 dark:border-[#A855F7]/85 shadow-[-4px_-4px_10px_rgba(255,255,255,0.92),5px_6px_14px_rgba(109,40,217,0.22),inset_0_1px_0_rgba(255,255,255,0.90)] dark:shadow-[0_0_24px_-4px_rgba(139,92,246,0.68),inset_0_1px_0_rgba(255,255,255,0.20)]'
                    }`}
                  />
                )}
                <span className="relative z-10 inline-flex shrink-0">
                  {renderTierIcon(opt.name, opt.value, active)}
                </span>
                <div className="relative z-10 flex items-center gap-1 whitespace-nowrap leading-none">
                  <span className="text-[11px] sm:text-xs font-extrabold">
                    {profile.shortTitle}
                  </span>
                  <span
                    className={`text-[10px] sm:text-[11px] font-mono font-bold tabular-nums ${
                      active
                        ? isVip
                          ? 'text-[#06070B]/80'
                          : 'text-[#7C3AED] dark:text-[#DDD6FE]'
                        : 'text-[#64748B] dark:text-[#9AA3B5]'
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
                  ? 'border-[#A78BFA]/75'
                  : vibrationProfile.tier === 'nitro'
                  ? 'border-[#D4B274] border-2'
                  : 'border-[#A78BFA]/68'
              }`}
            />

            {/* Embossed Neumorphic Circular Chronometer Bezel */}
            <div className="absolute inset-0 rounded-full border border-white/75 dark:border-white/[0.06] shadow-[-8px_-8px_18px_rgba(255,255,255,0.94),10px_12px_24px_rgba(163,177,198,0.44)] dark:shadow-[-6px_-6px_18px_rgba(255,255,255,0.035),12px_14px_28px_rgba(6,8,14,0.88)] bg-[radial-gradient(circle_at_center,#F7FAFF_0%,#ECF1F8_72%,#DFE6F1_100%)] dark:bg-[radial-gradient(circle_at_center,#252A38_0%,#1D212E_72%,#171A24_100%)]" />
            <div
              className={`absolute inset-[6px] rounded-full border ${
                isSelectedVip
                  ? 'border-[#D4B274]/35 dark:border-[#D4B274]/28'
                  : 'border-violet-500/18 dark:border-[#A78BFA]/22'
              }`}
            />

            {/* SVG Gauge Arc + Ticks + Precision Advanced Violet (or VIP Gold) Needle */}
            <svg viewBox="0 0 260 260" className="absolute inset-0 w-full h-full">
              <defs>
                <linearGradient id="hudArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#6D28D9" />
                  <stop offset="55%" stopColor="#8B5CF6" />
                  <stop offset="100%" stopColor={isSelectedVip ? '#D4B274' : '#C4B5FD'} />
                </linearGradient>
                <linearGradient id="hudNeedleGrad" x1="50%" y1="100%" x2="50%" y2="0%">
                  <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0" />
                  <stop offset="55%" stopColor="#A78BFA" stopOpacity="0.62" />
                  <stop offset="100%" stopColor={isSelectedVip ? '#E8C98F' : '#EDE9FE'} stopOpacity="1" />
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
                          ? isSelectedVip
                            ? '#D4B274'
                            : '#DDD6FE'
                          : '#A78BFA'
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

              {/* Precision Animated Advanced Violet (or VIP Gold) Needle */}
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
                  stroke="#A78BFA"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  filter="url(#hudNeonGlow)"
                />
                <line
                  x1="130"
                  y1="44"
                  x2="130"
                  y2="16"
                  stroke={isSelectedVip ? '#E8C98F' : '#F5F3FF'}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </g>
            </svg>

            {/* Center Speed Readout: Big Number + Mbps + Mode Subtitle */}
            <div className="relative z-10 flex flex-col items-center justify-center text-center px-2 pt-0.5">
              <div className="flex items-baseline justify-center gap-0.5">
                <span className="text-[32px] sm:text-[36px] font-black leading-none tracking-tight text-[#1E2433] dark:text-[#F6F8FC] tabular-nums dark:drop-shadow-[0_0_16px_rgba(167,139,250,0.42)] transition-all duration-300">
                  {telemetry.dialNumber}
                </span>
                <span className="text-[10px] font-mono font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
                  {telemetry.dialUnit}
                </span>
              </div>

              <span
                dir="rtl"
                className={`mt-1.5 px-2.5 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-extrabold max-w-[104px] sm:max-w-[116px] truncate ${
                  isSelectedVip
                    ? 'bg-[#D4B274]/16 border border-[#B68D40]/40 dark:border-[#D4B274]/35 text-[#7B5614] dark:text-[#E8C98F]'
                    : 'bg-[#E6ECF4] dark:bg-[#151822] text-[#6D28D9] dark:text-[#C4B5FD] shadow-[inset_2px_2px_4px_rgba(163,177,198,0.45),inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(5,7,13,0.8),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-white/50 dark:border-white/[0.04]'
                }`}
              >
                {telemetry.hudModeLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Quiet Contextual Guidance Caption / Dynamic Shift Surge Status */}
        <div
          data-testid="speed-tier-guidance"
          className="mt-1 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[10.5px] sm:text-[11px] leading-snug text-slate-600 dark:text-[#9AA3B5] text-center px-2 min-h-[18px]"
        >
          {isShiftBadgeVisible && pulseKey > 0 ? (
            <span
              data-testid="speed-shift-status-badge"
              className={`font-extrabold whitespace-nowrap transition-opacity duration-200 ${
                vibrationProfile.tier === 'nitro'
                  ? 'text-[#9E7835] dark:text-[#E8C98F]'
                  : vibrationProfile.direction === 'deceleration'
                  ? 'text-violet-700 dark:text-[#C4B5FD]'
                  : 'text-violet-700 dark:text-[#DDD6FE]'
              }`}
            >
              {vibrationProfile.statusBadgeAr}
            </span>
          ) : (
            <>
              <span
                className={`font-bold whitespace-nowrap ${
                  isSelectedVip
                    ? 'text-[#9E7835] dark:text-[#E8C98F]'
                    : 'text-violet-700 dark:text-[#C4B5FD]'
                }`}
              >
                {telemetry.profileTitleAr}
              </span>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span>{telemetry.suitableFor}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
