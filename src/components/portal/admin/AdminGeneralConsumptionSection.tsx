import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Download,
  RefreshCw,
  Smartphone,
  Users,
} from 'lucide-react';
import type {
  AdminCustomerRecord,
  AdminLocalCustomerAppUsageRecord,
  CustomerAppUsagePeriodKey,
} from '../../../types/nitroFeatures';
import {
  fetchAndPurgeCustomerAppUsageFromCloud,
  loadAllLocalCustomerAppUsageRecords,
} from '../../../services/customerAppUsageService';
import {
  aggregateGeneralAppConsumption,
  formatSnapshotTimestampAr,
} from '../../../utils/customerAppUsageLogic';
import { isAdminAccountRecord } from '../../../utils/adminHubLogic';
import { toArabicBytes } from '../../../utils/hotspotLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface AdminGeneralConsumptionSectionProps {
  customers: AdminCustomerRecord[];
  onSummaryChange?: (summary: { appsCount: number; customersCount: number }) => void;
}

function rankBadgeClass(rank: number): string {
  if (rank === 1) {
    return 'bg-amber-500/18 dark:bg-[#D4B274]/22 border-amber-500/45 dark:border-[#D4B274]/50 text-amber-800 dark:text-[#F0D9A8]';
  }
  if (rank === 2) {
    return 'bg-slate-400/18 dark:bg-slate-300/16 border-slate-400/45 dark:border-white/25 text-slate-800 dark:text-slate-100';
  }
  if (rank === 3) {
    return 'bg-orange-500/15 dark:bg-orange-400/18 border-orange-500/40 dark:border-orange-300/40 text-orange-800 dark:text-orange-200';
  }
  return 'bg-[#E4EBF4] dark:bg-[#151822] border-white/75 dark:border-white/[0.08] text-[#475569] dark:text-[#9AA5BC]';
}

