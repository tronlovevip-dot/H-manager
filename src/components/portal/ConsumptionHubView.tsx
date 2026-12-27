import { useEffect, useState } from 'react';
import { BarChart3, CreditCard, Lock, Smartphone } from 'lucide-react';
import type { PackageItem } from '../../types/hotspot';
import type {
  AppUsagePeriod,
  DailyUsagePoint,
  UsagePeriodFilter,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  getNitroLockedSectionLabelAr,
  type NitroSectionLockPolicy,
} from '../../utils/networkGuardLogic';
import { AppDataUsageView } from './AppDataUsageView';
import { NitroNetworkSectionLockCard } from './NitroNetworkSectionLockCard';
import { UsageAnalyticsView } from './UsageAnalyticsView';

export type ConsumptionHubSubTab = 'all' | 'apps' | 'cards';

interface ConsumptionHubViewProps {
  appUsagePeriod: AppUsagePeriod;
  onSelectAppUsagePeriod: (period: AppUsagePeriod) => void;
  sessionStartMillis?: number | null;
  records: DailyUsagePoint[];
  usedVouchers: UsedVoucherRecord[];
  voucherSessions: UsedVoucherSessionRecord[];
  packages?: PackageItem[];
  selectedUsagePeriod: UsagePeriodFilter;
  onSelectUsagePeriod: (period: UsagePeriodFilter) => void;
  activeVoucherCode: string;
  remainingBytes: number;
  remainingTimeSeconds: number;
  hasDataQuota?: boolean;
  hasTimeLimit?: boolean;
  onRefresh: () => void;
  onAutoRefresh?: () => void;
  isRefreshing?: boolean;
  initialSubTab?: ConsumptionHubSubTab;
  subTabSignal?: number;
  onActiveSubTabChange?: (subTab: ConsumptionHubSubTab) => void;
  highlightedPackageName?: string | null;
  networkLock?: NitroSectionLockPolicy;
  isRecheckingNetwork?: boolean;
  onRecheckNetwork?: () => void;
  onOpenWifiSettings?: () => void;
}

const HUB_TABS: Array<{
  id: ConsumptionHubSubTab;
  label: string;
  Icon: typeof BarChart3;
}> = [
  { id: 'all', label: 'الكل معاً', Icon: BarChart3 },
  { id: 'apps', label: 'التطبيقات', Icon: Smartphone },
  { id: 'cards', label: 'الكروت', Icon: CreditCard },
];

