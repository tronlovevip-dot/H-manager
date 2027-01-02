import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Crown,
  Loader2,
  PlayCircle,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  getMyPredictionsAndProfile,
  type UserFootballProfile,
  type UserMatchPrediction,
} from '../../services/footballFirestoreService';
import {
  LeaderboardPointIcon,
  NitroPointIcon,
  PredictionPointIcon,
} from './PointIcons';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
} from '../../utils/adSystemLogic';
import {
  REWARDS_HUB_SECTIONS,
  type RewardsHubSectionConfig,
  type RewardsSubView,
} from '../../utils/rewardsHubConfig';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  BACK_PRIORITY_SUBVIEW,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import {
  createTtlMemoryCache,
  scheduleIdlePrefetch,
  scrollToTopInstant,
} from '../../utils/sectionPreloadLogic';
import type { LuckGamesView as LuckGamesViewType } from './LuckGamesView';
import {
  NitroLivingLayer,
  useLivingCardInteraction,
} from './living/NitroLivingLayer';
import { useInViewPause } from './living/useInViewPause';
import { CardsVaultDeckScene } from './living/scenes/CardsVaultDeckScene';
import { MatchRadarPitchScene } from './living/scenes/MatchRadarPitchScene';
import { DailyStreakMissionsCard } from './DailyStreakMissionsCard';

const AdDisplayOverlay = lazyWithRetry(() =>
  import('./AdDisplayOverlay').then((m) => ({ default: m.AdDisplayOverlay }))
);
const LuckGamesView = lazyWithRetry(() =>
  import('./LuckGamesView').then((m) => ({ default: m.LuckGamesView }))
);
const MatchPredictionsView = lazyWithRetry(() =>
  import('./MatchPredictionsView').then((m) => ({
    default: m.MatchPredictionsView,
  }))
);
const PointsHistoryLeaderboardView = lazyWithRetry(() =>
  import('./PointsHistoryLeaderboardView').then((m) => ({
    default: m.PointsHistoryLeaderboardView,
  }))
);

function preloadRewardsSubView(targetView: Exclude<RewardsSubView, 'hub'>): void {
  if (targetView === 'nitro-cards') {
    void LuckGamesView.preload();
  } else if (targetView === 'match-predictions') {
    void MatchPredictionsView.preload();
  } else if (targetView === 'points-history') {
    void PointsHistoryLeaderboardView.preload();
  }
}

interface RewardsProfileSnapshot {
  predictionPoints: number;
  leaderboardPoints: number;
  nitroPoints: number | null;
  profile: UserFootballProfile | null;
  predictions: UserMatchPrediction[];
}

// 60s SWR cache keyed by userUid so returning to هدايا نيترو renders immediately with 0ms skeleton flash
const rewardsProfileCache = createTtlMemoryCache<string, RewardsProfileSnapshot>(
  60_000,
  8
);

function RewardsSubViewFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="my-3 rounded-[24px] glass-tier-1 glass-specular-edge glass-accent-gold p-5 space-y-3.5 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-4 w-32 rounded-md glass-skeleton" />
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A9833C] dark:text-[#F3D999]" strokeWidth={1.85} />
          <span>{label}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="h-24 rounded-2xl glass-skeleton" />
        <div className="h-24 rounded-2xl glass-skeleton" />
      </div>
    </div>
  );
}

export interface RewardsHubViewProps {
  userUid: string;
  currentUserDisplayName?: string;
  isAdmin?: boolean;
  remainingAttempts?: number;
  onNitroPointsChange?: (nextPoints: number) => void;
  resetSignal?: number;
  initialSubView?: RewardsSubView;
  subViewSignal?: number;
  onActiveSubViewChange?: (subView: RewardsSubView) => void;
  sections?: ReadonlyArray<RewardsHubSectionConfig>;
  luckGamesProps: ComponentProps<typeof LuckGamesViewType>;
}

function renderSectionIcon(iconKey: RewardsHubSectionConfig['iconKey']) {
  switch (iconKey) {
    case 'cards':
      return <Sparkles className="w-6 h-6 text-purple-600 dark:text-[#C084FC]" />;
    case 'predictions':
      return <Trophy className="w-6 h-6 text-emerald-600 dark:text-emerald-300" />;
    case 'tasks':
      return <CheckSquare className="w-6 h-6 text-amber-600 dark:text-amber-300" />;
    case 'champion':
      return <Crown className="w-6 h-6 text-[#A9833C] dark:text-[#D4B274]" />;
  }
}

