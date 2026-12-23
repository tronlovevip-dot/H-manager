import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  Gift,
  History,
  ListOrdered,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Timer,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import {
  ALL_LEAGUES_SLUG,
  getAllLeaguesScoreboard,
  getFootballLeagues,
  getLeaderboardTop50,
  getLeagueScoreboard,
  getLeagueStandings,
  getMyPointsLedger,
  redeemPredictionPrize,
  submitMatchPrediction,
  type FootballLeagueItem,
  type FootballMatchItem,
  type FootballStandingGroup,
  type LeaderboardEntry,
  type PointsLedgerEntry,
  type RedeemPredictionPrizeResult,
  type UserMatchPrediction,
} from '../../services/footballFirestoreService';
import {
  filterScoreboardMatches,
  formatScoringCategoryAr,
  isMatchOpenForPrediction,
  type MatchFilterMode,
} from '../../utils/rewardsHubConfig';
import {
  buildMatchTimingSchedule,
  formatAdenKickoffTime,
  formatAdenLastUpdated,
  getArabicLeagueName,
  partitionUserPredictions,
  resolveMatchPredictionStatusBadge,
  translateMatchStatusToArabic,
} from './footballFormatters';
import { MatchDetailsModal } from './MatchDetailsModal';
import { FootballAdminMiniPanel } from './FootballAdminMiniPanel';
import { AndroidBridge } from '../../utils/androidBridge';

export interface FootballPredictionsArenaProps {
  currentUserUid?: string;
  isAdmin?: boolean;
  totalPoints: number;
  predictionPoints?: number;
  leaderboardPoints?: number;
  predictions: UserMatchPrediction[];
  onPredictionSaved: (saved: UserMatchPrediction) => void;
  onNitroPointsChange?: (nextPoints: number) => void;
  onPredictionPointsChange?: (nextPoints: number) => void;
  onRefreshUserPoints?: () => void;
  onBack: () => void;
}

type ArenaTab = 'matches' | 'my-predictions' | 'standings' | 'leaderboard';

