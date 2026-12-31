import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bookmark,
  Check,
  CreditCard,
  Gauge,
  Loader2,
  LogOut,
  RefreshCw,
  RefreshCwOff,
  ShieldCheck,
  Timer,
  Wifi,
  Zap,
} from 'lucide-react';
import { getGoogleUpdatesDisplayCopy } from '../../config/hotspotConfig';
import type { SimulatedSession, SpeedOption } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  buildWeeklyDailyConsumptionChart,
  calculateBalanceBreakdown,
  calculateUsageStats,
  describeSemiCircularBalanceArc,
  splitArabicBytesParts,
  toArabicBytes,
  toArabicTime,
} from '../../utils/hotspotLogic';
import { computeSessionRunwayIntelligence } from '../../utils/predictiveIntelligenceLogic';
import { calculateRemainingTimeGaugeStats } from '../../utils/telemetryVisualsLogic';
import { resolveCumulativeVoucherUsage } from '../../utils/usageReorgLogic';
import {
  getPrimaryBackupVoucher,
  loadBackupAutomationPrefs,
  loadBackupVouchers,
  resolveAutoFailoverCandidate,
  resolveAutoFailoverTriggerMode,
  resolveSmartSpeedDowngradeRecommendation,
  saveBackupAutomationPrefs,
  saveBackupVouchers,
  type BackupAutomationPrefs,
  type BackupVoucherItem,
  type GiftVoucherCandidateLike,
} from '../../utils/backupVouchersLogic';
import { fetchAndMergeCloudBackupVouchers } from '../../services/backupVouchersCloudService';
import { BackupVouchersTray } from './BackupVouchersTray';

interface LiveSessionTelemetryProps {
  session: SimulatedSession;
  sessionSpeedOption?: SpeedOption;
  speedOptions?: SpeedOption[];
  dailyMbSeries?: number[];
  showDailyUsage?: boolean;
  userUid?: string | null;
  availableGifts?: GiftVoucherCandidateLike[];
  onChangeSessionSpeed?: (nextSpeedValue: string) => void;
  onToggleSessionDataSaver: () => void;
  isSwitchingSpeedOrUpdates?: boolean;
  onOpenUsageAnalytics?: () => void;
  onOpenDiagnostics?: () => void;
  onVoucherLogout?: () => void;
  onQuickSwitchVoucher?: (code: string) => void;
  onRefreshTelemetry?: () => void;
  isRefreshing?: boolean;
}

const ZERO_SERIES = [0, 0, 0, 0, 0, 0, 0];