function getCardAccentClasses(accent: RewardsHubSectionConfig['accent']): {
  glow: string;
  emblemBg: string;
  ctaText: string;
} {
  switch (accent) {
    case 'cyan-violet':
      return {
        glow: 'from-purple-500/16 via-purple-500/10 to-transparent dark:from-[#C084FC]/18 dark:via-[#7C3AED]/14 to-transparent',
        emblemBg:
          'bg-gradient-to-br from-purple-500/18 to-purple-500/14 dark:from-[#C084FC]/18 dark:to-[#7C3AED]/24 border-purple-500/35 dark:border-[#C084FC]/40',
        ctaText: 'text-purple-700 dark:text-[#C084FC]',
      };
    case 'emerald-sky':
      return {
        glow: 'from-emerald-500/16 via-purple-500/10 to-transparent dark:from-emerald-400/18 dark:via-[#C084FC]/12 to-transparent',
        emblemBg:
          'bg-gradient-to-br from-emerald-500/18 to-purple-500/18 dark:from-emerald-400/20 dark:to-[#C084FC]/20 border-emerald-500/35 dark:border-emerald-400/40',
        ctaText: 'text-emerald-700 dark:text-emerald-300',
      };
    default:
      return {
        glow: 'from-amber-500/16 via-purple-500/10 to-transparent dark:from-[#D4B274]/18 dark:via-[#C084FC]/12 to-transparent',
        emblemBg:
          'bg-gradient-to-br from-[#D4B274]/22 to-amber-500/14 dark:from-[#D4B274]/22 dark:to-[#A9833C]/22 border-[#D4B274]/45 dark:border-[#D4B274]/40',
        ctaText: 'text-[#9E7835] dark:text-[#E8C98F]',
      };
  }
}