export function ConsumptionHubView({
  appUsagePeriod,
  onSelectAppUsagePeriod,
  sessionStartMillis = null,
  records,
  usedVouchers,
  voucherSessions,
  packages = [],
  selectedUsagePeriod,
  onSelectUsagePeriod,
  activeVoucherCode,
  remainingBytes,
  remainingTimeSeconds,
  hasDataQuota,
  hasTimeLimit,
  onRefresh,
  onAutoRefresh,
  isRefreshing = false,
  initialSubTab = 'all',
  subTabSignal = 0,
  onActiveSubTabChange,
  highlightedPackageName = null,
  networkLock,
  isRecheckingNetwork = false,
  onRecheckNetwork,
  onOpenWifiSettings,
}: ConsumptionHubViewProps) {
  const [activeSubTab, setActiveSubTab] =
    useState<ConsumptionHubSubTab>(initialSubTab);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab, subTabSignal]);

  useEffect(() => {
    onActiveSubTabChange?.(activeSubTab);
  }, [activeSubTab, onActiveSubTabChange]);

  if (networkLock?.isLocked) {
    return (
      <div
        className="space-y-4"
        data-testid="consumption-hub-view"
        data-locked="true"
      >
        <section className="relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 overflow-hidden">
          <div className="nn-hairline-top-gold" />
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-amber-500/14 dark:bg-[#D4B274]/14 border border-amber-500/40 dark:border-[#D4B274]/35 flex items-center justify-center text-amber-700 dark:text-[#EAD2A2] shrink-0">
              <Lock className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="nn-eyebrow text-amber-700/90 dark:text-[#D4B274] mb-0.5">
                NETWORK GUARD
              </div>
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-[#F4F7FB] tracking-tight">
                الاستهلاك
              </h1>
              <p className="text-xs text-slate-600 dark:text-[#8E9BB0] leading-relaxed">
                {networkLock.badgeLabelAr}
              </p>
            </div>
          </div>
        </section>

        <NitroNetworkSectionLockCard
          sectionLabelAr={getNitroLockedSectionLabelAr('consumption')}
          lockPolicy={networkLock}
          isRechecking={isRecheckingNetwork}
          onRecheck={() => onRecheckNetwork?.()}
          onOpenWifiSettings={() => onOpenWifiSettings?.()}
          testId="consumption-network-lock"
        />
      </div>
    );
  }

  const showApps = activeSubTab === 'all' || activeSubTab === 'apps';
  const showCards = activeSubTab === 'all' || activeSubTab === 'cards';

  return (
    <div className="space-y-4" data-testid="consumption-hub-view">
      {/* Unified Header + Segmented Telemetry Switcher */}
      <section className="relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 space-y-3.5 overflow-hidden">
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#00D9F5]/12 border border-sky-500/35 dark:border-[#00D9F5]/30 flex items-center justify-center text-sky-700 dark:text-[#00D9F5] shrink-0 shadow-[0_0_16px_rgba(0,217,245,0.16)]">
              <BarChart3 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="nn-eyebrow text-sky-700/80 dark:text-[#00D9F5]/80 mb-0.5">
                DATA TELEMETRY
              </div>
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-[#F4F7FB] tracking-tight">
                الاستهلاك
              </h1>
              <p className="text-xs text-slate-600 dark:text-[#8E9BB0] leading-relaxed">
                استهلاك التطبيقات للواي فاي وتقارير استهلاك الكروت في واجهة واحدة
              </p>
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="عرض أقسام الاستهلاك"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl nn-surface-midnight"
        >
          {HUB_TABS.map(({ id, label, Icon }) => {
            const active = activeSubTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`consumption-hub-tab-${id}`}
                onClick={() => {
                  AndroidBridge.haptic('light');
                  setActiveSubTab(id);
                }}
                className={`min-h-[42px] px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white dark:bg-[#00D9F5]/16 dark:text-[#00D9F5] border border-sky-500/50 dark:border-[#00D9F5]/45 shadow-[0_4px_14px_rgba(0,217,245,0.18)]'
                    : 'text-slate-600 dark:text-[#8E9BB0] hover:text-slate-900 dark:hover:text-[#F4F7FB] border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Combined or Focused Sections (Zero structural hiding classes) */}
      <div
        className={
          activeSubTab === 'all'
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start'
            : 'space-y-4'
        }
      >
        {showApps && (
          <div
            data-testid="consumption-hub-apps-panel"
            className={activeSubTab === 'all' ? 'xl:col-span-5 min-w-0' : 'min-w-0'}
          >
            <AppDataUsageView
              period={appUsagePeriod}
              onSelectPeriod={onSelectAppUsagePeriod}
              onRefresh={onRefresh}
              sessionStartMillis={sessionStartMillis}
              highlightedPackageName={highlightedPackageName}
              embedded
            />
          </div>
        )}

        {showCards && (
          <div
            data-testid="consumption-hub-cards-panel"
            className={activeSubTab === 'all' ? 'xl:col-span-7 min-w-0' : 'min-w-0'}
          >
            <UsageAnalyticsView
              records={records}
              usedVouchers={usedVouchers}
              voucherSessions={voucherSessions}
              packages={packages}
              selectedPeriod={selectedUsagePeriod}
              onSelectPeriod={onSelectUsagePeriod}
              activeVoucherCode={activeVoucherCode}
              remainingBytes={remainingBytes}
              remainingTimeSeconds={remainingTimeSeconds}
              hasDataQuota={hasDataQuota}
              hasTimeLimit={hasTimeLimit}
              onRefresh={onRefresh}
              onAutoRefresh={onAutoRefresh}
              isRefreshing={isRefreshing}
              embedded
            />
          </div>
        )}
      </div>
    </div>
  );
}
