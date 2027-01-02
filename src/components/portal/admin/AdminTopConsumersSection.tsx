import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Crown,
  Eye,
  EyeOff,
  History,
  Medal,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
  WeeklyCompetitionResetState,
  WeeklyConsumerRankEntry,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerEntry,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
} from '../../../types/nitroFeatures';
import {
  buildWeeklyArchiveRecord,
  computeWeeklyTopConsumers,
  DEFAULT_WEEKLY_COMPETITION_RESET,
  detectFinalizedArchiveDiscrepancy,
  formatDataVolumeMbGb,
  getAdenWeekWindowForMillis,
  getAdenWeekWindowForYmd,
} from '../../../utils/topConsumersLogic';
import {
  DEFAULT_WEEKLY_WINNER_REWARD_CONFIG,
  DEFAULT_WEEKLY_WINNER_SHOWCASE,
} from '../../../utils/weeklyWinnerRewardsLogic';
import { AndroidBridge } from '../../../utils/androidBridge';
import { WeeklyWinnerRewardsPanel } from './WeeklyWinnerRewardsPanel';

interface AdminTopConsumersSectionProps {
  customers: AdminCustomerRecord[];
  customerVoucherUsages: CustomerVoucherUsageRecord[];
  weeklyArchives: WeeklyTopConsumerArchiveRecord[];
  lastUpdatedAtMillis: number | null;
  isRefreshing?: boolean;
  onRefreshSync: () => Promise<void> | void;
  onApplyAuditedCorrection: (
    archived: WeeklyTopConsumerArchiveRecord,
    reason: string
  ) => Promise<void>;
  weeklyShowcase?: WeeklyWinnerShowcaseConfig;
  weeklyRewardConfig?: WeeklyWinnerRewardConfig;
  weeklyCompetitionReset?: WeeklyCompetitionResetState;
  weeklyPrizeCodes?: WeeklyPrizeCodeRecord[];
  weeklyDeliveries?: WeeklyWinnerDeliveryRecord[];
  onToggleHomeWinnerVisibility?: (nextVisible: boolean) => Promise<void> | void;
  onSaveWeeklyRewardConfig?: (next: {
    autoSendEnabled: boolean;
    giftLabel: string;
    messageTemplate: string;
  }) => Promise<void> | void;
  onAddWeeklyPrizeCodes?: (
    rawText: string,
    label: string
  ) => Promise<{ addedCount: number; duplicateCount: number; invalidLines: string[] }>;
  onDeleteWeeklyPrizeCode?: (codeId: string) => Promise<void> | void;
  onSendWeeklyPrizeNow?: (
    archive: WeeklyTopConsumerArchiveRecord
  ) => Promise<{ sentCount: number; outOfStockCount: number }>;
  onAnnounceWeeklyWinnerAndResetContestants?: () => Promise<{
    ok: boolean;
    winnerNames: string[];
    resetAtMillis: number;
  }>;
}

function formatArabicDateTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Aden',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'N';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function CustomerAvatar({
  name,
  avatarData,
  size = 'md',
  rank,
}: {
  name: string;
  avatarData?: string;
  size?: 'sm' | 'md' | 'lg';
  rank?: number;
}) {
  const sizeClass =
    size === 'lg'
      ? 'w-14 h-14 text-base rounded-2xl'
      : size === 'sm'
      ? 'w-9 h-9 text-xs rounded-xl'
      : 'w-11 h-11 text-xs rounded-xl';

  const ringClass =
    rank === 1
      ? 'border-amber-400/80 dark:border-amber-300/80 bg-gradient-to-br from-amber-400/25 via-yellow-300/15 to-amber-600/20 text-amber-800 dark:text-amber-200 shadow-[0_0_20px_-4px_rgba(245,158,11,0.5)]'
      : rank === 2
      ? 'border-slate-400/70 dark:border-slate-300/55 bg-gradient-to-br from-slate-300/30 to-slate-500/15 text-slate-800 dark:text-slate-100'
      : rank === 3
      ? 'border-orange-500/65 dark:border-orange-400/55 bg-gradient-to-br from-orange-500/25 to-amber-700/15 text-orange-900 dark:text-orange-200'
      : 'border-purple-500/25 dark:border-white/12 bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200';

  if (avatarData && avatarData.startsWith('data:image/')) {
    return (
      <img
        src={avatarData}
        alt={name}
        className={`${sizeClass} object-cover border-2 shrink-0 ${ringClass}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} border-2 flex items-center justify-center font-black shrink-0 ${ringClass}`}
    >
      {getInitials(name)}
    </div>
  );
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-yellow-600 text-slate-950 font-black text-xs inline-flex items-center justify-center shrink-0 shadow-[0_6px_14px_-4px_rgba(245,158,11,0.65)]">
        <Crown className="w-4 h-4" strokeWidth={2.5} />
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-slate-300 to-slate-500 text-slate-950 font-black text-xs inline-flex items-center justify-center shrink-0">
        <Medal className="w-4 h-4" strokeWidth={2.3} />
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-400 to-amber-700 text-white font-black text-xs inline-flex items-center justify-center shrink-0">
        <Award className="w-4 h-4" strokeWidth={2.3} />
      </span>
    );
  }
  return (
    <span className="w-8 h-8 rounded-xl bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/70 dark:border-white/10 text-slate-700 dark:text-slate-300 font-black font-mono text-xs tabular-nums inline-flex items-center justify-center shrink-0">
      #{rank}
    </span>
  );
}