function TeamCrest({
  logo,
  name,
  abbreviation,
  size = 'md',
  borderless = false,
}: {
  logo?: string;
  name: string;
  abbreviation?: string;
  size?: 'sm' | 'md';
  borderless?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [logo]);
  const initials = (abbreviation || name.slice(0, 2)).toUpperCase().slice(0, 3);
  const dimClass =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg text-[9px]'
      : borderless
      ? 'w-8 h-8 sm:w-10 sm:h-10 rounded-xl text-[10px]'
      : 'w-10 h-10 rounded-2xl text-[11px]';

  if (!logo || failed) {
    return (
      <div
        aria-hidden="true"
        className={`${dimClass} ${
          borderless
            ? 'bg-transparent text-slate-700 dark:text-slate-200'
            : 'bg-slate-200/80 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/[0.14] text-slate-700 dark:text-slate-200'
        } flex items-center justify-center font-black shrink-0`}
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
      className={`${dimClass} object-contain shrink-0 ${
        borderless
          ? 'bg-transparent border-0 p-0'
          : 'bg-white/85 dark:bg-white/[0.06] p-1 border border-slate-200/80 dark:border-white/[0.10]'
      }`}
    />
  );
}

const PREDICTION_REDEEM_THRESHOLD = 10;

export function FootballPredictionsArena({
  currentUserUid = '',
  isAdmin = false,
  totalPoints,
  predictionPoints,
  leaderboardPoints,
  predictions,
  onPredictionSaved,
  onNitroPointsChange,
  onPredictionPointsChange,
  onRefreshUserPoints,
  onBack,
}: FootballPredictionsArenaProps) {
  const effectivePredictionPoints = Math.max(0, predictionPoints ?? 0);
  const effectiveLeaderboardPoints = Math.max(0, leaderboardPoints ?? effectivePredictionPoints);
  const canRedeemPrize = effectivePredictionPoints >= PREDICTION_REDEEM_THRESHOLD;
  const redeemProgressPct = Math.min(
    100,
    Math.round((effectivePredictionPoints / PREDICTION_REDEEM_THRESHOLD) * 100)
  );
  const [activeTab, setActiveTab] = useState<ArenaTab>('matches');
  const [leagues, setLeagues] = useState<FootballLeagueItem[]>([]);
  const [leaguesLoading, setLeaguesLoading] = useState<boolean>(true);
  const [leaguesError, setLeaguesError] = useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string>(ALL_LEAGUES_SLUG);
  const [showAllLeagues, setShowAllLeagues] = useState<boolean>(false);
  const [leagueSearchQuery, setLeagueSearchQuery] = useState<string>('');
  const [matchFilter, setMatchFilter] = useState<MatchFilterMode>('all');

  const [matches, setMatches] = useState<FootballMatchItem[]>([]);
  const [matchesUpdatedAt, setMatchesUpdatedAt] = useState<string | null>(null);
  const [matchesLoading, setMatchesLoading] = useState<boolean>(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const [standingsGroups, setStandingsGroups] = useState<FootballStandingGroup[]>([]);
  const [standingsUpdatedAt, setStandingsUpdatedAt] = useState<string | null>(null);
  const [standingsLoading, setStandingsLoading] = useState<boolean>(false);
  const [standingsError, setStandingsError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardUpdatedAt, setLeaderboardUpdatedAt] = useState<string | null>(null);
  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState<boolean>(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  // Per-match draft score state & active editor inside "توقعاتي"
  const [draftScores, setDraftScores] = useState<Record<string, { home: number; away: number }>>({});
  const [editingPredictionEventId, setEditingPredictionEventId] = useState<string | null>(null);
  const [savingEventId, setSavingEventId] = useState<string | null>(null);
  const [redeemingPrize, setRedeemingPrize] = useState<boolean>(false);
  const [redeemedPrize, setRedeemedPrize] = useState<RedeemPredictionPrizeResult | null>(null);
  const [copiedRedeemedCode, setCopiedRedeemedCode] = useState<boolean>(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Match details modal target
  const [selectedMatchForModal, setSelectedMatchForModal] = useState<FootballMatchItem | null>(null);

  // Live 1-second clock for match prediction countdowns & edit lock checks
  const [nowMillis, setNowMillis] = useState<number>(() => Date.now());

  const hasOpenMatches = useMemo(
    () =>
      matches.some((m) => isMatchOpenForPrediction(m, nowMillis)) ||
      predictions.some(
        (p) =>
          !p.settled &&
          isMatchOpenForPrediction(
            { completed: false, state: 'pre', lockAtMillis: p.lockAtMillis },
            nowMillis
          )
      ),
    [matches, predictions, nowMillis]
  );

  useEffect(() => {
    if ((activeTab !== 'matches' && activeTab !== 'my-predictions') || !hasOpenMatches) return;
    const timer = window.setInterval(() => {
      setNowMillis(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeTab, hasOpenMatches]);

  const predictionByEventId = useMemo(() => {
    const map = new Map<string, UserMatchPrediction>();
    for (const p of predictions) {
      map.set(p.eventId, p);
    }
    return map;
  }, [predictions]);

  const matchByEventId = useMemo(() => {
    const map = new Map<string, FootballMatchItem>();
    for (const m of matches) {
      map.set(m.id, m);
    }
    return map;
  }, [matches]);

  const partitionedPredictions = useMemo(
    () => partitionUserPredictions(predictions),
    [predictions]
  );

  const leagueBySlug = useMemo(() => {
    const map = new Map<string, FootballLeagueItem>();
    for (const l of leagues) {
      map.set(l.slug, l);
    }
    return map;
  }, [leagues]);

  const effectiveStandingsSlug = useMemo(() => {
    if (selectedSlug && selectedSlug !== ALL_LEAGUES_SLUG) {
      return selectedSlug;
    }
    return leagues[0]?.slug || 'eng.1';
  }, [selectedSlug, leagues]);

  const mountedRef = useRef(true);
  const leaguesRef = useRef<FootballLeagueItem[]>([]);
  const leaguesReqIdRef = useRef(0);
  const scoreboardReqIdRef = useRef(0);
  const standingsReqIdRef = useRef(0);
  const leaderboardReqIdRef = useRef(0);

  useEffect(() => {
    leaguesRef.current = leagues;
  }, [leagues]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadLeagues = useCallback(async (forceRefresh = false) => {
    const reqId = ++leaguesReqIdRef.current;
    setLeaguesLoading(true);
    setLeaguesError(null);
    const res = await getFootballLeagues({ forceRefresh });
    if (!mountedRef.current || reqId !== leaguesReqIdRef.current) return;
    leaguesRef.current = res.leagues;
    setLeagues(res.leagues);
    setLeaguesError(res.error || null);
    setLeaguesLoading(false);
    if (res.leagues.length > 0) {
      setSelectedSlug((prev) =>
        prev === ALL_LEAGUES_SLUG || res.leagues.some((l) => l.slug === prev)
          ? prev
          : ALL_LEAGUES_SLUG
      );
    }
  }, []);

  const loadScoreboard = useCallback(
    async (
      slug: string,
      forceRefresh = false,
      leagueList?: FootballLeagueItem[],
      options?: { silent?: boolean }
    ) => {
      const silent = options?.silent === true;
      const reqId = ++scoreboardReqIdRef.current;
      if (!silent) {
        setMatchesLoading(true);
        setMatchesError(null);
      }
      if (slug === ALL_LEAGUES_SLUG) {
        const slugs = (leagueList ?? leaguesRef.current).map((l) => l.slug);
        const res = await getAllLeaguesScoreboard(slugs, { forceRefresh });
        if (!mountedRef.current || reqId !== scoreboardReqIdRef.current) return;
        if (silent && res.source === 'empty') {
          return;
        }
        setMatches(res.events);
        setMatchesUpdatedAt(res.updatedAt);
        setMatchesError(res.error || null);
        if (!silent) {
          setMatchesLoading(false);
        }
        return;
      }
      const res = await getLeagueScoreboard(slug, { forceRefresh });
      if (!mountedRef.current || reqId !== scoreboardReqIdRef.current) return;
      if (silent && res.source === 'empty') {
        return;
      }
      setMatches(res.events);
      setMatchesUpdatedAt(res.updatedAt);
      setMatchesError(res.error || null);
      if (!silent) {
        setMatchesLoading(false);
      }
    },
    []
  );

  const loadStandings = useCallback(
    async (slug: string, forceRefresh = false, options?: { silent?: boolean }) => {
      const silent = options?.silent === true;
      const reqId = ++standingsReqIdRef.current;
      const targetSlug = slug === ALL_LEAGUES_SLUG ? effectiveStandingsSlug : slug;
      if (!silent) {
        setStandingsLoading(true);
        setStandingsError(null);
      }
      const res = await getLeagueStandings(targetSlug, { forceRefresh });
      if (!mountedRef.current || reqId !== standingsReqIdRef.current) return;
      if (silent && res.source === 'empty') {
        return;
      }
      setStandingsGroups(res.groups);
      setStandingsUpdatedAt(res.updatedAt);
      setStandingsError(res.error || null);
      if (!silent) {
        setStandingsLoading(false);
      }
    },
    [effectiveStandingsSlug]
  );

  const loadLeaderboardAndLedger = useCallback(
    async (forceRefresh = false, options?: { silent?: boolean }) => {
      const silent = options?.silent === true;
      const reqId = ++leaderboardReqIdRef.current;
      if (!silent) {
        setLeaderboardLoading(true);
        setLeaderboardError(null);
      }
      const [lbRes, ledgerRes] = await Promise.all([
        getLeaderboardTop50({ forceRefresh }),
        getMyPointsLedger(),
      ]);
      if (!mountedRef.current || reqId !== leaderboardReqIdRef.current) return;
      if (!silent || lbRes.source !== 'empty') {
        setLeaderboard(lbRes.entries);
        setLeaderboardUpdatedAt(lbRes.updatedAt);
      }
      if (!silent || !ledgerRes.error) {
        setLedger(ledgerRes.entries);
      }
      if (!silent) {
        setLeaderboardError(lbRes.error || ledgerRes.error || null);
        setLeaderboardLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadLeagues(false);
  }, [loadLeagues]);

  useEffect(() => {
    if (!selectedSlug) return;
    void loadScoreboard(selectedSlug, false);
  }, [selectedSlug, loadScoreboard]);

  useEffect(() => {
    if (activeTab === 'standings' && effectiveStandingsSlug) {
      void loadStandings(effectiveStandingsSlug, false);
    } else if (activeTab === 'leaderboard') {
      void loadLeaderboardAndLedger(false);
    }
  }, [activeTab, effectiveStandingsSlug, loadStandings, loadLeaderboardAndLedger]);

  // Matches and standings are refreshed automatically every 15 minutes via GitHub Actions -> jsDelivr CDN (no client live polling).

  // Seed draft scores from saved predictions
  useEffect(() => {
    setDraftScores((prev) => {
      const next = { ...prev };
      for (const p of predictions) {
        if (!next[p.eventId]) {
          next[p.eventId] = { home: p.predictedHome, away: p.predictedAway };
        }
      }
      return next;
    });
  }, [predictions]);

  const filteredMatches = useMemo(
    () => filterScoreboardMatches(matches, matchFilter),
    [matches, matchFilter]
  );

  // Hide match forms from the Matches tab once the user has registered a prediction for them
  const unpredictedFilteredMatches = useMemo(
    () => filteredMatches.filter((m) => !predictionByEventId.has(m.id)),
    [filteredMatches, predictionByEventId]
  );

  const INITIAL_VISIBLE_LEAGUES = 3;
  const visibleLeagues = useMemo(() => {
    if (!showAllLeagues) {
      return leagues.slice(0, INITIAL_VISIBLE_LEAGUES);
    }
    const q = leagueSearchQuery.trim().toLowerCase();
    if (!q) return leagues;
    return leagues.filter((league) => {
      const arName = getArabicLeagueName(league).toLowerCase();
      const enName = (league.name || '').toLowerCase();
      const slug = (league.slug || '').toLowerCase();
      return arName.includes(q) || enName.includes(q) || slug.includes(q);
    });
  }, [leagues, showAllLeagues, leagueSearchQuery]);

  const hiddenLeaguesCount = Math.max(0, leagues.length - INITIAL_VISIBLE_LEAGUES);

  const activeUpdatedAt =
    activeTab === 'standings'
      ? standingsUpdatedAt || matchesUpdatedAt
      : activeTab === 'leaderboard'
      ? leaderboardUpdatedAt || matchesUpdatedAt
      : matchesUpdatedAt;

  function getDraftForMatch(eventId: string): { home: number; away: number } {
    if (draftScores[eventId]) return draftScores[eventId];
    const saved = predictionByEventId.get(eventId);
    if (saved) return { home: saved.predictedHome, away: saved.predictedAway };
    return { home: 1, away: 1 };
  }

  function stepDraftScore(eventId: string, side: 'home' | 'away', delta: number) {
    AndroidBridge.haptic('light');
    setDraftScores((prev) => {
      const current = prev[eventId] ?? getDraftForMatch(eventId);
      const nextVal = Math.max(0, Math.min(20, current[side] + delta));
      return {
        ...prev,
        [eventId]: { ...current, [side]: nextVal },
      };
    });
  }

  function startEditingPrediction(pred: UserMatchPrediction) {
    AndroidBridge.haptic('light');
    setFeedbackBanner(null);
    setDraftScores((prev) => ({
      ...prev,
      [pred.eventId]: { home: pred.predictedHome, away: pred.predictedAway },
    }));
    setEditingPredictionEventId(pred.eventId);
  }

  function cancelEditingPrediction() {
    AndroidBridge.haptic('light');
    setEditingPredictionEventId(null);
  }

  async function submitPredictionForTarget(target: {
    eventId: string;
    leagueSlug?: string;
    homeTeamName: string;
    awayTeamName: string;
    lockAtMillis: number | null | undefined;
    kickoffIso?: string | null;
    completed?: boolean;
    state?: string;
    isEdit: boolean;
  }) {
    if (savingEventId === target.eventId) return;
    if (
      !isMatchOpenForPrediction(
        {
          completed: target.completed,
          state: target.state,
          lockAtMillis: target.lockAtMillis,
        },
        Date.now()
      )
    ) {
      setFeedbackBanner({
        type: 'error',
        message: 'أُغلق التخمين لهذه المباراة لأنها بدأت أو انتهت.',
      });
      if (target.isEdit) {
        setEditingPredictionEventId(null);
      }
      return;
    }

    const draft = getDraftForMatch(target.eventId);
    setSavingEventId(target.eventId);
    setFeedbackBanner(null);
    AndroidBridge.haptic('light');

    const resolvedSlug =
      target.leagueSlug ||
      (selectedSlug !== ALL_LEAGUES_SLUG ? selectedSlug : effectiveStandingsSlug);

    try {
      const res = await submitMatchPrediction({
        leagueSlug: resolvedSlug,
        eventId: target.eventId,
        predictedHome: draft.home,
        predictedAway: draft.away,
        homeTeamName: target.homeTeamName,
        awayTeamName: target.awayTeamName,
        lockAtMillis: target.lockAtMillis,
        kickoffIso: target.kickoffIso,
      });

      if (!mountedRef.current) return;

      if (res.ok && res.prediction) {
        if (typeof res.nitroPoints === 'number') {
          onNitroPointsChange?.(res.nitroPoints);
        }
        onPredictionSaved({
          ...res.prediction,
          homeTeamName: res.prediction.homeTeamName || target.homeTeamName,
          awayTeamName: res.prediction.awayTeamName || target.awayTeamName,
        });
        if (target.isEdit) {
          setEditingPredictionEventId(null);
          setFeedbackBanner({
            type: 'success',
            message: `تم تعديل توقعك (${target.homeTeamName} ${draft.home} - ${draft.away} ${target.awayTeamName}) بنجاح.`,
          });
        } else {
          const feeNote =
            res.entryFeeCharged && res.entryFeeCharged > 0
              ? ' (تم خصم 1 نقطة نيترو كرسم دخول وتُسترد عند الفوز)'
              : '';
          setFeedbackBanner({
            type: 'success',
            message: `تم تسجيل توقعك (${target.homeTeamName} ${draft.home} - ${draft.away} ${target.awayTeamName}) بنجاح. يمكنك تعديله من تبويب توقعاتي.${feeNote}`,
          });
        }
      } else {
        setFeedbackBanner({
          type: 'error',
          message: res.error || 'تعذر حفظ التوقع حالياً.',
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setFeedbackBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر حفظ التوقع حالياً.',
      });
    } finally {
      if (mountedRef.current) {
        setSavingEventId(null);
      }
    }
  }

  async function handleSavePrediction(match: FootballMatchItem) {
    await submitPredictionForTarget({
      eventId: match.id,
      leagueSlug: match.leagueSlug,
      homeTeamName: match.homeTeam.name,
      awayTeamName: match.awayTeam.name,
      lockAtMillis: match.lockAtMillis,
      kickoffIso: match.lockAt || match.date,
      completed: match.completed,
      state: match.state,
      isEdit: false,
    });
  }

  async function handleSaveEditedPrediction(
    pred: UserMatchPrediction,
    linkedMatch?: FootballMatchItem
  ) {
    await submitPredictionForTarget({
      eventId: pred.eventId,
      leagueSlug: pred.leagueSlug || linkedMatch?.leagueSlug,
      homeTeamName: pred.homeTeamName || linkedMatch?.homeTeam.name || 'المضيف',
      awayTeamName: pred.awayTeamName || linkedMatch?.awayTeam.name || 'الضيف',
      lockAtMillis: linkedMatch?.lockAtMillis ?? pred.lockAtMillis,
      kickoffIso: linkedMatch?.lockAt || linkedMatch?.date || pred.lockAt,
      completed: linkedMatch?.completed ?? false,
      state: linkedMatch?.state ?? 'pre',
      isEdit: true,
    });
  }

  async function handleRedeemPredictionPrize() {
    if (!canRedeemPrize || redeemingPrize) return;
    setRedeemingPrize(true);
    setFeedbackBanner(null);
    AndroidBridge.haptic('medium');

    try {
      const res = await redeemPredictionPrize();
      if (!mountedRef.current) return;

      if (res.ok && res.prizeCode) {
        setRedeemedPrize(res);
        setCopiedRedeemedCode(false);
        onPredictionPointsChange?.(res.newPredictionPoints ?? 0);
        onRefreshUserPoints?.();
        if (activeTab === 'leaderboard') {
          void loadLeaderboardAndLedger(true);
        }
        setFeedbackBanner({
          type: 'success',
          message:
            res.messageAr ||
            'تم استبدال نقاط التوقعات بكرت جائزة وإرسال رسالة النظام بكود الجائزة إلى حسابك.',
        });
      } else {
        setFeedbackBanner({
          type: 'error',
          message: res.error || 'تعذر استبدال الجائزة حالياً. حاول مجدداً.',
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setFeedbackBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر استبدال الجائزة حالياً. حاول مجدداً.',
      });
    } finally {
      if (mountedRef.current) {
        setRedeemingPrize(false);
      }
    }
  }

  async function handleCopyRedeemedCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedRedeemedCode(true);
      AndroidBridge.haptic('light');
      window.setTimeout(() => setCopiedRedeemedCode(false), 2200);
    } catch {
      // Clipboard blocked in non-secure context; user can still select code text
    }
  }

  function handleForceRefreshAll() {
    AndroidBridge.haptic('light');
    onRefreshUserPoints?.();
    if (activeTab === 'matches' || activeTab === 'my-predictions') {
      void loadScoreboard(selectedSlug, true);
    } else if (activeTab === 'standings') {
      void loadStandings(selectedSlug, true);
    } else {
      void loadLeaderboardAndLedger(true);
    }
  }

  return (
    <section
      dir="rtl"
      data-testid="match-predictions-view"
      className="space-y-4 pb-6"
    >
      {/* 1. External Top Bar (Outside & Above the Form): Back + Total Points + Refresh */}
      <div
        data-testid="predictions-external-top-bar"
        className="flex items-center justify-between gap-2"
      >
        <button
          type="button"
          data-testid="rewards-back-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            onBack();
          }}
          className="min-h-[44px] px-3.5 rounded-2xl glass-pill inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <ArrowRight className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
          <span>رجوع إلى هدايا نيترو</span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <div
            data-testid="predictions-header-points"
            className="min-h-[44px] px-3.5 rounded-2xl bg-sky-500/12 dark:bg-[#00E5FF]/14 border border-sky-500/30 dark:border-[#00E5FF]/35 inline-flex items-center text-xs font-black text-sky-800 dark:text-[#00E5FF] tabular-nums whitespace-nowrap"
          >
            {totalPoints.toLocaleString('en-US')} نقطة نيترو
          </div>

          <button
            type="button"
            aria-label="تحديث البيانات"
            data-testid="predictions-refresh-btn"
            onClick={handleForceRefreshAll}
            className="min-h-[44px] min-w-[44px] rounded-2xl glass-pill inline-flex items-center justify-center text-slate-700 dark:text-[#B4C0DC] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
          >
            <RefreshCw
              className={`w-4 h-4 ${
                matchesLoading || standingsLoading || leaderboardLoading
                  ? 'animate-spin'
                  : ''
              }`}
            />
          </button>
        </div>
      </div>

      {/* 2. Match Predictions Form with Fixed Background Video & Compact Bottom Controls */}
      <header
        data-testid="predictions-hero-form"
        className="relative overflow-hidden rounded-[24px] min-h-[290px] sm:min-h-[340px] flex flex-col justify-end border border-slate-300/60 dark:border-white/[0.12] bg-slate-950 shadow-xl"
      >
        {/* Fixed Video Background */}
        <video
          src="/assets/aistudio/km_20261221_720p_30f_20261221_041000_04b20010.mp4"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          data-testid="predictions-form-bg-video"
          className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
        />

        {/* Measured Bottom Contrast Scrim — keeps upper/center video crisp & bottom text legible */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-slate-950/15 pointer-events-none"
        />

        {/* Neatly Arranged Compact Form Data Anchored at Bottom */}
        <div
          data-testid="predictions-form-bottom-data"
          className="relative z-10 p-3 sm:p-4 pt-28 sm:pt-36 space-y-2.5"
        >
          {/* Compact Title, Prediction Points & Aden Time */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-sm sm:text-base font-black text-white leading-tight">
                توقعات المباريات
              </h2>
              <span
                data-testid="predictions-earned-points-label"
                className="text-[10px] font-extrabold text-emerald-300 tabular-nums"
              >
                نقاط التوقعات: {effectivePredictionPoints.toLocaleString('en-US')}/{PREDICTION_REDEEM_THRESHOLD}
              </span>
              <span
                data-testid="predictions-leaderboard-points-label"
                className="text-[10px] font-extrabold text-amber-300 tabular-nums"
              >
                · نقاط الصدارة: {effectiveLeaderboardPoints.toLocaleString('en-US')}
              </span>
            </div>
            <p
              data-testid="predictions-aden-time"
              className="text-[10px] font-semibold text-slate-300/90 tabular-nums"
            >
              {formatAdenLastUpdated(activeUpdatedAt)} · تحديث تلقائي كل 15 دقيقة
            </p>
          </div>

          {/* League Selector: First 3 Leagues + "عرض المزيد" Text Toggle (with Search when expanded) */}
          {leaguesLoading ? (
            <div className="flex items-center gap-1.5 overflow-hidden">
              {[1, 2, 3].map((i) => (
                <div key={i} className="hud-skeleton h-8 w-24 rounded-lg shrink-0" />
              ))}
            </div>
          ) : leaguesError && leagues.length === 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-xl p-2.5 bg-rose-950/75 backdrop-blur-md border border-rose-500/40 text-[11px] font-bold text-rose-200">
              <span>{leaguesError}</span>
              <button
                type="button"
                onClick={() => void loadLeagues(true)}
                className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold cursor-pointer shrink-0"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {showAllLeagues && (
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="search"
                    value={leagueSearchQuery}
                    onChange={(e) => setLeagueSearchQuery(e.target.value)}
                    placeholder="ابحث عن دوري..."
                    aria-label="البحث عن دوري"
                    data-testid="league-search-input"
                    className="w-full min-h-[34px] pr-8 pl-3 rounded-xl bg-slate-900/80 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white placeholder:text-slate-400 focus:outline-none focus:border-[#00E5FF]/60"
                  />
                </div>
              )}

              <div
                data-testid="league-selector-bar"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  data-testid="league-btn-all"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setSelectedSlug(ALL_LEAGUES_SLUG);
                  }}
                  className={`min-h-[34px] px-3 rounded-xl border inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer backdrop-blur-md ${
                    selectedSlug === ALL_LEAGUES_SLUG
                      ? 'bg-gradient-to-l from-[#00E5FF]/30 to-[#8B5CF6]/35 border-[#00E5FF]/70 text-white shadow-sm'
                      : 'bg-slate-900/65 border-white/15 text-slate-200 hover:bg-slate-900/85 hover:text-white'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                  <span>الكل</span>
                </button>

                {visibleLeagues.length === 0 ? (
                  <span className="text-[11px] font-semibold text-slate-300 py-1">
                    لا توجد دوريات مطابقة للبحث
                  </span>
                ) : (
                  visibleLeagues.map((league) => {
                    const isSelected = league.slug === selectedSlug;
                    const arabicName = getArabicLeagueName(league);
                    return (
                      <button
                        key={league.slug}
                        type="button"
                        data-testid={`league-btn-${league.slug}`}
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          setSelectedSlug(league.slug);
                        }}
                        className={`min-h-[34px] px-2.5 rounded-xl border inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer backdrop-blur-md ${
                          isSelected
                            ? 'bg-gradient-to-l from-[#00E5FF]/25 to-[#8B5CF6]/30 border-[#00E5FF]/65 text-white shadow-sm'
                            : 'bg-slate-900/65 border-white/15 text-slate-200 hover:bg-slate-900/85 hover:text-white'
                        }`}
                      >
                        {league.logo ? (
                          <img
                            src={league.logo}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-3.5 h-3.5 object-contain shrink-0"
                          />
                        ) : null}
                        <span>{arabicName}</span>
                      </button>
                    );
                  })
                )}

                {hiddenLeaguesCount > 0 && (
                  <button
                    type="button"
                    data-testid="leagues-toggle-more-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setShowAllLeagues((prev) => {
                        if (prev) setLeagueSearchQuery('');
                        return !prev;
                      });
                    }}
                    className="min-h-[34px] px-1.5 inline-flex items-center text-[11px] font-extrabold text-[#00E5FF] hover:text-cyan-200 underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    {showAllLeagues ? 'عرض أقل' : `عرض المزيد (+${hiddenLeaguesCount})`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. Four Internal Tabs (Compact) */}
          <div
            role="tablist"
            aria-label="تبويبات توقعات المباريات"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/15"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'matches'}
              data-testid="predictions-tab-matches"
              onClick={() => {
                AndroidBridge.haptic('light');
                setActiveTab('matches');
              }}
              className={`min-h-[38px] rounded-lg px-1.5 flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'matches'
                  ? 'bg-white/15 text-white shadow-sm border border-[#00E5FF]/50'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Trophy className="w-3 h-3 text-emerald-300 shrink-0" />
              <span className="truncate">المباريات والتوقعات</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'my-predictions'}
              data-testid="predictions-tab-my-predictions"
              onClick={() => {
                AndroidBridge.haptic('light');
                setActiveTab('my-predictions');
                onRefreshUserPoints?.();
              }}
              className={`min-h-[38px] rounded-lg px-1.5 flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'my-predictions'
                  ? 'bg-white/15 text-white shadow-sm border border-emerald-400/55'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <BookmarkCheck className="w-3 h-3 text-emerald-300 shrink-0" />
              <span className="truncate">
                توقعاتي{predictions.length > 0 ? ` (${predictions.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'standings'}
              data-testid="predictions-tab-standings"
              onClick={() => {
                AndroidBridge.haptic('light');
                setActiveTab('standings');
              }}
              className={`min-h-[38px] rounded-lg px-1.5 flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'standings'
                  ? 'bg-white/15 text-white shadow-sm border border-[#00E5FF]/50'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ListOrdered className="w-3 h-3 text-[#00E5FF] shrink-0" />
              <span className="truncate">جدول الترتيب</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'leaderboard'}
              data-testid="predictions-tab-leaderboard"
              onClick={() => {
                AndroidBridge.haptic('light');
                setActiveTab('leaderboard');
              }}
              className={`min-h-[38px] rounded-lg px-1.5 flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'leaderboard'
                  ? 'bg-white/15 text-white shadow-sm border border-[#A78BFA]/55'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Crown className="w-3 h-3 text-amber-300 shrink-0" />
              <span className="truncate">المتصدرون وسجل نقاطي</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2.5 Prediction Points Redemption Vault Bar + Scoring Legend */}
      <div
        data-testid="prediction-prize-redemption-panel"
        className="cyber-card rounded-[22px] p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 tabular-nums">
                <Gift className="w-4 h-4 shrink-0" />
                <span>
                  نقاط التوقعات: {effectivePredictionPoints.toLocaleString('en-US')} / {PREDICTION_REDEEM_THRESHOLD}
                </span>
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 tabular-nums">
                <Crown className="w-3.5 h-3.5 shrink-0" />
                <span>نقاط الصدارة: {effectiveLeaderboardPoints.toLocaleString('en-US')}</span>
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  canRedeemPrize
                    ? 'bg-gradient-to-l from-emerald-400 via-[#00E5FF] to-[#8B5CF6]'
                    : 'bg-gradient-to-l from-sky-500 to-emerald-500'
                }`}
                style={{ width: `${redeemProgressPct}%` }}
              />
            </div>

            <p className="text-[11px] font-semibold text-slate-600 dark:text-[#94A3B8]">
              الدخول: 1 نقطة نيترو (تُسترد عند الفوز) · توقع أهداف: +3 · توقع فوز: +2 · توقع تعادل: +1 · الصدارة لا تُصفّر عند الاستبدال
            </p>
          </div>

          <button
            type="button"
            data-testid="redeem-prediction-prize-btn"
            disabled={!canRedeemPrize || redeemingPrize}
            onClick={() => void handleRedeemPredictionPrize()}
            className={`min-h-[44px] px-4 rounded-2xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-black whitespace-nowrap shrink-0 transition-all ${
              canRedeemPrize
                ? 'arch-cta cursor-pointer shadow-md hover:brightness-110 active:scale-[0.98]'
                : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-white/[0.08] cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>
              {redeemingPrize
                ? 'جاري سحب الكرت...'
                : canRedeemPrize
                ? 'استبدال بكرت من الجوائز'
                : `متبقي ${PREDICTION_REDEEM_THRESHOLD - effectivePredictionPoints} للاستبدال`}
            </span>
          </button>
        </div>
      </div>

      {/* Instant Redeemed Prize Voucher Result Card */}
      {redeemedPrize?.prizeCode && (
        <div
          role="dialog"
          aria-label="كود جائزتك المستبدلة"
          data-testid="redeemed-prize-result-card"
          className="relative overflow-hidden rounded-[24px] p-4 sm:p-5 border border-emerald-500/45 bg-gradient-to-br from-emerald-500/15 via-sky-500/10 to-violet-500/15 dark:from-emerald-500/20 dark:via-[#00E5FF]/12 dark:to-[#8B5CF6]/20 shadow-xl space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-700 dark:text-emerald-300">
                <Gift className="w-4 h-4 shrink-0" />
                <span>مبروك! تم استبدال نقاط التوقعات بنجاح</span>
              </div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {redeemedPrize.prizeProfile || 'كرت جائزة نيترو'}
              </p>
            </div>
            <button
              type="button"
              aria-label="إغلاق بطاقة الجائزة"
              onClick={() => setRedeemedPrize(null)}
              className="w-9 h-9 rounded-xl glass-pill inline-flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-2xl bg-white/85 dark:bg-slate-950/80 border border-emerald-500/35">
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-bold text-slate-500 dark:text-[#94A3B8] block">
                كود الكرت الخاص بك
              </span>
              <code
                dir="ltr"
                data-testid="redeemed-prize-code-value"
                className="text-base sm:text-lg font-black tracking-widest text-slate-950 dark:text-[#00E5FF] select-all"
              >
                {redeemedPrize.prizeCode}
              </code>
            </div>

            <button
              type="button"
              data-testid="copy-redeemed-prize-code-btn"
              onClick={() => void handleCopyRedeemedCode(redeemedPrize.prizeCode || '')}
              className="min-h-[42px] px-3.5 rounded-xl arch-cta inline-flex items-center gap-1.5 text-xs font-extrabold cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>{copiedRedeemedCode ? 'تم النسخ!' : 'نسخ الكود'}</span>
            </button>
          </div>

          <div className="flex items-start gap-2 text-[11px] font-semibold text-slate-700 dark:text-[#CBD5E1]">
            <MessageSquare className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              تم إرسال رسالة تلقائية من النظام إلى رسائلك تتضمن كود الجائزة، وتصفير نقاط التوقعات إلى 0 مع الإبقاء على نقاط الصدارة التراكمية ({(redeemedPrize.leaderboardPoints ?? effectiveLeaderboardPoints).toLocaleString('en-US')}) كما هي.
            </p>
          </div>
        </div>
      )}

      {/* Admin-Only Mini Control Panel */}
      {isAdmin && (
        <FootballAdminMiniPanel
          isAdmin={isAdmin}
          leagues={leagues}
          currentLeagueSlug={effectiveStandingsSlug}
          currentMatches={matches}
          onDataUpdated={() => {
            void loadLeagues(true);
            void loadScoreboard(selectedSlug, true);
            if (activeTab === 'standings') void loadStandings(effectiveStandingsSlug, true);
            if (activeTab === 'leaderboard') void loadLeaderboardAndLedger(true);
            onRefreshUserPoints?.();
          }}
        />
      )}

      {/* Save Feedback Banner */}
      {feedbackBanner && (
        <div
          role="status"
          className={`rounded-2xl p-3.5 text-xs sm:text-sm font-bold flex items-center gap-2.5 border ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-500/12 border-rose-500/35 text-rose-800 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackBanner.message}</span>
        </div>
      )}

      {/* ==================== TAB 1: MATCHES & PREDICTIONS ==================== */}
      {activeTab === 'matches' && (
        <div className="space-y-3">
          {/* Status Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'open', label: 'مفتوح للتخمين' },
                { id: 'live', label: 'مباشر الآن' },
                { id: 'finished', label: 'منتهية' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  setMatchFilter(opt.id);
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
                  matchFilter === opt.id
                    ? 'bg-slate-900 text-white dark:bg-[#00E5FF] dark:text-slate-950 border-transparent'
                    : 'bg-white/70 dark:bg-white/[0.04] text-slate-600 dark:text-[#B4C0DC] border-slate-200/80 dark:border-white/[0.08]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {matchesLoading ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-5 sm:gap-y-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="hud-skeleton h-48 rounded-[20px]" />
              ))}
            </div>
          ) : matchesError ? (
            <div className="cyber-card rounded-[22px] p-6 text-center space-y-3">
              <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                {matchesError}
              </p>
              <button
                type="button"
                data-testid="matches-retry-btn"
                onClick={() => void loadScoreboard(selectedSlug, true)}
                className="min-h-[44px] px-5 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : unpredictedFilteredMatches.length === 0 ? (
            filteredMatches.length > 0 ? (
              <div
                data-testid="matches-all-predicted-empty"
                className="cyber-card rounded-[22px] p-8 text-center space-y-3"
              >
                <BookmarkCheck className="w-10 h-10 mx-auto text-emerald-500 dark:text-emerald-300" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  لقد سجّلت توقعك لجميع المباريات المعروضة هنا
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  تم نقل توقعاتك إلى تبويب توقعاتي حيث يمكنك متابعتها أو تعديلها قبل بداية المباراة.
                </p>
                <button
                  type="button"
                  data-testid="go-to-my-predictions-btn"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setActiveTab('my-predictions');
                  }}
                  className="min-h-[44px] px-5 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
                >
                  الانتقال إلى توقعاتي
                </button>
              </div>
            ) : (
              <div className="cyber-card rounded-[22px] p-8 text-center space-y-3">
                <CalendarClock className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  لا توجد مباريات في هذه البطولة اليوم ضمن هذا التصنيف
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  يمكنك اختيار بطولة أخرى من الأعلى أو إعادة المحاولة لتحديث الجدول.
                </p>
                <button
                  type="button"
                  data-testid="matches-empty-retry-btn"
                  onClick={() => void loadScoreboard(selectedSlug, true)}
                  className="min-h-[44px] px-5 rounded-xl glass-pill text-xs font-extrabold text-slate-800 dark:text-white cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            )
          ) : (
            <div
              data-testid="matches-club-grid"
              className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-5 sm:gap-y-6"
            >
              {unpredictedFilteredMatches.map((match) => {
                const isOpen = isMatchOpenForPrediction(match, nowMillis);
                const isLive = !match.completed && match.state === 'in';
                const draft = getDraftForMatch(match.id);
                const isSaving = savingEventId === match.id;
                const statusBadge = resolveMatchPredictionStatusBadge(match, undefined, nowMillis);
                const schedule = buildMatchTimingSchedule(match, nowMillis);

                return (
                  <article
                    key={match.id}
                    data-testid={`match-card-${match.id}`}
                    className="bg-black/10 rounded-[18px] border-0 shadow-none p-2.5 sm:p-3.5 space-y-2.5 flex flex-col justify-between min-w-0"
                  >
                    {/* Header: League Name (in All mode) + Status & Prediction Badge */}
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1 text-[9.5px] sm:text-[11px] font-bold text-slate-600 dark:text-[#94A3B8] truncate tabular-nums min-w-0">
                        {selectedSlug === ALL_LEAGUES_SLUG && match.leagueSlug && (
                          <span className="text-[9.5px] sm:text-[10.5px] font-extrabold text-sky-700 dark:text-[#00E5FF] truncate">
                            {getArabicLeagueName(
                              leagueBySlug.get(match.leagueSlug) || {
                                slug: match.leagueSlug,
                                name: match.leagueSlug,
                              }
                            )}
                          </span>
                        )}
                        {isLive ? (
                          <span className="text-rose-600 dark:text-rose-400 font-extrabold truncate">
                            مباشر {match.clock || ''}
                          </span>
                        ) : match.completed ? (
                          <span className="text-slate-700 dark:text-slate-200 font-extrabold truncate">
                            {translateMatchStatusToArabic(match.statusDetail)}
                          </span>
                        ) : selectedSlug !== ALL_LEAGUES_SLUG ? (
                          <span className="truncate">{schedule.kickoffShortAr}</span>
                        ) : null}
                      </div>

                      <span
                        data-testid={`match-status-badge-${match.id}`}
                        className={`px-1.5 sm:px-2 py-0.5 rounded-md border text-[9px] sm:text-[10.5px] font-extrabold whitespace-nowrap shrink-0 tabular-nums ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>

                    {/* Teams & Scoreboard */}
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 sm:gap-2">
                      <div className="flex flex-col items-center text-center gap-1 min-w-0">
                        <TeamCrest
                          logo={match.homeTeam.logo}
                          name={match.homeTeam.name}
                          abbreviation={match.homeTeam.abbreviation}
                          borderless
                        />
                        <span className="text-[10.5px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-tight line-clamp-2">
                          {match.homeTeam.name}
                        </span>
                      </div>

                      <div className="px-0.5 sm:px-1.5 text-center">
                        {isLive || match.completed ? (
                          <div className="text-sm sm:text-xl font-black tabular-nums text-slate-900 dark:text-white tracking-wide whitespace-nowrap">
                            {match.homeScore ?? 0} - {match.awayScore ?? 0}
                          </div>
                        ) : (
                          <div className="text-[10px] sm:text-xs font-black text-slate-500 dark:text-slate-400">
                            ضد
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-center text-center gap-1 min-w-0">
                        <TeamCrest
                          logo={match.awayTeam.logo}
                          name={match.awayTeam.name}
                          abbreviation={match.awayTeam.abbreviation}
                          borderless
                        />
                        <span className="text-[10.5px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-tight line-clamp-2">
                          {match.awayTeam.name}
                        </span>
                      </div>
                    </div>

                    {/* Compact Borderless Match & Prediction Schedule Times + Countdown */}
                    <div
                      data-testid={`match-schedule-strip-${match.id}`}
                      className="bg-transparent border-0 p-0 space-y-1 text-[9.5px] sm:text-[10.5px] tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-1 text-slate-600 dark:text-[#94A3B8]">
                        <span className="font-bold shrink-0">بدء المباراة</span>
                        <span className="font-extrabold text-slate-800 dark:text-slate-100 truncate">
                          {schedule.kickoffShortAr}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 text-slate-600 dark:text-[#94A3B8]">
                        <span className="font-bold shrink-0">بدء التخمين</span>
                        <span className="font-extrabold text-emerald-700 dark:text-emerald-300 truncate">
                          {schedule.predictionStartAr}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 text-slate-600 dark:text-[#94A3B8]">
                        <span className="font-bold shrink-0">انتهاء التخمين</span>
                        <span className="font-extrabold text-amber-700 dark:text-amber-300 truncate">
                          {schedule.predictionEndAr}
                        </span>
                      </div>

                      <div
                        data-testid={`match-countdown-${match.id}`}
                        className={`pt-0.5 flex items-center justify-between gap-1 tabular-nums ${
                          schedule.countdown.expired
                            ? 'text-slate-500 dark:text-[#94A3B8]'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 font-bold truncate">
                          <Timer className="w-3 h-3 shrink-0" />
                          <span className="truncate">عداد انتهاء التخمين:</span>
                        </span>
                        <span className="font-black font-mono shrink-0">
                          {schedule.countdown.compactAr}
                        </span>
                      </div>
                    </div>

                    {/* Prediction Controls + Match Details Trigger */}
                    <div className="pt-1 space-y-2">
                      {isOpen ? (
                        <>
                          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
                            <div className="flex items-center justify-center gap-0.5 sm:gap-1.5">
                              <button
                                type="button"
                                aria-label={`تقليل أهداف ${match.homeTeam.name}`}
                                onClick={() => stepDraftScore(match.id, 'home', -1)}
                                className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Minus className="w-3 h-3 sm:w-4 sm:h-4" />
                              </button>
                              <span className="w-5 sm:w-7 text-center text-xs sm:text-base font-black tabular-nums text-slate-900 dark:text-white">
                                {draft.home}
                              </span>
                              <button
                                type="button"
                                aria-label={`زيادة أهداف ${match.homeTeam.name}`}
                                onClick={() => stepDraftScore(match.id, 'home', 1)}
                                className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                              </button>
                            </div>

                            <span className="text-[10px] sm:text-xs font-bold text-slate-400 dark:text-slate-500">
                              :
                            </span>

                            <div className="flex items-center justify-center gap-0.5 sm:gap-1.5">
                              <button
                                type="button"
                                aria-label={`تقليل أهداف ${match.awayTeam.name}`}
                                onClick={() => stepDraftScore(match.id, 'away', -1)}
                                className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Minus className="w-3 h-3 sm:w-4 sm:h-4" />
                              </button>
                              <span className="w-5 sm:w-7 text-center text-xs sm:text-base font-black tabular-nums text-slate-900 dark:text-white">
                                {draft.away}
                              </span>
                              <button
                                type="button"
                                aria-label={`زيادة أهداف ${match.awayTeam.name}`}
                                onClick={() => stepDraftScore(match.id, 'away', 1)}
                                className="w-6 h-6 sm:w-9 sm:h-9 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSaving}
                              data-testid={`save-prediction-btn-${match.id}`}
                              onClick={() => void handleSavePrediction(match)}
                              className="flex-1 min-h-[36px] sm:min-h-[42px] px-2 rounded-xl arch-cta text-[10.5px] sm:text-xs font-extrabold flex items-center justify-center cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              <span>{isSaving ? 'جاري التسجيل...' : 'تسجيل'}</span>
                            </button>

                            <button
                              type="button"
                              aria-label={`تفاصيل مباراة ${match.homeTeam.name} ضد ${match.awayTeam.name}`}
                              data-testid={`open-match-details-btn-${match.id}`}
                              onClick={() => {
                                AndroidBridge.haptic('light');
                                setSelectedMatchForModal(match);
                              }}
                              className="min-h-[36px] sm:min-h-[42px] px-2 sm:px-3 rounded-xl glass-pill text-[10.5px] sm:text-xs font-extrabold text-slate-700 dark:text-[#CBD5E1] inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">التفاصيل</span>
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="text-[10px] sm:text-xs font-bold text-slate-600 dark:text-[#B4C0DC] tabular-nums truncate">
                            لم تسجّل توقعاً
                          </div>

                          <button
                            type="button"
                            aria-label={`تفاصيل مباراة ${match.homeTeam.name} ضد ${match.awayTeam.name}`}
                            data-testid={`open-match-details-btn-${match.id}`}
                            onClick={() => {
                              AndroidBridge.haptic('light');
                              setSelectedMatchForModal(match);
                            }}
                            className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-xl glass-pill text-[10px] sm:text-xs font-extrabold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>التفاصيل</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: MY PREDICTIONS (SELECTED + WON & LOST) ==================== */}
      {activeTab === 'my-predictions' && (
        <div
          data-testid="my-predictions-panel"
          className="space-y-4"
        >
          {/* Compact Summary Strip */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="cyber-card rounded-2xl p-3 text-center space-y-0.5">
              <div className="text-[10.5px] sm:text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
                المختارة حالياً
              </div>
              <div className="text-lg sm:text-xl font-black text-sky-700 dark:text-[#00E5FF] tabular-nums">
                {partitionedPredictions.selectedPending.length}
              </div>
            </div>
            <div className="cyber-card rounded-2xl p-3 text-center space-y-0.5">
              <div className="text-[10.5px] sm:text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
                توقعات ناجحة
              </div>
              <div className="text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {partitionedPredictions.won.length}
              </div>
            </div>
            <div className="cyber-card rounded-2xl p-3 text-center space-y-0.5">
              <div className="text-[10.5px] sm:text-xs font-bold text-slate-500 dark:text-[#94A3B8]">
                توقعات خاسرة
              </div>
              <div className="text-lg sm:text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums">
                {partitionedPredictions.lost.length}
              </div>
            </div>
          </div>

          {/* Top Section: Selected / Active Predictions Chosen by the Customer */}
          <section
            data-testid="my-predictions-selected-section"
            className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <BookmarkCheck className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
                <span>التوقعات التي اخترتها</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums">
                {partitionedPredictions.selectedPending.length} قيد الانتظار
              </span>
            </div>

            {partitionedPredictions.selectedPending.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <CalendarClock className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد توقعات مختارة قيد الانتظار حالياً
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  اختر أي مباراة مفتوحة من تبويب المباريات والتوقعات وسجل توقعك ليظهر هنا.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setActiveTab('matches');
                  }}
                  className="min-h-[40px] px-4 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
                >
                  تصفح المباريات للتوقع
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {partitionedPredictions.selectedPending.map((pred) => {
                  const linkedMatch = matchByEventId.get(pred.eventId);
                  const isLive = Boolean(linkedMatch && !linkedMatch.completed && linkedMatch.state === 'in');
                  const canEdit = isMatchOpenForPrediction(
                    linkedMatch ?? {
                      completed: false,
                      state: 'pre',
                      lockAtMillis: pred.lockAtMillis,
                    },
                    nowMillis
                  );
                  const isEditing = canEdit && editingPredictionEventId === pred.eventId;
                  const isSaving = savingEventId === pred.eventId;
                  const editDraft = getDraftForMatch(pred.eventId);
                  const homeName = pred.homeTeamName || linkedMatch?.homeTeam.name || 'المضيف';
                  const awayName = pred.awayTeamName || linkedMatch?.awayTeam.name || 'الضيف';
                  const leagueLabel = pred.leagueSlug
                    ? getArabicLeagueName(
                        leagueBySlug.get(pred.leagueSlug) || {
                          slug: pred.leagueSlug,
                          name: pred.leagueSlug,
                        }
                      )
                    : '';
                  return (
                    <article
                      key={pred.id}
                      data-testid={`my-selected-prediction-${pred.eventId}`}
                      className="rounded-2xl p-3.5 bg-slate-100/75 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold">
                        <span className="text-sky-700 dark:text-[#00E5FF] truncate">
                          {leagueLabel || 'مباراة مختارة'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border tabular-nums shrink-0 ${
                            isLive
                              ? 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
                              : 'bg-sky-500/12 border-sky-500/30 text-sky-700 dark:text-[#00E5FF]'
                          }`}
                        >
                          {isLive
                            ? `مباشر ${linkedMatch?.homeScore ?? 0} - ${linkedMatch?.awayScore ?? 0}`
                            : 'قيد الانتظار'}
                        </span>
                      </div>

                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div className="flex flex-col items-center text-center gap-1 min-w-0">
                          {linkedMatch?.homeTeam.logo && (
                            <TeamCrest
                              logo={linkedMatch.homeTeam.logo}
                              name={homeName}
                              abbreviation={linkedMatch.homeTeam.abbreviation}
                              size="sm"
                              borderless
                            />
                          )}
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2">
                            {homeName}
                          </span>
                        </div>

                        <div className="px-2.5 py-1 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/14 border border-sky-500/30 dark:border-[#00E5FF]/35 text-center shrink-0">
                          <span className="text-[9.5px] font-bold text-slate-500 dark:text-[#94A3B8] block">
                            توقعك
                          </span>
                          <span className="text-sm sm:text-base font-black text-sky-800 dark:text-[#00E5FF] tabular-nums whitespace-nowrap">
                            {pred.predictedHome} - {pred.predictedAway}
                          </span>
                        </div>

                        <div className="flex flex-col items-center text-center gap-1 min-w-0">
                          {linkedMatch?.awayTeam.logo && (
                            <TeamCrest
                              logo={linkedMatch.awayTeam.logo}
                              name={awayName}
                              abbreviation={linkedMatch.awayTeam.abbreviation}
                              size="sm"
                              borderless
                            />
                          )}
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2">
                            {awayName}
                          </span>
                        </div>
                      </div>

                      {isEditing && (
                        <div
                          data-testid={`edit-prediction-form-${pred.eventId}`}
                          className="pt-2 border-t border-slate-200/70 dark:border-white/[0.08] space-y-2.5"
                        >
                          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`تقليل أهداف ${homeName}`}
                                onClick={() => stepDraftScore(pred.eventId, 'home', -1)}
                                className="w-8 h-8 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-7 text-center text-base font-black tabular-nums text-slate-900 dark:text-white">
                                {editDraft.home}
                              </span>
                              <button
                                type="button"
                                aria-label={`زيادة أهداف ${homeName}`}
                                onClick={() => stepDraftScore(pred.eventId, 'home', 1)}
                                className="w-8 h-8 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <span className="text-xs font-bold text-slate-400 dark:text-slate-500">
                              :
                            </span>

                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`تقليل أهداف ${awayName}`}
                                onClick={() => stepDraftScore(pred.eventId, 'away', -1)}
                                className="w-8 h-8 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-7 text-center text-base font-black tabular-nums text-slate-900 dark:text-white">
                                {editDraft.away}
                              </span>
                              <button
                                type="button"
                                aria-label={`زيادة أهداف ${awayName}`}
                                onClick={() => stepDraftScore(pred.eventId, 'away', 1)}
                                className="w-8 h-8 rounded-lg glass-pill flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSaving}
                              data-testid={`save-edited-prediction-btn-${pred.eventId}`}
                              onClick={() => void handleSaveEditedPrediction(pred, linkedMatch)}
                              className="flex-1 min-h-[38px] px-3 rounded-xl arch-cta text-xs font-extrabold flex items-center justify-center cursor-pointer disabled:opacity-60"
                            >
                              <span>{isSaving ? 'جاري الحفظ...' : 'حفظ التعديل'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              data-testid={`cancel-edit-prediction-btn-${pred.eventId}`}
                              onClick={cancelEditingPrediction}
                              className="min-h-[38px] px-3.5 rounded-xl glass-pill text-xs font-extrabold text-slate-700 dark:text-[#CBD5E1] cursor-pointer disabled:opacity-60"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                        <span className="truncate">
                          {pred.lockAt ? `موعد المباراة: ${formatAdenKickoffTime(pred.lockAt)}` : 'بانتظار النتيجة النهائية'}
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {canEdit && !isEditing && (
                            <button
                              type="button"
                              data-testid={`edit-my-prediction-btn-${pred.eventId}`}
                              onClick={() => startEditingPrediction(pred)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-sky-500/12 dark:bg-[#00E5FF]/14 border border-sky-500/30 dark:border-[#00E5FF]/35 text-[10.5px] font-extrabold text-sky-700 dark:text-[#00E5FF] cursor-pointer whitespace-nowrap"
                            >
                              تعديل التوقع
                            </button>
                          )}
                          {linkedMatch && (
                            <button
                              type="button"
                              onClick={() => {
                                AndroidBridge.haptic('light');
                                setSelectedMatchForModal(linkedMatch);
                              }}
                              className="inline-flex items-center gap-1 font-extrabold text-sky-700 dark:text-[#00E5FF] hover:underline cursor-pointer shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>التفاصيل</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Bottom Section: Settled Won & Lost Predictions */}
          <div
            data-testid="my-predictions-results-section"
            className="grid grid-cols-1 lg:grid-cols-2 gap-4"
          >
            {/* Won Predictions */}
            <section
              data-testid="my-predictions-won-section"
              className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>التوقعات الناجحة</span>
                </h3>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {partitionedPredictions.won.length}
                </span>
              </div>

              {partitionedPredictions.won.length === 0 ? (
                <div className="py-8 text-center space-y-1.5">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-600" />
                  <p className="text-xs font-bold text-slate-600 dark:text-[#94A3B8]">
                    لا توجد توقعات ناجحة محسومة بعد
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
                  {partitionedPredictions.won.map((pred) => {
                    const meta = formatScoringCategoryAr(pred.scoringType);
                    return (
                      <article
                        key={pred.id}
                        data-testid={`my-won-prediction-${pred.eventId}`}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {pred.homeTeamName || 'المضيف'} × {pred.awayTeamName || 'الضيف'}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] tabular-nums">
                            توقعك: <strong className="text-slate-900 dark:text-white">{pred.predictedHome} - {pred.predictedAway}</strong>
                            {pred.actualHome !== null && pred.actualAway !== null ? (
                              <>
                                {' · '}النتيجة الفعلية:{' '}
                                <strong className="text-emerald-700 dark:text-emerald-300">
                                  {pred.actualHome} - {pred.actualAway}
                                </strong>
                              </>
                            ) : null}
                          </p>
                          <span className="inline-block text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                            {meta.label}
                          </span>
                        </div>

                        <div className="text-left shrink-0 tabular-nums">
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-500/14 border border-emerald-500/35 text-xs font-black text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                            +{pred.awardedPoints} نقطة
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Lost Predictions */}
            <section
              data-testid="my-predictions-lost-section"
              className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>التوقعات الخاسرة</span>
                </h3>
                <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 border border-rose-500/30 text-[11px] font-black text-rose-700 dark:text-rose-300 tabular-nums">
                  {partitionedPredictions.lost.length}
                </span>
              </div>

              {partitionedPredictions.lost.length === 0 ? (
                <div className="py-8 text-center space-y-1.5">
                  <XCircle className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-600" />
                  <p className="text-xs font-bold text-slate-600 dark:text-[#94A3B8]">
                    لا توجد توقعات خاسرة محسومة بعد
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
                  {partitionedPredictions.lost.map((pred) => (
                    <article
                      key={pred.id}
                      data-testid={`my-lost-prediction-${pred.eventId}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {pred.homeTeamName || 'المضيف'} × {pred.awayTeamName || 'الضيف'}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] tabular-nums">
                          توقعك: <strong className="text-slate-900 dark:text-white">{pred.predictedHome} - {pred.predictedAway}</strong>
                          {pred.actualHome !== null && pred.actualAway !== null ? (
                            <>
                              {' · '}النتيجة الفعلية:{' '}
                              <strong className="text-rose-700 dark:text-rose-300">
                                {pred.actualHome} - {pred.actualAway}
                              </strong>
                            </>
                          ) : null}
                        </p>
                        <span className="inline-block text-[10px] font-bold text-rose-600 dark:text-rose-300">
                          لم يصب التوقع
                        </span>
                      </div>

                      <div className="text-left shrink-0 tabular-nums">
                        <span className="px-2.5 py-1 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs font-black text-rose-700 dark:text-rose-300 whitespace-nowrap">
                          0 نقطة
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: STANDINGS TABLE ==================== */}
      {activeTab === 'standings' && (
        <div
          data-testid="standings-panel"
          className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-4"
        >
          {standingsLoading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="hud-skeleton h-11 rounded-xl" />
              ))}
            </div>
          ) : standingsError || standingsGroups.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {standingsError || 'جدول الترتيب غير متاح حالياً لهذه البطولة.'}
              </p>
              <button
                type="button"
                data-testid="standings-retry-btn"
                onClick={() => void loadStandings(selectedSlug, true)}
                className="min-h-[44px] px-5 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            standingsGroups.map((group) => (
              <div key={group.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                    {group.name}
                  </h3>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums">
                    موسم {group.season}
                  </span>
                </div>

                <div className="overflow-x-auto -mx-1 px-1">
                  <table className="w-full text-xs text-right border-collapse min-w-[520px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-[#94A3B8]">
                        <th className="py-2.5 pl-2 font-extrabold w-8">المركز</th>
                        <th className="py-2.5 pl-2 font-extrabold">الفريق</th>
                        <th className="py-2.5 px-1.5 font-extrabold text-center">لعب</th>
                        <th className="py-2.5 px-1.5 font-extrabold text-center">ف</th>
                        <th className="py-2.5 px-1.5 font-extrabold text-center">ت</th>
                        <th className="py-2.5 px-1.5 font-extrabold text-center">خ</th>
                        <th className="py-2.5 px-1.5 font-extrabold text-center">الفارق</th>
                        <th className="py-2.5 pr-1.5 font-extrabold text-center">النقاط</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.06] tabular-nums">
                      {group.entries.map((row) => (
                        <tr
                          key={`${group.id}-${row.team.id}-${row.rank}`}
                          className="hover:bg-slate-100/60 dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <td className="py-2.5 pl-2 font-black text-slate-700 dark:text-[#CBD5E1]">
                            {row.rank}
                          </td>
                          <td className="py-2.5 pl-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <TeamCrest
                                logo={row.team.logo}
                                name={row.team.displayName}
                                abbreviation={row.team.abbreviation}
                                size="sm"
                              />
                              <span className="font-bold text-slate-900 dark:text-white truncate max-w-[155px]">
                                {row.team.displayName}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-slate-700 dark:text-[#B4C0DC]">
                            {row.played}
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-emerald-700 dark:text-emerald-300 font-bold">
                            {row.wins}
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-slate-600 dark:text-[#94A3B8]">
                            {row.draws}
                          </td>
                          <td className="py-2.5 px-1.5 text-center text-rose-700 dark:text-rose-300">
                            {row.losses}
                          </td>
                          <td
                            dir="ltr"
                            className="py-2.5 px-1.5 text-center font-semibold text-slate-700 dark:text-[#CBD5E1]"
                          >
                            {row.goalDiff}
                          </td>
                          <td className="py-2.5 pr-1.5 text-center font-black text-sky-700 dark:text-[#00E5FF]">
                            {row.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ==================== TAB 3: LEADERBOARD TOP 50 & MY POINTS LEDGER ==================== */}
      {activeTab === 'leaderboard' && (
        <div
          data-testid="leaderboard-ledger-panel"
          className="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          {/* Leaderboard Top 50 */}
          <div className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-500 dark:text-amber-300" />
                <span>المتصدرون (أفضل 50)</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums">
                {leaderboard.length} مشارك
              </span>
            </div>

            {leaderboardLoading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="hud-skeleton h-14 rounded-2xl" />
                ))}
              </div>
            ) : leaderboardError && leaderboard.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
                  {leaderboardError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadLeaderboardAndLedger(true)}
                  className="min-h-[42px] px-4 rounded-xl arch-cta text-xs font-extrabold cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : leaderboard.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Trophy className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا يوجد متصدرون بعد
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  سيظهر ترتيب المتصدرين فور انتهاء وتسوية أولى المباريات.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
                {leaderboard.map((entry) => {
                  const isMe = Boolean(currentUserUid) && entry.userId === currentUserUid;
                  return (
                    <div
                      key={entry.userId}
                      className={`py-3 px-2.5 flex items-center justify-between gap-3 rounded-xl ${
                        isMe ? 'bg-sky-500/10 dark:bg-[#00E5FF]/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black tabular-nums shrink-0 ${
                            entry.rank === 1
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : entry.rank === 2
                              ? 'bg-slate-300/60 dark:bg-slate-400/20 text-slate-700 dark:text-slate-200'
                              : entry.rank === 3
                              ? 'bg-orange-500/20 text-orange-700 dark:text-orange-300'
                              : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-600 dark:text-[#94A3B8]'
                          }`}
                        >
                          #{entry.rank}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {entry.displayName} {isMe ? '(أنت)' : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                            {entry.exactCount} دقة · {entry.goalDiffCount} فرق · {entry.settledCount} مباراة
                          </p>
                        </div>
                      </div>

                      <div className="text-left shrink-0 tabular-nums">
                        <span className="text-base font-black text-sky-700 dark:text-[#00E5FF]">
                          {entry.totalPoints}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 dark:text-[#94A3B8] mr-1">
                          نقاط الصدارة
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* My Points Ledger */}
          <div className="cyber-card rounded-[24px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
                <span>سجل نقاطي</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums">
                {ledger.length} عملية
              </span>
            </div>

            {leaderboardLoading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="hud-skeleton h-14 rounded-2xl" />
                ))}
              </div>
            ) : ledger.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <History className="w-9 h-9 mx-auto text-slate-400 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  سجل نقاطك فارغ حالياً
                </p>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  تُضاف نقاط التوقعات تلقائياً هنا وإلى رصيد نقاط نيترو بعد تسوية المباريات.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
                {ledger.map((item) => {
                  const meta = formatScoringCategoryAr(item.scoringType);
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
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {meta.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] tabular-nums">
                          {isRedemption
                            ? `استبدال كرت من مخزن الجوائز${item.maskedCode ? ` · كود: ${item.maskedCode}` : ''}`
                            : `توقعك ${item.predictedHome}-${item.predictedAway} · الفعلية ${item.actualHome}-${item.actualAway}`}
                        </p>
                        {item.createdAtIso && (
                          <p className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                            {formatAdenKickoffTime(item.createdAtIso)}
                          </p>
                        )}
                      </div>

                      <div className="text-left shrink-0 tabular-nums">
                        <p
                          className={`text-sm font-black ${
                            item.pointsDelta > 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : isRedemption
                              ? 'text-amber-600 dark:text-amber-300'
                              : 'text-slate-500 dark:text-[#94A3B8]'
                          }`}
                        >
                          {deltaDisplay} نقاط التوقعات
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-[#94A3B8]">
                          نقاط الصدارة: {item.newTotalPoints}
                          {typeof item.newPredictionPoints === 'number'
                            ? ` · الرصيد: ${item.newPredictionPoints}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Match Details Modal (always receives latest live-synced match snapshot) */}
      {selectedMatchForModal && (
        <MatchDetailsModal
          match={
            matches.find((m) => m.id === selectedMatchForModal.id) ??
            selectedMatchForModal
          }
          onClose={() => setSelectedMatchForModal(null)}
        />
      )}
    </section>
  );
}