export function AdminGeneralConsumptionSection({
  customers,
  onSummaryChange,
}: AdminGeneralConsumptionSectionProps) {
  const [period, setPeriod] = useState<CustomerAppUsagePeriodKey>('last7Days');
  const [recordsMap, setRecordsMap] = useState<
    Record<string, AdminLocalCustomerAppUsageRecord>
  >({});
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [lastUpdatedMillis, setLastUpdatedMillis] = useState<number | null>(null);

  const eligibleCustomers = useMemo(
    () => customers.filter((c) => !c.isDeleted && !isAdminAccountRecord(c)),
    [customers]
  );

  const excludedUids = useMemo(() => {
    const set = new Set<string>();
    for (const c of customers) {
      if (c.isDeleted || isAdminAccountRecord(c)) {
        set.add(c.uid);
      }
    }
    return set;
  }, [customers]);

  const customersByUid = useMemo(() => {
    const map = new Map<string, { fullName?: string }>();
    for (const c of eligibleCustomers) {
      map.set(c.uid, { fullName: c.fullName });
    }
    return map;
  }, [eligibleCustomers]);

  const loadLocalRecords = useCallback(async () => {
    try {
      const map = await loadAllLocalCustomerAppUsageRecords();
      setRecordsMap(map);
      let newest = 0;
      for (const rec of Object.values(map)) {
        const ts = rec.fetchedAtMillis || rec.capturedAtMillis || 0;
        if (ts > newest) newest = ts;
      }
      setLastUpdatedMillis(newest > 0 ? newest : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLocalRecords();
  }, [loadLocalRecords]);

  const handleSyncAndRefresh = useCallback(
    async (silent = false) => {
      if (syncing) return;
      if (!silent) {
        AndroidBridge.haptic('light');
      }
      setSyncing(true);
      if (!silent) {
        setSyncNotice(null);
      }

      try {
        let fetchedCount = 0;
        const isOnline =
          typeof navigator === 'undefined' ? true : navigator.onLine !== false;

        if (isOnline && eligibleCustomers.length > 0) {
          // Safely fetch any waiting cloud app-usage snapshots (commits locally first!)
          const batchTargets = eligibleCustomers.slice(0, 60);
          for (let i = 0; i < batchTargets.length; i += 4) {
            const chunk = batchTargets.slice(i, i + 4);
            const results = await Promise.allSettled(
              chunk.map((cust) =>
                fetchAndPurgeCustomerAppUsageFromCloud({
                  uid: cust.uid,
                  customerName: cust.fullName || 'مشترك نيترو',
                  customerPhone: cust.phone || '',
                })
              )
            );
            for (const res of results) {
              if (
                res.status === 'fulfilled' &&
                (res.value.status === 'FETCHED_AND_PURGED' ||
                  res.value.status === 'FETCHED_LOCAL_DELETE_PENDING')
              ) {
                fetchedCount += 1;
              }
            }
          }
        }

        await loadLocalRecords();
        if (!silent) {
          if (!isOnline) {
            setSyncNotice('تم تحديث الترتيب من البيانات المحفوظة محلياً (غير متصل بالإنترنت).');
          } else if (fetchedCount > 0) {
            setSyncNotice(`تم جلب ${fetchedCount} تقرير جديد من العملاء وتحديث الترتيب.`);
          } else {
            setSyncNotice('تم تحديث الترتيب من أحدث تقارير العملاء المتوفرة.');
          }
        } else if (fetchedCount > 0) {
          setSyncNotice(`تم جلب ${fetchedCount} تقرير جديد تلقائياً وتحديث الترتيب.`);
        }
      } catch {
        if (!silent) {
          setSyncNotice('تعذر إتمام السحب السحابي حالياً، تم عرض آخر بيانات محفوظة محلياً.');
        }
      } finally {
        setSyncing(false);
      }
    },
    [eligibleCustomers, loadLocalRecords, syncing]
  );

  // Automatic silent pull on section open, network reconnect, and app resume (throttled to 30s)
  useEffect(() => {
    if (eligibleCustomers.length === 0) return;
    let lastAutoPullMs = 0;
    const triggerAutoPull = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (now - lastAutoPullMs < 30_000) return;
      lastAutoPullMs = now;
      void handleSyncAndRefresh(true);
    };

    const initialTimer = window.setTimeout(triggerAutoPull, 300);
    const onOnline = () => triggerAutoPull();
    const onNetworkChange = (event: Event) => {
      const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
      if (online !== false) triggerAutoPull();
    };
    const onResume = () => {
      if (document.visibilityState === 'visible') triggerAutoPull();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('nitro:network-change', onNetworkChange);
    window.addEventListener('nitro:app-resume', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.clearTimeout(initialTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
      window.removeEventListener('nitro:app-resume', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibleCustomers.length]);

  const summary = useMemo(
    () =>
      aggregateGeneralAppConsumption({
        records: Object.values(recordsMap),
        period,
        excludedUids,
        customersByUid,
        limit: 10,
      }),
    [recordsMap, period, excludedUids, customersByUid]
  );

  useEffect(() => {
    onSummaryChange?.({
      appsCount: summary.topApps.length,
      customersCount: summary.reportingCustomersCount,
    });
  }, [onSummaryChange, summary.topApps.length, summary.reportingCustomersCount]);

  const maxAppBytes = summary.topApps[0]?.totalBytes ?? 1;

  return (
    <div
      className="space-y-3.5"
      data-testid="admin-general-consumption-section"
      dir="rtl"
    >
      {/* Header Panel */}
      <div className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 space-y-3.5 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-cyan" />

        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <span className="nn-eyebrow text-[9.5px] text-purple-700 dark:text-[#C084FC] block">
              GENERAL APP CONSUMPTION
            </span>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA]">
                الاستهلاك العام
              </h3>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC]">
              ترتيب أكثر 10 تطبيقات استهلاكاً من تقارير أجهزة العملاء عبر Wi-Fi
            </p>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncAndRefresh()}
            data-testid="general-consumption-refresh-btn"
            className="min-h-[38px] px-3 rounded-xl bg-[#EEF2F8] hover:bg-[#E4EBF4] dark:bg-[#202431] dark:hover:bg-[#262B3A] border border-white/80 dark:border-white/[0.08] shadow-[3px_3px_7px_rgba(155,168,188,0.34),-3px_-3px_7px_rgba(255,255,255,0.86)] dark:shadow-[3px_3px_8px_rgba(10,12,18,0.62)] text-[11px] font-black text-[#1E2433] dark:text-[#F4F6FA] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-all shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#7C3AED] dark:text-[#C084FC] ${
                syncing ? 'animate-spin' : ''
              }`}
            />
            <span>{syncing ? 'جاري التحديث...' : 'تحديث وجلب'}</span>
          </button>
        </div>

        {/* Period Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="فترة الاستهلاك العام"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#E4EBF4] dark:bg-[#151822] border border-white/65 dark:border-white/[0.06]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'last7Days'}
              data-testid="general-consumption-period-7d"
              onClick={() => {
                AndroidBridge.haptic('light');
                setPeriod('last7Days');
              }}
              className={`h-8 px-3 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                period === 'last7Days'
                  ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] dark:from-[#C084FC] dark:to-[#A855F7] text-white dark:text-[#151822] shadow-sm'
                  : 'text-slate-600 dark:text-[#9AA5BC] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              آخر 7 أيام
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'today'}
              data-testid="general-consumption-period-today"
              onClick={() => {
                AndroidBridge.haptic('light');
                setPeriod('today');
              }}
              className={`h-8 px-3 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                period === 'today'
                  ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] dark:from-[#C084FC] dark:to-[#A855F7] text-white dark:text-[#151822] shadow-sm'
                  : 'text-slate-600 dark:text-[#9AA5BC] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              اليوم
            </button>
          </div>

          {lastUpdatedMillis && (
            <span className="text-[10.5px] font-bold text-slate-500 dark:text-[#9AA5BC]">
              آخر تقرير: {formatSnapshotTimestampAr(lastUpdatedMillis)}
            </span>
          )}
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-[#E4EBF4]/85 dark:bg-[#151822]/90 border border-white/70 dark:border-white/[0.06] p-2.5 space-y-0.5">
            <div className="text-[10px] font-bold text-slate-500 dark:text-[#9AA5BC]">
              إجمالي الاستهلاك
            </div>
            <div
              dir="ltr"
              data-testid="general-consumption-total-bytes"
              className="text-xs sm:text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white text-right truncate"
            >
              {toArabicBytes(summary.totalBytes)}
            </div>
          </div>

          <div className="rounded-2xl bg-[#E4EBF4]/85 dark:bg-[#151822]/90 border border-white/70 dark:border-white/[0.06] p-2.5 space-y-0.5">
            <div className="text-[10px] font-bold text-slate-500 dark:text-[#9AA5BC] inline-flex items-center gap-1">
              <Download className="w-3 h-3 text-[#7C3AED] dark:text-[#C084FC]" />
              <span>عدد التطبيقات</span>
            </div>
            <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-purple-700 dark:text-[#C084FC]">
              {summary.topApps.length} / 10
            </div>
          </div>

          <div className="rounded-2xl bg-[#E4EBF4]/85 dark:bg-[#151822]/90 border border-white/70 dark:border-white/[0.06] p-2.5 space-y-0.5">
            <div className="text-[10px] font-bold text-slate-500 dark:text-[#9AA5BC] inline-flex items-center gap-1">
              <Users className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
              <span>العملاء</span>
            </div>
            <div
              data-testid="general-consumption-customers-count"
              className="text-xs sm:text-sm font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300"
            >
              {summary.reportingCustomersCount} عميل
            </div>
          </div>
        </div>

        {syncNotice && (
          <div
            role="status"
            className="rounded-xl bg-purple-500/10 dark:bg-[#C084FC]/12 border border-purple-500/30 dark:border-[#C084FC]/35 px-3 py-2 text-[11px] font-bold text-purple-800 dark:text-[#E9D5FF]"
          >
            {syncNotice}
          </div>
        )}
      </div>

      {/* Top 10 Ranked Apps List */}
      {loading ? (
        <div className="rounded-[22px] hud-glass-panel nn-surface-smoked p-6 text-center text-xs font-bold text-slate-500 dark:text-[#9AA5BC]">
          جاري قراءة تقارير استهلاك التطبيقات...
        </div>
      ) : summary.topApps.length === 0 ? (
        <div
          data-testid="general-consumption-empty-state"
          className="rounded-[22px] hud-glass-panel nn-surface-smoked p-7 text-center space-y-2"
        >
          <Smartphone className="w-8 h-8 mx-auto text-[#7C3AED] dark:text-[#C084FC] opacity-75" />
          <div className="text-sm font-black text-slate-900 dark:text-white">
            لا توجد تقارير استهلاك تطبيقات متوفرة حالياً
          </div>
          <p className="text-xs text-slate-600 dark:text-[#9AA5BC] leading-relaxed max-w-sm mx-auto">
            تظهر هنا أكثر 10 تطبيقات استهلاكاً فور جلب تقارير أجهزة العملاء من زر «تحديث وجلب» أعلاه أو من ملف كل عميل داخل قسم العملاء.
          </p>
        </div>
      ) : (
        <ol
          data-testid="general-consumption-top10-list"
          className="space-y-2.5"
        >
          {summary.topApps.map((app, index) => {
            const rank = index + 1;
            const barWidthPct = Math.max(
              6,
              Math.min(100, Math.round((app.totalBytes / Math.max(1, maxAppBytes)) * 100))
            );
            return (
              <li
                key={app.key}
                data-testid={`general-consumption-app-rank-${rank}`}
                className="rounded-[20px] hud-glass-panel nn-surface-midnight p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className={`w-8 h-8 rounded-xl border font-mono tabular-nums text-xs font-black flex items-center justify-center shrink-0 ${rankBadgeClass(
                        rank
                      )}`}
                    >
                      #{rank}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                        {app.appName}
                      </div>
                      <div
                        dir="ltr"
                        className="text-[10px] font-mono text-slate-500 dark:text-[#9AA5BC] truncate text-right"
                      >
                        {app.packageName}
                      </div>
                    </div>
                  </div>

                  <div className="text-left shrink-0 space-y-0.5">
                    <div
                      dir="ltr"
                      className="text-xs sm:text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white"
                    >
                      {toArabicBytes(app.totalBytes)}
                    </div>
                    <div className="text-[10.5px] font-extrabold font-mono tabular-nums text-[#7C3AED] dark:text-[#C084FC]">
                      {app.sharePercent}%
                    </div>
                  </div>
                </div>

                {/* Proportional Share Bar */}
                <div className="w-full h-2 rounded-full bg-[#E4EBF4] dark:bg-[#151822] overflow-hidden shadow-[inset_1px_1px_3px_rgba(148,163,184,0.3)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.55)]">
                  <div
                    style={{ width: `${barWidthPct}%` }}
                    className={`h-full rounded-full transition-all duration-300 ${
                      rank === 1
                        ? 'bg-gradient-to-l from-amber-500 to-purple-600 dark:from-[#E8CFA0] dark:to-[#C084FC]'
                        : 'bg-gradient-to-l from-[#7C3AED] to-[#A78BFA] dark:from-[#C084FC] dark:to-[#8B5CF6]'
                    }`}
                  />
                </div>

                {/* Metadata Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-bold text-slate-600 dark:text-[#9AA5BC]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3 h-3 text-[#7C3AED] dark:text-[#C084FC]" />
                      {app.customersCount} عميل
                    </span>
                    <span className="inline-flex items-center gap-1" dir="ltr">
                      <ArrowDown className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      {toArabicBytes(app.totalRxBytes)}
                    </span>
                    <span className="inline-flex items-center gap-1" dir="ltr">
                      <ArrowUp className="w-3 h-3 text-amber-600 dark:text-amber-300" />
                      {toArabicBytes(app.totalTxBytes)}
                    </span>
                  </div>

                  <span className="text-slate-700 dark:text-slate-200 truncate max-w-[200px]">
                    الأعلى: {app.topCustomerName}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