export function AdminTopConsumersSection({
  customers,
  customerVoucherUsages,
  weeklyArchives,
  lastUpdatedAtMillis,
  isRefreshing = false,
  onRefreshSync,
  onApplyAuditedCorrection,
  weeklyShowcase = DEFAULT_WEEKLY_WINNER_SHOWCASE,
  weeklyRewardConfig = DEFAULT_WEEKLY_WINNER_REWARD_CONFIG,
  weeklyCompetitionReset = DEFAULT_WEEKLY_COMPETITION_RESET,
  weeklyPrizeCodes = [],
  weeklyDeliveries = [],
  onToggleHomeWinnerVisibility,
  onSaveWeeklyRewardConfig,
  onAddWeeklyPrizeCodes,
  onDeleteWeeklyPrizeCode,
  onSendWeeklyPrizeNow,
  onAnnounceWeeklyWinnerAndResetContestants,
}: AdminTopConsumersSectionProps) {
  const currentWindow = useMemo(() => getAdenWeekWindowForMillis(Date.now()), []);
  const [selectedWeekId, setSelectedWeekId] = useState<string>(currentWindow.weekId);
  const [revealVoucherCodes, setRevealVoucherCodes] = useState(false);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [isApplyingCorrection, setIsApplyingCorrection] = useState(false);
  const [correctionFeedback, setCorrectionFeedback] = useState<string | null>(null);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [showAnnounceResetConfirm, setShowAnnounceResetConfirm] = useState(false);
  const [isAnnouncingAndResetting, setIsAnnouncingAndResetting] = useState(false);
  const [announceResetFeedback, setAnnounceResetFeedback] = useState<string | null>(null);

  // Automatic sync on mount and periodic refresh while visible
  const onRefreshSyncRef = useRef(onRefreshSync);
  onRefreshSyncRef.current = onRefreshSync;
  useEffect(() => {
    void onRefreshSyncRef.current();
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void onRefreshSyncRef.current();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const sortedArchives = useMemo(
    () =>
      [...weeklyArchives]
        .filter((a) => a.status === 'FINALIZED' && a.weekId !== currentWindow.weekId)
        .sort((a, b) => b.weekId.localeCompare(a.weekId)),
    [weeklyArchives, currentWindow.weekId]
  );

  const latestFinalizedArchiveForRewards = useMemo(
    () =>
      [...weeklyArchives]
        .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
        .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null,
    [weeklyArchives]
  );

  const hasActiveResetForCurrentWeek =
    weeklyCompetitionReset.activeWeekId === currentWindow.weekId &&
    weeklyCompetitionReset.resetAtMillis > 0;

  // Live provisional calculation for current active week (strictly weekly-only & post-reset)
  const currentWeekLive = useMemo(() => {
    const computed = computeWeeklyTopConsumers({
      window: currentWindow,
      customers,
      customerVoucherUsages,
      competitionReset: weeklyCompetitionReset,
    });
    return buildWeeklyArchiveRecord({
      computed,
      status: 'PROVISIONAL',
      finalizedAtMillis: null,
    });
  }, [currentWindow, customers, customerVoucherUsages, weeklyCompetitionReset]);

  const activeArchiveRecord = useMemo<WeeklyTopConsumerArchiveRecord>(() => {
    if (selectedWeekId === currentWindow.weekId) {
      return currentWeekLive;
    }
    const found = sortedArchives.find((a) => a.weekId === selectedWeekId);
    return found ?? currentWeekLive;
  }, [selectedWeekId, currentWindow.weekId, currentWeekLive, sortedArchives]);

  const isViewingCurrentWeek = activeArchiveRecord.status === 'PROVISIONAL';

  // Detect if late offline logs arrived after a past week was already finalized (read-only advisory)
  const discrepancyCheck = useMemo(() => {
    if (isViewingCurrentWeek) return null;
    const win = getAdenWeekWindowForYmd(activeArchiveRecord.weekId);
    const recomputed = computeWeeklyTopConsumers({
      window: win,
      customers,
      customerVoucherUsages,
    });
    return detectFinalizedArchiveDiscrepancy({
      archived: activeArchiveRecord,
      recomputed,
    });
  }, [isViewingCurrentWeek, activeArchiveRecord, customers, customerVoucherUsages]);

  const maxRowBytes = activeArchiveRecord.top10[0]?.totalBytes ?? 1;

  const handleOpenWeek = (weekId: string) => {
    AndroidBridge.haptic('light');
    setSelectedWeekId(weekId);
    setExpandedUid(null);
    setShowCorrectionForm(false);
    setCorrectionFeedback(null);
  };

  const handleCommitCorrection = async () => {
    const clean = correctionReason.trim();
    if (!clean || isViewingCurrentWeek) return;
    setIsApplyingCorrection(true);
    setCorrectionFeedback(null);
    try {
      await onApplyAuditedCorrection(activeArchiveRecord, clean);
      setCorrectionReason('');
      setShowCorrectionForm(false);
      setCorrectionFeedback('تم تسجيل عملية التصحيح الموثّقة وتحديث سجل الأسبوع بنجاح.');
    } catch (err) {
      setCorrectionFeedback(
        err instanceof Error ? err.message : 'تعذر تسجيل عملية التصحيح.'
      );
    } finally {
      setIsApplyingCorrection(false);
    }
  };

  const renderWinnerIdentity = (winner: WeeklyWinnerEntry, index: number) => (
    <div
      key={winner.uid}
      data-testid={`weekly-winner-card-${index}`}
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-white/80 dark:bg-[#0D1426]/85 border border-amber-500/35 dark:border-amber-400/35 p-3.5"
    >
      <div className="flex items-center gap-3 min-w-0">
        <CustomerAvatar
          name={winner.customerName}
          avatarData={winner.avatarData}
          size="lg"
          rank={1}
        />
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
              {winner.customerName}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-700 dark:text-amber-300">
              <Crown className="w-3.5 h-3.5" />
              المركز الأول
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-600 dark:text-[#9CA8C7]">
            <span className="inline-flex items-center gap-1 font-mono font-bold">
              <CreditCard className="w-3 h-3 text-purple-600 dark:text-[#C084FC]" />
              {revealVoucherCodes
                ? winner.primaryVoucherCode
                : winner.primaryMaskedVoucher}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-bold text-amber-700 dark:text-amber-300">
              {winner.percentOfTotal.toFixed(1)}% من استهلاك الأسبوع
            </span>
          </div>
        </div>
      </div>

      <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-amber-500/15">
        <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
          {formatDataVolumeMbGb(winner.totalBytes)}
        </div>
        {winner.hasSeparateDlUl ? (
          <div className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums text-slate-600 dark:text-[#9CA8C7]">
            <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300 font-bold">
              <ArrowDown className="w-3 h-3" />
              {formatDataVolumeMbGb(winner.downloadBytes)}
            </span>
            <span className="inline-flex items-center gap-0.5 text-purple-700 dark:text-[#C084FC] font-bold">
              <ArrowUp className="w-3 h-3" />
              {formatDataVolumeMbGb(winner.uploadBytes)}
            </span>
          </div>
        ) : (
          <div className="text-[10px] text-slate-500 dark:text-[#94A3B8]">
            الإجمالي الفعلي المسجّل
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="space-y-4"
      data-testid="admin-top-consumers-section"
    >
      {/* Top Toolbar: Week Selector + Sync Refresh + Voucher Mask Toggle */}
      <div className="relative rounded-[20px] hud-glass-panel nn-surface-smoked p-3.5 sm:p-4 space-y-3 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
              TOP CONSUMERS ANALYTICS
            </span>
            <div className="flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-600 dark:text-[#E8CFA0] shrink-0" />
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                أفضل العملاء والفائز الأسبوعي
              </h3>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC]">
              احتساب أسبوعي فقط (غير تراكمي) لأعلى 10 متسابقين (توقيت صنعاء/عدن · السبت ← الجمعة)
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setRevealVoucherCodes((v) => !v)}
              data-testid="top-consumers-toggle-mask-btn"
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl nn-header-chip text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {revealVoucherCodes ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>إخفاء الكروت</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>إظهار الكروت</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => {
                AndroidBridge.haptic('light');
                void onRefreshSync();
              }}
              data-testid="top-consumers-refresh-btn"
              className="min-h-[38px] px-3 py-1.5 rounded-xl nn-btn-primary text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshing ? 'جاري المزامنة...' : 'مزامنة تلقائية'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
            <label
              htmlFor="top-consumers-week-select"
              className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7] whitespace-nowrap"
            >
              الأسبوع المعروض:
            </label>
            <select
              id="top-consumers-week-select"
              data-testid="top-consumers-week-select"
              value={activeArchiveRecord.weekId}
              onChange={(e) => handleOpenWeek(e.target.value)}
              className="flex-1 min-w-0 w-full sm:w-auto max-w-sm min-h-[36px] rounded-xl bg-white dark:bg-[#0E162B] border border-indigo-500/20 dark:border-white/15 px-3 py-1 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value={currentWindow.weekId}>
                الأسبوع الجاري ({currentWindow.startYmd} ← {currentWindow.endYmd}) · مؤقت
              </option>
              {sortedArchives.map((arch) => (
                <option key={arch.weekId} value={arch.weekId}>
                  أسبوع {arch.startYmd} ← {arch.endYmd} (معتمد)
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-[#94A3B8] font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              آخر تحديث:{' '}
              {lastUpdatedAtMillis ? formatArabicDateTime(lastUpdatedAtMillis) : 'مباشر'}
            </span>
          </div>
        </div>
      </div>

      {/* Celebratory Weekly Winner Spotlight */}
      <motion.section
        key={activeArchiveRecord.weekId}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
        data-testid="weekly-winner-spotlight"
        className={`relative rounded-[22px] p-4 sm:p-5 border overflow-hidden ${
          isViewingCurrentWeek
            ? 'bg-gradient-to-br from-purple-500/12 via-white/95 to-amber-500/10 dark:from-[#0C1B33] dark:via-[#0B1222] dark:to-[#1D160A] border-purple-500/35 dark:border-[#C084FC]/35'
            : 'bg-gradient-to-br from-amber-400/18 via-amber-50/95 to-yellow-500/12 dark:from-[#221908] dark:via-[#12131F] dark:to-[#1B1409] border-amber-500/50 dark:border-amber-400/45'
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/80 to-transparent"
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isViewingCurrentWeek
                  ? 'bg-purple-500/15 dark:bg-[#C084FC]/18 text-purple-700 dark:text-[#C084FC] border border-purple-500/35'
                  : 'bg-amber-500/20 dark:bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-500/45'
              }`}
            >
              {isViewingCurrentWeek ? (
                <Sparkles className="w-4.5 h-4.5" />
              ) : (
                <Crown className="w-4.5 h-4.5" />
              )}
            </span>
            <div>
              <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                {isViewingCurrentWeek
                  ? 'المتصدر الحالي للأسبوع (ترتيب مؤقت)'
                  : activeArchiveRecord.isJointTie
                  ? 'الفائزون المشتركون للأسبوع (تعادل تام)'
                  : 'الفائز الأسبوعي المعتمد'}
              </h4>
              <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-[#9CA8C7]">
                الفترة: {activeArchiveRecord.startYmd} ← {activeArchiveRecord.endYmd}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="weekly-status-indicator"
              className={`inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-1 rounded-lg border ${
                isViewingCurrentWeek
                  ? 'bg-purple-500/12 dark:bg-[#C084FC]/14 border-purple-500/35 text-purple-800 dark:text-[#C084FC]'
                  : 'bg-emerald-500/14 dark:bg-emerald-400/16 border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {isViewingCurrentWeek ? (
                <>
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>قابل للتحديث حتى نهاية الأسبوع</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>معتمد تلقائياً بلا قرعة</span>
                </>
              )}
            </span>
          </div>
        </div>

        {isViewingCurrentWeek && hasActiveResetForCurrentWeek && (
          <div
            data-testid="weekly-competition-reset-banner"
            className="mb-3 rounded-xl bg-purple-500/10 dark:bg-purple-500/12 border border-purple-500/30 px-3 py-2 flex items-start gap-2 text-[11px] text-purple-950 dark:text-purple-100"
          >
            <RotateCcw className="w-3.5 h-3.5 text-purple-700 dark:text-[#C084FC] shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="font-black">احتساب أسبوعي غير تراكمي:</strong>{' '}
              تم تصفير استهلاك المتسابقين فقط منذ{' '}
              <span className="font-mono tabular-nums font-bold">
                {formatArabicDateTime(weeklyCompetitionReset.resetAtMillis)}
              </span>{' '}
              (يُحتسب فقط الاستهلاك الجديد بعد إعلان الفائز، دون التأثير على سجلات العملاء الشخصية).
            </div>
          </div>
        )}

        {announceResetFeedback && (
          <div
            role="status"
            data-testid="weekly-announce-reset-feedback"
            className="mb-3 rounded-xl bg-emerald-500/12 border border-emerald-500/35 px-3 py-2 text-[11.5px] font-bold text-emerald-900 dark:text-emerald-200"
          >
            {announceResetFeedback}
          </div>
        )}

        {activeArchiveRecord.winners.length === 0 ? (
          <div
            data-testid="weekly-empty-state"
            className="rounded-2xl bg-white/75 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.08] p-5 text-center space-y-1.5"
          >
            <p className="text-sm font-black text-slate-800 dark:text-white">
              {isViewingCurrentWeek && hasActiveResetForCurrentWeek
                ? 'تم تصفير استهلاك المتسابقين بنجاح — في انتظار استهلاك جديد لهذه الجولة'
                : 'لا توجد سجلات استهلاك حقيقية مسجّلة خلال هذا الأسبوع حتى الآن'}
            </p>
            <p className="text-xs text-slate-600 dark:text-[#9CA8C7] max-w-md mx-auto leading-relaxed">
              {isViewingCurrentWeek && hasActiveResetForCurrentWeek
                ? 'يبدأ الترتيب من 0 MB بعد إعلان الفائز الأسبوعي مع الحفاظ الكامل على سجلات العملاء وأرصدة الكروت.'
                : 'يعتمد هذا القسم حصرياً على سجلات الاستهلاك الفعلية الأسبوعية ولا يجمع استهلاك الأسابيع السابقة.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeArchiveRecord.isJointTie && (
              <div className="rounded-xl bg-amber-500/12 dark:bg-amber-400/15 border border-amber-500/35 px-3 py-2 text-[11.5px] font-bold text-amber-900 dark:text-amber-200">
                تساوى {activeArchiveRecord.winners.length} عملاء تماماً في أعلى استهلاك خلال الأسبوع — تم اعتمادهم كفائزين مشتركين تلقائياً دون قرعة.
              </div>
            )}
            <div className="grid grid-cols-1 gap-2.5">
              {activeArchiveRecord.winners.map((w, idx) =>
                renderWinnerIdentity(w, idx)
              )}
            </div>

            {isViewingCurrentWeek && onAnnounceWeeklyWinnerAndResetContestants && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.08]">
                {!showAnnounceResetConfirm ? (
                  <button
                    type="button"
                    data-testid="announce-winner-and-reset-contestants-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setAnnounceResetFeedback(null);
                      setShowAnnounceResetConfirm(true);
                    }}
                    className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>إعلان الفائز الأسبوعي وتصفير استهلاك المتسابقين</span>
                  </button>
                ) : (
                  <div
                    data-testid="announce-winner-reset-confirm-box"
                    className="rounded-2xl bg-amber-500/10 dark:bg-amber-500/12 border border-amber-500/40 p-3 space-y-2.5"
                  >
                    <div className="text-xs font-black text-amber-950 dark:text-amber-200">
                      تأكيد إعلان الفائز وتصفير استهلاك المتسابقين فقط
                    </div>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-200/85 leading-relaxed">
                      سيتم إعلان المتصدر الحالي في بطاقة الفائز الأسبوعي، وتصفير عدّاد المنافسة للمتسابقين فقط إلى{' '}
                      <strong className="font-mono">0 MB</strong> لبدء الاحتساب الأسبوعي من جديد — دون حذف أو تعديل بيانات العملاء أو كروتهم أو أرصدة الباقات.
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={isAnnouncingAndResetting}
                        data-testid="confirm-announce-reset-contestants-btn"
                        onClick={async () => {
                          AndroidBridge.haptic('medium');
                          setIsAnnouncingAndResetting(true);
                          try {
                            const res = await onAnnounceWeeklyWinnerAndResetContestants();
                            if (res.ok) {
                              setShowAnnounceResetConfirm(false);
                              setAnnounceResetFeedback(
                                `تم إعلان الفائز (${res.winnerNames.join(' & ')}) وتصفير استهلاك المتسابقين فقط بنجاح.`
                              );
                            }
                          } finally {
                            setIsAnnouncingAndResetting(false);
                          }
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <RotateCcw
                          className={`w-3.5 h-3.5 ${isAnnouncingAndResetting ? 'animate-spin' : ''}`}
                        />
                        <span>
                          {isAnnouncingAndResetting
                            ? 'جاري الإعلان والتصفير...'
                            : 'تأكيد الإعلان والتصفير'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={isAnnouncingAndResetting}
                        onClick={() => setShowAnnounceResetConfirm(false)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/[0.07] text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </motion.section>

      {/* Home Display Toggle, Auto-Send Prize Toggle & Dedicated Prize Codes Box */}
      {onToggleHomeWinnerVisibility &&
        onSaveWeeklyRewardConfig &&
        onAddWeeklyPrizeCodes &&
        onDeleteWeeklyPrizeCode &&
        onSendWeeklyPrizeNow && (
          <WeeklyWinnerRewardsPanel
            latestFinalizedArchive={latestFinalizedArchiveForRewards}
            showcase={weeklyShowcase}
            rewardConfig={weeklyRewardConfig}
            prizeCodes={weeklyPrizeCodes}
            deliveries={weeklyDeliveries}
            onToggleHomeVisibility={onToggleHomeWinnerVisibility}
            onSaveRewardConfig={onSaveWeeklyRewardConfig}
            onAddPrizeCodes={onAddWeeklyPrizeCodes}
            onDeletePrizeCode={onDeleteWeeklyPrizeCode}
            onSendPrizeNowForArchive={onSendWeeklyPrizeNow}
          />
        )}

      {/* Audited Late-Sync Correction Advisory (Finalized Archive Only) */}
      {!isViewingCurrentWeek && discrepancyCheck?.hasDiscrepancy && (
        <div
          data-testid="weekly-discrepancy-banner"
          className="rounded-2xl bg-amber-500/12 dark:bg-amber-500/15 border border-amber-500/45 p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4.5 h-4.5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1 min-w-0">
              <div className="text-xs font-black text-amber-950 dark:text-amber-200">
                وصلت سجلات استهلاك متأخرة بعد اعتماد هذا الأسبوع (النتيجة المعتمدة محفوظة دون تغيير تلقائي)
              </div>
              <p className="text-[11px] text-amber-900/90 dark:text-amber-200/85 leading-relaxed">
                الإجمالي المعتمد سابقاً:{' '}
                <strong className="font-mono tabular-nums">
                  {formatDataVolumeMbGb(discrepancyCheck.previousTotalWeeklyBytes)}
                </strong>{' '}
                · الإجمالي بعد السجلات المتأخرة:{' '}
                <strong className="font-mono tabular-nums">
                  {formatDataVolumeMbGb(discrepancyCheck.liveTotalWeeklyBytes)}
                </strong>{' '}
                (الفرق: {discrepancyCheck.deltaBytes >= 0 ? '+' : ''}
                {formatDataVolumeMbGb(Math.abs(discrepancyCheck.deltaBytes))}). لا يتم تعديل الفائز السابق إلا بعملية تصحيح موثقة.
              </p>
            </div>
          </div>

          {!showCorrectionForm ? (
            <button
              type="button"
              onClick={() => setShowCorrectionForm(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11.5px] font-black cursor-pointer transition-colors"
            >
              تسجيل عملية تصحيح موثّقة
            </button>
          ) : (
            <div className="space-y-2 pt-1">
              <input
                type="text"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="اكتب سبب التصحيح (مثال: مزامنة سجلات جهاز عميل بعد عودة الإنترنت)"
                className="w-full min-h-[38px] rounded-xl bg-white dark:bg-[#0D1426] border border-amber-500/40 px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isApplyingCorrection || !correctionReason.trim()}
                  onClick={handleCommitCorrection}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                >
                  {isApplyingCorrection ? 'جاري التوثيق...' : 'اعتماد التصحيح في السجل'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCorrectionForm(false)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {correctionFeedback && (
        <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/35 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
          {correctionFeedback}
        </div>
      )}

      {/* Weekly KPI Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-2xl hud-subpanel p-3.5 space-y-1">
          <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            إجمالي استهلاك الأسبوع
          </div>
          <div
            data-testid="weekly-total-bytes-kpi"
            className="text-base sm:text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white"
          >
            {formatDataVolumeMbGb(activeArchiveRecord.totalWeeklyBytes)}
          </div>
        </div>

        <div className="rounded-2xl hud-subpanel p-3.5 space-y-1">
          <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            التنزيل / التحميل
          </div>
          {activeArchiveRecord.hasSeparateDlUl ? (
            <div className="text-xs sm:text-sm font-black font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
              <span className="text-emerald-700 dark:text-emerald-300">
                ↓ {formatDataVolumeMbGb(activeArchiveRecord.totalWeeklyDownloadBytes)}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-purple-700 dark:text-[#C084FC]">
                ↑ {formatDataVolumeMbGb(activeArchiveRecord.totalWeeklyUploadBytes)}
              </span>
            </div>
          ) : (
            <div className="text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
              الإجمالي فقط (غير مفصّل)
            </div>
          )}
        </div>

        <div className="rounded-2xl hud-subpanel p-3.5 space-y-1">
          <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7] flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
            <span>العملاء النشطون</span>
          </div>
          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-purple-700 dark:text-[#C084FC]">
            {activeArchiveRecord.activeConsumersCount}
          </div>
        </div>

        <div className="rounded-2xl hud-subpanel p-3.5 space-y-1">
          <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            حصة المتصدر #1
          </div>
          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
            {(activeArchiveRecord.top10[0]?.percentOfTotal ?? 0).toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Visual Comparison Bar Chart for Top 10 */}
      {activeArchiveRecord.top10.length > 0 && (
        <section className="rounded-[20px] hud-glass-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              مخطط مقارنة استهلاك أفضل 10 عملاء
            </h4>
            <span className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-[#94A3B8]">
              أعلى {activeArchiveRecord.top10.length} عملاء
            </span>
          </div>
          <div className="space-y-2">
            {activeArchiveRecord.top10.map((entry) => {
              const widthPct = Math.max(
                4,
                Math.round((entry.totalBytes * 100) / Math.max(1, maxRowBytes))
              );
              const barColor =
                entry.rank === 1
                  ? 'bg-gradient-to-l from-amber-400 to-yellow-500'
                  : entry.rank === 2
                  ? 'bg-gradient-to-l from-slate-400 to-slate-500 dark:from-slate-300 dark:to-slate-500'
                  : entry.rank === 3
                  ? 'bg-gradient-to-l from-orange-400 to-amber-600'
                  : 'bg-gradient-to-l from-purple-500 to-indigo-500 dark:from-[#C084FC] dark:to-[#6366F1]';
              return (
                <div key={`bar-${entry.uid}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      <span className="font-mono text-slate-500 dark:text-[#94A3B8] me-1.5">
                        #{entry.rank}
                      </span>
                      {entry.customerName}
                    </span>
                    <span className="font-mono font-extrabold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                      {formatDataVolumeMbGb(entry.totalBytes)}{' '}
                      <span className="text-[10px] text-slate-500 dark:text-[#94A3B8]">
                        ({entry.percentOfTotal.toFixed(1)}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Ranked Top 10 Leaderboard List */}
      <section
        data-testid="top-10-leaderboard"
        className="rounded-[20px] hud-glass-panel p-3.5 sm:p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            لوحة ترتيب أفضل 10 عملاء
          </h4>
          <span className="text-[10.5px] text-slate-500 dark:text-[#94A3B8]">
            اضغط على أي عميل لعرض تفاصيل الكروت والأيام
          </span>
        </div>

        {activeArchiveRecord.top10.length === 0 ? (
          <div className="py-8 text-center text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
            لا يوجد عملاء باستهلاك مسجل في هذا الأسبوع.
          </div>
        ) : (
          <div className="space-y-2">
            {activeArchiveRecord.top10.map((entry: WeeklyConsumerRankEntry) => {
              const isExpanded = expandedUid === entry.uid;
              const isGold = entry.rank === 1;
              const isSilver = entry.rank === 2;
              const isBronze = entry.rank === 3;
              const rowSurfaceClass = isGold
                ? 'bg-gradient-to-l from-amber-500/14 via-amber-50/75 to-white dark:from-amber-500/16 dark:via-[#17150F] dark:to-[#0E1426] border-amber-500/45 dark:border-amber-400/50'
                : isSilver
                ? 'bg-gradient-to-l from-slate-300/20 via-slate-50/70 to-white dark:from-slate-400/14 dark:via-[#121828] dark:to-[#0E1426] border-slate-400/45 dark:border-slate-300/35'
                : isBronze
                ? 'bg-gradient-to-l from-orange-500/14 via-orange-50/60 to-white dark:from-orange-500/14 dark:via-[#181414] dark:to-[#0E1426] border-orange-500/40 dark:border-orange-400/40'
                : 'bg-white/70 dark:bg-white/[0.025] border-slate-200/80 dark:border-white/[0.08]';

              return (
                <div
                  key={entry.uid}
                  data-testid={`top-consumer-row-${entry.rank}`}
                  className={`rounded-2xl border transition-colors overflow-hidden ${rowSurfaceClass}`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setExpandedUid((prev) =>
                        prev === entry.uid ? null : entry.uid
                      );
                    }}
                    className="w-full text-start p-3 flex items-center justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <RankBadge rank={entry.rank} />
                      <CustomerAvatar
                        name={entry.customerName}
                        avatarData={entry.avatarData}
                        size="sm"
                        rank={entry.rank}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                            {entry.customerName}
                          </span>
                          {entry.linkedVouchersCount > 1 && (
                            <span className="text-[9.5px] font-extrabold text-purple-700 dark:text-[#C084FC] whitespace-nowrap">
                              ({entry.linkedVouchersCount} كروت)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                          <span className="font-mono font-bold">
                            {revealVoucherCodes
                              ? entry.primaryVoucherCode
                              : entry.primaryMaskedVoucher}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            آخر نشاط: {formatArabicDateTime(entry.lastActivityAtMillis)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-end space-y-0.5">
                        <div
                          className={`text-xs sm:text-sm font-black font-mono tabular-nums ${
                            isGold
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {formatDataVolumeMbGb(entry.totalBytes)}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-[#94A3B8]">
                          {entry.percentOfTotal.toFixed(1)}%
                          {entry.hasSeparateDlUl && (
                            <span className="ms-1.5">
                              ↓{formatDataVolumeMbGb(entry.downloadBytes)} ↑
                              {formatDataVolumeMbGb(entry.uploadBytes)}
                            </span>
                          )}
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden border-t border-slate-200/70 dark:border-white/[0.07] bg-slate-50/75 dark:bg-[#090F1E]/75"
                      >
                        <div className="p-3.5 space-y-3 text-xs">
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                              تفاصيل الكروت المرتبطة بحساب العميل خلال الأسبوع ({entry.vouchers.length})
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {entry.vouchers.map((v) => (
                                <div
                                  key={v.voucherCode}
                                  className="rounded-xl bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07] p-2.5 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-mono font-black text-slate-900 dark:text-white truncate">
                                      {revealVoucherCodes ? v.voucherCode : v.maskedCode}
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-[#94A3B8] truncate">
                                      {v.packageName}
                                    </div>
                                  </div>
                                  <div className="text-end font-mono tabular-nums shrink-0">
                                    <div className="font-black text-purple-700 dark:text-[#C084FC]">
                                      {formatDataVolumeMbGb(v.bytesUsed)}
                                    </div>
                                    {v.hasSeparateDlUl && (
                                      <div className="text-[9.5px] text-slate-500 dark:text-[#94A3B8]">
                                        ↓{formatDataVolumeMbGb(v.downloadBytes)} · ↑
                                        {formatDataVolumeMbGb(v.uploadBytes)}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {entry.dailyPoints.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                                التوزيع اليومي للاستهلاك
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {entry.dailyPoints.map((d) => (
                                  <div
                                    key={d.dateYmd}
                                    className="rounded-lg bg-white/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] px-2.5 py-1 text-[10.5px] font-mono tabular-nums"
                                  >
                                    <span className="text-slate-500 dark:text-[#94A3B8] me-1.5">
                                      {d.dateYmd}
                                    </span>
                                    <strong className="text-slate-900 dark:text-white">
                                      {formatDataVolumeMbGb(d.bytesUsed)}
                                    </strong>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Audited Correction History (if any exists for this archived week) */}
      {activeArchiveRecord.correctionLogs.length > 0 && (
        <section className="rounded-[20px] hud-subpanel p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>سجل التصحيحات الموثّقة لهذا الأسبوع ({activeArchiveRecord.correctionLogs.length})</span>
          </div>
          <div className="space-y-2">
            {activeArchiveRecord.correctionLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-white/75 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.08] p-2.5 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {log.reason}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-[#94A3B8]">
                    {formatArabicDateTime(log.correctedAtMillis)}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] font-mono tabular-nums">
                  قبل: {log.previousWinnerNames.join('، ') || '—'} (
                  {formatDataVolumeMbGb(log.previousTotalWeeklyBytes)}) ← بعد:{' '}
                  {log.newWinnerNames.join('، ') || '—'} (
                  {formatDataVolumeMbGb(log.newTotalWeeklyBytes)})
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Historical Weekly Winners Archive */}
      <section
        data-testid="weekly-winners-history-archive"
        className="rounded-[20px] hud-glass-panel p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4.5 h-4.5 text-amber-600 dark:text-amber-300 shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                سجل الفائزين في الأسابيع السابقة
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                سجل تاريخي معتمد لا يُعاد تعديله تلقائياً — اضغط أي أسبوع لاستعراض ترتيب أفضل 10
              </p>
            </div>
          </div>
          <span className="text-[11px] font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
            {sortedArchives.length} أسبوع
          </span>
        </div>

        {sortedArchives.length === 0 ? (
          <div className="rounded-2xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07] p-4 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
            لم تنتهِ بعد أي أسابيع سابقة مسجّلة. عند انتهاء الأسبوع الجاري (الجمعة 23:59 بتوقيت صنعاء/عدن)، سيُعتمد الفائز ويُحفظ هنا تلقائياً.
          </div>
        ) : (
          <div className="space-y-2">
            {sortedArchives.map((arch) => {
              const isSelected = activeArchiveRecord.weekId === arch.weekId;
              const winnerNames = arch.winners
                .map((w) => w.customerName)
                .join(' & ');
              const primaryWinner = arch.winners[0];
              return (
                <div
                  key={arch.weekId}
                  data-testid={`weekly-archive-item-${arch.weekId}`}
                  className={`rounded-2xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                    isSelected
                      ? 'bg-amber-500/12 dark:bg-amber-400/14 border-amber-500/50 dark:border-amber-400/50'
                      : 'bg-white/70 dark:bg-white/[0.025] border-slate-200/80 dark:border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CustomerAvatar
                      name={winnerNames || 'فائز'}
                      avatarData={primaryWinner?.avatarData}
                      size="sm"
                      rank={1}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {winnerNames || 'لا يوجد فائز'}
                        </span>
                        {arch.isJointTie && (
                          <span className="text-[9.5px] font-black text-amber-700 dark:text-amber-300">
                            (فوز مشترك)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-[10.5px] text-slate-600 dark:text-[#9CA8C7] font-mono tabular-nums">
                        <span>
                          {arch.startYmd} ← {arch.endYmd}
                        </span>
                        {primaryWinner && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {revealVoucherCodes
                                ? primaryWinner.primaryVoucherCode
                                : primaryWinner.primaryMaskedVoucher}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-end font-mono tabular-nums">
                      <div className="text-xs sm:text-sm font-black text-amber-700 dark:text-amber-300">
                        {formatDataVolumeMbGb(primaryWinner?.totalBytes ?? 0)}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-[#94A3B8]">
                        الإجمالي: {formatDataVolumeMbGb(arch.totalWeeklyBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenWeek(arch.weekId)}
                      className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-100 hover:bg-amber-500/15 dark:bg-white/[0.06] dark:hover:bg-amber-400/20 text-slate-800 dark:text-slate-100 border border-slate-300/60 dark:border-white/10'
                      }`}
                    >
                      {isSelected ? 'قيد العرض' : 'أفضل 10'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
