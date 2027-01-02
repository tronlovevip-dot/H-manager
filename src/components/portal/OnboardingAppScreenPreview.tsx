import { motion } from 'motion/react';
import {
  BadgeDollarSign,
  BarChart3,
  BellRing,
  Bookmark,
  BookOpen,
  Copy,
  Fingerprint,
  Gift,
  History,
  Home,
  Image as ImageIcon,
  Keyboard,
  LayoutGrid,
  MapPin,
  Menu,
  MessageSquare,
  Play,
  QrCode,
  Settings,
  Shield,
  Sparkles,
  SunMoon,
  Tv,
  User,
} from 'lucide-react';
import type { OnboardingHotspot, OnboardingSlideId } from '../../utils/onboardingLogic';
import { SPLASH_LOGO_SRC } from '../../utils/splashScreenLogic';

interface OnboardingAppScreenPreviewProps {
  slideId: OnboardingSlideId;
  activeHotspotIndex: number;
  hotspots: OnboardingHotspot[];
  onSelectHotspot: (index: number) => void;
}

interface ArrowGeometry {
  /** SVG viewBox 0..420 x 0..290 */
  fromX: number;
  fromY: number;
  ctrlX: number;
  ctrlY: number;
  toX: number;
  toY: number;
  /** Label badge anchor (%) inside the overlay */
  labelLeftPct: number;
  labelTopPct: number;
}

/**
 * Exact directional pointer arrows from numbered callout badges directly to
 * the matching UI control inside each authentic NITRO 5G-NET app screen.
 * Callout pills sit at left 2.5% with width 32% (right edge ≈ x: 145 in 420px viewBox).
 * Phone frame sits at right 1.5% with width 60% (left edge ≈ x: 162 in 420px viewBox).
 */
const SLIDE_ARROWS: Record<OnboardingSlideId, ArrowGeometry[]> = {
  voucher: [
    // 1 -> Voucher toolbar + 8 oval digit slots
    {
      fromX: 143,
      fromY: 94,
      ctrlX: 152,
      ctrlY: 94,
      toX: 164,
      toY: 98,
      labelLeftPct: 2.5,
      labelTopPct: 25,
    },
    // 2 -> Speed dial + Google Updates toggle
    {
      fromX: 143,
      fromY: 168,
      ctrlX: 152,
      ctrlY: 170,
      toX: 164,
      toY: 174,
      labelLeftPct: 2.5,
      labelTopPct: 51,
    },
    // 3 -> Sculpted fingerprint login button
    {
      fromX: 143,
      fromY: 244,
      ctrlX: 152,
      ctrlY: 246,
      toX: 164,
      toY: 248,
      labelLeftPct: 2.5,
      labelTopPct: 77,
    },
  ],
  analytics: [
    // 1 -> Consumption 3-section switcher (الكل معاً / التطبيقات / الكروت)
    {
      fromX: 143,
      fromY: 88,
      ctrlX: 152,
      ctrlY: 90,
      toX: 164,
      toY: 94,
      labelLeftPct: 2.5,
      labelTopPct: 23,
    },
    // 2 -> App usage & Smart Firewall card
    {
      fromX: 143,
      fromY: 166,
      ctrlX: 152,
      ctrlY: 166,
      toX: 164,
      toY: 168,
      labelLeftPct: 2.5,
      labelTopPct: 50,
    },
    // 3 -> Vouchers history & Smart Alerts
    {
      fromX: 143,
      fromY: 236,
      ctrlX: 152,
      ctrlY: 236,
      toX: 164,
      toY: 236,
      labelLeftPct: 2.5,
      labelTopPct: 74,
    },
  ],
  rewards: [
    // 1 -> Nitro rewards popover sections
    {
      fromX: 143,
      fromY: 86,
      ctrlX: 152,
      ctrlY: 88,
      toX: 164,
      toY: 92,
      labelLeftPct: 2.5,
      labelTopPct: 22,
    },
    // 2 -> Scratch card preview
    {
      fromX: 143,
      fromY: 162,
      ctrlX: 152,
      ctrlY: 162,
      toX: 164,
      toY: 164,
      labelLeftPct: 2.5,
      labelTopPct: 49,
    },
    // 3 -> Gift Box saved codes
    {
      fromX: 143,
      fromY: 236,
      ctrlX: 152,
      ctrlY: 236,
      toX: 164,
      toY: 238,
      labelLeftPct: 2.5,
      labelTopPct: 74,
    },
  ],
  network: [
    // 1 -> Drawer menu (Prices / Sales points)
    {
      fromX: 143,
      fromY: 88,
      ctrlX: 152,
      ctrlY: 90,
      toX: 164,
      toY: 94,
      labelLeftPct: 2.5,
      labelTopPct: 23,
    },
    // 2 -> More popover (Live broadcast + Card protection)
    {
      fromX: 143,
      fromY: 166,
      ctrlX: 152,
      ctrlY: 168,
      toX: 164,
      toY: 170,
      labelLeftPct: 2.5,
      labelTopPct: 50,
    },
    // 3 -> Bottom 6-tab floating dock
    {
      fromX: 143,
      fromY: 242,
      ctrlX: 152,
      ctrlY: 242,
      toX: 164,
      toY: 242,
      labelLeftPct: 2.5,
      labelTopPct: 76,
    },
  ],
  support: [
    // 1 -> Simplified top header (Logo + Status + Account + Menu)
    {
      fromX: 143,
      fromY: 34,
      ctrlX: 152,
      ctrlY: 32,
      toX: 164,
      toY: 30,
      labelLeftPct: 2.5,
      labelTopPct: 5,
    },
    // 2 -> Direct support chat (text / images / voice message)
    {
      fromX: 143,
      fromY: 150,
      ctrlX: 152,
      ctrlY: 152,
      toX: 164,
      toY: 154,
      labelLeftPct: 2.5,
      labelTopPct: 45,
    },
    // 3 -> Settings quick light/dark toggle + Instructions replay
    {
      fromX: 143,
      fromY: 238,
      ctrlX: 152,
      ctrlY: 238,
      toX: 164,
      toY: 238,
      labelLeftPct: 2.5,
      labelTopPct: 75,
    },
  ],
};

