import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
  Hourglass,
  MapPin,
  RefreshCw,
  Timer,
  Users,
  X,
} from 'lucide-react';
import {
  FOOTBALL_PERIODIC_SYNC_LIVE_MS,
  getMatchDetailsSummary,
  getMatchPredictionsSummary,
  hasLiveOrImminentKickoffMatch,
  type FootballMatchItem,
  type MatchDetailsSummary,
  type MatchPredictionsSummaryPayload,
  type MatchPredictionTier,
  type MatchTimelineEvent,
} from '../../services/footballFirestoreService';
import {
  buildMatchTimingSchedule,
  classifyMatchTimelineEvent,
  translateMatchEventToArabic,
  translateMatchStatLabelToArabic,
  translateMatchStatusToArabic,
} from './footballFormatters';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';

interface MatchDetailsModalProps {
  match: FootballMatchItem;
  onClose: () => void;
}

function ModalTeamCrest({
  logo,
  name,
  abbreviation,
}: {
  logo?: string;
  name: string;
  abbreviation?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [logo]);
  const initials = (abbreviation || name.slice(0, 2)).toUpperCase().slice(0, 3);

  if (!logo || failed) {
    return (
      <div
        aria-hidden="true"
        className="w-12 h-12 rounded-2xl bg-slate-200/80 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/[0.14] flex items-center justify-center text-xs font-black text-slate-700 dark:text-slate-200 shrink-0"
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={logo}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-12 h-12 rounded-2xl object-contain bg-white/85 dark:bg-white/[0.06] p-1.5 border border-slate-200/80 dark:border-white/[0.10] shrink-0"
    />
  );
}

type MatchPredictionFilter = 'all' | 'exactScore' | 'win' | 'draw' | 'wrong';

function getPredictionTierBadge(tier: MatchPredictionTier, status: 'pending' | 'settled'): {
  label: string;
  className: string;
} {
  if (status !== 'settled' || tier === 'pending') {
    return {
      label: 'قيد الانتظار',
      className:
        'bg-slate-200/80 text-slate-700 border-slate-300/80 dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:border-white/[0.14]',
    };
  }
  switch (tier) {
    case 'exactScore':
      return {
        label: 'توقع أهداف (+3)',
        className:
          'bg-gradient-to-l from-emerald-500/20 to-amber-500/20 text-emerald-800 border-emerald-500/45 dark:from-emerald-400/25 dark:to-amber-400/20 dark:text-emerald-200 dark:border-emerald-400/45',
      };
    case 'win':
      return {
        label: 'توقع فوز (+2)',
        className:
          'bg-sky-500/15 text-sky-800 border-sky-500/40 dark:bg-[#00E5FF]/15 dark:text-[#00E5FF] dark:border-[#00E5FF]/40',
      };
    case 'draw':
      return {
        label: 'توقع تعادل (+1)',
        className:
          'bg-amber-500/15 text-amber-800 border-amber-500/40 dark:bg-amber-400/18 dark:text-amber-200 dark:border-amber-400/40',
      };
    default:
      return {
        label: 'خسر (-1)',
        className:
          'bg-rose-500/15 text-rose-800 border-rose-500/40 dark:bg-rose-500/18 dark:text-rose-200 dark:border-rose-500/40',
      };
  }
}

export function MatchDetailsModal({ match, onClose }: MatchDetailsModalProps) {
  const [summary, setSummary] = useState<MatchDetailsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [matchPredictions, setMatchPredictions] = useState<MatchPredictionsSummaryPayload | null>(null);
  const [predictionsLoading, setPredictionsLoading] = useState<boolean>(true);
  const [predictionsError, setPredictionsError] = useState<string | null>(null);
  const [predictionFilter, setPredictionFilter] = useState<MatchPredictionFilter>('all');
  const [section, setSection] = useState<'timeline' | 'stats' | 'predictions'>('timeline');
  const [showScheduleDetails, setShowScheduleDetails] = useState<boolean>(false);
  const [nowMillis, setNowMillis] = useState<number>(() => Date.now());

  const mountedRef = useRef(true);
  const detailsReqIdRef = useRef(0);
  const predictionsReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDetails = useCallback(
    async (forceRefresh = false, options?: { silent?: boolean }) => {
      const silent = options?.silent === true;
      const reqId = ++detailsReqIdRef.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      const res = await getMatchDetailsSummary(match.leagueSlug, match.id, {
        forceRefresh,
      });
      if (!mountedRef.current || reqId !== detailsReqIdRef.current) return;
      if (silent && !res.summary) return;
      setSummary(res.summary);
      if (!silent) {
        setError(res.error || null);
        setLoading(false);
      }
    },
    [match.leagueSlug, match.id]
  );

  const loadMatchPredictions = useCallback(
    async (forceRefresh = false, options?: { silent?: boolean }) => {
      const silent = options?.silent === true;
      const reqId = ++predictionsReqIdRef.current;
      if (!silent) {
        setPredictionsLoading(true);
        setPredictionsError(null);
      }
      const res = await getMatchPredictionsSummary(match.id, {
        forceRefresh,
        lockAtMillis: match.lockAtMillis ?? undefined,
      });
      if (!mountedRef.current || reqId !== predictionsReqIdRef.current) return;
      if (silent && res.error) return;
      setMatchPredictions(res);
      if (!silent) {
        setPredictionsError(res.error || null);
        setPredictionsLoading(false);
      }
    },
    [match.id, match.lockAtMillis]
  );

  useEffect(() => {
    void loadDetails(false);
    void loadMatchPredictions(false);
  }, [loadDetails, loadMatchPredictions]);

  // Automatic silent periodic sync while match details modal is open for live/imminent matches
  const shouldAutoSyncModal = hasLiveOrImminentKickoffMatch([match]);
  useEffect(() => {
    if (!shouldAutoSyncModal) return;
    const syncSilently = () => {
      if (document.visibilityState !== 'visible') return;
      void loadDetails(true, { silent: true });
      void loadMatchPredictions(true, { silent: true });
    };
    const timer = window.setInterval(syncSilently, FOOTBALL_PERIODIC_SYNC_LIVE_MS);
    window.addEventListener('online', syncSilently);
    document.addEventListener('visibilitychange', syncSilently);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', syncSilently);
      document.removeEventListener('visibilitychange', syncSilently);
    };
  }, [shouldAutoSyncModal, loadDetails, loadMatchPredictions]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useHardwareBackHandler(true, onClose, BACK_PRIORITY_MODAL);

  // Live 1-second tick for prediction close countdown
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMillis(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const schedule = buildMatchTimingSchedule(match, nowMillis);

  const timelineEvents: MatchTimelineEvent[] = (() => {
    if (!summary) return [];
    if (Array.isArray(summary.keyEvents) && summary.keyEvents.length > 0) {
      return summary.keyEvents;
    }
    if (Array.isArray(summary.commentary) && summary.commentary.length > 0) {
      return summary.commentary.map((c, idx) => ({
        id: String(c.id || `commentary-${idx}`),
        type: c.type,
        text: String(c.text || ''),
        clock: {
          displayValue: String(c.time?.displayValue || ''),
          value: Number(c.time?.value || 0),
        },
        scoringPlay: Boolean(c.scoringPlay),
      }));
    }
    return [];
  })();

  const statsTeams = summary?.boxscore?.teams || [];
  const homeStats = statsTeams[0]?.statistics || [];
  const awayStats = statsTeams[1]?.statistics || [];
  const venueName =
    summary?.gameInfo?.venue?.fullName || match.venueName || '';
  const isLive = !match.completed && match.state === 'in';

  const modalContent = (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل مباراة ${match.homeTeam.name} ضد ${match.awayTeam.name}`}
      data-testid="match-details-modal"
      className="fixed inset-0 z-[9990] flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full sm:max-w-xl max-h-[90dvh] rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#0D1326] border border-slate-200/90 dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 sm:px-5 pt-3.5 pb-4 border-b border-slate-200/80 dark:border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              تفاصيل المباراة والمواعيد
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="تحديث تفاصيل المباراة"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  void loadDetails(true);
                  void loadMatchPredictions(true);
                }}
                className="min-w-[40px] min-h-[40px] rounded-xl glass-pill flex items-center justify-center text-slate-700 dark:text-[#B4C0DC] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading || predictionsLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                aria-label="إغلاق تفاصيل المباراة"
                data-testid="match-details-close-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onClose();
                }}
                className="min-w-[40px] min-h-[40px] rounded-xl glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Match Scoreboard Header */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1">
            <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
              <ModalTeamCrest
                logo={match.homeTeam.logo}
                name={match.homeTeam.name}
                abbreviation={match.homeTeam.abbreviation}
              />
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-tight line-clamp-2">
                {match.homeTeam.name}
              </span>
            </div>

            <div className="text-center px-2 space-y-1">
              {isLive || match.completed ? (
                <div className="text-2xl sm:text-3xl font-black tabular-nums text-slate-900 dark:text-white tracking-wider">
                  {match.homeScore ?? 0} - {match.awayScore ?? 0}
                </div>
              ) : (
                <div className="text-sm font-black text-slate-500 dark:text-slate-400">
                  ضد
                </div>
              )}
              <div className="text-[11px] font-bold text-slate-600 dark:text-[#94A3B8]">
                {isLive
                  ? `مباشر الآن · ${match.clock || 'جارية'}`
                  : match.completed
                  ? translateMatchStatusToArabic(match.statusDetail)
                  : schedule.kickoffShortAr}
              </div>
            </div>

            <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
              <ModalTeamCrest
                logo={match.awayTeam.logo}
                name={match.awayTeam.name}
                abbreviation={match.awayTeam.abbreviation}
              />
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-tight line-clamp-2">
                {match.awayTeam.name}
              </span>
            </div>
          </div>

          {venueName && (
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8]">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">الملعب: {venueName}</span>
            </div>
          )}

          {/* Section Switcher: Timeline / Stats / Predictions */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]">
            <button
              type="button"
              data-testid="match-details-tab-timeline"
              onClick={() => {
                AndroidBridge.haptic('light');
                setSection('timeline');
              }}
              className={`min-h-[40px] px-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                section === 'timeline'
                  ? 'bg-white dark:bg-[#162040] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#94A3B8]'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300 shrink-0" />
              <span className="truncate">أحداث المباراة ({timelineEvents.length})</span>
            </button>
            <button
              type="button"
              data-testid="match-details-tab-stats"
              onClick={() => {
                AndroidBridge.haptic('light');
                setSection('stats');
              }}
              className={`min-h-[40px] px-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                section === 'stats'
                  ? 'bg-white dark:bg-[#162040] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#94A3B8]'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5 text-sky-600 dark:text-[#00E5FF] shrink-0" />
              <span className="truncate">إحصائيات المباراة</span>
            </button>
            <button
              type="button"
              data-testid="match-details-tab-predictions"
              onClick={() => {
                AndroidBridge.haptic('light');
                setSection('predictions');
              }}
              className={`min-h-[40px] px-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                section === 'predictions'
                  ? 'bg-white dark:bg-[#162040] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#94A3B8]'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
              <span className="truncate">
                التوقعات ({matchPredictions?.summary.total ?? 0})
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {/* Match & Prediction Dates/Times + Live Countdown Timer (Collapsible, hidden by default) */}
          <div
            data-testid="match-details-schedule-card"
            className="rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/85 dark:border-white/[0.09] overflow-hidden"
          >
            <button
              type="button"
              data-testid="toggle-schedule-details-btn"
              aria-expanded={showScheduleDetails}
              onClick={() => {
                AndroidBridge.haptic('light');
                setShowScheduleDetails((prev) => !prev);
              }}
              className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 text-right cursor-pointer hover:bg-slate-100/80 dark:hover:bg-white/[0.03] transition-colors"
            >
              <div className="min-w-0 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                    تواريخ وأوقات المباراة والتخمين
                  </div>
                  <div className="text-[10.5px] font-bold text-slate-500 dark:text-[#94A3B8]">
                    توقيت عدن (UTC+3)
                  </div>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-white/[0.07] border border-slate-200/80 dark:border-white/[0.12] text-[11px] font-extrabold text-sky-700 dark:text-[#00E5FF] shrink-0">
                <span>{showScheduleDetails ? 'إخفاء' : 'عرض'}</span>
                {showScheduleDetails ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                )}
              </span>
            </button>

            {showScheduleDetails && (
              <div
                data-testid="match-details-schedule-content"
                className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-1 border-t border-slate-200/75 dark:border-white/[0.07] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-2">
                  <div className="rounded-xl p-2.5 bg-white dark:bg-[#0A0F1F] border border-slate-200/75 dark:border-white/[0.07] space-y-0.5">
                    <div className="text-[10.5px] font-bold text-slate-500 dark:text-[#94A3B8]">
                      وقت بدء المباراة
                    </div>
                    <div
                      data-testid="modal-kickoff-time"
                      className="font-extrabold text-slate-900 dark:text-white tabular-nums leading-snug"
                    >
                      {schedule.kickoffFullAr}
                    </div>
                  </div>

                  <div className="rounded-xl p-2.5 bg-white dark:bg-[#0A0F1F] border border-slate-200/75 dark:border-white/[0.07] space-y-0.5">
                    <div className="text-[10.5px] font-bold text-slate-500 dark:text-[#94A3B8]">
                      وقت بدء التخمين
                    </div>
                    <div
                      data-testid="modal-prediction-start-time"
                      className="font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums leading-snug"
                    >
                      {schedule.predictionStartAr}
                    </div>
                  </div>

                  <div className="rounded-xl p-2.5 bg-white dark:bg-[#0A0F1F] border border-slate-200/75 dark:border-white/[0.07] space-y-0.5">
                    <div className="text-[10.5px] font-bold text-slate-500 dark:text-[#94A3B8]">
                      وقت انتهاء التخمين
                    </div>
                    <div
                      data-testid="modal-prediction-end-time"
                      className="font-extrabold text-amber-700 dark:text-amber-300 tabular-nums leading-snug"
                    >
                      {schedule.predictionEndAr}
                    </div>
                  </div>
                </div>

                {/* Live Prediction Close Countdown */}
                <div
                  data-testid="modal-prediction-countdown"
                  className={`rounded-xl p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    schedule.countdown.expired
                      ? 'bg-slate-200/60 dark:bg-white/[0.05] border-slate-300/70 dark:border-white/[0.10]'
                      : 'bg-emerald-500/10 dark:bg-emerald-400/10 border-emerald-500/35 dark:border-emerald-400/35'
                  }`}
                >
                  <div className="inline-flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
                    {schedule.countdown.expired ? (
                      <Hourglass className="w-4 h-4 text-slate-500 dark:text-[#94A3B8] shrink-0" />
                    ) : (
                      <Timer className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
                    )}
                    <span>عداد انتهاء التخمين</span>
                  </div>

                  {schedule.countdown.expired ? (
                    <span className="text-xs font-extrabold text-slate-600 dark:text-[#CBD5E1]">
                      انتهى وقت التخمين لهذه المباراة
                    </span>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
                      {[
                        { value: schedule.countdown.days, unit: 'يوم' },
                        { value: schedule.countdown.hours, unit: 'ساعة' },
                        { value: schedule.countdown.minutes, unit: 'دقيقة' },
                        { value: schedule.countdown.seconds, unit: 'ثانية' },
                      ].map((slot) => (
                        <div
                          key={slot.unit}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-[#0B1124] border border-emerald-500/30 dark:border-emerald-400/30"
                        >
                          <div className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300 leading-tight">
                            {String(slot.value).padStart(2, '0')}
                          </div>
                          <div className="text-[9.5px] font-bold text-slate-500 dark:text-[#94A3B8]">
                            {slot.unit}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Match Predictions Tab (independent of ESPN timeline/stats loading) */}
          {section === 'predictions' ? (
            <div data-testid="match-predictions-tab-panel" className="space-y-3">
              {predictionsLoading ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="hud-skeleton h-14 rounded-2xl" />
                  ))}
                </div>
              ) : predictionsError ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                    {predictionsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadMatchPredictions(true)}
                    className="min-h-[44px] px-4 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              ) : !matchPredictions || matchPredictions.summary.total === 0 ? (
                <div
                  data-testid="match-predictions-empty-state"
                  className="py-10 text-center space-y-2 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]"
                >
                  <Users className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد توقعات مسجّلة لهذه المباراة بعد
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                    ستظهر هنا أسماء المشتركين وتصنيف توقعاتهم فور تسجيل أول توقع.
                  </p>
                </div>
              ) : (
                (() => {
                  const counts = matchPredictions.summary;
                  const filterButtons: Array<{
                    id: MatchPredictionFilter;
                    label: string;
                    count: number;
                    activeClass: string;
                  }> = [
                    {
                      id: 'all',
                      label: 'الكل',
                      count: counts.total,
                      activeClass:
                        'bg-slate-900 text-white dark:bg-[#00E5FF] dark:text-slate-950 border-transparent',
                    },
                    {
                      id: 'exactScore',
                      label: 'أهداف',
                      count: counts.exactCount,
                      activeClass:
                        'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950 border-transparent',
                    },
                    {
                      id: 'win',
                      label: 'فوز',
                      count: counts.winCount,
                      activeClass:
                        'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent',
                    },
                    {
                      id: 'draw',
                      label: 'تعادل',
                      count: counts.drawCount,
                      activeClass:
                        'bg-amber-500 text-slate-950 dark:bg-amber-400 dark:text-slate-950 border-transparent',
                    },
                    {
                      id: 'wrong',
                      label: 'خسر',
                      count: counts.lostCount,
                      activeClass:
                        'bg-rose-600 text-white dark:bg-rose-400 dark:text-slate-950 border-transparent',
                    },
                  ];

                  const filteredEntries =
                    predictionFilter === 'all'
                      ? matchPredictions.entries
                      : matchPredictions.entries.filter((e) => e.tier === predictionFilter);

                  const isBeforeKickoffLock =
                    !matchPredictions.settled &&
                    !match.completed &&
                    match.state === 'pre' &&
                    typeof schedule.predictionEndMillis === 'number' &&
                    schedule.predictionEndMillis > 0 &&
                    nowMillis < schedule.predictionEndMillis;

                  return (
                    <>
                      {/* Top Summary Filter Bar */}
                      <div
                        data-testid="match-predictions-filter-bar"
                        className="grid grid-cols-5 gap-1.5"
                      >
                        {filterButtons.map((btn) => {
                          const isActive = predictionFilter === btn.id;
                          return (
                            <button
                              key={btn.id}
                              type="button"
                              data-testid={`match-predictions-filter-${btn.id}`}
                              onClick={() => {
                                AndroidBridge.haptic('light');
                                setPredictionFilter(btn.id);
                              }}
                              className={`min-h-[42px] px-1 py-1.5 rounded-xl border text-center transition-all cursor-pointer tabular-nums flex flex-col items-center justify-center ${
                                isActive
                                  ? btn.activeClass
                                  : 'bg-slate-100/90 dark:bg-white/[0.04] text-slate-700 dark:text-[#CBD5E1] border-slate-200/80 dark:border-white/[0.08] hover:border-sky-500/40'
                              }`}
                            >
                              <span className="text-[10.5px] font-extrabold leading-tight">
                                {btn.label}
                              </span>
                              <span className="text-xs font-black leading-tight mt-0.5">
                                {btn.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Predictors List */}
                      {filteredEntries.length === 0 ? (
                        <div className="py-8 text-center rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]">
                          <p className="text-xs font-bold text-slate-600 dark:text-[#94A3B8]">
                            لا يوجد متوقعون ضمن هذه الفئة حالياً
                          </p>
                        </div>
                      ) : (
                        <div
                          data-testid="match-predictions-entries-list"
                          className="space-y-2"
                        >
                          {filteredEntries.map((entry, idx) => {
                            const badge = getPredictionTierBadge(entry.tier, entry.status);
                            const hideScore =
                              (entry.hiddenUntilKickoff || isBeforeKickoffLock) &&
                              !entry.isCurrentUser;
                            const hasScore =
                              !hideScore &&
                              typeof entry.predictedHome === 'number' &&
                              typeof entry.predictedAway === 'number';

                            return (
                              <div
                                key={`${entry.displayName}-${idx}`}
                                data-testid={`match-predictor-row-${idx}`}
                                className={`rounded-2xl px-3.5 py-3 border flex items-center justify-between gap-3 transition-colors ${
                                  entry.isCurrentUser
                                    ? 'bg-sky-500/10 dark:bg-[#00E5FF]/[0.10] border-sky-500/35 dark:border-[#00E5FF]/35'
                                    : 'bg-slate-50/90 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.08]'
                                }`}
                              >
                                <div className="min-w-0 space-y-1">
                                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                    {entry.displayName}
                                    {entry.isCurrentUser ? ' (أنت)' : ''}
                                  </p>
                                  <div className="text-[11px] font-bold text-slate-600 dark:text-[#94A3B8] tabular-nums flex items-center gap-1.5">
                                    {hasScore ? (
                                      <span>
                                        التوقع:{' '}
                                        <strong className="text-slate-900 dark:text-white font-black">
                                          {entry.predictedHome} - {entry.predictedAway}
                                        </strong>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-[#94A3B8]">
                                        <EyeOff className="w-3 h-3 shrink-0" />
                                        <span>مخفي حتى بداية المباراة</span>
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <span
                                  data-testid={`match-predictor-badge-${idx}`}
                                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-extrabold whitespace-nowrap shrink-0 tabular-nums ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()
              )}
            </div>
          ) : loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="hud-skeleton h-20 rounded-2xl" />
              ))}
            </div>
          ) : error ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void loadDetails(true)}
                className="min-h-[44px] px-4 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : section === 'timeline' ? (
            timelineEvents.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Clock className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد أحداث مسجّلة لهذه المباراة حتى الآن
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  ستظهر الأهداف والبطاقات والتبديلات باللغة العربية فور انطلاق المباراة.
                </p>
              </div>
            ) : (
              <div data-testid="match-timeline-list" className="space-y-2.5">
                {timelineEvents.map((ev, index) => {
                  // FIX #1: Goal! is classified FIRST as «هدف» with green badge (never «طرد»)
                  const classified = classifyMatchTimelineEvent(ev);
                  const minuteLabel = ev.clock?.displayValue
                    ? `الدقيقة ${ev.clock.displayValue}`
                    : '—';
                  const arabicEventBody = translateMatchEventToArabic(ev);

                  return (
                    <div
                      key={`${ev.id}-${index}`}
                      data-testid={`match-event-row-${index}`}
                      data-event-kind={classified.kind}
                      className="rounded-2xl p-3.5 bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] flex flex-col gap-2"
                    >
                      {/* Top row (flex-row justify-between) with Arabic badge & minute */}
                      <div className="flex flex-row items-center justify-between gap-2 w-full">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap ${classified.badgeClass}`}
                        >
                          {classified.labelAr}
                        </span>
                        <span className="text-xs font-black tabular-nums text-slate-600 dark:text-[#94A3B8]">
                          {minuteLabel}
                        </span>
                      </div>

                      {/* Full-width (w-full) Arabic translated event text */}
                      {arabicEventBody && (
                        <p
                          dir="rtl"
                          className="w-full text-right text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-[#E2E8F0] leading-relaxed break-words"
                        >
                          {arabicEventBody}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : homeStats.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <BarChart2 className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                الإحصائيات غير متوفرة لهذه المباراة حالياً
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {homeStats.map((st, idx) => {
                const awayMatch =
                  awayStats.find((a) => a.name && a.name === st.name) || awayStats[idx];
                const arabicStatLabel = translateMatchStatLabelToArabic(st.name, st.label);
                return (
                  <div
                    key={`${st.name || st.label || idx}`}
                    className="rounded-xl px-3.5 py-2.5 bg-slate-50 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.08] grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs tabular-nums"
                  >
                    <span className="font-black text-slate-900 dark:text-white text-right">
                      {st.displayValue ?? '—'}
                    </span>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-[#94A3B8] text-center">
                      {arabicStatLabel}
                    </span>
                    <span className="font-black text-slate-900 dark:text-white text-left">
                      {awayMatch?.displayValue ?? '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
