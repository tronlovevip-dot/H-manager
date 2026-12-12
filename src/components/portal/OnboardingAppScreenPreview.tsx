import { motion } from 'motion/react';
import {
  Activity,
  BadgeDollarSign,
  BarChart3,
  BellRing,
  BookOpen,
  Coffee,
  Copy,
  Fingerprint,
  Gift,
  Headphones,
  Home,
  LayoutGrid,
  MapPin,
  Menu,
  Moon,
  QrCode,
  Settings,
  Sparkles,
  Tv,
  User,
  Wifi,
} from 'lucide-react';
import type { OnboardingHotspot, OnboardingSlideId } from '../../utils/onboardingLogic';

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
 */
const SLIDE_ARROWS: Record<OnboardingSlideId, ArrowGeometry[]> = {
  voucher: [
    // 1 -> Voucher input + QR icon
    {
      fromX: 88,
      fromY: 96,
      ctrlX: 118,
      ctrlY: 112,
      toX: 152,
      toY: 126,
      labelLeftPct: 4,
      labelTopPct: 24,
    },
    // 2 -> Speed selector chips
    {
      fromX: 88,
      fromY: 174,
      ctrlX: 118,
      ctrlY: 180,
      toX: 152,
      toY: 184,
      labelLeftPct: 4,
      labelTopPct: 54,
    },
    // 3 -> Primary login CTA button
    {
      fromX: 88,
      fromY: 238,
      ctrlX: 120,
      ctrlY: 242,
      toX: 154,
      toY: 242,
      labelLeftPct: 4,
      labelTopPct: 77,
    },
  ],
  analytics: [
    // 1 -> Remaining GB & Time live bar
    {
      fromX: 88,
      fromY: 90,
      ctrlX: 120,
      ctrlY: 98,
      toX: 152,
      toY: 108,
      labelLeftPct: 4,
      labelTopPct: 22,
    },
    // 2 -> App usage & reports card in Settings
    {
      fromX: 88,
      fromY: 170,
      ctrlX: 118,
      ctrlY: 176,
      toX: 152,
      toY: 180,
      labelLeftPct: 4,
      labelTopPct: 51,
    },
    // 3 -> Specialized alerts card in Settings
    {
      fromX: 88,
      fromY: 234,
      ctrlX: 118,
      ctrlY: 238,
      toX: 152,
      toY: 236,
      labelLeftPct: 4,
      labelTopPct: 76,
    },
  ],
  rewards: [
    // 1 -> Remaining attempts counter
    {
      fromX: 88,
      fromY: 82,
      ctrlX: 120,
      ctrlY: 86,
      toX: 152,
      toY: 92,
      labelLeftPct: 4,
      labelTopPct: 20,
    },
    // 2 -> Scratch card gold zone
    {
      fromX: 88,
      fromY: 158,
      ctrlX: 118,
      ctrlY: 162,
      toX: 154,
      toY: 164,
      labelLeftPct: 4,
      labelTopPct: 48,
    },
    // 3 -> Gift Box saved prizes row
    {
      fromX: 88,
      fromY: 232,
      ctrlX: 118,
      ctrlY: 236,
      toX: 154,
      toY: 238,
      labelLeftPct: 4,
      labelTopPct: 75,
    },
  ],
  network: [
    // 1 -> Dropdown menu 3D drawer cards (Prices / Sales points)
    {
      fromX: 88,
      fromY: 94,
      ctrlX: 120,
      ctrlY: 104,
      toX: 152,
      toY: 112,
      labelLeftPct: 4,
      labelTopPct: 23,
    },
    // 2 -> More tab (Live broadcast + Local Break)
    {
      fromX: 88,
      fromY: 174,
      ctrlX: 118,
      ctrlY: 180,
      toX: 154,
      toY: 186,
      labelLeftPct: 4,
      labelTopPct: 53,
    },
    // 3 -> Bottom 4-tab navigation bar
    {
      fromX: 88,
      fromY: 248,
      ctrlX: 118,
      ctrlY: 254,
      toX: 152,
      toY: 258,
      labelLeftPct: 4,
      labelTopPct: 80,
    },
  ],
  support: [
    // 1 -> Top bar Profile & Theme buttons
    {
      fromX: 88,
      fromY: 66,
      ctrlX: 122,
      ctrlY: 62,
      toX: 156,
      toY: 62,
      labelLeftPct: 4,
      labelTopPct: 14,
    },
    // 2 -> Floating draggable support chat button
    {
      fromX: 88,
      fromY: 154,
      ctrlX: 118,
      ctrlY: 160,
      toX: 154,
      toY: 168,
      labelLeftPct: 4,
      labelTopPct: 46,
    },
    // 3 -> "تعليمات" button inside dropdown menu
    {
      fromX: 88,
      fromY: 232,
      ctrlX: 120,
      ctrlY: 236,
      toX: 154,
      toY: 234,
      labelLeftPct: 4,
      labelTopPct: 75,
    },
  ],
};