function spotlightClass(isActive: boolean): string {
  return isActive
    ? 'ring-2 ring-[#7C3AED] dark:ring-[#C084FC] shadow-[0_8px_22px_-8px_rgba(124,58,237,0.55)] dark:shadow-[0_0_22px_-6px_rgba(192,132,252,0.65)] scale-[1.01] z-10'
    : 'opacity-85 hover:opacity-100';
}

const CARD_SURFACE =
  'rounded-xl bg-[#EEF2F8] dark:bg-[#202431] border border-white/75 dark:border-white/[0.06] shadow-[3px_3px_8px_rgba(155,168,188,0.34),-3px_-3px_8px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_10px_rgba(11,13,20,0.6),-2px_-2px_7px_rgba(44,49,66,0.32)]';

const INSET_SURFACE =
  'bg-[#E4EBF4] dark:bg-[#151822] shadow-[inset_2px_2px_5px_rgba(155,168,188,0.42),inset_-2px_-2px_4px_rgba(255,255,255,0.82)] dark:shadow-[inset_2px_2px_6px_rgba(10,12,18,0.75),inset_-1px_-1px_3px_rgba(45,51,68,0.22)]';

const VOUCHER_PREVIEW_SLOTS = ['7', '8', '3', '2', '0', '•', '•', '•'];

