import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Clock,
  Database,
  ExternalLink,
  Gauge,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import type { UsagePeriodFilter } from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  buildConsumingAppsChartModel,
  buildConsumingAppsWaveChart,
  getUsagePeriodChartLabelAr,
  mapUsagePeriodToWifiFilter,
  type ConsumingAppChartSlice,
} from '../../utils/telemetryVisualsLogic';
import {
  fetchRealWifiUsageStats,
  requestWifiUsagePermission,
  type WifiUsageServiceResult,
} from '../../services/wifiUsageService';
import { WIFI_USAGE_WEB_ONLY_MESSAGE_AR } from '../../utils/wifiUsageLogic';

interface ConsumingAppsChartProps {
  selectedPeriod: UsagePeriodFilter;
  onSelectPeriod?: (period: UsagePeriodFilter) => void;
  refreshSignal?: number;
}

const PERIOD_SWITCHER_ITEMS: ReadonlyArray<{
  id: UsagePeriodFilter;
  label: string;
  Icon: typeof Sun;
}> = [
  { id: 'monthly', label: 'شهري', Icon: CalendarDays },
  { id: 'weekly', label: 'أسبوعي', Icon: Clock },
  { id: 'daily', label: 'يومي', Icon: Sun },
];

function getShortDisplayName(slice: ConsumingAppChartSlice): string {
  if (slice.isOtherBucket) return 'أخرى';
  return slice.appName;
}

