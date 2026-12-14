import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Layers,
  Loader2,
  PieChart,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import type { UsagePeriodFilter } from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  buildConsumingAppsChartModel,
  getUsagePeriodChartLabelAr,
  mapUsagePeriodToWifiFilter,
} from '../../utils/telemetryVisualsLogic';
import {
  fetchRealWifiUsageStats,
  requestWifiUsagePermission,
  type WifiUsageServiceResult,
} from '../../services/wifiUsageService';
import { WIFI_USAGE_WEB_ONLY_MESSAGE_AR } from '../../utils/wifiUsageLogic';

interface ConsumingAppsChartProps {
  selectedPeriod: UsagePeriodFilter;
  refreshSignal?: number;
}

const RING_RADIUS = 58;
const RING_CENTER = 80;

const INNER_TICKS = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2 - Math.PI / 2;
  const rInner = idx % 6 === 0 ? 43 : 45.5;
  const rOuter = 48.5;
  return {
    x1: Number((RING_CENTER + rInner * Math.cos(angle)).toFixed(2)),
    y1: Number((RING_CENTER + rInner * Math.sin(angle)).toFixed(2)),
    x2: Number((RING_CENTER + rOuter * Math.cos(angle)).toFixed(2)),
    y2: Number((RING_CENTER + rOuter * Math.sin(angle)).toFixed(2)),
    major: idx % 6 === 0,
  };
});