export function LiveSessionTelemetry({
  session,
  sessionSpeedOption,
  speedOptions = [],
  dailyMbSeries = ZERO_SERIES,
  showDailyUsage = false,
  userUid = null,
  availableGifts,
  onChangeSessionSpeed,
  onToggleSessionDataSaver,
  isSwitchingSpeedOrUpdates = false,
  onOpenUsageAnalytics,
  onOpenDiagnostics,
  onVoucherLogout,
  onQuickSwitchVoucher,
  onRefreshTelemetry,
  isRefreshing = false,
}: LiveSessionTelemetryProps) {
  const [activeDayIndex, setActiveDayIndex] = useState<number | null>(null);
  const [backupVouchers, setBackupVouchers] = useState<BackupVoucherItem[]>(() =>
    loadBackupVouchers()
  );
  const [automationPrefs, setAutomationPrefs] = useState<BackupAutomationPrefs>(() =>
    loadBackupAutomationPrefs()
  );
  const [cloudSyncState, setCloudSyncState] = useState<'idle' | 'synced' | 'queued'>(
    'idle'
  );
  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [dismissedFailoverForCode, setDismissedFailoverForCode] = useState<string | null>(
    null
  );
  const [failoverCountdown, setFailoverCountdown] = useState<number | null>(null);
  const failoverFiredForCodeRef = useRef<string | null>(null);
  const backupSectionRef = useRef<HTMLDivElement | null>(null);

  // Sync cloud backup vouchers once per authenticated uid
  useEffect(() => {
    if (!userUid) return;
    let active = true;
    void fetchAndMergeCloudBackupVouchers(userUid, loadBackupVouchers()).then(
      ({ items, synced }) => {
        if (!active) return;
        if (synced) {
          saveBackupVouchers(items);
          setBackupVouchers(items);
          setCloudSyncState('synced');
        }
      }
    );
    return () => {
      active = false;
    };
  }, [userUid]);

  // Listen for native Android notification quick-switch deep link event
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOpenBackupSwitch = () => {
      setBackupVouchers(loadBackupVouchers());
      setShowBackupPanel(true);
      backupSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    window.addEventListener('nitro:open-backup-switch', handleOpenBackupSwitch);
    return () => {
      window.removeEventListener('nitro:open-backup-switch', handleOpenBackupSwitch);
    };
  }, []);

  const primaryBackupVoucher = useMemo(
    () => getPrimaryBackupVoucher(backupVouchers, session.username),
    [backupVouchers, session.username]
  );
  const visibleSpeedOptions = useMemo(
    () => speedOptions.filter((opt) => opt.visible),
    [speedOptions]
  );
  const updatesCopy = getGoogleUpdatesDisplayCopy(session.blockGoogleUpdates);

  const hasFiniteQuota =
    Boolean(session.hasDataQuota) || session.remainBytesTotal > 0;
  const isOpenUnlimitedBalance = !hasFiniteQuota;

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

  const balanceBreakdown = calculateBalanceBreakdown(
    cumulativeUsage.effectiveBytesIn,
    cumulativeUsage.effectiveBytesOut,
    session.remainBytesTotal,
    hasFiniteQuota
  );

  const remainParts = splitArabicBytesParts(session.remainBytesTotal);
  const totalBytesFormatted = toArabicBytes(balanceBreakdown.totalBytes);
  const arcGauge = describeSemiCircularBalanceArc(usageStats.percentage, 110, 98, 76);

  const timeGaugeStats = useMemo(
    () => calculateRemainingTimeGaugeStats(session.sessionTimeLeft, session.uptime),
    [session.sessionTimeLeft, session.uptime]
  );
  const timeArcGauge = describeSemiCircularBalanceArc(
    timeGaugeStats.percentage,
    110,
    98,
    76
  );
  const timeTipColor =
    timeGaugeStats.tone === 'critical'
      ? '#FB7185'
      : timeGaugeStats.tone === 'watch'
        ? '#F59E0B'
        : '#34D399';
  const timeAccentTextClass =
    timeGaugeStats.tone === 'critical'
      ? 'text-rose-600 dark:text-rose-300'
      : timeGaugeStats.tone === 'watch'
        ? 'text-amber-600 dark:text-amber-300'
        : 'text-emerald-700 dark:text-emerald-300';

  const shouldShowDailyChart = Boolean(showDailyUsage && onOpenUsageAnalytics);
  const normalizedSeries =
    shouldShowDailyChart && dailyMbSeries.length > 0 ? dailyMbSeries : ZERO_SERIES;
  const dailyChart = buildWeeklyDailyConsumptionChart(normalizedSeries, 440, 150);
  const activeDayPoint =
    activeDayIndex !== null && dailyChart.points[activeDayIndex]
      ? dailyChart.points[activeDayIndex]
      : dailyChart.points[dailyChart.points.length - 1];

  const runwayInsight = useMemo(
    () =>
      computeSessionRunwayIntelligence({
        bytesIn: cumulativeUsage.effectiveBytesIn,
        bytesOut: cumulativeUsage.effectiveBytesOut,
        remainBytesTotal: session.remainBytesTotal,
        uptime: session.uptime,
        blockGoogleUpdates: session.blockGoogleUpdates,
        hasDataQuota: hasFiniteQuota,
      }),
    [
      cumulativeUsage.effectiveBytesIn,
      cumulativeUsage.effectiveBytesOut,
      session.remainBytesTotal,
      session.uptime,
      session.blockGoogleUpdates,
      hasFiniteQuota,
    ]
  );

  const runwayToneClass =
    runwayInsight.tone === 'critical'
      ? 'bg-rose-500/10 dark:bg-rose-500/14 border-rose-500/35 text-rose-700 dark:text-rose-200'
      : runwayInsight.tone === 'watch'
      ? 'bg-amber-500/10 dark:bg-amber-400/12 border-amber-500/35 text-amber-800 dark:text-amber-200'
      : 'bg-sky-500/[0.08] dark:bg-[#00E5FF]/[0.07] border-sky-500/25 dark:border-[#00E5FF]/25 text-sky-800 dark:text-sky-200';

  const failoverCandidate = useMemo(
    () =>
      resolveAutoFailoverCandidate({
        backupVouchers,
        activeVoucherCode: session.username,
        availableGifts,
        dismissedForCode: dismissedFailoverForCode,
      }),
    [backupVouchers, session.username, availableGifts, dismissedFailoverForCode]
  );

  const failoverTriggerMode = useMemo(
    () =>
      resolveAutoFailoverTriggerMode({
        isLoggedIn: Boolean(session.loggedIn),
        hasFiniteQuota,
        remainBytesTotal: session.remainBytesTotal,
        effectiveUsedBytes: cumulativeUsage.effectiveUsedBytes,
        remainPercentage: usageStats.percentage,
        autoFailoverEnabled: automationPrefs.autoFailoverEnabled,
        candidate: failoverCandidate,
      }),
    [
      session.loggedIn,
      hasFiniteQuota,
      session.remainBytesTotal,
      cumulativeUsage.effectiveUsedBytes,
      usageStats.percentage,
      automationPrefs.autoFailoverEnabled,
      failoverCandidate,
    ]
  );

  const speedDowngradeRec = useMemo(
    () =>
      onChangeSessionSpeed
        ? resolveSmartSpeedDowngradeRecommendation({
            currentSpeedValue: session.speedValue,
            speedOptions,
            remainPercent: usageStats.percentage,
            hasFiniteQuota,
            enabled: automationPrefs.autoDowngradeSpeedAt20Percent,
          })
        : null,
    [
      onChangeSessionSpeed,
      session.speedValue,
      speedOptions,
      usageStats.percentage,
      hasFiniteQuota,
      automationPrefs.autoDowngradeSpeedAt20Percent,
    ]
  );

  // Safe opt-in 5-second auto-failover countdown when voucher hits 0% balance
  useEffect(() => {
    if (
      failoverTriggerMode !== 'auto_countdown' ||
      !failoverCandidate ||
      !onQuickSwitchVoucher
    ) {
      setFailoverCountdown(null);
      return;
    }
    const activeKey = (session.username || '').trim().toLowerCase();
    if (activeKey && failoverFiredForCodeRef.current === activeKey) {
      return;
    }
    setFailoverCountdown(automationPrefs.failoverCountdownSeconds);
    const interval = window.setInterval(() => {
      setFailoverCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(interval);
          if (activeKey) failoverFiredForCodeRef.current = activeKey;
          AndroidBridge.haptic('success');
          onQuickSwitchVoucher(failoverCandidate.code);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [
    failoverTriggerMode,
    failoverCandidate,
    onQuickSwitchVoucher,
    session.username,
    automationPrefs.failoverCountdownSeconds,
  ]);

  function handleUpdateAutomationPrefs(next: BackupAutomationPrefs) {
    saveBackupAutomationPrefs(next);
    setAutomationPrefs(next);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
      className="space-y-3.5"
      data-testid="live-session-telemetry"
    >
      {/* 0. Safe Auto-Failover Countdown or Low-Balance Immediate Switch Strip */}
      {onQuickSwitchVoucher &&
        failoverCandidate &&
        (failoverTriggerMode === 'auto_countdown' ||
          failoverTriggerMode === 'low_balance_prompt') && (
          <div
            role="status"
            data-testid="auto-failover-banner"
            data-failover-mode={failoverTriggerMode}
            className="rounded-[22px] hud-glass-panel border border-amber-500/45 bg-amber-500/[0.08] px-4 py-3 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <div className="text-xs font-black text-amber-800 dark:text-amber-200">
                  {failoverTriggerMode === 'auto_countdown'
                    ? `سيتم التبديل تلقائياً خلال ${failoverCountdown ?? automationPrefs.failoverCountdownSeconds} ثوانٍ`
                    : 'رصيد الكرت أوشك على النفاد — كرت بديل جاهز'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#D5DCE8] mt-0.5 leading-snug">
                  {failoverCandidate.source === 'gift' ? 'هدية صندوق الهدايا: ' : 'الكرت الاحتياطي: '}
                  <span className="font-extrabold">{failoverCandidate.label}</span>{' '}
                  <span dir="ltr" className="font-mono font-bold text-sky-700 dark:text-[#00D9F5] [unicode-bidi:isolate]">
                    ({failoverCandidate.code})
                  </span>
                </p>
              </div>
              {failoverTriggerMode === 'auto_countdown' && failoverCountdown !== null && (
                <span
                  data-testid="auto-failover-countdown-value"
                  className="text-lg font-black font-mono text-amber-700 dark:text-amber-300 tabular-nums shrink-0"
                >
                  {failoverCountdown}s
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="auto-failover-confirm-btn"
                onClick={() => {
                  AndroidBridge.haptic('success');
                  setFailoverCountdown(null);
                  onQuickSwitchVoucher(failoverCandidate.code);
                }}
                className="flex-1 min-h-[40px] rounded-xl nn-btn-primary text-xs font-black cursor-pointer"
              >
                اتصال فوري الآن
              </button>
              <button
                type="button"
                data-testid="auto-failover-cancel-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  setFailoverCountdown(null);
                  setDismissedFailoverForCode(session.username || '__dismissed__');
                }}
                className="min-h-[40px] px-3.5 rounded-xl nn-header-chip text-xs font-extrabold text-slate-700 dark:text-[#D5DCE8] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

      {/* 1. Active Voucher Number Top Banner — Private Banking Obsidian-Gold Card */}
      <section
        aria-label="رقم الكرت المستخدم"
        data-testid="status-active-voucher-banner"
        className="relative rounded-[24px] glass-tier-1 glass-specular-edge glass-accent-gold px-4 py-3.5 flex items-center justify-between gap-3 overflow-hidden"
      >
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#D4AF37]/14 border border-[#D4AF37]/38 flex items-center justify-center text-[#9E7835] dark:text-[#F3D999] shrink-0">
            <CreditCard className="w-5 h-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <div className="nn-eyebrow text-[9px]">ACTIVE NITRO PASS</div>
            <div className="text-[11px] font-bold text-slate-600 dark:text-[#9AA3B5] truncate">
              رقم الكرت المستخدم · {sessionSpeedOption?.name || 'السرعة الافتراضية'}
            </div>
            <div
              dir="ltr"
              data-testid="status-active-voucher-code"
              className="text-base sm:text-lg font-black font-mono text-slate-900 dark:text-[#F6F8FC] tracking-wider tabular-nums truncate text-right [unicode-bidi:isolate]"
            >
              {session.username || '—'}
            </div>
          </div>
        </div>

        <div className="text-left shrink-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-extrabold text-emerald-700 dark:text-[#2FE3A7]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#2FE3A7] animate-pulse" />
            <span>متصل</span>
          </div>
          {session.ip && session.ip.trim() !== '10.0.0.1' && (
            <div
              dir="ltr"
              className="text-[10px] font-mono text-slate-600 dark:text-[#9AA6BD] mt-1 tabular-nums"
            >
              {session.ip}
            </div>
          )}
        </div>
      </section>

      {/* 2. Remaining Balance & Daily Consumption Chart */}
      <div>
        <section
          aria-label="الرصيد المتبقي ومعدل الاستهلاك"
          className="relative rounded-[26px] glass-tier-1 glass-specular-edge p-4 sm:p-5 overflow-hidden flex flex-col justify-between gap-3"
          data-testid="balance-chart-card"
        >
          <span aria-hidden="true" className="nn-hairline-top-cyan" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-80 h-44 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(0,243,255,0.08)_0%,rgba(212,175,55,0.04)_45%,transparent_72%)]"
          />

          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="nn-eyebrow text-[9px]">LIVE TELEMETRY</div>
              <span className="text-xs font-extrabold text-slate-900 dark:text-[#F6F8FC] truncate">
                الرصيد والوقت المتبقي
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onRefreshTelemetry && (
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onRefreshTelemetry();
                  }}
                  aria-label="تحديث الرصيد والوقت والاستهلاك"
                  className="w-8 h-8 rounded-xl nn-header-chip flex items-center justify-center text-sky-700 dark:text-[#00D9F5] cursor-pointer disabled:opacity-65 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
              )}
              <div
                data-testid="hero-balance-status-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00D9F5]/10 border border-[#00D9F5]/30 text-sky-700 dark:text-[#00D9F5] text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#00A8CC] dark:bg-[#00F3FF]" />
                <span>
                  {isOpenUnlimitedBalance
                    ? '∞ • غير محدود'
                    : `${usageStats.percentage}% • ${balanceBreakdown.tierLabel}`}
                </span>
              </div>
            </div>
          </div>

          {/* Twin Side-by-Side Gauges: Remaining Balance & Remaining Time */}
          <div
            data-testid="dual-balance-time-gauges"
            className="relative z-10 grid grid-cols-2 gap-2.5 sm:gap-3.5 pt-0.5"
          >
            {/* Gauge 1: Remaining Balance */}
            <div
              data-testid="balance-gauge-bay"
              className="rounded-2xl nn-surface-midnight px-2 pt-2.5 pb-2.5 flex flex-col items-center justify-between"
            >
              <div className="w-full flex items-center justify-between gap-1 px-1">
                <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-700 dark:text-slate-200 truncate">
                  الرصيد المتبقي
                </span>
                <span className="text-[10px] font-mono font-black text-sky-700 dark:text-[#00E5FF] tabular-nums shrink-0">
                  {isOpenUnlimitedBalance ? '∞' : `${usageStats.percentage}%`}
                </span>
              </div>

              <div className="relative w-full max-w-[164px] h-[106px] sm:h-[116px] flex items-center justify-center mt-0.5">
                <svg
                  viewBox="0 0 220 136"
                  className="w-full h-full overflow-visible"
                  role="img"
                  aria-label={
                    isOpenUnlimitedBalance
                      ? 'مقياس الرصيد المتبقي غير محدود'
                      : `مقياس الرصيد المتبقي ${remainParts.full}`
                  }
                >
                  <defs>
                    <linearGradient id="nitroCyanVioletArc" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#00A8CC" />
                      <stop offset="56%" stopColor="#00D9F5" />
                      <stop offset="100%" stopColor="#D4B274" />
                    </linearGradient>
                    <filter id="nitroArcGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="2.8" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {arcGauge.ticks.map((tick, idx) => (
                    <line
                      key={idx}
                      x1={tick.x1}
                      y1={tick.y1}
                      x2={tick.x2}
                      y2={tick.y2}
                      stroke={
                        tick.isLit
                          ? 'rgba(2, 132, 199, 0.58)'
                          : 'var(--hud-gauge-track)'
                      }
                      strokeWidth={tick.isMajor ? '1.6' : '0.95'}
                      strokeLinecap="round"
                    />
                  ))}

                  <path
                    d={arcGauge.trackPath}
                    fill="none"
                    stroke="var(--hud-gauge-track)"
                    strokeWidth="10"
                    strokeLinecap="round"
                  />

                  <path
                    d={arcGauge.trackPath}
                    fill="none"
                    stroke="url(#nitroCyanVioletArc)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    filter="url(#nitroArcGlow)"
                    strokeDasharray={arcGauge.arcLength}
                    strokeDashoffset={arcGauge.dashOffset}
                    className="transition-[stroke-dashoffset] duration-700 ease-out"
                  />

                  <circle
                    cx={arcGauge.tipX}
                    cy={arcGauge.tipY}
                    r="4.5"
                    fill="#00E5FF"
                    stroke="var(--hud-dot-stroke)"
                    strokeWidth="1.8"
                    filter="url(#nitroArcGlow)"
                  />
                </svg>

                <div className="absolute inset-x-2 bottom-1.5 flex flex-col items-center justify-center text-center">
                  <div
                    className="flex items-baseline justify-center gap-1"
                    data-testid="hero-balance-center-value"
                  >
                    {isOpenUnlimitedBalance ? (
                      <span className="text-sm sm:text-lg font-black tracking-tight text-slate-900 dark:text-white leading-none">
                        غير محدود
                      </span>
                    ) : (
                      <>
                        <span className="text-lg sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white tabular-nums leading-none">
                          {remainParts.value}
                        </span>
                        <span className="text-[9.5px] sm:text-[10.5px] font-bold text-sky-700 dark:text-[#00E5FF] whitespace-nowrap">
                          {remainParts.unit}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="w-full px-1 mt-1.5" aria-hidden="true">
                <div className="glass-track-hairline">
                  <div
                    className="glass-track-fill-cyan"
                    style={{
                      transform: `scaleX(${isOpenUnlimitedBalance ? 1 : Math.max(0, Math.min(1, usageStats.percentage / 100))})`,
                    }}
                  />
                </div>
              </div>

              <p
                className="mt-1 text-[10px] font-semibold text-slate-600 dark:text-[#9AA6BD] tabular-nums text-center truncate max-w-full px-1"
                data-testid="hero-balance-subtitle"
              >
                {isOpenUnlimitedBalance
                  ? 'رصيد بيانات مفتوح'
                  : `من أصل ${totalBytesFormatted}`}
              </p>
            </div>

            {/* Gauge 2: Remaining Time (Matched Instrument Style) */}
            <div
              data-testid="bento-remaining-time-card"
              className="rounded-2xl nn-surface-midnight px-2 pt-2.5 pb-2.5 flex flex-col items-center justify-between"
            >
              <div className="w-full flex items-center justify-between gap-1 px-1">
                <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-700 dark:text-[#D5DCE8] truncate">
                  الوقت المتبقي
                </span>
                <span
                  className={`text-[10px] font-mono font-black tabular-nums shrink-0 ${timeAccentTextClass}`}
                >
                  {timeGaugeStats.isOpenUnlimited ? '∞' : `${timeGaugeStats.percentage}%`}
                </span>
              </div>

              <div className="relative w-full max-w-[164px] h-[106px] sm:h-[116px] flex items-center justify-center mt-0.5">
                <svg
                  viewBox="0 0 220 136"
                  className="w-full h-full overflow-visible"
                  role="img"
                  aria-label={`مقياس الوقت المتبقي ${timeGaugeStats.fullFormattedAr}`}
                >
                  <defs>
                    <linearGradient id="nitroTimeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      {timeGaugeStats.tone === 'critical' ? (
                        <>
                          <stop offset="0%" stopColor="#E11D48" />
                          <stop offset="100%" stopColor="#FB7185" />
                        </>
                      ) : timeGaugeStats.tone === 'watch' ? (
                        <>
                          <stop offset="0%" stopColor="#B68D40" />
                          <stop offset="100%" stopColor="#E8C98F" />
                        </>
                      ) : (
                        <>
                          <stop offset="0%" stopColor="#D4B274" />
                          <stop offset="55%" stopColor="#00D9F5" />
                          <stop offset="100%" stopColor="#2FE3A7" />
                        </>
                      )}
                    </linearGradient>
                    <filter id="nitroTimeArcGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="2.8" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {timeArcGauge.ticks.map((tick, idx) => (
                    <line
                      key={idx}
                      x1={tick.x1}
                      y1={tick.y1}
                      x2={tick.x2}
                      y2={tick.y2}
                      stroke={
                        tick.isLit
                          ? 'rgba(139, 92, 246, 0.55)'
                          : 'var(--hud-gauge-track)'
                      }
                      strokeWidth={tick.isMajor ? '1.6' : '0.95'}
                      strokeLinecap="round"
                    />
                  ))}

                  <path
                    d={timeArcGauge.trackPath}
                    fill="none"
                    stroke="var(--hud-gauge-track)"
                    strokeWidth="10"
                    strokeLinecap="round"
                  />

                  <path
                    d={timeArcGauge.trackPath}
                    fill="none"
                    stroke="url(#nitroTimeArcGrad)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    filter="url(#nitroTimeArcGlow)"
                    strokeDasharray={timeArcGauge.arcLength}
                    strokeDashoffset={timeArcGauge.dashOffset}
                    className="transition-[stroke-dashoffset] duration-700 ease-out"
                  />

                  <circle
                    cx={timeArcGauge.tipX}
                    cy={timeArcGauge.tipY}
                    r="4.5"
                    fill={timeTipColor}
                    stroke="var(--hud-dot-stroke)"
                    strokeWidth="1.8"
                    filter="url(#nitroTimeArcGlow)"
                  />
                </svg>

                <div className="absolute inset-x-2 bottom-1.5 flex flex-col items-center justify-center text-center">
                  <div
                    className="flex items-baseline justify-center gap-1"
                    data-testid="hero-time-center-value"
                  >
                    <span
                      className={`${
                        timeGaugeStats.isOpenUnlimited
                          ? 'text-base sm:text-xl'
                          : 'text-lg sm:text-2xl'
                      } font-black tracking-tight text-slate-900 dark:text-white tabular-nums leading-none`}
                    >
                      {timeGaugeStats.primaryValue}
                    </span>
                    {timeGaugeStats.primaryUnit && (
                      <span
                        className={`text-[9.5px] sm:text-[10.5px] font-bold whitespace-nowrap ${timeAccentTextClass}`}
                      >
                        {timeGaugeStats.primaryUnit}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="w-full px-1 mt-1.5" aria-hidden="true">
                <div className="glass-track-hairline">
                  <div
                    className={
                      timeGaugeStats.tone === 'critical'
                        ? 'w-full h-full rounded-full bg-gradient-to-r from-rose-600 to-rose-400 origin-right transition-transform duration-500'
                        : timeGaugeStats.tone === 'watch'
                        ? 'glass-track-fill-gold'
                        : 'glass-track-fill-cyan'
                    }
                    style={{
                      transform: `scaleX(${
                        timeGaugeStats.isOpenUnlimited
                          ? 1
                          : Math.max(0, Math.min(1, timeGaugeStats.percentage / 100))
                      })`,
                    }}
                  />
                </div>
              </div>

              <p
                className="mt-1 text-[10px] font-semibold text-slate-600 dark:text-[#9AA6BD] tabular-nums text-center truncate max-w-full px-1"
                data-testid="hero-time-subtitle"
                title={timeGaugeStats.fullFormattedAr}
              >
                {timeGaugeStats.compactDetailAr}
              </p>
            </div>
          </div>

          {/* Connection Time (وقت الاتصال) Clearly Positioned Directly Under Both Gauges */}
          <div
            data-testid="bento-uptime-card"
            aria-label="وقت الاتصال"
            className="relative z-10 rounded-2xl nn-surface-midnight px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#D4B274]/14 border border-[#D4B274]/32 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0">
                <Timer className="w-4 h-4" strokeWidth={2} />
              </span>
              <span className="text-xs sm:text-[13px] font-extrabold text-slate-700 dark:text-[#D5DCE8] whitespace-nowrap">
                وقت الاتصال
              </span>
            </div>

            <div
              data-testid="connection-time-value"
              className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F6F8FC] tabular-nums tracking-tight whitespace-nowrap"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {toArabicTime(session.uptime) || '0 ثانية'}
            </div>
          </div>

          {/* Transfer strip */}
          <div
            className="relative z-10 pt-2.5 border-t border-slate-200/80 dark:border-[#9CA7B8]/14 grid grid-cols-2 gap-2"
            data-testid="hero-transfer-strip"
          >
            <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl nn-surface-midnight">
              <span className="w-7 h-7 rounded-lg bg-[#00D9F5]/12 border border-[#00D9F5]/30 flex items-center justify-center text-sky-700 dark:text-[#00D9F5] shrink-0">
                <ArrowDown className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] leading-tight">
                  التحميل
                </div>
                <div
                  className="text-xs font-extrabold text-slate-900 dark:text-[#F6F8FC] tabular-nums whitespace-nowrap mt-0.5"
                  data-testid="hero-download-value"
                >
                  {toArabicBytes(cumulativeUsage.effectiveBytesOut)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl nn-surface-midnight">
              <span className="w-7 h-7 rounded-lg bg-[#D4B274]/14 border border-[#D4B274]/32 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0">
                <ArrowUp className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] leading-tight">
                  الرفع
                </div>
                <div
                  className="text-xs font-extrabold text-slate-900 dark:text-[#F6F8FC] tabular-nums whitespace-nowrap mt-0.5"
                  data-testid="hero-upload-value"
                >
                  {toArabicBytes(cumulativeUsage.effectiveBytesIn)}
                </div>
              </div>
            </div>
          </div>

          {/* Predictive Balance Runway & Smart Protection Strip */}
          <div
            data-testid="session-runway-insight"
            data-runway-tone={runwayInsight.tone}
            className={`relative z-10 rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2.5 ${runwayToneClass}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <span className="mt-0.5 shrink-0" aria-hidden="true">
                {runwayInsight.tone === 'critical' ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : (
                  <Activity className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-[11.5px] font-black leading-snug text-slate-900 dark:text-white">
                  {runwayInsight.headlineAr}
                </div>
                <p className="text-[10.5px] leading-snug opacity-85 mt-0.5">
                  {runwayInsight.detailAr}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {speedDowngradeRec && onChangeSessionSpeed && (
                <button
                  type="button"
                  disabled={isSwitchingSpeedOrUpdates}
                  data-testid="runway-downgrade-speed-btn"
                  onClick={() => {
                    AndroidBridge.haptic('medium');
                    onChangeSessionSpeed(speedDowngradeRec.recommendedSpeedValue);
                  }}
                  title={speedDowngradeRec.reasonAr}
                  className="min-h-[34px] px-2.5 rounded-xl bg-amber-500/16 hover:bg-amber-500/26 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                >
                  <Gauge className="w-3 h-3 shrink-0" />
                  <span>خفض إلى {speedDowngradeRec.recommendedSpeedLabel}</span>
                </button>
              )}

              {runwayInsight.recommendDataSaver && (
                <button
                  type="button"
                  data-testid="runway-activate-saver-btn"
                  onClick={() => {
                    AndroidBridge.haptic('success');
                    onToggleSessionDataSaver();
                  }}
                  className="min-h-[34px] px-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-[#0284C7] dark:hover:bg-[#0369A1] text-white text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                >
                  <Zap className="w-3 h-3 shrink-0" />
                  <span>تفعيل التوفير</span>
                </button>
              )}
            </div>
          </div>

          {/* Integrated Weekly Daily Consumption Curve (Authenticated subscribers only) */}
          {showDailyUsage && Boolean(onOpenUsageAnalytics) && (
          <div
            data-testid="daily-consumption-chart-card"
            className="relative z-10 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-extrabold text-slate-800 dark:text-slate-200">
                الاستهلاك اليومي المسجل
              </span>
              {activeDayPoint && (
                <span className="font-bold text-sky-700 dark:text-[#00E5FF] tabular-nums">
                  {activeDayPoint.dayLabel}: {activeDayPoint.valueMb} ميجابايت
                </span>
              )}
            </div>

            <svg
              viewBox="0 0 440 150"
              className="w-full h-24 overflow-visible"
              role="img"
              aria-label="منحنى معدل الاستهلاك اليومي"
            >
              <defs>
                <linearGradient id="dailySmoothAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#0284C7" stopOpacity="0.26" />
                  <stop offset="60%" stopColor="#8B5CF6" stopOpacity="0.10" />
                  <stop offset="100%" stopColor="var(--hud-chart-fade)" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id="dailySmoothStrokeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0284C7" />
                  <stop offset="55%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#8B5CF6" />
                </linearGradient>
              </defs>

              {dailyChart.gridLines.map((grid, idx) => (
                <line
                  key={idx}
                  x1="18"
                  y1={grid.y}
                  x2="422"
                  y2={grid.y}
                  stroke="var(--hud-gauge-track)"
                  strokeDasharray="3 5"
                  strokeWidth="1"
                />
              ))}

              <path
                d={dailyChart.areaPath}
                fill="url(#dailySmoothAreaGrad)"
                className="transition-all duration-500 ease-out"
              />

              <path
                d={dailyChart.linePath}
                fill="none"
                stroke="url(#dailySmoothStrokeGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="transition-all duration-500 ease-out"
              />

              {dailyChart.points.map((pt, idx) => {
                const isLast = idx === dailyChart.points.length - 1;
                const isSelected =
                  activeDayIndex === idx || (activeDayIndex === null && isLast);
                return (
                  <g
                    key={pt.dayLabel}
                    className="cursor-pointer"
                    onMouseEnter={() => setActiveDayIndex(idx)}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setActiveDayIndex(idx);
                    }}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 4.2 : 2.8}
                      fill={isSelected ? '#0284C7' : '#8B5CF6'}
                      stroke="var(--hud-dot-stroke)"
                      strokeWidth="1.6"
                    />
                    <text
                      x={pt.x}
                      y={142}
                      textAnchor="middle"
                      className={
                        isSelected
                          ? 'fill-sky-700 dark:fill-[#00E5FF]'
                          : 'fill-slate-500 dark:fill-[#94A3B8]'
                      }
                      fontSize="11"
                      fontWeight={isSelected ? '700' : '500'}
                    >
                      {pt.dayLabel}
                    </text>
                  </g>
                );
              })}
            </svg>

            {onOpenUsageAnalytics && (
              <button
                type="button"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onOpenUsageAnalytics();
                }}
                data-testid="telemetry-open-usage-analytics"
                className="w-full min-h-[40px] rounded-xl bg-sky-500/8 hover:bg-sky-500/15 dark:bg-white/[0.04] dark:hover:bg-[#00E5FF]/12 border border-sky-500/30 dark:border-white/[0.09] px-3 py-1.5 flex items-center justify-center gap-1.5 text-[11px] font-extrabold text-sky-700 dark:text-[#00E5FF] cursor-pointer transition-all"
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>تحليلات الاستهلاك وكروتي</span>
              </button>
            )}
          </div>
          )}
        </section>
      </div>

      {/* 3. Live MikroTik Speed Switcher (Active Session) */}
      {onChangeSessionSpeed && visibleSpeedOptions.length > 0 && (
        <section
          aria-label="تغيير سرعة الباقة أثناء الاتصال"
          data-testid="status-speed-switcher"
          className="relative rounded-[24px] glass-tier-1 glass-specular-edge px-4 py-3.5 space-y-3 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-hairline-top-gold" />
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-[#F6F8FC]">
              <Gauge className="w-4 h-4 text-[#B68D40] dark:text-[#D4B274] shrink-0" />
              <span>تغيير سرعة الإنترنت</span>
            </div>
            {isSwitchingSpeedOrUpdates ? (
              <span
                data-testid="status-speed-switching-indicator"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-[#00D9F5]"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>جاري التبديل...</span>
              </span>
            ) : (
              <span className="text-[11px] font-bold text-[#9E7835] dark:text-[#E8C98F] truncate max-w-[55%]">
                {sessionSpeedOption?.name || session.speedValue || 'Manager'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {visibleSpeedOptions.map((opt) => {
              const isActive = opt.value === session.speedValue;
              const shortLabel = opt.name.split('/').pop() || opt.name;
              const rateBadge = opt.value || 'VIP';
              const isVip = !opt.value;
              return (
                <button
                  key={`${opt.value || 'manager'}-${opt.name}`}
                  type="button"
                  disabled={isSwitchingSpeedOrUpdates}
                  aria-pressed={isActive}
                  aria-label={`تبديل السرعة إلى ${opt.name}`}
                  data-speed-value={opt.value}
                  data-testid={`status-speed-btn-${opt.value || 'manager'}`}
                  onClick={() => {
                    if (isSwitchingSpeedOrUpdates || isActive) return;
                    AndroidBridge.haptic('medium');
                    onChangeSessionSpeed(opt.value);
                  }}
                  className={`min-h-[46px] rounded-xl px-2.5 py-2 border text-right flex items-center justify-between gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D9F5] ${
                    isSwitchingSpeedOrUpdates
                      ? 'opacity-60 cursor-wait'
                      : 'cursor-pointer active:scale-[0.98]'
                  } ${
                    isActive
                      ? isVip
                        ? 'nn-btn-gold shadow-[0_6px_18px_-6px_rgba(212,178,116,0.45)]'
                        : 'bg-[#00D9F5]/16 text-sky-900 dark:text-[#F6F8FC] border-[#00D9F5]/65 shadow-[0_8px_20px_-8px_rgba(0,217,245,0.45)]'
                      : 'hud-glass-chip nn-header-chip text-slate-700 dark:text-[#D5DCE8]'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-[11px] font-extrabold truncate">
                      {shortLabel}
                    </span>
                    <span
                      dir="ltr"
                      className={`block text-[10px] font-mono font-bold tabular-nums ${
                        isActive
                          ? isVip
                            ? 'text-current opacity-85'
                            : 'text-sky-700 dark:text-[#00D9F5]'
                          : 'text-slate-500 dark:text-[#9AA3B5]'
                      }`}
                    >
                      {rateBadge}
                    </span>
                  </span>
                  {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Session Google Updates Control (Machined NITRO NOIR Console Band) */}
      <motion.button
        type="button"
        role="switch"
        disabled={isSwitchingSpeedOrUpdates}
        aria-checked={session.blockGoogleUpdates}
        aria-label={updatesCopy.titleAr}
        data-testid="status-google-updates-toggle"
        whileTap={isSwitchingSpeedOrUpdates ? undefined : { scale: 0.985 }}
        onClick={() => {
          if (isSwitchingSpeedOrUpdates) return;
          AndroidBridge.haptic(session.blockGoogleUpdates ? 'light' : 'success');
          onToggleSessionDataSaver();
        }}
        className={`group glass-tier-1 glass-specular-edge glass-interactive w-full min-h-[64px] rounded-[22px] px-4 py-3 flex items-center justify-between gap-3 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F3FF] ${
          isSwitchingSpeedOrUpdates ? 'opacity-65 cursor-wait' : 'cursor-pointer'
        } ${
          session.blockGoogleUpdates ? 'glass-accent-cyan' : ''
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-300 ${
              session.blockGoogleUpdates
                ? 'bg-[#00F3FF]/12 border-[#00F3FF]/38 text-sky-700 dark:text-[#00F3FF]'
                : 'bg-slate-900/5 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.10] text-slate-500 dark:text-[#9AA3B5]'
            }`}
          >
            {isSwitchingSpeedOrUpdates ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : session.blockGoogleUpdates ? (
              <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
            ) : (
              <RefreshCwOff className="w-5 h-5" strokeWidth={1.75} />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-slate-600 dark:text-[#9AA3B5]">
              {updatesCopy.titleAr}
            </div>
            <div
              data-testid="status-google-updates-state-label"
              className={`text-sm font-black ${
                session.blockGoogleUpdates
                  ? 'text-sky-700 dark:text-[#00F3FF]'
                  : 'text-slate-900 dark:text-[#F6F8FC]'
              }`}
            >
              {isSwitchingSpeedOrUpdates
                ? 'جاري تحديث الإعداد على الراوتر...'
                : updatesCopy.stateLabelAr}
            </div>
          </div>
        </div>

        <div dir="ltr" aria-hidden="true" className="shrink-0">
          <span
            className={`glass-switch-track ${
              session.blockGoogleUpdates ? 'glass-switch-track-on' : ''
            }`}
          >
            <span className="glass-switch-thumb" />
          </span>
        </div>
      </motion.button>

      {/* 4.5 Backup Vouchers Quick-Switch Strip («كروتي الاحتياطية») */}
      {onQuickSwitchVoucher && (
        <div ref={backupSectionRef} className="space-y-2">
          <div
            data-testid="status-backup-voucher-card"
            className={`rounded-[22px] nn-surface-midnight border px-4 py-3 flex items-center justify-between gap-2.5 ${
              runwayInsight.tone === 'critical' || timeGaugeStats.tone === 'critical'
                ? 'border-amber-500/45 bg-amber-500/[0.06]'
                : 'border-slate-200/70 dark:border-white/[0.08]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#D4B274]/14 border border-[#D4B274]/35 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0">
                <Bookmark className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 dark:text-[#F6F8FC] truncate">
                  {primaryBackupVoucher
                    ? `كرت احتياطي جاهز: ${primaryBackupVoucher.label}`
                    : 'كروتي الاحتياطية'}
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-[#9AA3B5] truncate">
                  {primaryBackupVoucher ? (
                    <span dir="ltr" className="font-mono [unicode-bidi:isolate]">
                      {primaryBackupVoucher.code}
                    </span>
                  ) : (
                    'احفظ كرتاً احتياطياً للتبديل الفوري عند نفاد الرصيد'
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {primaryBackupVoucher && (
                <button
                  type="button"
                  data-testid="status-quick-switch-backup-btn"
                  onClick={() => {
                    AndroidBridge.haptic('medium');
                    onQuickSwitchVoucher(primaryBackupVoucher.code);
                  }}
                  className="min-h-[36px] px-2.5 rounded-xl bg-[#00D9F5]/14 hover:bg-[#00D9F5]/22 border border-[#00D9F5]/40 text-sky-700 dark:text-[#00D9F5] text-[10.5px] font-black cursor-pointer transition-colors whitespace-nowrap"
                >
                  تبديل سريع
                </button>
              )}
              <button
                type="button"
                aria-expanded={showBackupPanel}
                data-testid="status-toggle-backup-panel-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  setBackupVouchers(loadBackupVouchers());
                  setShowBackupPanel((v) => !v);
                }}
                className="min-h-[36px] px-2.5 rounded-xl nn-header-chip text-[10.5px] font-extrabold text-slate-700 dark:text-[#D5DCE8] cursor-pointer whitespace-nowrap"
              >
                {showBackupPanel ? 'إخفاء' : primaryBackupVoucher ? 'الكل' : 'إضافة'}
              </button>
            </div>
          </div>

          {showBackupPanel && (
            <BackupVouchersTray
              compact
              items={backupVouchers}
              activeVoucherCode={session.username}
              userUid={userUid}
              cloudSyncState={cloudSyncState}
              automationPrefs={automationPrefs}
              onChangeAutomationPrefs={handleUpdateAutomationPrefs}
              availableGifts={availableGifts}
              onItemsChange={setBackupVouchers}
              onClose={() => setShowBackupPanel(false)}
              onSelectVoucher={(code) => {
                onQuickSwitchVoucher(code);
                setShowBackupPanel(false);
              }}
            />
          )}
        </div>
      )}

      {/* 5. Bottom Actions: Connection Diagnostics + MikroTik Voucher Logout */}
      <div className="flex items-center gap-2">
        {onOpenDiagnostics && (
          <button
            type="button"
            data-testid="status-open-diagnostics-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenDiagnostics();
            }}
            className="min-h-[52px] px-4 rounded-[20px] nn-header-chip text-sky-700 dark:text-[#00D9F5] text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all"
          >
            <Wifi className="w-4 h-4" />
            <span>فحص الاتصال</span>
          </button>
        )}

        {onVoucherLogout && (
          <button
            type="button"
            onClick={() => {
              AndroidBridge.haptic('medium');
              onVoucherLogout();
            }}
            data-testid="status-voucher-logout-btn"
            className="flex-1 min-h-[52px] rounded-[20px] hud-cta-danger text-rose-700 dark:text-rose-200 text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج من الكرت</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
