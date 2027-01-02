import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type {
  AppUsagePeriod,
  FirewallStateSnapshot,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  FIREWALL_SMART_PROFILES,
  computeFirewallProfilePlan,
  computeVpnTogglePlan,
  getAppControlBadgeAr,
  isPackageBlockableForVpn,
  resolveAppControlStatus,
  type FirewallProfileId,
} from '../../utils/firewallLogic';
import { SmartFirewallProfilesBar } from './SmartFirewallProfilesBar';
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
import { createTtlMemoryCache } from '../../utils/sectionPreloadLogic';

const wifiUsageStatsCache = createTtlMemoryCache<string, WifiUsageServiceResult>(
  30_000,
  12
);

interface AppDataUsageViewProps {
  period: AppUsagePeriod;
  onSelectPeriod: (period: AppUsagePeriod) => void;
  onRefresh: () => void;
  onOpenUsageAnalytics?: () => void;
  sessionStartMillis?: number | null;
  highlightedPackageName?: string | null;
  embedded?: boolean;
}

const INITIAL_VISIBLE_APPS_COUNT = 10;
const APPS_LOAD_MORE_STEP = 10;

export function AppDataUsageView({
  period,
  onSelectPeriod,
  onRefresh,
  onOpenUsageAnalytics,
  sessionStartMillis = null,
  highlightedPackageName = null,
  embedded = false,
}: AppDataUsageViewProps) {
  const activeFilter: WifiUsageTimeFilter = useMemo(
    () => fromAppUsagePeriod(period),
    [period]
  );

  const cacheKey = `${activeFilter}:${sessionStartMillis ?? 0}`;
  const cachedInitial = wifiUsageStatsCache.get(cacheKey)?.value ?? null;

  const [searchQuery, setSearchQuery] = useState('');
  const [visibleAppsCount, setVisibleAppsCount] = useState(
    INITIAL_VISIBLE_APPS_COUNT
  );
  const [isLoading, setIsLoading] = useState(!cachedInitial);
  const [isOpeningSettings, setIsOpeningSettings] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [firewallState, setFirewallState] = useState<FirewallStateSnapshot>(() =>
    AndroidBridge.getFirewallState()
  );
  const [pendingPkg, setPendingPkg] = useState<string | null>(null);
  const [isStoppingAll, setIsStoppingAll] = useState(false);
  const [activeFirewallProfile, setActiveFirewallProfile] =
    useState<FirewallProfileId | null>(null);
  const [firewallNotice, setFirewallNotice] = useState<string | null>(null);
  const [usageResult, setUsageResult] = useState<WifiUsageServiceResult>(
    () =>
      cachedInitial ?? {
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
      }
  );

  const refreshFirewallState = useCallback(() => {
    const latest = AndroidBridge.getFirewallState();
    setFirewallState(latest);
    if (latest.consentCancelled) {
      setFirewallNotice(
        'تم إلغاء إذن الـ VPN المحلي من النظام — لم يتم إيقاف بيانات أي تطبيق.'
      );
    }
  }, []);

  const loadWifiStats = useCallback(
    async (filterToLoad: WifiUsageTimeFilter, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setIsLoading(true);
      }
      setActionError(null);
      try {
        const result = await fetchRealWifiUsageStats({
          filter: filterToLoad,
          sessionStartMillis,
        });
        setUsageResult(result);
        wifiUsageStatsCache.set(
          `${filterToLoad}:${sessionStartMillis ?? 0}`,
          result
        );
      } catch (err) {
        setActionError(
          err instanceof Error && err.message
            ? err.message
            : 'تعذر قراءة إحصائيات الواي فاي من النظام.'
        );
      } finally {
        refreshFirewallState();
        setIsLoading(false);
      }
    },
    [refreshFirewallState, sessionStartMillis]
  );

  useEffect(() => {
    const hit = wifiUsageStatsCache.get(cacheKey);
    if (hit) {
      setUsageResult(hit.value);
      setIsLoading(false);
      if (!hit.isFresh) {
        void loadWifiStats(activeFilter, { silent: true });
      }
      return;
    }
    void loadWifiStats(activeFilter, { silent: false });
  }, [activeFilter, cacheKey, loadWifiStats]);

  // Reset visible pagination to the first 10 apps when switching period or searching
  useEffect(() => {
    setVisibleAppsCount(INITIAL_VISIBLE_APPS_COUNT);
  }, [activeFilter, searchQuery]);

  // Clear search filter and scroll directly to the alerted app when opened from a notification tap
  useEffect(() => {
    const targetPkg = highlightedPackageName?.trim();
    if (!targetPkg) return;
    if (searchQuery !== '') {
      setSearchQuery('');
      return;
    }
    const idx = usageResult.apps.findIndex((app) => app.packageName === targetPkg);
    if (idx >= INITIAL_VISIBLE_APPS_COUNT) {
      setVisibleAppsCount((prev) => Math.max(prev, idx + 1));
    }
  }, [highlightedPackageName, usageResult.apps, searchQuery]);

  useEffect(() => {
    const targetPkg = highlightedPackageName?.trim();
    if (!targetPkg || isLoading || typeof document === 'undefined') return;
    const escaped = targetPkg.replace(/["\\]/g, '\\$&');
    const rowEl = document.querySelector(
      `[data-testid="app-usage-row-${escaped}"]`
    );
    if (rowEl && typeof rowEl.scrollIntoView === 'function') {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedPackageName, isLoading, usageResult.apps.length, visibleAppsCount]);

  // Auto-refresh permission, Wi-Fi stats, and native VPN firewall state on return or native event
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const hit = wifiUsageStatsCache.get(cacheKey);
        if (hit && hit.isFresh && hit.value.hasPermission) {
          refreshFirewallState();
          return;
        }
        void loadWifiStats(activeFilter, { silent: Boolean(hit) });
      }
    };
    const handleFirewallChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<FirewallStateSnapshot> | undefined>)
        .detail;
      const latest = AndroidBridge.getFirewallState();
      const merged: FirewallStateSnapshot =
        detail && typeof detail === 'object'
          ? {
              ...latest,
              ...detail,
              blockedPackages: Array.isArray(detail.blockedPackages)
                ? detail.blockedPackages.filter(
                    (pkg): pkg is string =>
                      typeof pkg === 'string' && pkg.trim().length > 0
                  )
                : latest.blockedPackages,
            }
          : latest;
      setFirewallState(merged);
      setPendingPkg(null);
      if (merged.consentCancelled) {
        setFirewallNotice(
          'تم إلغاء إذن الـ VPN المحلي من النظام — لم يتم إيقاف بيانات أي تطبيق.'
        );
      } else {
        setFirewallNotice((prev) =>
          prev && prev.includes('VPN') ? null : prev
        );
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('nitro:firewall-changed', handleFirewallChanged);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('nitro:firewall-changed', handleFirewallChanged);
    };
  }, [activeFilter, cacheKey, loadWifiStats, refreshFirewallState]);

  const filteredApps = useMemo(
    () => filterWifiUsageApps(usageResult.apps, searchQuery),
    [usageResult.apps, searchQuery]
  );

  const visibleApps = useMemo(
    () => filteredApps.slice(0, visibleAppsCount),
    [filteredApps, visibleAppsCount]
  );
  const remainingAppsCount = Math.max(0, filteredApps.length - visibleApps.length);
  const canCollapseApps = visibleApps.length > INITIAL_VISIBLE_APPS_COUNT;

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

  function handleToggleAppFirewall(packageName: string, currentlyBlocked: boolean) {
    if (pendingPkg || isStoppingAll) return;
    if (!firewallState.supported || !isPackageBlockableForVpn(packageName)) return;

    const nextBlock = !currentlyBlocked;
    const plan = computeVpnTogglePlan({
      snapshot: firewallState,
      packageName,
      block: nextBlock,
    });

    AndroidBridge.haptic(nextBlock ? 'medium' : 'light');
    setFirewallNotice(null);
    setPendingPkg(packageName);

    try {
      const applied = AndroidBridge.setPackageInternetBlocked(packageName, nextBlock);
      const latest = AndroidBridge.getFirewallState();
      setFirewallState(latest);

      if (!applied) {
        if (plan.requiresVpnConsent || !latest.vpnPermissionGranted) {
          setFirewallNotice(
            'يرجى الموافقة على إنشاء اتصال الـ VPN المحلي في نافذة أندرويد لتفعيل إيقاف بيانات التطبيق.'
          );
        } else {
          setFirewallNotice('تعذر تطبيق تغيير إيقاف البيانات على هذا التطبيق.');
        }
      } else if (latest.consentCancelled) {
        setFirewallNotice(
          'تم إلغاء إذن الـ VPN المحلي من النظام — لم يتم إيقاف بيانات أي تطبيق.'
        );
      }
    } finally {
      setPendingPkg(null);
    }
  }

  function handleStopAllFirewall() {
    if (isStoppingAll || pendingPkg || !firewallState.supported) return;
    AndroidBridge.haptic('light');
    setIsStoppingAll(true);
    setFirewallNotice(null);
    try {
      const stopped = AndroidBridge.stopFirewallVpnService();
      const latest = AndroidBridge.getFirewallState();
      setFirewallState(latest);
      setActiveFirewallProfile('allow-all');
      if (!stopped) {
        setFirewallNotice('تعذر إيقاف الجدار الناري المحلي حالياً.');
      }
    } finally {
      setIsStoppingAll(false);
    }
  }

  function handleApplySmartProfile(profileId: FirewallProfileId) {
    if (isStoppingAll || pendingPkg || !firewallState.supported) return;
    if (profileId === 'allow-all') {
      handleStopAllFirewall();
      return;
    }

    const plan = computeFirewallProfilePlan({
      profileId,
      availablePackages: usageResult.apps.map((app) => app.packageName),
      currentBlockedPackages: firewallState.blockedPackages,
    });
    const profileMeta = FIREWALL_SMART_PROFILES.find((p) => p.id === profileId);

    if (plan.matchedCount === 0) {
      setFirewallNotice(
        `لم يتم رصد تطبيقات مطابقة لملف «${profileMeta?.titleAr || profileId}» في هذه الفترة.`
      );
      return;
    }

    AndroidBridge.haptic('medium');
    setIsStoppingAll(true);
    setFirewallNotice(null);
    try {
      for (const pkg of plan.toUnblock) {
        AndroidBridge.setPackageInternetBlocked(pkg, false);
      }
      let blockedApplied = 0;
      for (const pkg of plan.toBlock) {
        const ok = AndroidBridge.setPackageInternetBlocked(pkg, true);
        if (ok) blockedApplied += 1;
      }
      const latest = AndroidBridge.getFirewallState();
      setFirewallState(latest);
      setActiveFirewallProfile(profileId);
      if (latest.consentCancelled) {
        setFirewallNotice(
          'تم إلغاء إذن الـ VPN المحلي من النظام — لم يتم تطبيق ملف الجدار الناري.'
        );
      } else if (!latest.vpnPermissionGranted && plan.toBlock.length > 0 && blockedApplied === 0) {
        setFirewallNotice(
          'يرجى الموافقة على اتصال الـ VPN المحلي في نافذة أندرويد لتطبيق ملف الجدار الناري.'
        );
      } else {
        setFirewallNotice(
          `تم تطبيق ملف «${profileMeta?.titleAr || profileId}» (${plan.matchedCount} تطبيق محظور عبر VPN محلي).`
        );
      }
    } finally {
      setIsStoppingAll(false);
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
            قراءة الاستهلاك الفعلي لشبكة Wi-Fi مباشرة من نظام الأندرويد والتحكم ببياناتها
          </p>
        </div>

        <button
          type="button"
          data-testid="wifi-usage-refresh-btn"
          aria-label="تحديث بيانات استهلاك الواي فاي"
          disabled={isLoading}
          onClick={() => void handleRefreshClick()}
          className="w-11 h-11 rounded-xl bg-slate-200/70 dark:bg-white/[0.06] border border-slate-300/70 dark:border-[var(--border-container)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)] hover:text-slate-900 dark:hover:text-[#E9D5FF] transition-colors cursor-pointer shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Real Time Window Filters: منذ بدء الجلسة / اليوم / آخر 7 أيام / آخر 30 يوماً */}
      <div
        role="tablist"
        aria-label="النطاق الزمني لاستهلاك الواي فاي"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl nn-surface-midnight"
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
                  ? 'bg-purple-600 text-white dark:bg-[rgba(139,92,246,0.22)] dark:text-[#E9D5FF] border border-purple-500/45 dark:border-[rgba(192,132,252,0.40)] dark:shadow-[inset_0_1px_0_rgba(216,180,254,0.22)]'
                  : 'text-slate-600 dark:text-[#8E9BB0] hover:text-slate-900 dark:hover:text-[#F4F7FB] border border-transparent'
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
          className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-5 sm:p-6 text-center space-y-3.5"
        >
          <div className="nn-hairline-top-cyan" />
          <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-500/12 dark:bg-[image:var(--icon-box-bg)] border border-purple-500/35 dark:border-[var(--border-accent-strong)] dark:shadow-[0_0_22px_var(--container-glow-icon)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)]">
            <Smartphone className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB]">
              متاح على تطبيق الأندرويد المثبت فقط
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-[#CBD5E1] font-semibold leading-relaxed max-w-md mx-auto">
              {WIFI_USAGE_WEB_ONLY_MESSAGE_AR}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8E9BB0] leading-relaxed max-w-md mx-auto">
              لأسباب أمنية في متصفحات الويب، لا يمكن قراءة استهلاك التطبيقات أو إيقاف بياناتها عبر الجدار الناري المحلي إلا داخل تطبيق أندرويد الأصلي (NetworkStatsManager + VpnService).
            </p>
          </div>
          {!embedded && onOpenUsageAnalytics && (
            <button
              type="button"
              onClick={onOpenUsageAnalytics}
              className="min-h-[42px] px-4 rounded-xl nn-btn-primary text-xs font-black inline-flex items-center gap-2 cursor-pointer"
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
          className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-5 text-center space-y-4"
        >
          <div className="nn-hairline-top-cyan" />
          <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-500/12 dark:bg-[image:var(--icon-box-bg)] border border-purple-500/35 dark:border-[var(--border-accent-strong)] dark:shadow-[0_0_22px_var(--container-glow-icon)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)]">
            <ShieldAlert className="w-6 h-6" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB]">
              مطلوب إذن قراءة استهلاك التطبيقات
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#8E9BB0] leading-relaxed">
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
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl nn-btn-primary text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>منح إذن قراءة الاستهلاك</span>
            </button>

            <button
              type="button"
              data-testid="wifi-recheck-permission-btn"
              disabled={isLoading}
              onClick={() => void handleRefreshClick()}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl nn-btn-secondary text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
              <span>تحديث بعد التفعيل</span>
            </button>
          </div>
        </section>
      ) : (
        /* 3. Native Android WITH Usage Access permission -> 100% Real Wi-Fi Data + Real VpnService Firewall */
        <section className="relative overflow-hidden rounded-[26px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-4">
          <div className="nn-hairline-top-cyan" />
          {/* Top Wi-Fi Summary */}
          <div className="rounded-2xl nn-surface-midnight p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-purple-500/12 dark:bg-[image:var(--icon-box-bg)] border border-purple-500/35 dark:border-[var(--border-accent-strong)] dark:shadow-[0_0_18px_var(--container-glow-icon)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)] shrink-0">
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
              <span className="inline-flex items-center gap-1 text-purple-700 dark:text-[var(--text-accent-light)]">
                <ArrowDown className="w-3.5 h-3.5 text-purple-600 dark:text-[var(--icon-accent)]" />
                <span>التحميل: {formatWifiUsageBytes(usageResult.totalRxBytes)}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-[#CBD5E1]">
                <ArrowUp className="w-3.5 h-3.5" />
                <span>الرفع: {formatWifiUsageBytes(usageResult.totalTxBytes)}</span>
              </span>
            </div>
          </div>

          {/* Active Local VPN Firewall Banner */}
          {firewallState.supported &&
            firewallState.vpnActive &&
            firewallState.blockedCount > 0 && (
              <div
                data-testid="firewall-active-banner"
                className="rounded-2xl bg-purple-500/10 dark:bg-[var(--container-tint-bg)] border border-purple-500/30 dark:border-[var(--border-container-hover)] p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-[image:var(--icon-box-bg)] border border-purple-500/30 dark:border-[var(--border-accent-strong)] flex items-center justify-center text-purple-700 dark:text-[var(--icon-accent)] shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      <span>الجدار الناري المحلي نشط ({firewallState.blockedCount} موقوف)</span>
                    </div>
                    <div className="text-[11px] text-slate-700 dark:text-[#CBD5E1]">
                      يتم حجب بيانات التطبيقات المحددة عبر VPN محلي على الجهاز دون التأثير على بقية التطبيقات
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="firewall-stop-all-btn"
                  disabled={isStoppingAll}
                  onClick={handleStopAllFirewall}
                  className="min-h-[40px] px-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 dark:bg-[rgba(139,92,246,0.26)] dark:hover:bg-[rgba(168,85,247,0.34)] border border-purple-500/40 dark:border-[var(--border-accent-strong)] text-white dark:text-[#E9D5FF] text-xs font-black whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {isStoppingAll ? 'جاري الإيقاف...' : 'إيقاف الحظر للكل'}
                </button>
              </div>
            )}

          {/* Another VPN Active Honest Warning */}
          {firewallState.supported &&
            firewallState.anotherVpnActive &&
            !firewallState.vpnActive && (
              <div
                data-testid="firewall-another-vpn-warning"
                className="rounded-xl bg-amber-500/12 border border-amber-500/40 px-3 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  يوجد تطبيق VPN آخر نشط على الجهاز. تفعيل إيقاف البيانات سيستبدل اتصال VPN الحالي بجدار نيترو المحلي.
                </span>
              </div>
            )}

          {firewallNotice && (
            <div
              data-testid="firewall-notice-banner"
              className="rounded-xl bg-purple-500/12 border border-purple-500/35 dark:border-[var(--border-container-hover)] px-3 py-2.5 text-xs font-bold text-purple-800 dark:text-[var(--text-accent-light)] flex items-start gap-2"
            >
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-purple-600 dark:text-[var(--icon-accent)]" />
              <span>{firewallNotice}</span>
            </div>
          )}

          {effectiveError && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{effectiveError}</span>
            </div>
          )}

          {/* One-Tap Smart Firewall Profiles */}
          {firewallState.supported && usageResult.apps.length > 0 && (
            <SmartFirewallProfilesBar
              activeProfileId={activeFirewallProfile}
              isBusy={isStoppingAll || Boolean(pendingPkg)}
              onSelectProfile={handleApplySmartProfile}
            />
          )}

          {/* Search Filter */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-[#8E9BB0] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم التطبيق أو اسم الحزمة..."
              aria-label="بحث في التطبيقات المستهلكة للواي فاي"
              className="w-full h-10 pr-9 pl-3 rounded-xl nn-input-shell text-xs text-slate-900 dark:text-[#F4F7FB] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
            />
          </div>

          {/* Real System Read Notice + Sync Time */}
          <div className="rounded-xl bg-[#E6ECF4] dark:bg-[var(--container-tint-bg)] border border-white/60 dark:border-[var(--border-container)] shadow-[var(--neu-inset-sm)] px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-[#8E9BB0]">
            <span className="flex items-center gap-1.5 min-w-0">
              <Info className="w-3.5 h-3.5 text-purple-700 dark:text-[var(--icon-accent)] drop-shadow-[0_0_6px_rgba(192,132,252,0.45)] shrink-0" />
              <span className="truncate">
                قراءة مباشرة لاستهلاك الواي فاي فقط (TYPE_WIFI) من إحصائيات نظام أندرويد.
              </span>
            </span>
            {usageResult.fetchedAtMillis > 0 && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600 dark:text-[#CBD5E1] shrink-0 tabular-nums">
                <Clock className="w-3 h-3" />
                {new Intl.DateTimeFormat('ar-YE', {
                  numberingSystem: 'latn',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(usageResult.fetchedAtMillis))}
              </span>
            )}
          </div>

          {/* Loading / Empty / Real Per-App Rows */}
          {isLoading ? (
            <div className="rounded-2xl nn-surface-midnight p-6 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-[#8E9BB0]">
              <Loader2 className="w-5 h-5 animate-spin text-purple-600 dark:text-[var(--icon-accent)]" />
              <span>جاري قراءة استهلاك الواي فاي الحقيقي من النظام...</span>
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="rounded-2xl nn-surface-midnight p-6 text-center text-xs text-slate-600 dark:text-[#8E9BB0]">
              لا توجد تطبيقات باستهلاك واي فاي مسجل في هذا النطاق الزمني.
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="apps-usage-rows">
              {visibleApps.map((app) => {
                const barWidth = Math.max(2, Math.min(100, Math.round(app.percentOfTotal)));
                const isBlockable = isPackageBlockableForVpn(app.packageName);
                const controlStatus = resolveAppControlStatus({
                  packageName: app.packageName,
                  blockedPackages: firewallState.blockedPackages,
                  isBackgroundRestrictedSystem: false,
                });
                const isBlocked = controlStatus === 'vpn-blocked';
                const statusBadge = getAppControlBadgeAr(controlStatus);
                const isRowBusy = pendingPkg === app.packageName;
                const isAlertHighlighted =
                  Boolean(highlightedPackageName) &&
                  app.packageName === highlightedPackageName;

                return (
                  <div
                    key={`${app.uid}-${app.packageName}`}
                    data-testid={`app-usage-row-${app.packageName}`}
                    data-highlighted={isAlertHighlighted ? 'true' : undefined}
                    className={`rounded-2xl nn-surface-midnight p-3 space-y-2 border transition-colors ${
                      isAlertHighlighted
                        ? 'border-purple-500/70 dark:border-[var(--border-accent-strong)]'
                        : isBlocked
                        ? 'border-rose-500/45 dark:border-rose-400/45'
                        : 'border-transparent'
                    }`}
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
                          <div className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-[image:var(--icon-box-bg)] border border-purple-500/35 dark:border-[var(--border-accent-strong)] flex items-center justify-center text-xs font-black text-purple-700 dark:text-[var(--text-accent-light)] shrink-0">
                            {app.appName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                              {app.appName}
                            </span>
                            {isAlertHighlighted && !isBlocked && (
                              <span
                                data-testid={`app-alert-highlight-${app.packageName}`}
                                className="text-[10px] font-black text-purple-700 dark:text-[var(--text-accent-light)] whitespace-nowrap shrink-0"
                              >
                                • استهلاك مرتفع
                              </span>
                            )}
                            {isBlocked && (
                              <span
                                data-testid={`app-firewall-status-${app.packageName}`}
                                className="text-[10px] font-black text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
                              >
                                • {statusBadge.labelAr}
                              </span>
                            )}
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
                        <div className="text-xs sm:text-sm font-black text-purple-700 dark:text-[var(--text-accent-light)]">
                          {formatWifiUsageBytes(app.totalBytes)}
                        </div>
                        <div className="text-[10px] font-mono font-bold text-slate-500 dark:text-[#CBD5E1]">
                          {app.percentOfTotal}%
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-1.5 nn-meter-track">
                      <div
                        className={`h-full rounded-full ${
                          isBlocked
                            ? 'bg-rose-500 dark:bg-rose-400'
                            : 'nn-meter-fill-cyan'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-[#8E9BB0] tabular-nums">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 text-purple-700 dark:text-[var(--text-accent-light)]">
                          <ArrowDown className="w-3 h-3 text-purple-600 dark:text-[var(--icon-accent)]" />
                          <span>التحميل: {formatWifiUsageBytes(app.rxBytes)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-[#CBD5E1]">
                          <ArrowUp className="w-3 h-3" />
                          <span>الرفع: {formatWifiUsageBytes(app.txBytes)}</span>
                        </span>
                      </div>

                      {!isBlockable ? (
                        <span
                          data-testid={`app-firewall-system-${app.packageName}`}
                          className="text-[10.5px] font-bold text-slate-500 dark:text-[#7E8BB0] whitespace-nowrap"
                        >
                          حزمة نظام أساسية
                        </span>
                      ) : firewallState.supported ? (
                        <button
                          type="button"
                          data-testid={`app-firewall-toggle-${app.packageName}`}
                          disabled={isRowBusy || isStoppingAll}
                          aria-pressed={isBlocked}
                          onClick={() =>
                            handleToggleAppFirewall(app.packageName, isBlocked)
                          }
                          className={`min-h-[40px] px-3 rounded-xl text-[11px] font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors cursor-pointer disabled:opacity-60 ${
                            isBlocked
                              ? 'bg-purple-500/12 hover:bg-purple-500/20 dark:bg-[rgba(139,92,246,0.20)] dark:hover:bg-[rgba(168,85,247,0.28)] border-purple-500/40 dark:border-[var(--border-accent-strong)] text-purple-700 dark:text-[var(--text-accent-light)]'
                              : 'bg-rose-500/12 hover:bg-rose-500/20 dark:bg-rose-500/16 dark:hover:bg-rose-500/26 border-rose-500/40 text-rose-700 dark:text-rose-200'
                          }`}
                        >
                          {isRowBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : isBlocked ? (
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Ban className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {isBlocked ? 'تشغيل البيانات' : 'إيقاف البيانات'}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {(remainingAppsCount > 0 || canCollapseApps) && (
                <div className="pt-1.5 flex items-center justify-center gap-2 flex-wrap">
                  {remainingAppsCount > 0 && (
                    <button
                      type="button"
                      data-testid="apps-usage-show-more-btn"
                      onClick={() => {
                        AndroidBridge.haptic('light');
                        setVisibleAppsCount((prev) => prev + APPS_LOAD_MORE_STEP);
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl nn-btn-secondary text-xs font-black text-purple-700 dark:text-[var(--text-accent-light)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4 shrink-0" />
                      <span>
                        عرض المزيد ({remainingAppsCount} متبقي)
                      </span>
                    </button>
                  )}

                  {canCollapseApps && (
                    <button
                      type="button"
                      data-testid="apps-usage-show-less-btn"
                      onClick={() => {
                        AndroidBridge.haptic('light');
                        setVisibleAppsCount(INITIAL_VISIBLE_APPS_COUNT);
                      }}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl nn-btn-secondary text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ChevronUp className="w-4 h-4 shrink-0" />
                      <span>عرض أول 10 فقط</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

