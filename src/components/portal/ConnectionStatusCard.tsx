import { LogOut } from 'lucide-react';
import type { SimulatedSession } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  calculateUsageStats,
  splitArabicBytesParts,
  toArabicTime,
} from '../../utils/hotspotLogic';
import { calculateRemainingTimeGaugeStats } from '../../utils/telemetryVisualsLogic';
import { resolveCumulativeVoucherUsage } from '../../utils/usageReorgLogic';

interface ConnectionStatusCardProps {
  session: SimulatedSession;
  onDisconnect: () => void;
  animateEntrance?: boolean;
}

export function ConnectionStatusCard({
  session,
  onDisconnect,
  animateEntrance = false,
}: ConnectionStatusCardProps) {
  const hasFiniteQuota =
    Boolean(session.hasDataQuota) || session.remainBytesTotal > 0;
  const isUnlimitedData = !hasFiniteQuota;

  const cumulativeUsage = resolveCumulativeVoucherUsage({
    currentBytesIn: session.bytesIn,
    currentBytesOut: session.bytesOut,
    remainBytesTotal: session.remainBytesTotal,
    hasDataQuota: hasFiniteQuota,
    priorBytesIn: session.priorBytesIn,
    priorBytesOut: session.priorBytesOut,
    initialTotalBytes: session.initialTotalBytes,
  });

  const usageStats = calculateUsageStats(
    cumulativeUsage.effectiveUsedBytes,
    session.remainBytesTotal,
    hasFiniteQuota
  );

  const remainParts = splitArabicBytesParts(session.remainBytesTotal);
  const timeStats = calculateRemainingTimeGaugeStats(
    session.sessionTimeLeft,
    session.uptime
  );
  const uptimeLabel = toArabicTime(session.uptime) || '0 ثانية';

  const progressRatio = isUnlimitedData
    ? 1
    : Math.max(0, Math.min(1, usageStats.percentage / 100));

  return (
    <section
      aria-label="حالة الاتصال"
      data-testid="connection-status-card"
      className={`relative rounded-[26px] nn-surface-smoked p-4 sm:p-5 space-y-3.5 ${
        animateEntrance ? 'nn-status-glide-enter' : ''
      }`}
    >
      {/* Top Row: Title + Active Emerald Pill + Raised Disconnect Button */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm sm:text-[15px] font-black text-[#1E2433] dark:text-[#F4F6FB] truncate">
            حالة الاتصال
          </h3>
          <span
            data-testid="connection-status-active-pill"
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full nn-neu-badge-emerald text-[11px] font-extrabold shrink-0"
          >
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#10B981] animate-pulse"
            />
            <span>نشط</span>
          </span>
        </div>

        <button
          type="button"
          data-testid="connection-status-disconnect-btn"
          onClick={() => {
            AndroidBridge.haptic('medium');
            onDisconnect();
          }}
          className="min-h-[36px] px-3 rounded-xl nn-header-chip text-rose-600 dark:text-rose-300 text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>قطع الاتصال</span>
        </button>
      </div>

      {/* 3 Recessed Ceramic Metric Wells */}
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <div
          data-testid="connection-status-time-left"
          className="rounded-2xl nn-neu-well-sm px-2 py-2.5 text-center space-y-0.5 min-w-0"
        >
          <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] truncate">
            الوقت المتبقي
          </div>
          <div className="text-xs sm:text-sm font-black text-[#1E2433] dark:text-[#F4F6FB] tabular-nums truncate">
            {timeStats.isOpenUnlimited
              ? 'مفتوح'
              : `${timeStats.primaryValue}${timeStats.primaryUnit ? ` ${timeStats.primaryUnit}` : ''}`}
          </div>
        </div>

        <div
          data-testid="connection-status-data-left"
          className="rounded-2xl nn-neu-well-sm px-2 py-2.5 text-center space-y-0.5 min-w-0"
        >
          <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] truncate">
            المتبقي
          </div>
          <div className="text-xs sm:text-sm font-black text-[#1E2433] dark:text-[#F4F6FB] tabular-nums truncate">
            {isUnlimitedData ? 'مفتوح' : remainParts.full}
          </div>
        </div>

        <div
          data-testid="connection-status-uptime"
          className="rounded-2xl nn-neu-well-sm px-2 py-2.5 text-center space-y-0.5 min-w-0"
        >
          <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] truncate">
            مدة الجلسة
          </div>
          <div className="text-xs sm:text-sm font-black text-[#1E2433] dark:text-[#F4F6FB] tabular-nums truncate">
            {uptimeLabel}
          </div>
        </div>
      </div>

      {/* Slim Recessed Progress Bar with Theme Purple Gradient Fill */}
      <div
        role="progressbar"
        aria-label="نسبة الرصيد المتبقي"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={isUnlimitedData ? 100 : usageStats.percentage}
        className="h-2.5 w-full rounded-full nn-neu-well-sm p-[2px] overflow-hidden"
      >
        <div
          className="h-full w-full rounded-full bg-[linear-gradient(90deg,#6D28D9_0%,#8B5CF6_55%,#A78BFA_100%)] origin-right transition-transform duration-500 ease-out"
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>
    </section>
  );
}
