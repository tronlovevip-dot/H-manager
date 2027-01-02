import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Flame,
  History,
  Medal,
  RefreshCw,
  Trophy,
} from 'lucide-react';
import {
  getLeaderboardTop50,
  getMyPointsLedger,
  type LeaderboardEntry,
  type PointsLedgerEntry,
  type UserFootballProfile,
  type UserMatchPrediction,
} from '../../services/footballFirestoreService';
import {
  formatArabicKickoffTime,
  formatScoringCategoryAr,
} from '../../utils/rewardsHubConfig';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  LeaderboardPointIcon,
  NitroPointIcon,
  PredictionPointIcon,
} from './PointIcons';

import { fetchUserDailyCheckInKeys } from '../../services/dailyStreakService';
import { loadLocalDailyCheckIns } from '../../utils/dailyStreakLogic';

interface PointsHistoryLeaderboardViewProps {
  currentUserUid: string;
  currentUserDisplayName?: string;
  totalPoints: number;
  predictionPoints?: number;
  leaderboardPoints?: number;
  profile: UserFootballProfile | null;
  predictions: UserMatchPrediction[];
  onBack: () => void;
  onRefreshParent?: () => void;
}

type HistoryTab = 'leaderboard' | 'ledger';
type LedgerFilter = 'all' | 'predictions' | 'redemptions' | 'checkins';

