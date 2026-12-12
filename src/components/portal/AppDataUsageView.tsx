import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { AppUsagePeriod } from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  WIFI_USAGE_FILTER_OPTIONS,
  WIFI_USAGE_WEB_ONLY_MESSAGE_AR,
  filterWifiUsageApps,
  formatWifiUsageBytes,
  fromAppUsagePeriod,
  toAppUsagePeriod,
  type WifiUsageTimeFilter,
} from '../../utils/wifiUsageLogic';
import {
  fetchRealWifiUsageStats,
  requestWifiUsagePermission,
  type WifiUsageServiceResult,
} from '../../services/wifiUsageService';

interface AppDataUsageViewProps {
  period: AppUsagePeriod;
  onSelectPeriod: (period: AppUsagePeriod) => void;
  onRefresh: () => void;
  onOpenUsageAnalytics?: () => void;
  sessionStartMillis?: number | null;
}

export function AppDataUsageView({
  period,
  onSelectPeriod,
  onRefresh,
  onOpenUsageAnalytics,
  sessionStartMillis = null,
}: AppDataUsageViewProps) {
  const activeFilter: WifiUsageTimeFilter = useMemo(
    () => fromAppUsagePeriod(period),
    [period]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isOpeningSettings, setIsOpeningSettings] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [usageResult, setUsageResult] = useState<WifiUsageServiceResult>(() => ({
    isNativePlatform: false,
    hasPermission: false,
    filter: activeFilter,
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

  const loadWifiStats = useCallback(
    async (filterToLoad: WifiUsageTimeFilter) => {
      setIsLoading(true);
      setActionError(null);
      try {
        const result = await fetchRealWifiUsageStats({
          filter: filterToLoad,
          sessionStartMillis,
        });
        setUsageResult(result);
      } catch (err) {
        setActionError(
          err instanceof Error && err.message
            ? err.message
            : 'تعذر قراءة إحصائيات الواي فاي من النظام.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [sessionStartMillis]
  );

  useEffect(() => {
    void loadWifiStats(activeFilter);
  }, [activeFilter, loadWifiStats]);

  // Auto-refresh permission & Wi-Fi stats when user returns from Android Settings
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadWifiStats(activeFilter);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeFilter, loadWifiStats]);

  const filteredApps = useMemo(
    () => filterWifiUsageApps(usageResult.apps, searchQuery),
    [usageResult.apps, searchQuery]
  );

  async function handleRefreshClick() {
    AndroidBridge.haptic('light');
    onRefresh();
    await loadWifiStats(activeFilter);
  }

  async function handleGrantPermissionClick() {
    if (isOpeningSettings) return;
    AndroidBridge.haptic('medium');
    setIsOpeningSettings(true);
    setActionError(null);
    try {
      const res = await requestWifiUsagePermission();
      if (!res.opened && res.errorMessage) {
        setActionError(res.errorMessage);
      }
    } finally {
      setIsOpeningSettings(false);
    }
  }

  const effectiveError = actionError || usageResult.errorMessage;

  return (
    <div className="space-y-3.5" data-testid="apps-usage-clean-view">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
            استهلاك التطبيقات للواي فاي
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
            قراءة الاستهلاك الفعلي لشبكة Wi-Fi مباشرة من نظام الأندرويد
          </p>
        </div>

        <button
          type="button"
          data-testid="wifi-usage-refresh-btn"
          aria-label="تحديث بيانات استهلاك الواي فاي"
          disabled={isLoading}
          onClick={() => void handleRefreshClick()}
          className="w-11 h-11 rounded-xl hud-action-tile flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Real Time Window Filters: منذ بدء الجلسة / اليوم / آخر 7 أيام / آخر 30 يوماً */}
      <div
        role="tablist"
        aria-label="النطاق الزمني لاستهلاك الواي فاي"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl hud-glass-panel"
      >
        {WIFI_USAGE_FILTER_OPTIONS.map((option) => {
          const active = activeFilter === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`apps-period-${option.id}`}
              onClick={() => {
                AndroidBridge.haptic('light');
                onSelectPeriod(toAppUsagePeriod(option.id));
              }}
              className={`min-h-[42px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'hud-tab-active'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {option.labelAr}
            </button>
          );
        })}
      </div>

      {/* 1. Browser / Preview Guard: ZERO mock data */}
      {!usageResult.isNativePlatform ? (
        <section
          data-testid="web-app-usage-notice"
          className="rounded-[24px] hud-glass-panel p-5 sm:p-6 text-center space-y-3.5 border border-sky-500/30 dark:border-[#00E5FF]/25"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-500/12 dark:bg-[#00E5FF]/12 border border-sky-500/35 dark:border-[#00E5FF]/35 flex items-center justify-center text-sky-700 dark:text-[#00E5FF]">
            <Smartphone className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              متاح على تطبيق الأندرويد المثبت فقط
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-[#CBD5E1] font-semibold leading-relaxed max-w-md mx-auto">
              {WIFI_USAGE_WEB_ONLY_MESSAGE_AR}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#9CA8C7] leading-relaxed max-w-md mx-auto">
              لأسباب أمنية في متصفحات الويب، لا يمكن قراءة استهلاك التطبيقات الأخرى إلا عبر إضافة أندرويد الأصلية (NetworkStatsManager) بعد تثبيت التطبيق ومنح إذن الوصول للاستخدام.
            </p>
          </div>
          {onOpenUsageAnalytics && (
            <button
              type="button"
              onClick={onOpenUsageAnalytics}
              className="min-h-[42px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-2 cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>فتح تحليلات استهلاك الكروت</span>
            </button>
          )}
        </section>
      ) : !usageResult.hasPermission ? (
        /* 2. Native Android without Usage Access permission yet */
        <section
          data-testid="missing-usage-stats-permission"
          className="rounded-[24px] hud-glass-panel border border-amber-500/40 dark:border-amber-400/40 p-5 text-center space-y-4"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 dark:bg-amber-500/18 border border-amber-500/40 dark:border-amber-400/45 flex items-center justify-center text-amber-600 dark:text-amber-300">
            <ShieldAlert className="w-6 h-6" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              مطلوب إذن قراءة استهلاك التطبيقات
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
              يحتاج التطبيق إلى إذن «الوصول إلى بيانات الاستخدام» (Usage Access) من إعدادات نظام أندرويد لقراءة استهلاك الواي فاي الفعلي لكل تطبيق بدقة وبدون أي بيانات تقديرية أو وهمية.
            </p>
          </div>

          {effectiveError && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200 inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{effectiveError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              data-testid="wifi-grant-permission-btn"
              disabled={isOpeningSettings}
              onClick={() => void handleGrantPermissionClick()}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>منح إذن قراءة الاستهلاك</span>
            </button>

            <button
              type="button"
              data-testid="wifi-recheck-permission-btn"
              disabled={isLoading}
              onClick={() => void handleRefreshClick()}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl hud-action-tile border border-indigo-500/20 dark:border-white/[0.12] text-xs font-extrabold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
              <span>تحديث بعد التفعيل</span>
            </button>
          </div>
        </section>
      ) : (
        /* 3. Native Android WITH Usage Access permission -> 100% Real Wi-Fi Data */
        <section className="rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-4">
          {/* Top Wi-Fi Summary */}
          <div className="rounded-2xl hud-subpanel p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/15 border border-sky-500/35 dark:border-[#00E5FF]/40 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                <Wifi className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                  إجمالي استهلاك الواي فاي ({filteredApps.length} تطبيق)
                </div>
                <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums">
                  {formatWifiUsageBytes(usageResult.totalBytes)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#00E5FF]">
                <ArrowDown className="w-3.5 h-3.5" />
                <span>التحميل: {formatWifiUsageBytes(usageResult.totalRxBytes)}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-violet-700 dark:text-[#C4B5FD]">
                <ArrowUp className="w-3.5 h-3.5" />
                <span>الرفع: {formatWifiUsageBytes(usageResult.totalTxBytes)}</span>
              </span>
            </div>
          </div>

          {effectiveError && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{effectiveError}</span>
            </div>
          )}

          {/* Search Filter */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-[#9CA8C7] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم التطبيق أو اسم الحزمة..."
              aria-label="بحث في التطبيقات المستهلكة للواي فاي"
              className="w-full h-10 pr-9 pl-3 rounded-xl bg-white dark:bg-black/35 border border-slate-200 dark:border-white/[0.12] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none focus:border-sky-500 dark:focus:border-[#00E5FF]"
            />
          </div>

          {/* Real System Read Notice + Sync Time */}
          <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
            <span className="flex items-center gap-1.5 min-w-0">
              <Info className="w-3.5 h-3.5 text-sky-700 dark:text-[#00E5FF] shrink-0" />
              <span className="truncate">
                قراءة مباشرة لاستهلاك الواي فاي فقط (TYPE_WIFI) من إحصائيات نظام أندرويد.
              </span>
            </span>
            {usageResult.fetchedAtMillis > 0 && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-violet-700 dark:text-[#C4B5FD] shrink-0 tabular-nums">
                <Clock className="w-3 h-3" />
                {new Date(usageResult.fetchedAtMillis).toLocaleTimeString('ar-YE', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          {/* Loading / Empty / Real Per-App Rows */}
          {isLoading ? (
            <div className="rounded-2xl hud-subpanel p-6 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-[#9CA8C7]">
              <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-[#00E5FF]" />
              <span>جاري قراءة استهلاك الواي فاي الحقيقي من النظام...</span>
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="rounded-2xl hud-subpanel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
              لا توجد تطبيقات باستهلاك واي فاي مسجل في هذا النطاق الزمني.
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="apps-usage-rows">
              {filteredApps.map((app) => {
                const barWidth = Math.max(2, Math.min(100, Math.round(app.percentOfTotal)));
                return (
                  <div
                    key={`${app.uid}-${app.packageName}`}
                    data-testid={`app-usage-row-${app.packageName}`}
                    className="rounded-2xl hud-subpanel p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {app.iconDataUrl ? (
                          <img
                            src={app.iconDataUrl}
                            alt={app.appName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-xl shrink-0 bg-slate-100 dark:bg-black/30 object-cover"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/20 border border-violet-400/45 dark:border-[#C084FC]/40 flex items-center justify-center text-xs font-black text-violet-700 dark:text-[#E9D5FF] shrink-0">
                            {app.appName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                            {app.appName}
                          </div>
                          <div
                            dir="ltr"
                            className="text-[10px] font-mono text-slate-500 dark:text-[#7E8BB0] truncate text-right"
                          >
                            {app.packageName}
                          </div>
                        </div>
                      </div>

                      <div className="text-left shrink-0 tabular-nums">
                        <div className="text-xs sm:text-sm font-black text-sky-700 dark:text-[#00E5FF]">
                          {formatWifiUsageBytes(app.totalBytes)}
                        </div>
                        <div className="text-[10px] font-mono font-bold text-violet-700 dark:text-[#C4B5FD]">
                          {app.percentOfTotal}%
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-[#0284C7] to-[#7C3AED] dark:from-[#00E5FF] dark:to-[#8B5CF6]"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#00E5FF]">
                          <ArrowDown className="w-3 h-3" />
                          <span>التحميل: {formatWifiUsageBytes(app.rxBytes)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-violet-700 dark:text-[#C4B5FD]">
                          <ArrowUp className="w-3 h-3" />
                          <span>الرفع: {formatWifiUsageBytes(app.txBytes)}</span>
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-[#7E8BB0]">
                        {app.percentOfTotal}% من الإجمالي
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