function RewardsSectionCard({
  section,
  dynamicMeta,
  onOpen,
}: {
  section: RewardsHubSectionConfig;
  dynamicMeta: string;
  onOpen: (targetView: Exclude<RewardsSubView, 'hub'>) => void;
}) {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const interaction = useLivingCardInteraction();
  const motionState = useInViewPause(cardRef);
  const accent = getCardAccentClasses(section.accent);
  const isDisabled = !section.enabled || !section.targetView;
  const isNitroCards = section.id === 'nitro-cards';
  const isMatchPredictions = section.id === 'match-predictions';
  const emblemCtx = {
    isPaused: motionState.isPaused,
    prefersReducedMotion: motionState.prefersReducedMotion,
    isHovered: interaction.isHovered,
    isPressed: interaction.isPressed,
    tapPulseKey: interaction.tapPulseKey,
    isPulsing: interaction.isPulsing,
  };

  return (
    <button
      ref={cardRef}
      type="button"
      disabled={isDisabled}
      data-testid={`rewards-card-${section.id}`}
      {...interaction.bindCardPointerHandlers}
      onPointerDown={() => {
        interaction.bindCardPointerHandlers.onPointerDown();
        if (section.targetView) {
          preloadRewardsSubView(section.targetView);
        }
      }}
      onPointerEnter={(ev) => {
        interaction.bindCardPointerHandlers.onPointerEnter(ev);
        if (section.targetView) {
          preloadRewardsSubView(section.targetView);
        }
      }}
      onClick={() => {
        if (!section.targetView) return;
        AndroidBridge.haptic('light');
        onOpen(section.targetView);
      }}
      className={`group relative text-right rounded-[22px] sm:rounded-[24px] p-3.5 sm:p-5 overflow-hidden flex flex-col justify-between gap-3 sm:gap-4 min-h-[184px] sm:min-h-[196px] min-w-0 transition-all duration-200 hover:-translate-y-1 active:scale-[0.985] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] ${
        isNitroCards || isMatchPredictions
          ? 'bg-white/20 dark:bg-black/20 backdrop-blur-[4px] border border-slate-300/80 dark:border-white/20 shadow-[0_14px_34px_-12px_rgba(15,23,42,0.24),0_4px_12px_-4px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_42px_-10px_rgba(0,0,0,0.85),0_6px_18px_-6px_rgba(0,0,0,0.58)] hover:border-purple-500/45 dark:hover:border-purple-300/35'
          : 'cyber-card'
      }`}
    >
      {/* Subtle depth glow retained only for non-transparent secondary cards */}
      {!isNitroCards && !isMatchPredictions && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -top-12 -left-10 w-40 h-40 rounded-full bg-gradient-to-br ${accent.glow} blur-2xl transition-transform duration-300 group-hover:scale-110`}
        />
      )}

      {/* Unified Architectural Optical Backdrop (`z-0`, `pointer-events: none`, `overflow: hidden`) */}
      {isNitroCards && (
        <NitroLivingLayer
          containerRef={cardRef}
          accent="cards"
          interaction={interaction}
          sceneTestId="living-scene-nitro-cards"
        />
      )}
      {isMatchPredictions && (
        <NitroLivingLayer
          containerRef={cardRef}
          accent="matches"
          interaction={interaction}
          sceneTestId="living-scene-match-predictions"
        />
      )}

      <div className="relative z-10 space-y-2.5 sm:space-y-3.5 min-w-0">
        <div className="flex items-start justify-between gap-2">
          {isNitroCards ? (
            <CardsVaultDeckScene {...emblemCtx} variant="icon" />
          ) : isMatchPredictions ? (
            <MatchRadarPitchScene {...emblemCtx} variant="icon" />
          ) : (
            <div
              className={`w-13 h-13 rounded-2xl border flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-105 ${accent.emblemBg}`}
            >
              {renderSectionIcon(section.iconKey)}
            </div>
          )}
          {section.comingSoonLabel && (
            <span className="text-[11px] font-bold text-slate-500 dark:text-[#94A3B8]">
              {section.comingSoonLabel}
            </span>
          )}
        </div>

        <div className="space-y-1 sm:space-y-1.5 min-w-0">
          <h3 className="text-sm sm:text-lg font-black text-slate-900 dark:text-white leading-snug">
            {section.title}
          </h3>
          <p className="text-[11px] sm:text-sm font-medium text-slate-600 dark:text-[#B4C0DC] leading-relaxed">
            {section.subtitle}
          </p>
        </div>
      </div>

      <div className="relative z-10 pt-2.5 sm:pt-3 border-t border-slate-200/70 dark:border-white/[0.08] space-y-1.5 sm:space-y-2 min-w-0">
        <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums leading-snug">
          {dynamicMeta}
        </p>
        <div
          className={`inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-sm font-black ${accent.ctaText}`}
        >
          <span>{section.ctaLabel}</span>
          <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-200 group-hover:-translate-x-1 shrink-0" />
        </div>
      </div>
    </button>
  );
}

export function RewardsHubView({
  userUid,
  currentUserDisplayName = '',
  isAdmin = false,
  remainingAttempts = 0,
  onNitroPointsChange,
  resetSignal = 0,
  initialSubView = 'hub',
  subViewSignal = 0,
  onActiveSubViewChange,
  sections = REWARDS_HUB_SECTIONS,
  luckGamesProps,
}: RewardsHubViewProps) {
  const initialCached = rewardsProfileCache.get(userUid)?.value ?? null;
  const [activeSubView, setActiveSubView] = useState<RewardsSubView>(initialSubView);
  const [predictionPoints, setPredictionPoints] = useState<number>(
    initialCached?.predictionPoints ?? 0
  );
  const [leaderboardPoints, setLeaderboardPoints] = useState<number>(
    initialCached?.leaderboardPoints ?? 0
  );
  const [syncedNitroPoints, setSyncedNitroPoints] = useState<number | null>(
    initialCached?.nitroPoints ?? null
  );
  const [profile, setProfile] = useState<UserFootballProfile | null>(
    initialCached?.profile ?? null
  );
  const [predictions, setPredictions] = useState<UserMatchPrediction[]>(
    initialCached?.predictions ?? []
  );
  const [loadingPoints, setLoadingPoints] = useState<boolean>(!initialCached);

  const unifiedNitroPoints = Math.max(0, remainingAttempts ?? syncedNitroPoints ?? 0);

  const loadPointsAndPredictions = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoadingPoints(true);
      }
      try {
        const res = await getMyPredictionsAndProfile();
        setPredictionPoints(res.predictionPoints);
        setLeaderboardPoints(res.leaderboardPoints);
        if (typeof res.nitroPoints === 'number') {
          setSyncedNitroPoints(res.nitroPoints);
          onNitroPointsChange?.(res.nitroPoints);
        }
        setProfile(res.profile);
        setPredictions(res.predictions);
        rewardsProfileCache.set(userUid, {
          predictionPoints: res.predictionPoints,
          leaderboardPoints: res.leaderboardPoints,
          nitroPoints: typeof res.nitroPoints === 'number' ? res.nitroPoints : null,
          profile: res.profile,
          predictions: res.predictions,
        });
      } finally {
        setLoadingPoints(false);
      }
    },
    [onNitroPointsChange, userUid]
  );

  useEffect(() => {
    const cached = rewardsProfileCache.get(userUid);
    if (cached) {
      setPredictionPoints(cached.value.predictionPoints);
      setLeaderboardPoints(cached.value.leaderboardPoints);
      setSyncedNitroPoints(cached.value.nitroPoints);
      setProfile(cached.value.profile);
      setPredictions(cached.value.predictions);
      setLoadingPoints(false);
      if (!cached.isFresh) {
        void loadPointsAndPredictions({ silent: true });
      }
      return;
    }
    void loadPointsAndPredictions({ silent: false });
  }, [loadPointsAndPredictions, userUid]);

  // Idle-warm Nitro Cards & Match Predictions sub-view chunks right after the hub paints
  useEffect(() => {
    if (activeSubView !== 'hub') return;
    return scheduleIdlePrefetch(
      [
        () => LuckGamesView.preload(),
        () => MatchPredictionsView.preload(),
      ],
      { initialDelayMs: 250, stepDelayMs: 160 }
    );
  }, [activeSubView]);

  const resolvedVoucher = (
    luckGamesProps.activeVoucher ||
    luckGamesProps.verifiedUsedVouchers?.[0]?.voucherCode ||
    ''
  ).trim();
  const onCheckedVoucherChangeRef = useRef(luckGamesProps.onCheckedVoucherChange);
  onCheckedVoucherChangeRef.current = luckGamesProps.onCheckedVoucherChange;
  const lastReportedVoucherRef = useRef('');

  useEffect(() => {
    if (resolvedVoucher && resolvedVoucher !== lastReportedVoucherRef.current) {
      lastReportedVoucherRef.current = resolvedVoucher;
      onCheckedVoucherChangeRef.current?.(resolvedVoucher);
    }
  }, [resolvedVoucher]);

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSubView('hub');
    }
  }, [resetSignal]);

  useEffect(() => {
    if (subViewSignal > 0) {
      setActiveSubView(initialSubView);
    }
  }, [initialSubView, subViewSignal]);

  useEffect(() => {
    onActiveSubViewChange?.(activeSubView);
  }, [activeSubView, onActiveSubViewChange]);

  const handleReturnToHub = useCallback(() => {
    setActiveSubView('hub');
    scrollToTopInstant();
  }, []);

  useHardwareBackHandler(
    activeSubView !== 'hub',
    handleReturnToHub,
    BACK_PRIORITY_SUBVIEW
  );

  const handlePredictionSaved = useCallback(
    (saved: UserMatchPrediction) => {
      const normalizedSavedId = String(saved.eventId || '').trim();
      setPredictions((prev) => {
        const idx = prev.findIndex(
          (item) => String(item.eventId || '').trim() === normalizedSavedId
        );
        const next =
          idx >= 0
            ? prev.map((item, i) =>
                i === idx ? { ...item, ...saved, eventId: normalizedSavedId || saved.eventId } : item
              )
            : [{ ...saved, eventId: normalizedSavedId || saved.eventId }, ...prev];
        const cached = rewardsProfileCache.get(userUid)?.value;
        if (cached) {
          rewardsProfileCache.set(userUid, {
            ...cached,
            predictions: next,
          });
        }
        return next;
      });
    },
    [userUid]
  );

  // Sub-view 1: Existing Nitro Cards wrapped with clear Back button to Rewards Hub
  if (activeSubView === 'nitro-cards') {
    return (
      <div dir="rtl" data-testid="rewards-subview-nitro-cards" className="space-y-4">
        <div
          data-testid="rewards-subview-back-bar"
          className="nitro-cockpit-screen rounded-[22px] px-4 py-3 flex items-center justify-between gap-3"
        >
          <button
            type="button"
            data-testid="rewards-back-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              handleReturnToHub();
            }}
            className="min-h-[44px] px-3.5 rounded-2xl glass-pill inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
          >
            <ArrowRight className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
            <span>رجوع إلى ربح النقاط</span>
          </button>

          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
            بطائق نيترو
          </span>
        </div>

        <Suspense fallback={<RewardsSubViewFallback label="جاري تجهيز بطائق نيترو..." />}>
          <LuckGamesView {...luckGamesProps} />
        </Suspense>
      </div>
    );
  }

  // Sub-view 2: Full Match Predictions screen
  if (activeSubView === 'match-predictions') {
    return (
      <Suspense fallback={<RewardsSubViewFallback label="جاري فتح توقعات المباريات..." />}>
        <MatchPredictionsView
          currentUserUid={userUid}
          currentUserDisplayName={currentUserDisplayName}
          isAdmin={isAdmin}
          totalPoints={unifiedNitroPoints}
          predictionPoints={predictionPoints}
          leaderboardPoints={leaderboardPoints}
          predictions={predictions}
          onPredictionSaved={handlePredictionSaved}
          onNitroPointsChange={(next) => {
            setSyncedNitroPoints(next);
            onNitroPointsChange?.(next);
          }}
          onPredictionPointsChange={setPredictionPoints}
          onRefreshUserPoints={() => void loadPointsAndPredictions({ silent: true })}
          onBack={handleReturnToHub}
        />
      </Suspense>
    );
  }

  // Sub-view 3: Points History & Leaderboard screen
  if (activeSubView === 'points-history') {
    return (
      <Suspense fallback={<RewardsSubViewFallback label="جاري تحميل سجل النقاط..." />}>
        <PointsHistoryLeaderboardView
          currentUserUid={userUid}
          currentUserDisplayName={currentUserDisplayName}
          totalPoints={unifiedNitroPoints}
          predictionPoints={predictionPoints}
          leaderboardPoints={leaderboardPoints}
          profile={profile}
          predictions={predictions}
          onBack={handleReturnToHub}
          onRefreshParent={() => void loadPointsAndPredictions({ silent: true })}
        />
      </Suspense>
    );
  }

  // Main Hub: "ربح النقاط" / "هدايا نيترو"
  return (
    <section
      dir="rtl"
      data-testid="rewards-hub-view"
      className="space-y-5 pb-6"
    >
      {/* 1. Frameless Balance Header (no background, no border, no title row) */}
      <header
        aria-label="رصيد نقاط نيترو"
        data-testid="rewards-hub-header"
        className="relative bg-transparent border-0 shadow-none px-1 py-2 space-y-2.5"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {loadingPoints && unifiedNitroPoints === 0 ? (
              <div className="glass-skeleton h-11 w-28 rounded-xl" />
            ) : (
              <span
                data-testid="rewards-total-points-value"
                className="text-4xl sm:text-5xl font-bold tabular-nums tracking-tight editorial-gradient-text"
              >
                {unifiedNitroPoints.toLocaleString('en-US')}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-semibold text-slate-700 dark:text-[#B4C0DC]">
              <NitroPointIcon size="xs" alt="" />
              <span>نقطة نيترو</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-[#94A3B8] tabular-nums">
            <span
              data-testid="rewards-prediction-points-stat"
              className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300"
            >
              <PredictionPointIcon size="xs" alt="" className="ring-1 ring-white/40" />
              <span>{predictionPoints.toLocaleString('en-US')} / 10 نقاط التوقعات</span>
            </span>
            <span aria-hidden="true">·</span>
            <span
              data-testid="rewards-leaderboard-points-stat"
              className="inline-flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300"
            >
              <LeaderboardPointIcon size="sm" alt="" />
              <span>{leaderboardPoints.toLocaleString('en-US')} نقاط الصدارة</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{predictions.length} توقع مسجّل</span>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="h-px w-full bg-gradient-to-r from-transparent via-[#D4AF37]/40 to-transparent"
        />
      </header>

      {/* Rewarded Ad Modal & Direct Earn-a-Point Button in Gifts Hub */}
      {luckGamesProps.activeWheelAd &&
        luckGamesProps.onWheelAdClose &&
        luckGamesProps.onWheelAdRewardClaimed && (
          <Suspense fallback={null}>
            <AdDisplayOverlay
              ad={luckGamesProps.activeWheelAd}
              placement="WHEEL"
              sessionId={luckGamesProps.wheelAdSessionId || 'wheel-default'}
              voucherCode={resolvedVoucher}
              onClose={luckGamesProps.onWheelAdClose}
              onRewardClaimed={luckGamesProps.onWheelAdRewardClaimed}
              onDailyLimitReached={luckGamesProps.onWheelAdDailyLimitReached}
            />
          </Suspense>
        )}

      {!luckGamesProps.activeWheelAd &&
      luckGamesProps.dailyWheelLimitReached &&
      (luckGamesProps.wheelAdsConfiguredCount ?? 0) > 0 ? (
        <div
          data-testid="rewards-ad-daily-limit-notice"
          className="w-full rounded-2xl glass-tier-1 glass-specular-edge glass-accent-gold px-4 py-3 text-center"
        >
          <div className="inline-flex items-center justify-center gap-1.5 text-xs font-black text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{AD_DAILY_LIMIT_EXHAUSTED_AR}</span>
          </div>
        </div>
      ) : (
        !luckGamesProps.activeWheelAd &&
        (luckGamesProps.eligibleWheelAdsCount ?? 0) > 0 &&
        luckGamesProps.onRequestNextWheelAd && (
          <button
            type="button"
            data-testid="rewards-watch-ad-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              luckGamesProps.onRequestNextWheelAd?.();
            }}
            className="w-full min-h-[56px] rounded-[22px] hud-action-tile border-purple-500/45 dark:border-[#C084FC]/50 px-4 py-3.5 text-xs sm:text-sm font-black text-purple-700 dark:text-[#C084FC] flex items-center justify-between gap-3 cursor-pointer shadow-[0_12px_30px_-14px_rgba(109,40,217,0.4)] dark:shadow-[0_0_26px_-10px_rgba(192,132,252,0.45)] hover:scale-[1.01] active:scale-[0.99] transition-transform"
          >
            <span className="flex items-center gap-2.5 text-right">
              <span className="w-9 h-9 rounded-xl bg-purple-500/15 dark:bg-[#C084FC]/15 border border-purple-500/40 dark:border-[#C084FC]/45 flex items-center justify-center shrink-0">
                <PlayCircle className="w-5 h-5 text-purple-600 dark:text-[#C084FC]" />
              </span>
              <span className="leading-snug">شاهد إعلان واربح نقطة</span>
            </span>
            {(luckGamesProps.nextWheelAdRewardAttempts ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold font-mono text-[#9E7835] dark:text-[#E8C98F] shrink-0 whitespace-nowrap tabular-nums">
                <NitroPointIcon size="xs" alt="" />
                <span>
                  +{luckGamesProps.nextWheelAdRewardAttempts}{' '}
                  {luckGamesProps.nextWheelAdRewardAttempts === 1
                    ? 'نقطة نيترو'
                    : 'نقاط نيترو'}
                </span>
              </span>
            )}
          </button>
        )
      )}

      {/* Daily Check-In Streak & Lightweight Daily Missions */}
      {Boolean(userUid) && (
        <DailyStreakMissionsCard
          userUid={userUid}
          todayPredictionsCount={predictions.length}
          hasAvailableNitroPoints={unifiedNitroPoints > 0}
          onOpenPointsHistory={() => {
            setActiveSubView('points-history');
            scrollToTopInstant();
          }}
        />
      )}

      {/* 2. Extensible 3D / Glassmorphic Interactive Sections Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
            أقسام هدايا نيترو وربح النقاط
          </h2>
          <span className="text-xs font-semibold text-slate-500 dark:text-[#94A3B8]">
            اختر قسماً للبدء
          </span>
        </div>

        <div
          data-testid="rewards-hub-grid"
          className="grid grid-cols-2 gap-2.5 sm:gap-4"
        >
          {sections.map((section) => {
            const dynamicMeta =
              section.id === 'nitro-cards' && unifiedNitroPoints > 0
                ? `لديك ${unifiedNitroPoints.toLocaleString('en-US')} نقطة نيترو متاحة · جوائز فورية`
                : section.metaLine;

            return (
              <RewardsSectionCard
                key={section.id}
                section={section}
                dynamicMeta={dynamicMeta}
                onOpen={(targetView) => {
                  setActiveSubView(targetView);
                  scrollToTopInstant();
                }}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

export { RewardsHubView as EarnPointsView };
