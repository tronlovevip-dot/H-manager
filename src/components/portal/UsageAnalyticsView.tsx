import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  Gauge,
  Info,
  RefreshCw,
  Router,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { PackageItem } from '../../types/hotspot';
import type {
  DailyUsagePoint,
  UsageComparisonMode,
  UsagePeriodFilter,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  UsedVoucherSortMode,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { APP_STATS_ESTIMATE_NOTICE_AR } from '../../utils/appIntelligenceLogic';
import { toArabicBytes } from '../../utils/hotspotLogic';
import {
  dateYmdDaysAgo,
  formatCompactArabicDuration,
  formatDateYmd,
} from '../../utils/nitroFeaturesLogic';
import { computeUsageForecastAndPackageMatch } from '../../utils/predictiveIntelligenceLogic';
import {
  computeUnifiedUsageComparison,
  computeUsageSummaryStats,
  filterAndSortUsedVouchers,
  filterVoucherUsageBreakdown,
  formatUsedVoucherDisplay,
  maskUsedVoucherCode,
  usedVoucherStatusArabicLabel,
} from '../../utils/usageReorgLogic';
import { ConsumingAppsChart } from './ConsumingAppsChart';

interface UsageAnalyticsViewProps {
  records: DailyUsagePoint[];
  usedVouchers: UsedVoucherRecord[];
  voucherSessions: UsedVoucherSessionRecord[];
  packages?: PackageItem[];
  selectedPeriod: UsagePeriodFilter;
  onSelectPeriod: (period: UsagePeriodFilter) => void;
  activeVoucherCode: string;
  remainingBytes: number;
  remainingTimeSeconds: number;
  hasDataQuota?: boolean;
  hasTimeLimit?: boolean;
  onBack?: () => void;
  onRefresh: () => void;
  onAutoRefresh?: () => void;
  isRefreshing?: boolean;
  embedded?: boolean;
}

const SUMMARY_PERIOD_OPTIONS: Array<{ id: UsagePeriodFilter; label: string }> = [
  { id: 'daily', label: 'اليومي' },
  { id: 'weekly', label: 'الأسبوعي' },
  { id: 'monthly', label: 'الشهري' },
];

const COMPARISON_MODES: Array<{ id: UsageComparisonMode; label: string }> = [
  { id: 'day-vs-day', label: 'يوم مع يوم' },
  { id: 'week-vs-week', label: 'أسبوع مع أسبوع' },
  { id: 'month-vs-month', label: 'شهر مع شهر' },
  { id: 'custom', label: 'فترتين مخصصتين' },
];

function formatDateTimeAr(millis: number): string {
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function UsageAnalyticsView({
  records,
  usedVouchers,
  voucherSessions,
  packages = [],
  selectedPeriod,
  onSelectPeriod,
  activeVoucherCode,
  remainingBytes,
  remainingTimeSeconds,
  hasDataQuota,
  hasTimeLimit,
  onBack,
  onRefresh,
  onAutoRefresh,
  isRefreshing = false,
  embedded = false,
}: UsageAnalyticsViewProps) {
  const [appsRefreshSignal, setAppsRefreshSignal] = useState(0);
  const onAutoRefreshRef = useRef(onAutoRefresh);
  onAutoRefreshRef.current = onAutoRefresh;

  useEffect(() => {
    onAutoRefreshRef.current?.();
  }, [activeVoucherCode]);
  const summary = useMemo(
    () =>
      computeUsageSummaryStats({
        records,
        period: selectedPeriod,
        usedVouchers,
      }),
    [records, selectedPeriod, usedVouchers]
  );

  const forecast = useMemo(
    () => computeUsageForecastAndPackageMatch({ records, packages }),
    [records, packages]
  );

  // Integrated Comparison State
  const sortedDatesDesc = useMemo(
    () =>
      Array.from(new Set(records.map((r) => r.date))).sort((a, b) =>
        b.localeCompare(a)
      ),
    [records]
  );
  const [compareMode, setCompareMode] = useState<UsageComparisonMode>('day-vs-day');
  const [dayA, setDayA] = useState<string>(() => formatDateYmd());
  const [dayB, setDayB] = useState<string>(() => dateYmdDaysAgo(1));
  const [weekStartA, setWeekStartA] = useState<string>(() => dateYmdDaysAgo(6));
  const [weekStartB, setWeekStartB] = useState<string>(() => dateYmdDaysAgo(13));
  const [monthA, setMonthA] = useState<string>(() => formatDateYmd().slice(0, 7));
  const [monthB, setMonthB] = useState<string>(() => {
    const d = new Date();
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
  });
  const [rangeStartA, setRangeStartA] = useState<string>(() => dateYmdDaysAgo(6));
  const [rangeEndA, setRangeEndA] = useState<string>(() => formatDateYmd());
  const [rangeStartB, setRangeStartB] = useState<string>(() => dateYmdDaysAgo(13));
  const [rangeEndB, setRangeEndB] = useState<string>(() => dateYmdDaysAgo(7));

  useEffect(() => {
    if (sortedDatesDesc.length > 0 && !records.some((r) => r.date === dayA)) {
      setDayA(sortedDatesDesc[0]);
      setDayB(sortedDatesDesc[1] ?? sortedDatesDesc[0]);
    }
  }, [sortedDatesDesc, records, dayA]);

  const comparison = useMemo(
    () =>
      computeUnifiedUsageComparison({
        records,
        mode: compareMode,
        dayA,
        dayB,
        weekStartA,
        weekStartB,
        monthA,
        monthB,
        rangeA: { start: rangeStartA, end: rangeEndA },
        rangeB: { start: rangeStartB, end: rangeEndB },
      }),
    [
      records,
      compareMode,
      dayA,
      dayB,
      weekStartA,
      weekStartB,
      monthA,
      monthB,
      rangeStartA,
      rangeEndA,
      rangeStartB,
      rangeEndB,
    ]
  );

  // Integrated Used Vouchers State (كروتي المستخدمة)
  const [voucherSearch, setVoucherSearch] = useState('');
  const [voucherSort, setVoucherSort] = useState<UsedVoucherSortMode>('newest');
  const [revealedVoucherIds, setRevealedVoucherIds] = useState<Set<string>>(
    () => new Set()
  );
  const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);
  const [expandedPeriod, setExpandedPeriod] = useState<UsagePeriodFilter>('weekly');

  const visibleUsedVouchers = useMemo(
    () =>
      filterAndSortUsedVouchers(usedVouchers, {
        searchQuery: voucherSearch,
        sortMode: voucherSort,
      }),
    [usedVouchers, voucherSearch, voucherSort]
  );

  function toggleRevealVoucher(id: string) {
    AndroidBridge.haptic('light');
    setRevealedVoucherIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const maxDayBytes = Math.max(1, ...summary.points.map((r) => r.bytesUsed));

  return (
    <div className="space-y-4" data-testid="unified-usage-analytics-view">
      {/* Top Bar (shown only when standalone, omitted inside unified ConsumptionHubView) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
              الاستهلاك وكروتي المستخدمة
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
              تحليل الاستهلاك الحقيقي · المقارنة الزمنية · سجل كروت الاتصال الخاصة بك
            </p>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl hud-action-tile text-xs font-bold text-purple-700 dark:text-[var(--text-accent-light)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              <span>رجوع</span>
            </button>
          )}
        </div>
      )}

      {/* Router Gateway Live Banner (10.0.0.1) */}
      <section className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 flex items-center justify-between gap-3 overflow-hidden">
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-200/70 dark:bg-white/[0.07] border border-slate-300/70 dark:border-white/15 flex items-center justify-center shrink-0">
            <Router className="w-5 h-5 text-slate-700 dark:text-[#CBD5E1]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-[#F4F7FB] truncate">
              بيانات آخر استهلاك
            </div>
            <div className="text-[11px] text-purple-700 dark:text-[var(--text-accent-light)] font-mono tabular-nums truncate">
              {activeVoucherCode
                ? `الكرت النشط · ${maskUsedVoucherCode(activeVoucherCode)}`
                : 'لا توجد جلسة كرت نشطة حالياً'}
              {activeVoucherCode
                ? remainingBytes > 0
                  ? ` · متبقي ${toArabicBytes(remainingBytes)}`
                  : hasDataQuota === false
                  ? ' · الرصيد غير محدود'
                  : ''
                : ''}
              {activeVoucherCode
                ? remainingTimeSeconds > 0
                  ? ` · ${formatCompactArabicDuration(remainingTimeSeconds)}`
                  : hasTimeLimit === false
                  ? ' · الوقت مفتوح'
                  : ''
                : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => {
            AndroidBridge.haptic('light');
            setAppsRefreshSignal((prev) => prev + 1);
            onRefresh();
          }}
          aria-label="تحديث قراءات الاستهلاك"
          className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-200/70 dark:bg-white/[0.06] border border-slate-300/70 dark:border-[var(--border-container)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)] hover:text-slate-900 dark:hover:text-[#E9D5FF] transition-colors cursor-pointer shrink-0 disabled:opacity-70"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </section>

      {/* Smart Usage Forecast & Best-Fit Package Recommendation */}
      {forecast.hasData && (
        <section
          data-testid="usage-smart-forecast-card"
          aria-label="توقع الاستهلاك والباقة الأنسب"
          className="relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden"
        >
          <div className="nn-hairline-top-cyan" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/20 flex items-center justify-center text-slate-700 dark:text-[#E2E8F0] shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F7FB] truncate">
                  توقّع الاستهلاك والباقة الأنسب
                </h3>
                <p className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] truncate">
                  تحليل ذكي مبني على آخر {forecast.activeDaysCount} أيام نشاط فعلي
                </p>
              </div>
            </div>

            {forecast.recommendedPackage && (
              <span className="px-2.5 py-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/20 text-[10.5px] font-black text-slate-800 dark:text-white whitespace-nowrap shrink-0">
                {forecast.recommendedPackage.title}
              </span>
            )}
          </div>

          <p className="text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
            {forecast.recommendationReasonAr}
          </p>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl nn-surface-midnight p-2.5 text-center">
              <div className="text-[10px] text-slate-500 dark:text-[#8E9BB0]">
                المتوسط اليومي
              </div>
              <div className="text-xs sm:text-sm font-black font-mono text-slate-900 dark:text-[#F4F7FB] tabular-nums mt-0.5">
                {forecast.avgDailyMb} MB
              </div>
            </div>
            <div className="rounded-xl nn-surface-midnight p-2.5 text-center">
              <div className="text-[10px] text-slate-500 dark:text-[#8E9BB0]">
                توقّع 7 أيام
              </div>
              <div className="text-xs sm:text-sm font-black font-mono text-purple-700 dark:text-[var(--text-accent-light)] tabular-nums mt-0.5">
                {forecast.projectedWeeklyMb >= 1024
                  ? `${(forecast.projectedWeeklyMb / 1024).toFixed(1)} GB`
                  : `${forecast.projectedWeeklyMb} MB`}
              </div>
            </div>
            <div className="rounded-xl nn-surface-midnight p-2.5 text-center">
              <div className="text-[10px] text-slate-500 dark:text-[#8E9BB0]">
                أعلى يوم ذروة
              </div>
              <div className="text-xs sm:text-sm font-black font-mono text-slate-800 dark:text-[#E2E8F0] tabular-nums mt-0.5">
                {forecast.peakDayMb} MB
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SECTION 1: USAGE SUMMARY (اليومي / الأسبوعي / الشهري)              */}
      {/* ================================================================= */}
      <section
        data-testid="usage-summary-section"
        className="relative rounded-[26px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-purple-600 dark:text-[var(--icon-accent)]" />
            <h3 className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">ملخص الاستهلاك</h3>
          </div>
          {summary.deltaPercent !== null && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black border inline-flex items-center gap-1 tabular-nums ${
                summary.deltaBytes <= 0
                  ? 'bg-purple-500/12 dark:bg-[var(--container-tint-bg)] border-purple-500/30 dark:border-[var(--border-container-hover)] text-purple-700 dark:text-[var(--text-accent-light)]'
                  : 'bg-slate-200/70 dark:bg-white/[0.07] border-slate-300/70 dark:border-white/15 text-slate-800 dark:text-[#E2E8F0]'
              }`}
            >
              {summary.deltaBytes <= 0 ? (
                <TrendingDown className="w-3 h-3" />
              ) : (
                <TrendingUp className="w-3 h-3" />
              )}
              <span>
                {summary.deltaBytes > 0 ? `+${summary.deltaPercent}%` : `${summary.deltaPercent}%`} عن الفترة السابقة
              </span>
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="نطاق ملخص الاستهلاك"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl nn-surface-midnight"
        >
          {SUMMARY_PERIOD_OPTIONS.map((opt) => {
            const active = selectedPeriod === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`usage-summary-tab-${opt.id}`}
                onClick={() => onSelectPeriod(opt.id)}
                className={`min-h-[40px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  active
                    ? 'bg-purple-600 text-white dark:bg-[rgba(139,92,246,0.22)] dark:text-[#E9D5FF] border border-purple-500/45 dark:border-[rgba(192,132,252,0.40)] dark:shadow-[inset_0_1px_0_rgba(216,180,254,0.22)]'
                    : 'text-slate-600 dark:text-[#8E9BB0] hover:text-slate-900 dark:hover:text-[#F4F7FB] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <Gauge className="w-3.5 h-3.5 text-purple-600 dark:text-[var(--icon-accent)]" />
              <span>إجمالي المستهلك</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {toArabicBytes(summary.totalBytes)}
            </div>
          </div>

          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <ArrowDown className="w-3.5 h-3.5 text-purple-600 dark:text-[var(--icon-accent)]" />
              <span>التحميل</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {toArabicBytes(summary.downloadBytes)}
            </div>
          </div>

          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <ArrowUp className="w-3.5 h-3.5 text-slate-600 dark:text-[#CBD5E1]" />
              <span>الرفع</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {toArabicBytes(summary.uploadBytes)}
            </div>
          </div>

          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <CreditCard className="w-3.5 h-3.5 text-slate-600 dark:text-[#CBD5E1]" />
              <span>الكروت المستخدمة</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {summary.vouchersCount} كرت
            </div>
          </div>

          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <Clock className="w-3.5 h-3.5 text-purple-600 dark:text-[var(--icon-accent)]" />
              <span>متوسط الاستهلاك اليومي</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {toArabicBytes(summary.averageDailyBytes)}
            </div>
          </div>

          <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              <Clock className="w-3.5 h-3.5 text-slate-600 dark:text-[#CBD5E1]" />
              <span>الوقت المستهلك</span>
            </div>
            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
              {formatCompactArabicDuration(summary.totalSeconds)}
            </div>
          </div>
        </div>

        {/* Real Consumption Bars / Timeline */}
        <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.07] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-black text-slate-900 dark:text-[#F4F7FB]">
              تفاصيل الأيام المسجلة ({summary.points.length})
            </span>
            <span className="text-[10.5px] text-slate-500 dark:text-[#94A3B8] font-bold">
              محفوظ محلياً على جهازك
            </span>
          </div>

          {summary.points.length === 0 ? (
            <div className="rounded-2xl nn-surface-midnight p-4 text-center text-xs text-slate-600 dark:text-[#8E9BB0]">
              لا توجد بيانات استهلاك مسجلة لهذه الفترة حتى الآن. عند تسجيل الدخول بكرت وبدء الاستخدام سيتم تسجيل القراءات الحقيقية تلقائياً.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pe-0.5">
              {[...summary.points].reverse().map((row) => {
                const pct = Math.max(5, Math.round((row.bytesUsed / maxDayBytes) * 100));
                return (
                  <div
                    key={`${row.date}-${row.voucherCode}`}
                    className="rounded-xl nn-surface-midnight p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-purple-700 dark:text-[var(--text-accent-light)] tabular-nums">
                        {row.date}
                        {row.voucherCode ? ` · ${maskUsedVoucherCode(row.voucherCode)}` : ''}
                      </span>
                      <span className="font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
                        {toArabicBytes(row.bytesUsed)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 nn-meter-track">
                      <div
                        className="h-full nn-meter-fill-cyan"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="rounded-xl bg-[#E6ECF4] dark:bg-[var(--container-tint-bg)] border border-white/60 dark:border-[var(--border-container)] shadow-[var(--neu-inset-sm)] px-3 py-2 flex items-center gap-2 text-[10.5px] text-slate-600 dark:text-[#8E9BB0]">
            <Info className="w-3.5 h-3.5 text-purple-600 dark:text-[var(--icon-accent)] drop-shadow-[0_0_6px_rgba(192,132,252,0.5)] shrink-0" />
            <span>{APP_STATS_ESTIMATE_NOTICE_AR}</span>
          </div>
        </div>

        {/* Consuming Apps Professional Chart at Bottom of Usage Summary */}
        <ConsumingAppsChart
          selectedPeriod={selectedPeriod}
          onSelectPeriod={onSelectPeriod}
          refreshSignal={appsRefreshSignal}
        />
      </section>

      {/* ================================================================= */}
      {/* SECTION 2: INTEGRATED COMPARISON (مقارنة الاستهلاك — 4 أنماط)    */}
      {/* ================================================================= */}
      <section
        data-testid="usage-comparison-section"
        className="relative rounded-[26px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-center gap-2.5">
          <ArrowLeftRight className="w-4 h-4 text-purple-600 dark:text-[var(--icon-accent)] drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]" />
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">مقارنة الاستهلاك</h3>
            <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              قارن استهلاكك بين يومين أو أسبوعين أو شهرين أو فترتين محددتين
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-2xl nn-surface-midnight">
          {COMPARISON_MODES.map((m) => {
            const active = compareMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`compare-mode-${m.id}`}
                onClick={() => setCompareMode(m.id)}
                className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer transition-all ${
                  active
                    ? 'bg-purple-600 text-white dark:bg-[rgba(139,92,246,0.22)] dark:text-[#E9D5FF] border border-purple-500/45 dark:border-[rgba(192,132,252,0.40)] dark:shadow-[inset_0_1px_0_rgba(216,180,254,0.22)]'
                    : 'text-slate-600 dark:text-[#8E9BB0] hover:text-slate-900 dark:hover:text-[#F4F7FB] border border-transparent'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Dynamic Inputs per Mode */}
        {compareMode === 'day-vs-day' && (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">اليوم الأول</span>
              <input
                type="date"
                value={dayA}
                onChange={(e) => setDayA(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">اليوم الثاني</span>
              <input
                type="date"
                value={dayB}
                onChange={(e) => setDayB(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
          </div>
        )}

        {compareMode === 'week-vs-week' && (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">بداية الأسبوع الأول</span>
              <input
                type="date"
                value={weekStartA}
                onChange={(e) => setWeekStartA(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">بداية الأسبوع الثاني</span>
              <input
                type="date"
                value={weekStartB}
                onChange={(e) => setWeekStartB(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
          </div>
        )}

        {compareMode === 'month-vs-month' && (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">الشهر الأول</span>
              <input
                type="month"
                value={monthA}
                onChange={(e) => setMonthA(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
            <label className="rounded-xl nn-surface-midnight p-2.5 block">
              <span className="text-[10.5px] text-slate-600 dark:text-[#8E9BB0] block mb-1">الشهر الثاني</span>
              <input
                type="month"
                value={monthB}
                onChange={(e) => setMonthB(e.target.value)}
                className="w-full h-8 px-2 rounded-lg nn-input-shell text-xs font-mono text-slate-900 dark:text-[#F4F7FB]"
              />
            </label>
          </div>
        )}

        {compareMode === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl nn-surface-midnight p-2.5 space-y-2">
              <div className="text-[11px] font-black text-purple-700 dark:text-[var(--text-accent-light)]">الفترة الأولى</div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={rangeStartA}
                  onChange={(e) => setRangeStartA(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg nn-input-shell text-[11px] font-mono text-slate-900 dark:text-[#F4F7FB]"
                />
                <input
                  type="date"
                  value={rangeEndA}
                  onChange={(e) => setRangeEndA(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg nn-input-shell text-[11px] font-mono text-slate-900 dark:text-[#F4F7FB]"
                />
              </div>
            </div>
            <div className="rounded-xl nn-surface-midnight p-2.5 space-y-2">
              <div className="text-[11px] font-black text-slate-700 dark:text-[#CBD5E1]">الفترة الثانية</div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={rangeStartB}
                  onChange={(e) => setRangeStartB(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg nn-input-shell text-[11px] font-mono text-slate-900 dark:text-[#F4F7FB]"
                />
                <input
                  type="date"
                  value={rangeEndB}
                  onChange={(e) => setRangeEndB(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg nn-input-shell text-[11px] font-mono text-slate-900 dark:text-[#F4F7FB]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Comparison Visual Bars & Summary */}
        <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-purple-700 dark:text-[var(--text-accent-light)]">{comparison.labelA}</span>
              <span className="font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
                {toArabicBytes(comparison.bytesA)}
              </span>
            </div>
            <div className="w-full h-2 nn-meter-track">
              <div
                className="h-full nn-meter-fill-cyan"
                style={{ width: `${comparison.ratioBarA}%` }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-slate-700 dark:text-[#CBD5E1]">{comparison.labelB}</span>
              <span className="font-black text-slate-900 dark:text-[#F4F7FB] tabular-nums">
                {toArabicBytes(comparison.bytesB)}
              </span>
            </div>
            <div className="w-full h-2 nn-meter-track">
              <div
                className="h-full rounded-full bg-gradient-to-l from-[#E2E8F0] to-[#64748B]"
                style={{ width: `${comparison.ratioBarB}%` }}
              />
            </div>
          </div>

          <div
            className={`rounded-xl px-3 py-2 text-xs font-extrabold border flex items-center justify-between gap-2 ${
              comparison.isSavingBytes
                ? 'bg-purple-500/12 dark:bg-[var(--container-tint-bg)] border-purple-500/30 dark:border-[var(--border-container-hover)] text-purple-700 dark:text-[var(--text-accent-light)]'
                : 'bg-slate-200/70 dark:bg-white/[0.06] border-slate-300/70 dark:border-white/15 text-slate-800 dark:text-[#E2E8F0]'
            }`}
          >
            <span>{comparison.summaryTextAr}</span>
            <span className="font-mono tabular-nums shrink-0">
              {comparison.deltaBytes > 0
                ? `+${toArabicBytes(comparison.deltaBytes)}`
                : toArabicBytes(Math.abs(comparison.deltaBytes))}
            </span>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* SECTION 3: INTEGRATED USED VOUCHERS (كروتي المستخدمة)            */}
      {/* ================================================================= */}
      <section
        data-testid="used-vouchers-section"
        className="relative rounded-[26px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-3.5 overflow-hidden"
      >
        <div className="nn-hairline-top-cyan" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-slate-700 dark:text-[#CBD5E1]" />
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
                كروتي المستخدمة ({usedVouchers.length})
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0]">
                تُسجل تلقائياً عند نجاح تسجيل الدخول بالنظام فقط
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'newest', label: 'الأحدث' },
                { id: 'highest-usage', label: 'الأعلى استهلاكاً' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setVoucherSort(s.id)}
                className={`h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold border cursor-pointer transition-colors ${
                  voucherSort === s.id
                    ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] text-white dark:bg-[rgba(139,92,246,0.22)] dark:from-[rgba(139,92,246,0.26)] dark:to-[rgba(109,40,217,0.22)] dark:text-[#E9D5FF] border-purple-500/45 dark:border-[rgba(192,132,252,0.40)] shadow-[0_6px_14px_-6px_rgba(109,40,217,0.5)] dark:shadow-[inset_0_1px_0_rgba(216,180,254,0.22)]'
                    : 'bg-[#EEF2F8] dark:bg-[#202431] border-white/80 dark:border-white/[0.06] text-slate-600 dark:text-[#8E9BB0] shadow-[3px_3px_7px_rgba(163,177,198,0.38),-3px_-3px_7px_rgba(255,255,255,0.85)] dark:shadow-[3px_3px_7px_rgba(10,12,18,0.65),-2px_-2px_6px_rgba(48,54,74,0.28)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#8E9BB0] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={voucherSearch}
            onChange={(e) => setVoucherSearch(e.target.value)}
            placeholder="ابحث برقم الكرت أو الباقة..."
            aria-label="البحث في كروتي المستخدمة"
            className="w-full h-9 pr-9 pl-3 rounded-xl nn-input-shell text-xs text-slate-900 dark:text-[#F4F7FB] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
          />
        </div>

        {visibleUsedVouchers.length === 0 ? (
          <div className="rounded-2xl nn-surface-midnight p-6 text-center text-xs text-slate-600 dark:text-[#8E9BB0]">
            لم يتم تسجيل أي كرت مستخدم بعد. عند نجاح دخولك بكرت في النظام سيظهر هنا تلقائياً مع تاريخ الاستخدام والاستهلاك.
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleUsedVouchers.map((v) => {
              const isRevealed = revealedVoucherIds.has(v.id);
              const isExpanded = expandedVoucherId === v.id;
              const breakdown = isExpanded
                ? filterVoucherUsageBreakdown({
                    voucherCode: v.voucherCode,
                    records,
                    sessions: voucherSessions,
                    period: expandedPeriod,
                  })
                : null;

              return (
                <div
                  key={v.id}
                  data-testid={`used-voucher-card-${v.voucherCode}`}
                  className="rounded-2xl nn-surface-midnight p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          dir="ltr"
                          className="font-mono text-sm font-black text-slate-900 dark:text-white tracking-wider tabular-nums"
                        >
                          {formatUsedVoucherDisplay(v.voucherCode, isRevealed)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleRevealVoucher(v.id)}
                          aria-label={isRevealed ? 'إخفاء رقم الكرت' : 'إظهار رقم الكرت'}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)] cursor-pointer"
                        >
                          {isRevealed ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            v.status === 'ACTIVE'
                              ? 'bg-slate-200/70 dark:bg-white/[0.07] border-slate-300/70 dark:border-white/15 text-slate-900 dark:text-white'
                              : v.status === 'EXHAUSTED'
                              ? 'bg-rose-500/14 dark:bg-rose-500/18 border-rose-500/40 dark:border-rose-400/45 text-rose-700 dark:text-rose-300'
                              : 'bg-slate-500/15 dark:bg-slate-500/20 border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {v.status === 'ACTIVE' && (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                            />
                          )}
                          {usedVoucherStatusArabicLabel(v.status, v.hasDataQuota)}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>الباقة/السرعة: {v.packageName || v.speedProfile}</span>
                        <span>أول دخول: {formatDateTimeAr(v.firstLoginAtMillis)}</span>
                        <span>آخر استخدام: {formatDateTimeAr(v.lastUsedAtMillis)}</span>
                      </div>
                    </div>

                    <div className="text-left shrink-0 space-y-1">
                      <div className="text-xs sm:text-sm font-black text-purple-700 dark:text-[var(--text-accent-light)] tabular-nums">
                        {toArabicBytes(v.totalBytesUsed)}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedVoucherId(isExpanded ? null : v.id)
                        }
                        className="h-7 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/[0.10] text-[10.5px] font-bold text-purple-700 dark:text-[var(--text-accent-soft)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>التفاصيل</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded Breakdown & Session History */}
                  {isExpanded && breakdown && (
                    <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-purple-700 dark:text-[var(--text-accent-light)]">
                          تحليل استهلاك الكرت
                        </span>
                        <div className="flex items-center gap-1">
                          {SUMMARY_PERIOD_OPTIONS.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setExpandedPeriod(p.id)}
                              className={`h-6 px-2 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                expandedPeriod === p.id
                                  ? 'bg-purple-500/18 dark:bg-[rgba(139,92,246,0.22)] text-purple-700 dark:text-[#E9D5FF]'
                                  : 'bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-[#9CA8C7]'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                          <div className="text-slate-600 dark:text-[#9CA8C7]">المجموع</div>
                          <div className="font-black text-slate-900 dark:text-white tabular-nums">
                            {toArabicBytes(breakdown.summary.totalBytes)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                          <div className="text-slate-600 dark:text-[#9CA8C7]">التحميل</div>
                          <div className="font-black text-purple-700 dark:text-[var(--text-accent-light)] tabular-nums">
                            {toArabicBytes(breakdown.summary.downloadBytes)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                          <div className="text-slate-600 dark:text-[#9CA8C7]">الرفع</div>
                          <div className="font-black text-slate-700 dark:text-[#CBD5E1] tabular-nums">
                            {toArabicBytes(breakdown.summary.uploadBytes)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          سجل الجلسات ({breakdown.sessions.length})
                        </div>
                        {breakdown.sessions.length === 0 ? (
                          <div className="text-[10.5px] text-slate-500 dark:text-[#7E8BB0]">
                            لا توجد جلسات مسجلة في هذه النافذة الزمنية.
                          </div>
                        ) : (
                          breakdown.sessions.slice(0, 6).map((sess) => (
                            <div
                              key={sess.sessionId}
                              className="rounded-lg bg-slate-100/90 dark:bg-black/25 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]"
                            >
                              <span className="text-purple-700 dark:text-[var(--text-accent-soft)]">
                                {formatDateTimeAr(sess.loginAtMillis)} · {sess.speedProfile}
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                {toArabicBytes(sess.bytesUsed)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