function AppGlyphBadge({
  slice,
  size = 'md',
}: {
  slice: ConsumingAppChartSlice;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'md' ? 'w-8 h-8 sm:w-11 sm:h-11' : 'w-8 h-8';
  const imgDim = size === 'md' ? 'w-5 h-5 sm:w-7 sm:h-7' : 'w-5 h-5';
  const iconDim = size === 'md' ? 'w-4 h-4 sm:w-5 sm:h-5' : 'w-4 h-4';
  const pkg = slice.packageName.toLowerCase();
  const name = slice.appName.toLowerCase();

  const renderFallbackMark = () => {
    if (slice.isOtherBucket) {
      return <MoreHorizontal className={`${iconDim} text-sky-200 dark:text-sky-200`} />;
    }
    if (pkg.includes('youtube') || name.includes('youtube')) {
      return (
        <svg viewBox="0 0 28 20" className={size === 'md' ? 'w-5 h-3.5 sm:w-7 sm:h-5' : 'w-5 h-4'} aria-hidden="true">
          <rect x="0.5" y="0.5" width="27" height="19" rx="5.5" fill="#EF233C" />
          <path d="M11.5 6.2L18.6 10L11.5 13.8V6.2Z" fill="#FFFFFF" />
        </svg>
      );
    }
    if (pkg.includes('musically') || pkg.includes('tiktok') || name.includes('tiktok')) {
      return (
        <svg viewBox="0 0 24 24" className={iconDim} aria-hidden="true">
          <path
            d="M15.8 4.2c.8 1.5 2 2.4 3.5 2.7v2.7a7.3 7.3 0 0 1-3.5-1.1v5.9a5.2 5.2 0 1 1-4.5-5.1v2.8a2.5 2.5 0 1 0 1.8 2.4V3.5h2.7v.7Z"
            fill="#00E5FF"
            transform="translate(-0.7 -0.4)"
            opacity="0.85"
          />
          <path
            d="M15.8 4.2c.8 1.5 2 2.4 3.5 2.7v2.7a7.3 7.3 0 0 1-3.5-1.1v5.9a5.2 5.2 0 1 1-4.5-5.1v2.8a2.5 2.5 0 1 0 1.8 2.4V3.5h2.7v.7Z"
            fill="#FF2A6D"
            transform="translate(0.7 0.4)"
            opacity="0.85"
          />
          <path
            d="M15.8 4.2c.8 1.5 2 2.4 3.5 2.7v2.7a7.3 7.3 0 0 1-3.5-1.1v5.9a5.2 5.2 0 1 1-4.5-5.1v2.8a2.5 2.5 0 1 0 1.8 2.4V3.5h2.7v.7Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    }
    if (pkg.includes('chrome') || name.includes('chrome')) {
      return (
        <svg viewBox="0 0 24 24" className={iconDim} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#FBBC05" />
          <path d="M12 2a10 10 0 0 1 8.8 5.2H12A4.8 4.8 0 0 0 7.4 10.6L3.4 6.6A10 10 0 0 1 12 2Z" fill="#EA4335" />
          <path d="M3.4 6.6A10 10 0 0 0 11.4 22l4-6.9A4.8 4.8 0 0 1 7.4 10.6L3.4 6.6Z" fill="#34A853" />
          <circle cx="12" cy="12" r="4.6" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3.4" fill="#4285F4" />
        </svg>
      );
    }
    if (pkg.includes('instagram') || name.includes('instagram')) {
      return (
        <svg viewBox="0 0 24 24" className={iconDim} aria-hidden="true">
          <defs>
            <linearGradient id="igGlyphGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="50%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#igGlyphGrad)" />
          <rect x="5.8" y="5.8" width="12.4" height="12.4" rx="3.8" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="2.9" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
          <circle cx="15.8" cy="8.2" r="1" fill="#FFFFFF" />
        </svg>
      );
    }
    if (pkg.includes('whatsapp') || name.includes('whatsapp')) {
      return (
        <svg viewBox="0 0 24 24" className={iconDim} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#22C55E" />
          <path
            d="M16.4 14.3c-.2-.1-1.3-.6-1.5-.7-.2-.1-.4-.1-.5.1l-.7.8c-.1.2-.3.2-.5.1-1.1-.5-2-1.4-2.6-2.5-.1-.2 0-.4.1-.5l.6-.7c.1-.2.1-.3.1-.5l-.7-1.6c-.2-.4-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.7.7-1 1.7-.7 2.8.5 1.9 2.1 3.7 4 4.6 1.2.6 2.2.7 3 .4.7-.2 1.2-.8 1.4-1.4.1-.3.1-.6 0-.7Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    }
    if (pkg.includes('telegram') || name.includes('telegram')) {
      return (
        <svg viewBox="0 0 24 24" className={iconDim} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#0EA5E9" />
          <path
            d="M16.9 7.8 6.4 11.9c-.7.3-.7.8-.1 1l2.7.8 6.2-3.9c.3-.2.6-.1.4.1l-5 4.5-.2 2.8c.3 0 .4-.1.6-.3l1.4-1.3 2.8 2.1c.5.3.9.1 1-.5l1.8-8.5c.2-.8-.3-1.2-1.1-.9Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    }
    const letter = (slice.appName.trim().charAt(0) || '?').toUpperCase();
    return (
      <span
        className={`font-black leading-none ${size === 'md' ? 'text-xs sm:text-sm' : 'text-xs'}`}
        style={{ color: slice.color }}
      >
        {letter}
      </span>
    );
  };

  return (
    <span
      className={`${dim} rounded-full flex items-center justify-center shrink-0 relative transition-transform duration-200`}
      style={{
        background: `radial-gradient(circle at 35% 30%, ${slice.color}38, rgba(10, 22, 56, 0.88) 72%)`,
        border: `1.5px solid ${slice.color}88`,
        boxShadow: `0 0 18px ${slice.color}42, inset 0 1px 0 rgba(255,255,255,0.22)`,
      }}
    >
      {slice.iconDataUrl ? (
        <img
          src={slice.iconDataUrl}
          alt={slice.appName}
          referrerPolicy="no-referrer"
          className={`${imgDim} rounded-full object-cover`}
        />
      ) : (
        renderFallbackMark()
      )}
    </span>
  );
}

export function ConsumingAppsChart({
  selectedPeriod,
  onSelectPeriod,
  refreshSignal = 0,
}: ConsumingAppsChartProps) {
  const uid = useId().replace(/:/g, '');
  const wifiFilter = useMemo(
    () => mapUsagePeriodToWifiFilter(selectedPeriod),
    [selectedPeriod]
  );
  const periodLabelAr = useMemo(
    () => getUsagePeriodChartLabelAr(selectedPeriod),
    [selectedPeriod]
  );

  const [isLoading, setIsLoading] = useState(true);
  const [selectedSliceId, setSelectedSliceId] = useState<string | null>(null);
  const [isOpeningSettings, setIsOpeningSettings] = useState(false);
  const [usageResult, setUsageResult] = useState<WifiUsageServiceResult>(() => ({
    isNativePlatform: false,
    hasPermission: false,
    filter: wifiFilter,
    startTime: 0,
    endTime: 0,
    fetchedAtMillis: 0,
    totalRxBytes: 0,
    totalTxBytes: 0,
    totalBytes: 0,
    apps: [],
    webOnlyNoticeAr: WIFI_USAGE_WEB_ONLY_MESSAGE_AR,
    errorMessage: null,
  }));

  const loadApps = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchRealWifiUsageStats({ filter: wifiFilter });
      setUsageResult(res);
    } finally {
      setIsLoading(false);
    }
  }, [wifiFilter]);

  useEffect(() => {
    setSelectedSliceId(null);
    void loadApps();
  }, [loadApps, refreshSignal]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadApps();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadApps]);

  const chartModel = useMemo(
    () =>
      buildConsumingAppsChartModel(usageResult.apps, {
        maxVisibleApps: 5,
      }),
    [usageResult.apps]
  );

  const waveChart = useMemo(
    () => buildConsumingAppsWaveChart(chartModel, selectedPeriod),
    [chartModel, selectedPeriod]
  );

  const activeSlice = useMemo(
    () =>
      selectedSliceId
        ? chartModel.slices.find((s) => s.id === selectedSliceId) ?? null
        : null,
    [chartModel.slices, selectedSliceId]
  );

  async function handleGrantPermission() {
    if (isOpeningSettings) return;
    AndroidBridge.haptic('medium');
    setIsOpeningSettings(true);
    try {
      await requestWifiUsagePermission();
    } finally {
      setIsOpeningSettings(false);
    }
  }

  function handleSelectPeriodClick(period: UsagePeriodFilter) {
    if (!onSelectPeriod || period === selectedPeriod) return;
    AndroidBridge.haptic('light');
    onSelectPeriod(period);
  }

  const lineGradId = `nitroWaveStroke-${uid}`;
  const areaGradId = `nitroWaveArea-${uid}`;
  const glowFilterId = `nitroWaveGlow-${uid}`;
  const orbGlowFilterId = `nitroOrbGlow-${uid}`;

  return (
    <div
      data-testid="usage-summary-consuming-apps-chart"
      className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08]"
    >
      {/* Unified Midnight Luminous / Light Frosted Chart Surface */}
      <div className="relative rounded-[24px] overflow-hidden border border-sky-200/90 dark:border-sky-400/25 bg-[linear-gradient(165deg,#FFFFFF_0%,#F3F8FF_52%,#EAF2FF_100%)] dark:bg-[linear-gradient(165deg,#07163B_0%,#050E2A_50%,#07153C_100%)] shadow-[0_18px_40px_-20px_rgba(14,165,233,0.22)] dark:shadow-[0_24px_56px_-22px_rgba(2,132,199,0.5),inset_0_1px_0_rgba(125,211,252,0.22)] p-3.5 sm:p-5 space-y-4">
        {/* Ambient Top Illumination */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 inset-x-10 h-44 rounded-full bg-sky-400/15 dark:bg-sky-500/20 blur-3xl"
        />

        {/* 1. Header Row: Glowing Icon + Title + Segmented Period Switcher */}
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl border border-sky-400/45 dark:border-sky-400/55 bg-sky-500/12 dark:bg-[linear-gradient(145deg,rgba(14,165,233,0.22),rgba(15,23,42,0.75))] shadow-[0_0_22px_rgba(14,165,233,0.28)] dark:shadow-[0_0_24px_rgba(0,229,255,0.34),inset_0_1px_0_rgba(186,230,253,0.3)] flex items-center justify-center shrink-0">
              <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
                <rect x="4" y="13" width="3.6" height="7" rx="1.4" fill="#38BDF8" />
                <rect x="10.2" y="9" width="3.6" height="11" rx="1.4" fill="#0EA5E9" />
                <rect x="16.4" y="4.5" width="3.6" height="15.5" rx="1.4" fill="#00E5FF" />
              </svg>
            </span>

            <div className="min-w-0">
              <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
                التطبيقات الأكثر استهلاكاً
              </h4>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-sky-200/75">
                <span className="truncate">استهلاك البيانات خلال الفترة المحددة</span>
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-flex items-center gap-1 shrink-0"
                >
                  <span className="w-10 h-px bg-gradient-to-l from-sky-400/70 to-transparent" />
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38BDF8]" />
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            {/* Period Segmented Switcher (شهري / أسبوعي / يومي) */}
            <div
              role="tablist"
              aria-label="الفترة الزمنية للرسم البياني"
              className="inline-flex items-center p-1 rounded-2xl border border-slate-200/90 dark:border-sky-300/20 bg-white/80 dark:bg-[#081538]/85 shadow-inner"
            >
              {PERIOD_SWITCHER_ITEMS.map(({ id, label, Icon }) => {
                const isActive = selectedPeriod === id;
                const interactive = Boolean(onSelectPeriod);
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    disabled={!interactive}
                    onClick={() => handleSelectPeriodClick(id)}
                    className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-extrabold whitespace-nowrap transition-all ${
                      interactive ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isActive
                        ? 'bg-gradient-to-b from-sky-400 via-sky-500 to-blue-600 text-white shadow-[0_0_20px_rgba(14,165,233,0.58),inset_0_1px_0_rgba(255,255,255,0.45)] border border-sky-300/60'
                        : 'text-slate-600 dark:text-sky-100/70 hover:text-slate-900 dark:hover:text-white border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                AndroidBridge.haptic('light');
                void loadApps();
              }}
              aria-label="تحديث الرسم البياني للتطبيقات"
              className="w-10 h-10 rounded-xl border border-slate-200/90 dark:border-sky-300/20 bg-white/80 dark:bg-[#09183E]/85 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] hover:border-sky-400/50 transition-colors cursor-pointer shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 2. Body States */}
        {isLoading ? (
          <div className="relative z-10 rounded-2xl border border-slate-200/80 dark:border-sky-300/15 bg-white/60 dark:bg-[#071333]/65 p-7 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-sky-200/80">
            <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-[#00E5FF]" />
            <span>جاري تحليل استهلاك التطبيقات للواي فاي...</span>
          </div>
        ) : !usageResult.isNativePlatform ? (
          /* State 2: Web Browser Preview (Zero Fake Data, New Wave Silhouette) */
          <div
            data-testid="consuming-apps-chart-web-notice"
            className="relative z-10 rounded-2xl border border-slate-200/80 dark:border-sky-400/20 bg-white/70 dark:bg-[#061233]/75 p-4 flex flex-col sm:flex-row items-center gap-4"
          >
            <div className="relative w-full sm:w-[190px] h-[96px] shrink-0 rounded-xl border border-sky-200/80 dark:border-sky-400/20 bg-slate-50/90 dark:bg-[#040C24]/80 overflow-hidden flex items-center justify-center">
              <svg viewBox="0 0 200 96" className="w-full h-full" aria-hidden="true">
                <defs>
                  <linearGradient id={`previewWave-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FF3B6B" />
                    <stop offset="28%" stopColor="#00E5FF" />
                    <stop offset="55%" stopColor="#A855F7" />
                    <stop offset="78%" stopColor="#FF9F1C" />
                    <stop offset="100%" stopColor="#22E584" />
                  </linearGradient>
                </defs>
                <line x1="16" y1="80" x2="186" y2="80" stroke="rgba(148,163,184,0.28)" strokeWidth="1" />
                <line x1="16" y1="16" x2="16" y2="80" stroke="rgba(148,163,184,0.28)" strokeWidth="1" />
                <path
                  d="M 26 36 C 46 36, 48 54, 68 54 C 88 54, 90 48, 110 48 C 130 48, 132 66, 152 66 C 166 66, 170 42, 180 42"
                  fill="none"
                  stroke={`url(#previewWave-${uid})`}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                <circle cx="26" cy="36" r="3.2" fill="#FF3B6B" />
                <circle cx="68" cy="54" r="3.2" fill="#00E5FF" />
                <circle cx="110" cy="48" r="3.2" fill="#A855F7" />
                <circle cx="152" cy="66" r="3.2" fill="#FF9F1C" />
                <circle cx="180" cy="42" r="3.2" fill="#22E584" />
              </svg>
              <div className="absolute top-2 inset-x-2 flex items-center justify-center gap-1 text-[10px] font-extrabold text-sky-700 dark:text-sky-300">
                <Smartphone className="w-3.5 h-3.5" />
                <span>أندرويد فقط</span>
              </div>
            </div>

            <div className="space-y-1 text-center sm:text-right min-w-0">
              <div className="text-xs font-black text-slate-900 dark:text-white">
                رسم استهلاك التطبيقات الحقيقي (NetworkStatsManager)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-sky-200/75 leading-relaxed">
                يعرض هذا الرسم البياني المنحنى التفاعلي وترتيب التطبيقات الأكثر استهلاكاً للواي فاي على تطبيق أندرويد المثبت مباشرة دون أي أرقام تقديرية.
              </p>
            </div>
          </div>
        ) : !usageResult.hasPermission ? (
          /* State 3: Native Android without Usage Access permission */
          <div
            data-testid="consuming-apps-chart-permission-prompt"
            className="relative z-10 rounded-2xl border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/25 p-4 flex flex-col sm:flex-row items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-amber-500/14 border border-amber-500/35 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-black text-slate-900 dark:text-white">
                  يلزم تفعيل إذن الوصول لبيانات الاستخدام
                </div>
                <p className="text-[11px] text-slate-600 dark:text-sky-200/80 leading-relaxed">
                  فعّل الإذن لعرض منحنى الاستهلاك وترتيب التطبيقات الأكثر سحباً لرصيدك خلال {periodLabelAr}.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isOpeningSettings}
              onClick={() => void handleGrantPermission()}
              className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>تفعيل الإذن</span>
            </button>
          </div>
        ) : chartModel.slices.length === 0 ? (
          /* State 4: Android with permission, zero bytes in this window */
          <div
            data-testid="consuming-apps-chart-empty"
            className="relative z-10 rounded-2xl border border-slate-200/80 dark:border-sky-300/15 bg-white/65 dark:bg-[#071333]/65 p-5 text-center text-xs text-slate-600 dark:text-sky-200/80"
          >
            لا يوجد استهلاك مسجل للتطبيقات عبر الواي فاي خلال {periodLabelAr} حتى الآن.
          </div>
        ) : (
          /* State 5: Populated Luminous Wave Curve + Ranked App Cards + 3-KPI Summary Bar */
          <div
            data-testid="consuming-apps-chart-populated"
            className="relative z-10 space-y-4"
          >
            {/* A. Interactive Luminous Neon Wave Chart Canvas */}
            <div dir="ltr" className="w-full overflow-x-auto pb-1">
              <div className="relative w-full min-w-[320px]">
                {/* Top Floating App Callouts (Aligned via xPercent to each SVG Wave Node) */}
                <div className="relative h-[108px] sm:h-[126px] select-none">
                  {waveChart.points.map((pt) => {
                    const isSelected = activeSlice?.id === pt.slice.id;
                    const dimmed = activeSlice !== null && !isSelected;
                    const displayLabel = getShortDisplayName(pt.slice);

                    return (
                      <button
                        key={pt.slice.id}
                        type="button"
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          setSelectedSliceId((prev) =>
                            prev === pt.slice.id ? null : pt.slice.id
                          );
                        }}
                        style={{
                          left: `${pt.xPercent}%`,
                          top: `${Math.round(pt.calloutTopOffsetPx * 0.85)}px`,
                        }}
                        className={`absolute -translate-x-1/2 flex flex-col items-center text-center cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-xl px-0.5 sm:px-1 ${
                          dimmed ? 'opacity-45 scale-95' : 'opacity-100'
                        } ${isSelected ? 'scale-105 z-20' : 'z-10 hover:scale-105'}`}
                      >
                        <AppGlyphBadge slice={pt.slice} size="md" />
                        <span
                          className="mt-1 sm:mt-1.5 text-[9px] sm:text-[11px] font-bold text-slate-800 dark:text-slate-100 max-w-[48px] sm:max-w-[78px] truncate leading-tight"
                          title={pt.slice.appName}
                        >
                          {displayLabel}
                        </span>
                        <span
                          dir="ltr"
                          className="text-[9px] sm:text-[11.5px] font-black font-mono text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5 whitespace-nowrap"
                        >
                          {pt.slice.formattedTotal}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 sm:mt-1 px-1.5 sm:px-2 py-0.5 rounded-full text-[8.5px] sm:text-[10px] font-black font-mono tabular-nums leading-none whitespace-nowrap"
                          style={{
                            color: pt.slice.color,
                            backgroundColor: `${pt.slice.color}1A`,
                            border: `1px solid ${pt.slice.color}99`,
                            boxShadow: isSelected
                              ? `0 0 14px ${pt.slice.color}75`
                              : `0 0 10px ${pt.slice.color}30`,
                          }}
                        >
                          {pt.slice.sharePercent}%
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* SVG Luminous Multi-Color Wave Spline + Y-Axis + Dashed Connectors */}
                <svg
                  viewBox={`0 0 ${waveChart.viewWidth} ${waveChart.viewHeight}`}
                  className="w-full h-[142px] sm:h-[196px] block overflow-visible"
                  role="img"
                  aria-label={`رسم بياني للتطبيقات الأكثر استهلاكاً بإجمالي ${chartModel.totalFormatted}`}
                >
                  <defs>
                    <linearGradient
                      id={lineGradId}
                      x1="0%"
                      y1="0%"
                      x2="100%"
                      y2="0%"
                    >
                      {waveChart.gradientStops.map((stop, idx) => (
                        <stop key={idx} offset={stop.offset} stopColor={stop.color} />
                      ))}
                    </linearGradient>

                    <linearGradient id={areaGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.22" />
                      <stop offset="60%" stopColor="#6366F1" stopOpacity="0.08" />
                      <stop offset="100%" stopColor="#020617" stopOpacity="0" />
                    </linearGradient>

                    <filter id={glowFilterId} x="-15%" y="-35%" width="130%" height="170%">
                      <feGaussianBlur stdDeviation="4.5" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>

                    <filter id={orbGlowFilterId} x="-60%" y="-60%" width="220%" height="220%">
                      <feGaussianBlur stdDeviation="4" result="orbBlur" />
                      <feMerge>
                        <feMergeNode in="orbBlur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {/* Horizontal subtle reference lines */}
                  {waveChart.yTicks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={waveChart.plotLeft}
                        y1={tick.y}
                        x2={waveChart.plotRight + 14}
                        y2={tick.y}
                        stroke={
                          idx === waveChart.yTicks.length - 1
                            ? 'rgba(148, 163, 184, 0.35)'
                            : 'rgba(148, 163, 184, 0.14)'
                        }
                        strokeWidth={idx === waveChart.yTicks.length - 1 ? '1.2' : '1'}
                        strokeDasharray={idx === waveChart.yTicks.length - 1 ? undefined : '2 6'}
                      />
                      {/* Glowing Y-axis tick dot */}
                      <circle
                        cx={waveChart.plotLeft}
                        cy={tick.y}
                        r="2.4"
                        fill="#7DD3FC"
                      />
                      {/* Y-axis scale label */}
                      <text
                        x={waveChart.plotLeft - 10}
                        y={tick.y + 4}
                        textAnchor="end"
                        className="fill-slate-600 dark:fill-sky-100/85 text-[11px] font-bold font-mono"
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}

                  {/* Vertical Y-Axis Line */}
                  <line
                    x1={waveChart.plotLeft}
                    y1={waveChart.plotTop}
                    x2={waveChart.plotLeft}
                    y2={waveChart.plotBottom}
                    stroke="rgba(125, 211, 252, 0.34)"
                    strokeWidth="1.2"
                  />

                  {/* Vertical Dashed Connector Lines (Callout -> Wave Orb -> Baseline) */}
                  {waveChart.points.map((pt) => {
                    const isSelected = activeSlice?.id === pt.slice.id;
                    return (
                      <g key={`guide-${pt.slice.id}`}>
                        <line
                          x1={pt.x}
                          y1={0}
                          x2={pt.x}
                          y2={waveChart.plotBottom}
                          stroke={pt.slice.color}
                          strokeWidth={isSelected ? '1.8' : '1.2'}
                          strokeDasharray="3.5 4.5"
                          opacity={isSelected ? 0.92 : 0.52}
                        />
                        <circle
                          cx={pt.x}
                          cy={waveChart.plotBottom}
                          r="2"
                          fill={pt.slice.color}
                          opacity="0.7"
                        />
                      </g>
                    );
                  })}

                  {/* Soft Luminous Area Aura Under Curve */}
                  {waveChart.areaPath && (
                    <path d={waveChart.areaPath} fill={`url(#${areaGradId})`} />
                  )}

                  {/* Outer Diffused Neon Halo Stroke */}
                  {waveChart.linePath && (
                    <path
                      d={waveChart.linePath}
                      fill="none"
                      stroke={`url(#${lineGradId})`}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity="0.28"
                      filter={`url(#${glowFilterId})`}
                    />
                  )}

                  {/* Crisp Luminous Main Wave Curve */}
                  {waveChart.linePath && (
                    <path
                      d={waveChart.linePath}
                      fill="none"
                      stroke={`url(#${lineGradId})`}
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      filter={`url(#${glowFilterId})`}
                    />
                  )}

                  {/* Glowing Interactive Nodes Along the Wave */}
                  {waveChart.points.map((pt) => {
                    const isSelected = activeSlice?.id === pt.slice.id;
                    const dimmed = activeSlice !== null && !isSelected;
                    return (
                      <g
                        key={`node-${pt.slice.id}`}
                        className="cursor-pointer"
                        opacity={dimmed ? 0.45 : 1}
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          setSelectedSliceId((prev) =>
                            prev === pt.slice.id ? null : pt.slice.id
                          );
                        }}
                      >
                        {/* Outer Radial Halo */}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isSelected ? 15 : 11}
                          fill={pt.slice.color}
                          opacity={isSelected ? 0.34 : 0.22}
                          filter={`url(#${orbGlowFilterId})`}
                        />
                        {/* Colored Node Ring */}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isSelected ? 7.5 : 6}
                          fill={pt.slice.color}
                          stroke="#FFFFFF"
                          strokeWidth="1.4"
                        />
                        {/* Bright Core Specular */}
                        <circle cx={pt.x} cy={pt.y} r={isSelected ? 3.2 : 2.5} fill="#FFFFFF" />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Optional Interactive Selected App Download/Upload Inspector */}
            {activeSlice && (
              <div
                data-testid="consuming-apps-selected-inspector"
                className="rounded-2xl border border-sky-300/45 dark:border-sky-400/35 bg-white/85 dark:bg-[#0A1A44]/85 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: activeSlice.color,
                      boxShadow: `0 0 10px ${activeSlice.color}`,
                    }}
                  />
                  <span className="font-black text-slate-900 dark:text-white truncate">
                    {activeSlice.appName}
                  </span>
                  <span
                    dir="ltr"
                    className="font-mono font-bold text-slate-600 dark:text-sky-200 tabular-nums whitespace-nowrap"
                  >
                    {activeSlice.formattedTotal} · {activeSlice.sharePercent}%
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[11px] font-bold tabular-nums">
                  <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#00E5FF]">
                    <ArrowDown className="w-3.5 h-3.5" />
                    <span>تحميل:</span>
                    <span dir="ltr" className="font-mono">
                      {activeSlice.formattedRx}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-violet-700 dark:text-[#C4B5FD]">
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span>رفع:</span>
                    <span dir="ltr" className="font-mono">
                      {activeSlice.formattedTx}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label="إغلاق تفاصيل التطبيق"
                    onClick={() => setSelectedSliceId(null)}
                    className="w-6 h-6 rounded-lg bg-slate-200/80 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* B. Ranked Applications Strip ("ترتيب التطبيقات") */}
            <div className="rounded-[20px] border border-sky-200/85 dark:border-indigo-400/25 bg-white/75 dark:bg-[linear-gradient(180deg,rgba(13,26,64,0.82),rgba(8,16,44,0.92))] p-3 sm:p-3.5 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] dark:shadow-[inset_0_1px_0_rgba(147,197,253,0.16)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                  <Trophy className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                  <span>ترتيب التطبيقات</span>
                </div>
                <span className="text-[10.5px] font-bold text-slate-500 dark:text-sky-200/65 tabular-nums">
                  {chartModel.appCount} تطبيق · {periodLabelAr}
                </span>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {waveChart.points.map((pt) => {
                  const { slice, rank } = pt;
                  const isSelected = activeSlice?.id === slice.id;
                  const displayLabel = getShortDisplayName(slice);

                  return (
                    <button
                      key={`rank-${slice.id}`}
                      type="button"
                      data-testid={`consuming-app-bar-${slice.packageName}`}
                      onClick={() => {
                        AndroidBridge.haptic('light');
                        setSelectedSliceId((prev) =>
                          prev === slice.id ? null : slice.id
                        );
                      }}
                      className={`group relative rounded-2xl p-2 sm:p-2.5 border text-center flex flex-col items-center transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-sky-50/90 dark:bg-[#0F2357]/95 border-sky-400/70 shadow-[0_0_20px_rgba(14,165,233,0.28)]'
                          : 'bg-white/80 dark:bg-[#09163B]/80 border-slate-200/80 dark:border-sky-300/12 hover:border-sky-300/60 dark:hover:border-sky-400/35'
                      }`}
                    >
                      {/* Top-Start Rank Number */}
                      <span className="absolute top-1.5 start-2 text-[10.5px] font-black font-mono tabular-nums text-slate-400 dark:text-sky-200/70">
                        {rank}
                      </span>

                      <div className="mt-1">
                        <AppGlyphBadge slice={slice} size="sm" />
                      </div>

                      <span
                        className="mt-1.5 text-[10.5px] sm:text-[11px] font-extrabold text-slate-900 dark:text-white max-w-full truncate"
                        title={slice.appName}
                      >
                        {displayLabel}
                      </span>

                      <span
                        dir="ltr"
                        className="mt-0.5 text-[10.5px] sm:text-[11.5px] font-black font-mono text-slate-800 dark:text-sky-50 tabular-nums whitespace-nowrap"
                      >
                        {slice.formattedTotal}
                      </span>

                      <span
                        dir="ltr"
                        className="text-[9.5px] sm:text-[10px] font-bold font-mono text-slate-500 dark:text-sky-200/70 tabular-nums"
                      >
                        {slice.sharePercent}%
                      </span>

                      {/* Luminous Bottom Micro Progress Bar */}
                      <div className="mt-1.5 sm:mt-2 w-full h-1.5 rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500 ease-out"
                          style={{
                            width: `${slice.barPercent}%`,
                            backgroundColor: slice.color,
                            boxShadow: `0 0 10px ${slice.color}`,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* C. Bottom 3-Column Summary Footer Bar */}
            <div
              data-testid="consuming-apps-summary-footer"
              className="rounded-[20px] border border-sky-200/85 dark:border-sky-400/22 bg-white/80 dark:bg-[linear-gradient(90deg,rgba(8,22,56,0.9),rgba(10,27,68,0.85),rgba(8,22,56,0.9))] px-3.5 py-2.5 sm:py-3 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200/80 dark:divide-sky-300/15"
            >
              {/* Right KPI (RTL Start): Most Consuming App */}
              <div className="flex items-center gap-2.5 py-2 sm:py-0 sm:pe-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-sky-500/12 dark:bg-sky-400/14 border border-sky-400/30 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                    <rect x="4" y="13" width="3.5" height="7" rx="1.2" fill="#38BDF8" />
                    <rect x="10.2" y="9" width="3.5" height="11" rx="1.2" fill="#0EA5E9" />
                    <rect x="16.4" y="5" width="3.5" height="15" rx="1.2" fill="#00E5FF" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-slate-500 dark:text-sky-200/70">
                    الأكثر استهلاكاً
                  </div>
                  <div
                    className="text-sm font-black text-slate-900 dark:text-white truncate"
                    title={waveChart.topAppName}
                  >
                    {waveChart.topAppName}
                  </div>
                </div>
              </div>

              {/* Center KPI: Daily Average */}
              <div className="flex items-center gap-2.5 py-2 sm:py-0 sm:px-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-sky-500/12 dark:bg-sky-400/14 border border-sky-400/30 flex items-center justify-center text-sky-600 dark:text-sky-300 shrink-0">
                  <Gauge className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-slate-500 dark:text-sky-200/70">
                    متوسط الاستهلاك اليومي
                  </div>
                  <div
                    dir="ltr"
                    className="text-sm font-black font-mono text-slate-900 dark:text-white tabular-nums truncate text-right"
                  >
                    {waveChart.dailyAverageFormatted}
                  </div>
                </div>
              </div>

              {/* Left KPI (RTL End): Total Consumption */}
              <div className="flex items-center gap-2.5 py-2 sm:py-0 sm:ps-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-sky-500/12 dark:bg-sky-400/14 border border-sky-400/30 flex items-center justify-center text-sky-600 dark:text-sky-300 shrink-0">
                  <Database className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-slate-500 dark:text-sky-200/70">
                    إجمالي الاستهلاك
                  </div>
                  <div
                    dir="ltr"
                    className="text-sm font-black font-mono text-slate-900 dark:text-white tabular-nums truncate text-right"
                  >
                    {chartModel.totalFormatted}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