function spotlightClass(isActive: boolean): string {
  return isActive
    ? 'ring-2 ring-sky-400 shadow-[0_0_22px_-4px_rgba(56,189,248,0.75)] scale-[1.01] z-10'
    : 'opacity-80 hover:opacity-100';
}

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
      className="relative w-full rounded-2xl overflow-hidden bg-gradient-to-br from-[#070B17] via-[#0B1224] to-[#080E1E] border border-slate-200/80 dark:border-white/[0.12] p-3 sm:p-4 select-none"
    >
      {/* Subtle architectural grid background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.45) 1px, transparent 0)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Responsive Stage: Left = Numbered Callouts + Curved Arrows | Right = Authentic NITRO 5G-NET App Screen */}
      <div className="relative w-full aspect-[420/290] min-h-[255px] sm:min-h-[300px]">
        {/* Crisp SVG Curved Pointer Arrows Layer */}
        <svg
          viewBox="0 0 420 290"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full z-20"
        >
          <defs>
            <marker
              id="nitro-arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="#38BDF8" />
            </marker>
            <marker
              id="nitro-arrow-muted"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="rgba(148,163,184,0.55)" />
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
                    stroke="rgba(56,189,248,0.28)"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={isActive ? '#38BDF8' : 'rgba(148,163,184,0.45)'}
                  strokeWidth={isActive ? '2.4' : '1.5'}
                  strokeDasharray={isActive ? undefined : '4 3'}
                  strokeLinecap="round"
                  markerEnd={
                    isActive
                      ? 'url(#nitro-arrow-active)'
                      : 'url(#nitro-arrow-muted)'
                  }
                />
                {isActive && (
                  <circle
                    cx={arrow.toX}
                    cy={arrow.toY}
                    r="4"
                    fill="#38BDF8"
                    stroke="#FFFFFF"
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
              className={`absolute z-30 w-[33%] sm:w-[31%] px-2 py-1.5 rounded-xl border text-right transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-none ${
                isActive
                  ? 'bg-sky-500 text-slate-950 border-white shadow-[0_10px_24px_-6px_rgba(56,189,248,0.65)] scale-[1.03]'
                  : 'bg-[#0F172A]/95 text-slate-200 border-white/15 hover:border-sky-400/50 hover:text-white'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-md font-mono tabular-nums text-[10.5px] font-black flex items-center justify-center shrink-0 ${
                  isActive
                    ? 'bg-slate-950 text-sky-300'
                    : 'bg-white/10 text-sky-300'
                }`}
              >
                {spot.number}
              </span>
              <span className="text-[9.5px] sm:text-[11px] font-extrabold leading-tight">
                {spot.arrowLabelAr}
              </span>
            </button>
          );
        })}

        {/* Right Panel: Authentic NITRO 5G-NET Mobile App Screen Frame */}
        <div
          dir="rtl"
          className="absolute right-[1.5%] top-[2%] bottom-[2%] w-[60%] sm:w-[61%] rounded-[22px] bg-[#060914] border border-white/15 shadow-[0_20px_50px_-14px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden"
        >
          {/* Authentic Top Header Bar (matches UtilitySideDrawerTrigger) */}
          <div
            onClick={slideId === 'support' ? () => onSelectHotspot(0) : undefined}
            className={`px-2.5 py-2 bg-[#0B1020] border-b border-white/10 flex items-center justify-between gap-1 transition-all ${
              slideId === 'support'
                ? `cursor-pointer ${spotlightClass(activeHotspotIndex === 0)}`
                : ''
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-5 h-5 rounded-md bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-400 shrink-0">
                <Wifi className="w-3 h-3" />
              </span>
              <span
                dir="ltr"
                className="text-[9px] sm:text-[10px] font-black text-white whitespace-nowrap"
              >
                NITRO <span className="text-sky-400">5G-NET</span>
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <span className="w-5 h-5 rounded-md bg-white/[0.06] border border-white/10 flex items-center justify-center text-amber-300">
                <Moon className="w-2.5 h-2.5" />
              </span>
              <span className="px-1.5 h-5 rounded-md bg-white/[0.06] border border-white/10 inline-flex items-center gap-1 text-[8px] sm:text-[9px] font-bold text-slate-200">
                <User className="w-2.5 h-2.5 text-violet-300" />
                <span>حسابي</span>
              </span>
              <span className="w-5 h-5 rounded-md bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-300">
                <Menu className="w-3 h-3" />
              </span>
            </div>
          </div>

          {/* Authentic Screen Body per Chapter */}
          <div className="flex-1 p-2.5 sm:p-3 flex flex-col justify-between gap-2 overflow-hidden relative">
            {slideId === 'voucher' && (
              <>
                <div className="text-[9px] sm:text-[10px] font-extrabold text-slate-300 flex items-center justify-between">
                  <span>بوابة الدخول بالكرت</span>
                  <span className="font-mono text-[8.5px] text-emerald-400">
                    متصل بالشبكة
                  </span>
                </div>

                {/* Target 1: Voucher Input + QR Button */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/15 p-2 flex items-center justify-between gap-1.5 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="min-w-0">
                    <div className="text-[8px] text-slate-400">رقم الكرت</div>
                    <div
                      dir="ltr"
                      className="text-[11px] sm:text-xs font-mono font-black text-white tracking-widest text-right"
                    >
                      7712 8840
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-sky-500/20 border border-sky-400/45 text-sky-300 inline-flex items-center gap-1 text-[8.5px] font-black shrink-0">
                    <QrCode className="w-3 h-3" />
                    <span>QR</span>
                  </span>
                </button>

                {/* Target 2: Speed Selector Grid */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-[#0F172A]/90 border border-white/10 p-1.5 space-y-1 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="text-[8px] font-bold text-slate-400 px-0.5">
                    اختر سرعة التصفح
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <span className="py-1 rounded-lg bg-white/[0.05] text-[8.5px] font-bold text-slate-300 text-center">
                      اقتصادية
                    </span>
                    <span className="py-1 rounded-lg bg-sky-500/25 border border-sky-400/60 text-[8.5px] font-black text-sky-200 text-center">
                      سريعة 4M
                    </span>
                    <span className="py-1 rounded-lg bg-white/[0.05] text-[8.5px] font-bold text-slate-300 text-center">
                      مفتوحة
                    </span>
                  </div>
                </button>

                {/* Target 3: Primary Login CTA */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full py-2 px-3 rounded-xl bg-gradient-to-l from-sky-500 to-blue-600 text-white text-[10px] sm:text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${spotlightClass(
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
                {/* Target 1: Live Balance & Time Telemetry Card */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/15 p-2 space-y-1.5 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="flex items-center justify-between text-[9px]">
                    <span className="font-extrabold text-sky-300 inline-flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      الرصيد المتبقي
                    </span>
                    <span dir="ltr" className="font-mono font-black text-white">
                      1.85 GB
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="w-[68%] h-full rounded-full bg-gradient-to-l from-sky-400 to-emerald-400" />
                  </div>
                  <div className="flex items-center justify-between text-[8px] text-slate-400">
                    <span>الوقت المتبقي: 4س 20د</span>
                    <span className="text-emerald-400 font-bold">68% متبقي</span>
                  </div>
                </button>

                {/* Target 2: App Usage & Voucher Reports in Settings */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/10 p-2 flex items-center justify-between gap-2 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                      <BarChart3 className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-black text-white truncate">
                        استهلاك التطبيقات والكروت
                      </div>
                      <div className="text-[8px] text-slate-400 truncate">
                        YouTube · WhatsApp · سجل الكروت
                      </div>
                    </div>
                  </div>
                </button>

                {/* Target 3: Specialized Smart Alerts */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/10 p-2 flex items-center justify-between gap-2 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                      <BellRing className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-black text-white truncate">
                        التنبيهات المتخصصة
                      </div>
                      <div className="text-[8px] text-slate-400 truncate">
                        تنبيه تلقائي عند 20% من الرصيد
                      </div>
                    </div>
                  </div>
                  <span className="w-7 h-4 rounded-full bg-emerald-500/80 p-0.5 flex justify-start shrink-0">
                    <span className="w-3 h-3 rounded-full bg-white" />
                  </span>
                </button>
              </>
            )}

            {slideId === 'rewards' && (
              <>
                {/* Target 1: Attempts Badge */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(0)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/15 px-2.5 py-1.5 flex items-center justify-between text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <span className="text-[9px] font-extrabold text-slate-200 inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    بطائق نيترو للحظ
                  </span>
                  <span className="text-[9px] font-black text-amber-300 font-mono">
                    المحاولات: 2
                  </span>
                </button>

                {/* Target 2: Scratchable Gold Card */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-gradient-to-br from-amber-500/25 via-amber-400/15 to-yellow-600/20 border border-amber-400/50 p-2.5 text-center space-y-1 transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="text-[9px] font-extrabold text-amber-200">
                    امسح الطبقة الذهبية هنا
                  </div>
                  <div className="py-1 px-2 rounded-lg bg-slate-950/75 border border-amber-300/40 text-[10px] font-black text-white">
                    مبروك! كرت 1GB مجاني
                  </div>
                </button>

                {/* Target 3: Saved Gift Box inside Profile */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/12 p-2 flex items-center justify-between gap-1.5 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                      <Gift className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[9px] font-black text-white truncate">
                        صندوق الهدايا (حسابي)
                      </div>
                      <div className="text-[8px] font-mono text-emerald-300">
                        كود: 5541-9021
                      </div>
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-md bg-sky-500/20 text-sky-300 text-[8px] font-black inline-flex items-center gap-0.5 shrink-0">
                    <Copy className="w-2.5 h-2.5" />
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
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/15 p-2 space-y-1.5 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 0
                  )}`}
                >
                  <div className="text-[8.5px] font-extrabold text-violet-300 flex items-center justify-between">
                    <span>معرض القائمة (☰)</span>
                    <span className="text-slate-400">اسحب للتصفح</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="rounded-lg bg-violet-500/15 border border-violet-400/35 p-1.5 flex items-center gap-1">
                      <BadgeDollarSign className="w-3 h-3 text-violet-300 shrink-0" />
                      <span className="text-[8.5px] font-black text-white truncate">
                        أسعار الكروت
                      </span>
                    </div>
                    <div className="rounded-lg bg-blue-500/15 border border-blue-400/35 p-1.5 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-blue-300 shrink-0" />
                      <span className="text-[8.5px] font-black text-white truncate">
                        أماكن البيع
                      </span>
                    </div>
                  </div>
                </button>

                {/* Target 2: More Tab (Live Broadcast & Local Break) */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/10 p-2 grid grid-cols-2 gap-1.5 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="rounded-lg bg-rose-500/15 border border-rose-400/35 p-1.5 flex items-center gap-1">
                    <Tv className="w-3 h-3 text-rose-300 shrink-0" />
                    <span className="text-[8.5px] font-black text-white truncate">
                      البث المباشر
                    </span>
                  </div>
                  <div className="rounded-lg bg-amber-500/15 border border-amber-400/35 p-1.5 flex items-center gap-1">
                    <Coffee className="w-3 h-3 text-amber-300 shrink-0" />
                    <span className="text-[8.5px] font-black text-white truncate">
                      الاستراحة
                    </span>
                  </div>
                </button>

                {/* Target 3: Authentic 4-Tab Bottom Navigation Bar */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full rounded-xl bg-[#0B1020] border border-white/12 px-1.5 py-1.5 grid grid-cols-4 gap-1 transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <span className="flex flex-col items-center text-sky-400 text-[7.5px] font-black">
                    <Home className="w-3 h-3 mb-0.5" />
                    الرئيسية
                  </span>
                  <span className="flex flex-col items-center text-slate-400 text-[7.5px] font-bold">
                    <Gift className="w-3 h-3 mb-0.5" />
                    الألعاب
                  </span>
                  <span className="flex flex-col items-center text-violet-300 text-[7.5px] font-black">
                    <LayoutGrid className="w-3 h-3 mb-0.5" />
                    المزيد
                  </span>
                  <span className="flex flex-col items-center text-slate-400 text-[7.5px] font-bold">
                    <Settings className="w-3 h-3 mb-0.5" />
                    الإعدادات
                  </span>
                </button>
              </>
            )}

            {slideId === 'support' && (
              <>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-2 text-[8.5px] text-slate-400 flex items-center justify-between">
                  <span>تعديل الحساب · الوضع الليلي</span>
                  <span className="text-sky-300 font-bold">من الأعلى ↑</span>
                </div>

                {/* Target 2: Draggable Floating Support Button */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(1)}
                  className={`w-full rounded-xl bg-[#0F172A] border border-white/12 p-2 flex items-center justify-between gap-2 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 1
                  )}`}
                >
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-black text-white">
                      زر الدعم الفني العائم
                    </div>
                    <div className="text-[8px] text-slate-400">
                      محادثة فورية مع إدارة الشبكة MT
                    </div>
                  </div>
                  <motion.span
                    animate={{ y: [0, -2, 0] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-500 to-violet-600 border border-white/30 flex items-center justify-center text-white shadow-lg shrink-0"
                  >
                    <Headphones className="w-4 h-4" />
                  </motion.span>
                </button>

                {/* Target 3: Instructions Replay Button inside Dropdown */}
                <button
                  type="button"
                  onClick={() => onSelectHotspot(2)}
                  className={`w-full rounded-xl bg-sky-500/15 border border-sky-400/45 p-2 flex items-center justify-between gap-2 text-right transition-all cursor-pointer ${spotlightClass(
                    activeHotspotIndex === 2
                  )}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-sky-500/25 text-sky-300 flex items-center justify-center shrink-0">
                      <BookOpen className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-black text-white">
                        زر «تعليمات» بالقائمة (☰)
                      </div>
                      <div className="text-[8px] text-sky-200">
                        لمشاهدة هذا الشرح مرة أخرى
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