export function PointsHistoryLeaderboardView({
  currentUserUid,
  currentUserDisplayName = '',
  totalPoints,
  predictionPoints,
  leaderboardPoints,
  profile,
  predictions,
  onBack,
  onRefreshParent,
}: PointsHistoryLeaderboardViewProps) {
  const effectivePredictionPoints = predictionPoints ?? 0;
  const effectiveLeaderboardPoints = leaderboardPoints ?? profile?.totalPoints ?? effectivePredictionPoints;
  const [activeTab, setActiveTab] = useState<HistoryTab>('leaderboard');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardUpdatedAt, setLeaderboardUpdatedAt] = useState<string | null>(null);
  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [checkInKeys, setCheckInKeys] = useState<string[]>(() =>
    loadLocalDailyCheckIns(currentUserUid)
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [lbRes, ledgerRes, loadedCheckIns] = await Promise.all([
        getLeaderboardTop50({ forceRefresh: isRefresh }),
        getMyPointsLedger(),
        fetchUserDailyCheckInKeys(currentUserUid),
      ]);
      setLeaderboard(lbRes.entries);
      setLeaderboardUpdatedAt(lbRes.updatedAt);
      setLedger(ledgerRes.entries);
      setCheckInKeys(loadedCheckIns);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUserUid]);

  useEffect(() => {
    void loadData(false);
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void loadData(true);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  const settledPredictionsFallback = predictions.filter((p) => p.settled);
  const myRankEntry = leaderboard.find((e) => e.userId === currentUserUid);
  const cutoffEntry = leaderboard.length >= 50 ? leaderboard[49] : null;
  const pointsGapToTop50 =
    !myRankEntry && cutoffEntry
      ? Math.max(1, cutoffEntry.totalPoints - effectiveLeaderboardPoints + 1)
      : null;
  const filteredLedger = ledger.filter((item) => {
    if (ledgerFilter === 'checkins') return false;
    if (ledgerFilter === 'all') return true;
    const isRedemption =
      item.scoringType === 'prizeRedemption' ||
      item.source === 'prediction_prize_redemption' ||
      item.pointsDelta < 0;
    return ledgerFilter === 'redemptions' ? isRedemption : !isRedemption;
  });
  const visibleCheckIns =
    ledgerFilter === 'all' || ledgerFilter === 'checkins'
      ? [...checkInKeys].sort().reverse()
      : [];

  return (
    <section
      dir="rtl"
      data-testid="points-history-leaderboard-view"
      className="space-y-4 pb-6"
    >
      {/* Top Sub-View Header with clear Back button */}
      <div className="nitro-cockpit-screen rounded-[24px] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            data-testid="rewards-back-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onBack();
            }}
            className="min-h-[44px] px-3.5 rounded-2xl glass-pill inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
          >
            <ArrowRight className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
            <span>رجوع</span>
          </button>

          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
            سجل النقاط والمتصدرين
          </h2>

          <button
            type="button"
            aria-label="تحديث البيانات"
            disabled={refreshing}
            onClick={() => {
              AndroidBridge.haptic('light');
              void loadData(true);
              onRefreshParent?.();
            }}
            className="min-h-[44px] min-w-[44px] rounded-2xl glass-pill inline-flex items-center justify-center text-slate-700 dark:text-[#B4C0DC] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* User Personal Points Strip */}
        <div className="cyber-subcard rounded-[20px] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-[#94A3B8]">
              <NitroPointIcon size="xs" alt="" />
              <span>رصيد نقاط نيترو الحالي</span>
            </p>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {totalPoints.toLocaleString('en-US')}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-purple-700 dark:text-[#D8B4FE]">
                <span>نقطة نيترو</span>
              </span>
            </div>
          </div>

          <div className="text-left sm:text-right space-y-1 text-xs text-slate-600 dark:text-[#B4C0DC]">
            <div className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              <PredictionPointIcon size="xs" alt="" className="ring-1 ring-white/40" />
              <span>نقاط التوقعات: {effectivePredictionPoints.toLocaleString('en-US')} / 10</span>
            </div>
            <div className="inline-flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300 tabular-nums">
              <LeaderboardPointIcon size="sm" alt="" />
              <span>نقاط الصدارة التراكمية: {effectiveLeaderboardPoints.toLocaleString('en-US')}</span>
            </div>
            <div className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
              {myRankEntry ? `المركز #${myRankEntry.rank} بين المتصدرين` : 'واصل التوقع لدخول أفضل 50'}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
              <span>{profile?.exactCount ?? 0} توقع أهداف</span>
              <span aria-hidden="true">·</span>
              <span>{profile?.settledCount ?? settledPredictionsFallback.length} محسومة</span>
            </div>
          </div>
        </div>

        {/* Segmented Control: Leaderboard vs My Points Ledger */}
        <div
          role="tablist"
          aria-label="أقسام السجل والمتصدرين"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/75 dark:bg-white/[0.05] border border-slate-300/60 dark:border-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'leaderboard'}
            data-testid="history-tab-leaderboard"
            onClick={() => {
              AndroidBridge.haptic('light');
              setActiveTab('leaderboard');
            }}
            className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'leaderboard'
                ? 'bg-white dark:bg-[#131B36] text-slate-900 dark:text-white shadow-sm border border-purple-500/35 dark:border-[#C084FC]/35'
                : 'text-slate-600 dark:text-[#94A3B8] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Trophy className="w-4 h-4 text-amber-500 dark:text-amber-300 shrink-0" />
            <span>أفضل 50 متصدر</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ledger'}
            data-testid="history-tab-ledger"
            onClick={() => {
              AndroidBridge.haptic('light');
              setActiveTab('ledger');
            }}
            className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-white dark:bg-[#0D1628] text-slate-900 dark:text-white shadow-sm border border-purple-500/40 dark:border-[#C084FC]/40'
                : 'text-slate-600 dark:text-[#94A3B8] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
            <span>سجل نقاطي</span>
          </button>
        </div>
      </div>

      {/* Tab Body */}
      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="hud-skeleton h-16 rounded-2xl" />
          ))}
        </div>
      ) : activeTab === 'leaderboard' ? (
        <div className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#94A3B8]">
            <span className="font-bold text-slate-700 dark:text-[#CBD5E1]">
              ترتيب المتصدرين في نيترو
            </span>
            {leaderboardUpdatedAt && (
              <span className="tabular-nums">
                آخر تحديث: {formatArabicKickoffTime(leaderboardUpdatedAt)}
              </span>
            )}
          </div>

          {leaderboard.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Award className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                قائمة المتصدرين لم تُسجّل نتائج بعد
              </p>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                كن أول من يتوقع نتائج المباريات ويحصد النقاط ليتصدر القائمة.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
              {leaderboard.map((entry) => {
                const isMe = entry.userId === currentUserUid;
                const rankColor =
                  entry.rank === 1
                    ? 'text-amber-600 dark:text-amber-300'
                    : entry.rank === 2
                    ? 'text-slate-600 dark:text-slate-200'
                    : entry.rank === 3
                    ? 'text-orange-600 dark:text-orange-300'
                    : 'text-slate-500 dark:text-[#94A3B8]';

                return (
                  <div
                    key={entry.userId}
                    className={`py-3 px-2.5 flex items-center justify-between gap-3 rounded-xl transition-colors ${
                      isMe
                        ? 'bg-purple-500/12 dark:bg-[#C084FC]/[0.10] border border-purple-500/30 dark:border-[#C084FC]/30 my-1'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center font-black text-sm tabular-nums shrink-0 ${rankColor}`}
                      >
                        {entry.rank <= 3 ? (
                          <Medal className="w-4 h-4" />
                        ) : (
                          entry.rank
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {isMe && currentUserDisplayName.trim()
                            ? currentUserDisplayName.trim()
                            : entry.displayName}
                          {isMe ? ' (أنت)' : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                          {entry.exactCount} أهداف · {entry.outcomeCount} فوز · {entry.goalDiffCount} تعادل · {entry.settledCount} مباراة
                        </p>
                      </div>
                    </div>

                    <div className="text-left shrink-0">
                      <span className="text-base font-black tabular-nums text-purple-700 dark:text-[#C084FC]">
                        {entry.totalPoints}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] mr-1">
                        نقاط الصدارة
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {leaderboard.length > 0 && (
            <div
              data-testid="leaderboard-my-rank-sticky"
              className="sticky bottom-2 z-10 rounded-2xl border border-purple-500/35 dark:border-[#C084FC]/35 bg-white/95 dark:bg-[#0D1326]/95 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-lg"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-black text-slate-900 dark:text-white truncate">
                  {myRankEntry
                    ? `ترتيبك الحالي: المركز #${myRankEntry.rank}`
                    : 'أنت حالياً خارج قائمة أفضل 50'}
                </p>
                <p className="text-[10.5px] text-slate-600 dark:text-[#94A3B8] tabular-nums">
                  {myRankEntry
                    ? 'استمر في التوقع للحفاظ على موقعك بين المتصدرين'
                    : pointsGapToTop50 !== null
                    ? `تحتاج ${pointsGapToTop50} نقطة صدارة لدخول أفضل 50`
                    : 'شارك بتوقع قريب لتظهر في القائمة'}
                </p>
              </div>
              <span className="shrink-0 font-mono text-sm font-black tabular-nums text-purple-700 dark:text-[#C084FC]">
                {effectiveLeaderboardPoints.toLocaleString('en-US')}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#94A3B8]">
            <span className="font-bold text-slate-700 dark:text-[#CBD5E1]">
              سجل العمليات والنقاط المكتسبة
            </span>
            <span className="tabular-nums">
              {ledger.length > 0 ? filteredLedger.length : settledPredictionsFallback.length} عملية
            </span>
          </div>

          {(ledger.length > 0 || checkInKeys.length > 0) && (
            <div
              role="tablist"
              aria-label="تصفية سجل النقاط"
              className="flex items-center gap-1.5 flex-wrap"
            >
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'predictions', label: 'التوقعات' },
                  { id: 'redemptions', label: 'استبدال' },
                  { id: 'checkins', label: `الحضور اليومي (${checkInKeys.length})` },
                ] as const
              ).map((tab) => {
                const active = ledgerFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`ledger-filter-${tab.id}`}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setLedgerFilter(tab.id);
                    }}
                    className={`min-h-[34px] px-3 rounded-xl text-[11px] font-extrabold border cursor-pointer transition-colors tabular-nums ${
                      active
                        ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] text-white border-purple-500/60 shadow-[0_6px_14px_-6px_rgba(109,40,217,0.52)] dark:bg-[#C084FC]/18 dark:from-[#9333EA]/45 dark:to-[#7C3AED]/38 dark:text-[#F3E8FF] dark:border-[#C084FC]/45'
                        : 'bg-[#EEF2F8] dark:bg-[#202431] text-slate-600 dark:text-[#94A3B8] border-white/80 dark:border-white/[0.07] shadow-[3px_3px_7px_rgba(163,177,198,0.38),-3px_-3px_7px_rgba(255,255,255,0.85)] dark:shadow-[3px_3px_7px_rgba(10,12,18,0.65),-2px_-2px_6px_rgba(48,54,74,0.28)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {visibleCheckIns.length > 0 && (
            <div
              data-testid="ledger-daily-checkins-list"
              className="divide-y divide-slate-200/70 dark:divide-white/[0.07]"
            >
              {visibleCheckIns.slice(0, 14).map((dateKey) => (
                <div
                  key={`checkin_${dateKey}`}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Flame className="w-4 h-4 text-amber-500 dark:text-amber-300 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        حضور يومي مسجّل
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] font-mono tabular-nums">
                        {dateKey}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-300 shrink-0">
                    سلسلة يومية
                  </span>
                </div>
              ))}
            </div>
          )}

          {ledgerFilter === 'checkins' ? (
            visibleCheckIns.length === 0 ? (
              <div className="py-8 text-center text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
                لم تسجّل حضورك اليومي بعد — اضغط «سجّل حضور اليوم» من شاشة الهدايا.
              </div>
            ) : null
          ) : ledger.length > 0 ? (
            filteredLedger.length === 0 ? (
              <div className="py-8 text-center text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
                لا توجد عمليات ضمن هذا التصنيف حالياً.
              </div>
            ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
              {filteredLedger.map((item) => {
                const scoring = formatScoringCategoryAr(item.scoringType);
                const isRedemption =
                  item.scoringType === 'prizeRedemption' ||
                  item.source === 'prediction_prize_redemption' ||
                  item.pointsDelta < 0;
                const deltaDisplay =
                  item.pointsDelta > 0
                    ? `+${item.pointsDelta}`
                    : String(item.pointsDelta);
                return (
                  <div
                    key={item.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {scoring.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                        {isRedemption
                          ? `استبدال كرت من مخزن الجوائز${item.maskedCode ? ` · كود: ${item.maskedCode}` : ''}`
                          : `توقعك ${item.predictedHome}-${item.predictedAway} · النتيجة ${item.actualHome}-${item.actualAway}`}
                        {item.createdAtIso ? ` · ${formatArabicKickoffTime(item.createdAtIso)}` : ''}
                      </p>
                    </div>
                    <div className="text-left shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 text-sm sm:text-base font-bold tabular-nums ${
                          item.pointsDelta > 0
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : isRedemption
                            ? 'text-amber-600 dark:text-amber-300'
                            : 'text-slate-500 dark:text-[#94A3B8]'
                        }`}
                      >
                        <PredictionPointIcon size="xs" alt="" />
                        <span>{deltaDisplay} نقاط التوقعات</span>
                      </span>
                      <p className="text-[10px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                        نقاط الصدارة {item.newTotalPoints}
                        {typeof item.newPredictionPoints === 'number'
                          ? ` · الرصيد ${item.newPredictionPoints}`
                          : ''}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            )
          ) : settledPredictionsFallback.length > 0 ? (
            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
              {settledPredictionsFallback.map((pred) => {
                const scoring = formatScoringCategoryAr(pred.scoringType);
                return (
                  <div
                    key={pred.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {pred.homeTeamName} × {pred.awayTeamName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                        توقعك {pred.predictedHome}-{pred.predictedAway} · النتيجة {pred.actualHome ?? '—'}-{pred.actualAway ?? '—'} · {scoring.label}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-black tabular-nums shrink-0 ${
                        pred.awardedPoints > 0
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-slate-500 dark:text-[#94A3B8]'
                      }`}
                    >
                      +{pred.awardedPoints}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center space-y-2">
              <History className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                لا توجد نقاط محسومة بعد
              </p>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                عند انتهاء المباريات التي توقعتها ستظهر نقاطك هنا تلقائياً.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