export function ConsumingAppsChart({
  selectedPeriod,
  refreshSignal = 0,
}: ConsumingAppsChartProps) {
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
        ringRadius: RING_RADIUS,
      }),
    [usageResult.apps]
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

  return (
    <div
      data-testid="usage-summary-consuming-apps-chart"
      className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3"
    >
      {/* Chart Section Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/14 border border-sky-500/30 dark:border-[#00E5FF]/35 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
            <PieChart className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
              الرسم البياني للتطبيقات المستهلكة
            </h4>
            <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] flex items-center gap-1.5 tabular-nums">
              <span>{periodLabelAr}</span>
              {chartModel.appCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{chartModel.appCount} تطبيق</span>
                </>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => {
            AndroidBridge.haptic('light');
            void loadApps();
          }}
          aria-label="تحديث الرسم البياني للتطبيقات"
          className="w-9 h-9 rounded-xl hud-action-tile flex items-center justify-center text-sky-700 dark:text-[#00E5FF] cursor-pointer shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* State 1: Loading */}
      {isLoading ? (
        <div className="rounded-2xl hud-subpanel p-6 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-[#9CA8C7]">
          <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-[#00E5FF]" />
          <span>جاري تحليل استهلاك التطبيقات للواي فاي...</span>
        </div>
      ) : !usageResult.isNativePlatform ? (
        /* State 2: Web Browser Preview (Zero Fake Data) */
        <div
          data-testid="consuming-apps-chart-web-notice"
          className="rounded-2xl hud-subpanel p-4 flex flex-col sm:flex-row items-center gap-4"
        >
          <div className="relative w-[112px] h-[112px] shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 160 160" className="w-full h-full" aria-hidden="true">
              {INNER_TICKS.map((t, i) => (
                <line
                  key={i}
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke="var(--hud-gauge-track)"
                  strokeWidth={t.major ? '1.6' : '1'}
                  strokeLinecap="round"
                />
              ))}
              <circle
                cx={RING_CENTER}
                cy={RING_CENTER}
                r={RING_RADIUS}
                fill="none"
                stroke="var(--hud-gauge-track)"
                strokeWidth="12"
                strokeDasharray="6 6"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <Smartphone className="w-5 h-5 text-sky-600 dark:text-[#00E5FF]" />
              <span className="text-[9.5px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                أندرويد فقط
              </span>
            </div>
          </div>

          <div className="space-y-1 text-center sm:text-right min-w-0">
            <div className="text-xs font-black text-slate-900 dark:text-white">
              رسم استهلاك التطبيقات الحقيقي (NetworkStatsManager)
            </div>
            <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
              يعرض هذا الرسم البياني حصة كل تطبيق من استهلاك الواي فاي على تطبيق أندرويد المثبت مباشرة دون أي أرقام تقديرية.
            </p>
          </div>
        </div>
      ) : !usageResult.hasPermission ? (
        /* State 3: Native Android without Usage Access permission */
        <div
          data-testid="consuming-apps-chart-permission-prompt"
          className="rounded-2xl hud-subpanel border border-amber-500/35 p-4 flex flex-col sm:flex-row items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-500/14 border border-amber-500/35 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-black text-slate-900 dark:text-white">
                يلزم تفعيل إذن الوصول لبيانات الاستخدام
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                فعّل الإذن لعرض الرسم البياني الدقيق للتطبيقات المستهلكة لرصيدك خلال {periodLabelAr}.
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
          className="rounded-2xl hud-subpanel p-4 text-center text-xs text-slate-600 dark:text-[#9CA8C7]"
        >
          لا يوجد استهلاك مسجل للتطبيقات عبر الواي فاي خلال {periodLabelAr} حتى الآن.
        </div>
      ) : (
        /* State 5: Populated Professional Multi-Segment Donut + Ranked Telemetry Bars */
        <div
          data-testid="consuming-apps-chart-populated"
          className="rounded-2xl hud-subpanel p-3.5 sm:p-4 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-[156px_1fr] gap-4 items-center">
            {/* Segmented Precision Donut Ring */}
            <div className="relative w-[152px] h-[152px] mx-auto shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 160 160"
                className="w-full h-full overflow-visible"
                role="img"
                aria-label={`رسم بياني للتطبيقات المستهلكة بإجمالي ${chartModel.totalFormatted}`}
              >
                <defs>
                  <filter id="nitroDonutGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="2.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Inner Instrument Tick Ring */}
                {INNER_TICKS.map((t, idx) => (
                  <line
                    key={idx}
                    x1={t.x1}
                    y1={t.y1}
                    x2={t.x2}
                    y2={t.y2}
                    stroke="var(--hud-gauge-track)"
                    strokeWidth={t.major ? '1.6' : '1'}
                    strokeLinecap="round"
                  />
                ))}

                {/* Base Track */}
                <circle
                  cx={RING_CENTER}
                  cy={RING_CENTER}
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--hud-gauge-track)"
                  strokeWidth="12"
                />

                {/* App Segments */}
                <g transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
                  {chartModel.slices.map((slice) => {
                    const isSelected = activeSlice?.id === slice.id;
                    const dimmed = activeSlice !== null && !isSelected;
                    return (
                      <circle
                        key={slice.id}
                        cx={RING_CENTER}
                        cy={RING_CENTER}
                        r={RING_RADIUS}
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={isSelected ? '14.5' : '12'}
                        strokeLinecap="butt"
                        strokeDasharray={slice.strokeDasharray}
                        strokeDashoffset={slice.strokeDashoffset}
                        opacity={dimmed ? 0.35 : 1}
                        filter={isSelected ? 'url(#nitroDonutGlow)' : undefined}
                        className="cursor-pointer transition-all duration-300"
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          setSelectedSliceId((prev) =>
                            prev === slice.id ? null : slice.id
                          );
                        }}
                      />
                    );
                  })}
                </g>
              </svg>

              {/* Center Telemetry Readout */}
              <div className="pointer-events-none absolute inset-6 flex flex-col items-center justify-center text-center">
                {activeSlice ? (
                  <>
                    <span
                      className="text-[9.5px] font-bold text-slate-600 dark:text-[#9CA8C7] max-w-[76px] truncate"
                      title={activeSlice.appName}
                    >
                      {activeSlice.appName}
                    </span>
                    <span className="text-xs font-black font-mono text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5 max-w-[78px] truncate">
                      {activeSlice.formattedTotal}
                    </span>
                    <span
                      className="text-[10px] font-black font-mono tabular-nums mt-0.5"
                      style={{ color: activeSlice.color }}
                    >
                      {activeSlice.sharePercent}%
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[9px] font-semibold text-slate-500 dark:text-[#9CA8C7]">
                      إجمالي الواي فاي
                    </span>
                    <span className="text-xs font-black font-mono text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5 max-w-[78px] truncate">
                      {chartModel.totalFormatted}
                    </span>
                    <span className="text-[9.5px] font-bold text-sky-700 dark:text-[#00E5FF] tabular-nums mt-0.5">
                      {chartModel.appCount} تطبيق
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Interactive Ranked App Bars */}
            <div className="space-y-2 min-w-0">
              {chartModel.slices.map((slice) => {
                const isSelected = activeSlice?.id === slice.id;
                return (
                  <button
                    key={slice.id}
                    type="button"
                    data-testid={`consuming-app-bar-${slice.packageName}`}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setSelectedSliceId((prev) => (prev === slice.id ? null : slice.id));
                    }}
                    className={`w-full text-right rounded-xl px-2.5 py-2 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-sky-500/10 dark:bg-white/[0.08] border-sky-500/40 dark:border-[#00E5FF]/45'
                        : 'bg-white/60 dark:bg-white/[0.02] border-slate-200/70 dark:border-white/[0.06] hover:border-slate-300 dark:hover:border-white/[0.14]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: slice.color }}
                          aria-hidden="true"
                        />
                        {slice.iconDataUrl ? (
                          <img
                            src={slice.iconDataUrl}
                            alt={slice.appName}
                            referrerPolicy="no-referrer"
                            className="w-5 h-5 rounded-md object-cover shrink-0 bg-slate-100 dark:bg-black/30"
                          />
                        ) : slice.isOtherBucket ? (
                          <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        ) : null}
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {slice.appName}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums font-mono text-[11px]">
                        <span className="font-black text-slate-900 dark:text-white">
                          {slice.formattedTotal}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 dark:text-[#9CA8C7] w-10 text-left">
                          {slice.sharePercent}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-1.5 w-full h-1.5 rounded-full bg-slate-200/90 dark:bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500 ease-out"
                        style={{
                          width: `${slice.barPercent}%`,
                          backgroundColor: slice.color,
                        }}
                      />
                    </div>

                    {isSelected && (
                      <div className="mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2 text-[10px] font-bold tabular-nums">
                        <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#00E5FF]">
                          <ArrowDown className="w-3 h-3" />
                          <span>تحميل: {slice.formattedRx}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-violet-700 dark:text-[#C4B5FD]">
                          <ArrowUp className="w-3 h-3" />
                          <span>رفع: {slice.formattedTx}</span>
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