export function OnboardingAppScreenPreview({
  slideId,
  activeHotspotIndex,
  hotspots,
  onSelectHotspot,
}: OnboardingAppScreenPreviewProps) {
  const arrows = SLIDE_ARROWS[slideId];

  return (
    <div
      dir="ltr"
      data-testid={`onboarding-app-preview-${slideId}`}
      className="relative w-full rounded-2xl overflow-hidden bg-gradient-to-br from-[#E7ECF4] via-[#EEF2F8] to-[#E2E8F2] dark:from-[#161922] dark:via-[#1B1E28] dark:to-[#141720] border border-white/80 dark:border-white/[0.08] shadow-[inset_2px_2px_8px_rgba(155,168,188,0.3),inset_-2px_-2px_8px_rgba(255,255,255,0.8)] dark:shadow-[inset_3px_3px_12px_rgba(9,11,16,0.7),inset_-1px_-1px_4px_rgba(46,52,70,0.2)] p-2.5 sm:p-4 select-none"
    >
      {/* Subtle architectural dot grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.35] dark:opacity-[0.14]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(100,116,139,0.32) 1px, transparent 0)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Responsive Stage: Left = Numbered Callouts + Curved Arrows | Right = Authentic NITRO App Screen */}
      <div className="relative w-full aspect-[420/290] min-h-[260px] sm:min-h-[304px]">
        {/* Crisp SVG Curved Pointer Arrows Layer */}
        <svg
          viewBox="0 0 420 290"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full z-20"
        >
          <defs>
            <marker
              id={`nitro-arrow-active-${slideId}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path
                d="M 0 1.2 L 9.2 5 L 0 8.8 z"
                className="fill-[#7C3AED] dark:fill-[#C084FC]"
              />
            </marker>
            <marker
              id={`nitro-arrow-muted-${slideId}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path
                d="M 0 1.2 L 9.2 5 L 0 8.8 z"
                className="fill-slate-400/70 dark:fill-slate-500/60"
              />
            </marker>
          </defs>

          {arrows.map((arrow, idx) => {
            const isActive = idx === activeHotspotIndex;
            const d = `M ${arrow.fromX} ${arrow.fromY} Q ${arrow.ctrlX} ${arrow.ctrlY} ${arrow.toX} ${arrow.toY}`;
            return (
              <g key={`${slideId}-arrow-${idx}`}>
                {isActive && (
                  <path
                    d={d}
                    fill="none"
                    className="stroke-[#7C3AED]/20 dark:stroke-[#C084FC]/28"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  className={
                    isActive
                      ? 'stroke-[#7C3AED] dark:stroke-[#C084FC]'
                      : 'stroke-slate-400/65 dark:stroke-slate-500/55'
                  }
                  strokeWidth={isActive ? '2.4' : '1.5'}
                  strokeDasharray={isActive ? undefined : '3.5 3'}
                  strokeLinecap="round"
                  markerEnd={
                    isActive
                      ? `url(#nitro-arrow-active-${slideId})`
                      : `url(#nitro-arrow-muted-${slideId})`
                  }
                />
                {isActive && (
                  <circle
                    cx={arrow.toX}
                    cy={arrow.toY}
                    r="3.8"
                    className="fill-[#7C3AED] dark:fill-[#C084FC] stroke-white dark:stroke-[#151822]"
                    strokeWidth="1.5"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Left Column: Interactive Numbered Arrow Callout Labels */}
        {hotspots.map((spot, idx) => {
          const arrow = arrows[idx];
          if (!arrow) return null;
          const isActive = idx === activeHotspotIndex;
          return (
            <button
              key={spot.id}
              type="button"
              dir="rtl"
              data-testid={`onboarding-hotspot-${spot.id}`}
              aria-pressed={isActive}
              onClick={() => onSelectHotspot(idx)}
              style={{
                left: `${arrow.labelLeftPct}%`,
                top: `${arrow.labelTopPct}%`,
              }}
              className={`absolute z-30 w-[32%] px-1.5 sm:px-2 py-1.5 rounded-xl border text-right transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] ${
                isActive
                  ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] dark:from-[#C084FC] dark:to-[#A855F7] text-white dark:text-[#151822] border-white/70 dark:border-white/40 shadow-[0_8px_20px_-6px_rgba(124,58,237,0.55)] scale-[1.02]'
                  : 'bg-[#EEF2F8]/95 dark:bg-[#202431]/95 text-[#1E2433] dark:text-slate-200 border-white/80 dark:border-white/[0.08] shadow-[2px_2px_7px_rgba(155,168,188,0.35),-2px_-2px_6px_rgba(255,255,255,0.85)] dark:shadow-[3px_3px_8px_rgba(10,12,18,0.65)] hover:border-[#7C3AED]/40 dark:hover:border-[#C084FC]/45'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-md font-mono tabular-nums text-[10px] font-black flex items-center justify-center shrink-0 ${
                  isActive
                    ? 'bg-white/20 dark:bg-[#151822]/25 text-white dark:text-[#151822]'
                    : 'bg-[#E4EBF4] dark:bg-[#151822] text-[#7C3AED] dark:text-[#C084FC]'
                }`}
              >
                {spot.number}
              </span>
              <span className="text-[9px] sm:text-[10.5px] font-extrabold leading-tight">
                {spot.arrowLabelAr}
              </span>
            </button>
          );
        })}

        {/* Right Panel: Authentic NITRO 5G-NET Mobile App Screen Frame */}
        <div
          dir="rtl"
          className="absolute right-[1.5%] top-[2%] bottom-[2%] w-[60%] rounded-[22px] bg-[#EBF0F6] dark:bg-[#1B1E28] border border-white/85 dark:border-white/[0.09] shadow-[8px_10px_24px_rgba(148,163,184,0.45),-6px_-6px_18px_rgba(255,255,255,0.92)] dark:shadow-[0_20px_44px_-14px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
        >
          {/* Authentic Simplified Top Header Bar (NO moon button — theme switch is in Settings) */}
          <div
            onClick={slideId === 'support' ? () => onSelectHotspot(0) : undefined}
            className={`px-2 py-1.5 bg-[#EEF2F8] dark:bg-[#202431] border-b border-slate-300/50 dark:border-white/[0.06] flex items-center justify-between gap-1 transition-all shrink-0 ${
              slideId === 'support'
                ? `cursor-pointer ${spotlightClass(activeHotspotIndex === 0)}`
                : ''
            }`}
          >
            <div className="relative z-20 isolate flex items-center shrink-0">
              <img
                src={SPLASH_LOGO_SRC}
                alt="NITRO"
                referrerPolicy="no-referrer"
                className="h-4 sm:h-5 w-auto object-contain shrink-0 mix-blend-normal [filter:none]"
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <span className="px-1.5 h-[18px] rounded-full bg-[#E4EBF4] dark:bg-[#151822] border border-white/70 dark:border-white/[0.06] inline-flex items-center gap-1 text-[7px] sm:text-[7.5px] font-bold text-[#475569] dark:text-slate-300 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500" />
                <span>غير متصل</span>
              </span>
              <span className="px-1.5 h-[18px] rounded-full bg-[#E4EBF4] dark:bg-[#151822] border border-white/70 dark:border-white/[0.06] inline-flex items-center gap-0.5 text-[7px] sm:text-[7.5px] font-bold text-[#1E2433] dark:text-slate-200 whitespace-nowrap">
                <User className="w-2 h-2 text-[#7C3AED] dark:text-[#C084FC]" />
                <span>حسابي</span>
              </span>
              <span className="w-[18px] h-[18px] rounded-md bg-[#E4EBF4] dark:bg-[#151822] border border-white/70 dark:border-white/[0.06] flex items-center justify-center text-[#1E2433] dark:text-slate-200">
                <Menu className="w-2.5 h-2.5" />
              </span>
            </div>
          </div>

          {/* Authentic Screen Body per Chapter */}
          <div className="flex-1 p-2 sm:p-2.5 flex flex-col justify-between gap-1.5 overflow-hidden relative">
            {slideId === 'voucher' && (
              <>
                {/* Target 1: Voucher Header Icons + 8 Oval Slots */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full p-1.5 sm:p-2 space-y-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[7.5px] sm:text-[8.5px] font-black text-[#1E2433] dark:text-white truncate">
                      أدخل رقم الكرت هنا
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <span className="w-4 h-4 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#7C3AED] dark:text-[#C084FC] flex items-center justify-center">
                        <QrCode className="w-2.5 h-2.5" />
                      </span>
                      <span className="w-4 h-4 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 flex items-center justify-center">
                        <Keyboard className="w-2.5 h-2.5" />
                      </span>
                      <span className="w-4 h-4 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 flex items-center justify-center">
                        <Bookmark className="w-2.5 h-2.5" />
                      </span>
                      <span className="w-4 h-4 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 flex items-center justify-center">
                        <History className="w-2.5 h-2.5" />
                      </span>
                    </div>
                  </div>
                  <div dir="ltr" className="grid grid-cols-8 gap-0.5">
                    {VOUCHER_PREVIEW_SLOTS.map((char, i) => (
                      <span
                        key={i}
                        className={`h-5 sm:h-6 rounded-full flex items-center justify-center font-mono text-[8px] sm:text-[9px] font-black ${INSET_SURFACE} ${
                          i < 5
                            ? 'text-[#1E2433] dark:text-white ring-1 ring-[#7C3AED]/45 dark:ring-[#A78BFA]/45'
                            : 'text-[#7C3AED] dark:text-[#C084FC]/70'
                        }`}
                      >
                        {char}
                      </span>
                    ))}
                  </div>
                </button>

                {/* Target 2: Circular Speed Dial + Chips + Google Updates Toggle */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full p-1.5 sm:p-2 space-y-1 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="flex items-center justify-between text-[7.5px] sm:text-[8px]">
                    <span className="font-extrabold text-[#1E2433] dark:text-white">
                      اختر سرعة الإنترنت
                    </span>
                    <span className="font-bold text-[#7C3AED] dark:text-[#C084FC]">
                      8M · عالي
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="px-1.5 py-0.5 rounded-full bg-[#E4EBF4] dark:bg-[#151822] text-[6.5px] sm:text-[7px] font-bold text-[#475569] dark:text-slate-300 text-center">
                        اقتصادي 1M
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-[#E4EBF4] dark:bg-[#151822] text-[6.5px] sm:text-[7px] font-bold text-[#475569] dark:text-slate-300 text-center">
                        بطيء 2M
                      </span>
                    </div>
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#E4EBF4] dark:bg-[#151822] border-2 border-[#7C3AED]/70 dark:border-[#C084FC]/70 flex flex-col items-center justify-center shrink-0">
                      <span className="font-mono text-[9.5px] font-black text-[#1E2433] dark:text-white leading-none">
                        8
                      </span>
                      <span className="text-[5.5px] font-bold text-[#7C3AED] dark:text-[#C084FC]">
                        Mbps
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="px-1.5 py-0.5 rounded-full bg-[#7C3AED]/15 dark:bg-[#C084FC]/18 border border-[#7C3AED]/45 dark:border-[#C084FC]/45 text-[6.5px] sm:text-[7px] font-black text-[#7C3AED] dark:text-[#E9D5FF] text-center">
                        عالي 8M
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-[#E4EBF4] dark:bg-[#151822] text-[6.5px] sm:text-[7px] font-bold text-[#475569] dark:text-slate-300 text-center">
                        نيترو MAX
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-0.5 border-t border-slate-300/40 dark:border-white/[0.06] text-[6.5px] sm:text-[7px]">
                    <span className="font-bold text-[#475569] dark:text-slate-300">
                      إيقاف تحديثات جوجل
                    </span>
                    <span className="w-5 h-2.5 rounded-full bg-[#7C3AED] dark:bg-[#A855F7] p-0.5 flex justify-start shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    </span>
                  </div>
                </button>

                {/* Target 3: Sculpted Fingerprint Login Button */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full py-1.5 px-2 rounded-xl bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] dark:from-[#8B5CF6] dark:to-[#6D28D9] text-white text-[8.5px] sm:text-[9.5px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-white/30 ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  <span>تسجيل الدخول بالبصمة</span>
                </button>
              </>
            )}

            {slideId === 'analytics' && (
              <>
                {/* Target 1: Consumption Popover 3 Sections */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full p-1.5 sm:p-2 space-y-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="flex items-center justify-between text-[7.5px] sm:text-[8.5px]">
                    <span className="font-black text-[#7C3AED] dark:text-[#C084FC] inline-flex items-center gap-1">
                      <BarChart3 className="w-2.5 h-2.5" />
                      أقسام الاستهلاك
                    </span>
                    <span className="text-[7px] text-[#64748B] dark:text-slate-400">
                      تبويب الاستهلاك
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <span className="py-1 rounded-lg bg-[#E4EBF4] dark:bg-[#151822] text-[7px] sm:text-[7.5px] font-bold text-[#475569] dark:text-slate-300 text-center">
                      الكل معاً
                    </span>
                    <span className="py-1 rounded-lg bg-[#7C3AED]/15 dark:bg-[#C084FC]/18 border border-[#7C3AED]/45 dark:border-[#C084FC]/45 text-[7px] sm:text-[7.5px] font-black text-[#7C3AED] dark:text-[#E9D5FF] text-center">
                      التطبيقات
                    </span>
                    <span className="py-1 rounded-lg bg-[#E4EBF4] dark:bg-[#151822] text-[7px] sm:text-[7.5px] font-bold text-[#475569] dark:text-slate-300 text-center">
                      الكروت
                    </span>
                  </div>
                </button>

                {/* Target 2: Apps + Smart Firewall Profiles */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full p-1.5 sm:p-2 space-y-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-5 h-5 rounded-lg bg-[#7C3AED]/14 dark:bg-[#C084FC]/18 text-[#7C3AED] dark:text-[#C084FC] flex items-center justify-center shrink-0">
                        <Shield className="w-3 h-3" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[8px] sm:text-[8.5px] font-black text-[#1E2433] dark:text-white truncate">
                          التطبيقات والجدار الناري
                        </div>
                        <div className="text-[6.5px] sm:text-[7px] text-[#64748B] dark:text-slate-400 truncate">
                          YouTube · WhatsApp · أوضاع التوفير
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#DCE4F0] dark:bg-[#151822] overflow-hidden">
                    <div className="w-[62%] h-full rounded-full bg-gradient-to-l from-[#7C3AED] to-[#A78BFA] dark:from-[#C084FC] dark:to-[#8B5CF6]" />
                  </div>
                </button>

                {/* Target 3: Voucher History + Smart Alerts */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full p-1.5 sm:p-2 flex items-center justify-between gap-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-5 h-5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <BellRing className="w-3 h-3" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[8px] sm:text-[8.5px] font-black text-[#1E2433] dark:text-white truncate">
                        سجل الكروت والتنبيهات
                      </div>
                      <div className="text-[6.5px] sm:text-[7px] text-[#64748B] dark:text-slate-400 truncate">
                        الإعدادات ← كل الإعدادات
                      </div>
                    </div>
                  </div>
                  <span className="w-6 h-3.5 rounded-full bg-emerald-500 p-0.5 flex justify-start shrink-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-white" />
                  </span>
                </button>
              </>
            )}

            {slideId === 'rewards' && (
              <>
                {/* Target 1: Nitro Rewards 4-Item Popover */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full p-1.5 sm:p-2 space-y-1 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="flex items-center justify-between text-[7.5px] sm:text-[8px]">
                    <span className="font-black text-[#1E2433] dark:text-white inline-flex items-center gap-1">
                      <Sparkles className="w-2.5 h-2.5 text-amber-500 dark:text-amber-300" />
                      هدايا نيترو وربح النقاط
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[6.5px] sm:text-[7px] font-bold">
                    <span className="px-1.5 py-0.5 rounded-md bg-[#7C3AED]/14 dark:bg-[#C084FC]/16 text-[#7C3AED] dark:text-[#E9D5FF] text-center">
                      بطائق نيترو
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 text-center">
                      توقعات المباريات
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 text-center">
                      سجل النقاط
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-[#E4EBF4] dark:bg-[#151822] text-[#475569] dark:text-slate-300 text-center">
                      ملخص الهدايا
                    </span>
                  </div>
                </button>

                {/* Target 2: Scratchable Nitro Card */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-gradient-to-br from-amber-200/70 via-amber-100/80 to-yellow-200/60 dark:from-amber-500/25 dark:via-amber-400/15 dark:to-yellow-600/20 border border-amber-400/60 p-2 text-center space-y-1 transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="text-[7.5px] sm:text-[8px] font-extrabold text-amber-800 dark:text-amber-200">
                    امسح الطبقة الذهبية هنا
                  </div>
                  <div className="py-1 px-2 rounded-lg bg-white/85 dark:bg-[#151822]/85 border border-amber-400/45 text-[8.5px] sm:text-[9px] font-black text-[#1E2433] dark:text-white">
                    مبروك! كرت 1GB مجاني
                  </div>
                </button>

                {/* Target 3: Saved Gift Box inside Account */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full p-1.5 sm:p-2 flex items-center justify-between gap-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-5 h-5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Gift className="w-3 h-3" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[8px] font-black text-[#1E2433] dark:text-white truncate">
                        صندوق الهدايا (حسابي)
                      </div>
                      <div className="text-[7px] font-mono text-emerald-700 dark:text-emerald-300">
                        5541-9021
                      </div>
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-md bg-[#7C3AED]/14 dark:bg-[#C084FC]/18 text-[#7C3AED] dark:text-[#E9D5FF] text-[7px] font-black inline-flex items-center gap-0.5 shrink-0">
                    <Copy className="w-2 h-2" />
                    نسخ
                  </span>
                </button>
              </>
            )}

            {slideId === 'network' && (
              <>
                {/* Target 1: 3D Dropdown Menu Cards (Prices & Sales Points) */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full p-1.5 sm:p-2 space-y-1 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="text-[7.5px] sm:text-[8px] font-black text-amber-700 dark:text-[#E8CFA0] flex items-center justify-between">
                    <span>القائمة المنسدلة (☰)</span>
                    <span className="text-[#64748B] dark:text-slate-400 font-bold">
                      تصفح سريع
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <div className="rounded-lg bg-[#7C3AED]/12 dark:bg-[#C084FC]/14 border border-[#7C3AED]/30 dark:border-[#C084FC]/35 p-1 flex items-center gap-1">
                      <BadgeDollarSign className="w-2.5 h-2.5 text-[#7C3AED] dark:text-[#C084FC] shrink-0" />
                      <span className="text-[7.5px] font-black text-[#1E2433] dark:text-white truncate">
                        أسعار الكروت
                      </span>
                    </div>
                    <div className="rounded-lg bg-amber-500/12 dark:bg-[#D4B274]/14 border border-amber-500/30 dark:border-[#D4B274]/35 p-1 flex items-center gap-1">
                      <MapPin className="w-2.5 h-2.5 text-amber-700 dark:text-[#E8CFA0] shrink-0" />
                      <span className="text-[7.5px] font-black text-[#1E2433] dark:text-white truncate">
                        أماكن البيع
                      </span>
                    </div>
                  </div>
                </button>

                {/* Target 2: More Tab Popover (Live Broadcast + Card Protection) */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full p-1.5 sm:p-2 space-y-1 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="text-[7.5px] font-black text-[#475569] dark:text-slate-300">
                    خدمات إضافية (المزيد)
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <div className="rounded-lg bg-rose-500/12 dark:bg-rose-500/15 border border-rose-500/30 p-1 flex items-center gap-1">
                      <Tv className="w-2.5 h-2.5 text-rose-600 dark:text-rose-300 shrink-0" />
                      <span className="text-[7px] font-black text-[#1E2433] dark:text-white truncate">
                        البث المباشر
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#7C3AED]/12 dark:bg-[#C084FC]/14 border border-[#7C3AED]/30 dark:border-[#C084FC]/35 p-1 flex items-center gap-1">
                      <Shield className="w-2.5 h-2.5 text-[#7C3AED] dark:text-[#C084FC] shrink-0" />
                      <span className="text-[7px] font-black text-[#1E2433] dark:text-white truncate">
                        حماية الكروت
                      </span>
                    </div>
                  </div>
                </button>

                {/* Target 3: Authentic 6-Tab Floating Bottom Navigation Dock */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full rounded-2xl bg-[#EEF2F8] dark:bg-[#202431] border border-white/80 dark:border-white/[0.08] px-0.5 py-1.5 grid grid-cols-6 gap-0 transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  {[
                    { label: 'الرئيسية', Icon: Home, active: true },
                    { label: 'الاستهلاك', Icon: BarChart3, active: false },
                    { label: 'هدايا', Icon: Gift, active: false },
                    { label: 'الدعم', Icon: MessageSquare, active: false },
                    { label: 'المزيد', Icon: LayoutGrid, active: false },
                    { label: 'إعدادات', Icon: Settings, active: false },
                  ].map(({ label, Icon, active }) => (
                    <span
                      key={label}
                      className={`flex flex-col items-center justify-center rounded-lg py-0.5 text-[4.8px] sm:text-[6px] font-black tracking-tight ${
                        active
                          ? 'bg-[#7C3AED]/14 dark:bg-[#C084FC]/18 text-[#7C3AED] dark:text-[#C084FC]'
                          : 'text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-2.5 h-2.5 mb-0.5" />
                      <span className="whitespace-nowrap">{label}</span>
                    </span>
                  ))}
                </button>
              </>
            )}

            {slideId === 'support' && (
              <>
                <div className="rounded-xl bg-[#E4EBF4] dark:bg-[#151822] border border-white/60 dark:border-white/[0.05] px-2 py-1 text-[7.5px] text-[#475569] dark:text-slate-300 flex items-center justify-between">
                  <span>شعار NITRO وحالة الاتصال وحسابك</span>
                  <span className="text-[#7C3AED] dark:text-[#C084FC] font-black">
                    الأعلى ↑
                  </span>
                </div>

                {/* Target 2: Support Chat (Text + Image + Voice Message Player) */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full p-1.5 sm:p-2 space-y-1.5 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[8px] sm:text-[8.5px] font-black text-[#1E2433] dark:text-white inline-flex items-center gap-1">
                      <MessageSquare className="w-2.5 h-2.5 text-[#7C3AED] dark:text-[#C084FC]" />
                      تبويب «الدعم» المباشر
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[6.5px] font-bold text-[#64748B] dark:text-slate-400">
                      <ImageIcon className="w-2.5 h-2.5" />
                      صور
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#EAE6FB] dark:bg-[#2A2342] border border-[#7C3AED]/20 dark:border-[#C084FC]/20 px-2 py-1 text-[7px] font-bold text-[#1E2433] dark:text-slate-100">
                    مرحباً، أحتاج مساعدة في تفعيل الكرت
                  </div>
                  <motion.div
                    animate={{ opacity: [0.9, 1, 0.9] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className={`rounded-lg px-1.5 py-1 flex items-center gap-1.5 ${INSET_SURFACE}`}
                  >
                    <span className="w-4 h-4 rounded-full bg-[#7C3AED] dark:bg-[#C084FC] text-white dark:text-[#151822] flex items-center justify-center shrink-0">
                      <Play className="w-2 h-2 fill-current" />
                    </span>
                    <span className="flex-1 flex items-center gap-[2px] h-2.5">
                      {[40, 75, 55, 95, 65, 85, 45, 70, 50, 80].map((h, idx) => (
                        <span
                          key={idx}
                          style={{ height: `${h}%` }}
                          className="flex-1 rounded-full bg-[#7C3AED]/70 dark:bg-[#C084FC]/75"
                        />
                      ))}
                    </span>
                    <span className="font-mono text-[6.5px] font-bold text-[#475569] dark:text-slate-300">
                      0:14
                    </span>
                  </motion.div>
                </button>

                {/* Target 3: Quick Theme Toggle in Settings + Instructions Replay in Menu */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full p-1.5 grid grid-cols-2 gap-1 text-right transition-all cursor-pointer ${CARD_SURFACE} ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="rounded-lg bg-[#E4EBF4] dark:bg-[#151822] p-1 flex items-center gap-1 min-w-0">
                    <SunMoon className="w-3 h-3 text-[#7C3AED] dark:text-[#C084FC] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[6.5px] sm:text-[7px] font-black text-[#1E2433] dark:text-white truncate">
                        الإعدادات
                      </div>
                      <div className="text-[6px] text-[#64748B] dark:text-slate-400 truncate">
                        نهاري / ليلي
                      </div>
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#7C3AED]/12 dark:bg-[#C084FC]/16 border border-[#7C3AED]/30 dark:border-[#C084FC]/35 p-1 flex items-center gap-1 min-w-0">
                    <BookOpen className="w-3 h-3 text-[#7C3AED] dark:text-[#C084FC] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[6.5px] sm:text-[7px] font-black text-[#1E2433] dark:text-white truncate">
                        تعليمات
                      </div>
                      <div className="text-[6px] text-[#7C3AED] dark:text-[#E9D5FF] truncate">
                        القائمة (☰)
                      </div>
                    </div>
                  </div>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
