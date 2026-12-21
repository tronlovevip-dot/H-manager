import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Crown,
  Gift,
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
import { AdDisplayOverlay } from './AdDisplayOverlay';
import { LuckGamesView } from './LuckGamesView';
import { MatchPredictionsView } from './MatchPredictionsView';
import { PointsHistoryLeaderboardView } from './PointsHistoryLeaderboardView';
import {
  NitroLivingLayer,
  useLivingCardInteraction,
} from './living/NitroLivingLayer';
import { BalanceOrbitalScene } from './living/scenes/BalanceOrbitalScene';
import { CardsVaultDeckScene } from './living/scenes/CardsVaultDeckScene';
import { MatchRadarPitchScene } from './living/scenes/MatchRadarPitchScene';

export interface RewardsHubViewProps {
  userUid: string;
  isAdmin?: boolean;
  remainingAttempts?: number;
  onNitroPointsChange?: (nextPoints: number) => void;
  resetSignal?: number;
  sections?: ReadonlyArray<RewardsHubSectionConfig>;
  luckGamesProps: ComponentProps<typeof LuckGamesView>;
}

function renderSectionIcon(iconKey: RewardsHubSectionConfig['iconKey']) {
  switch (iconKey) {
    case 'cards':
      return <Sparkles className="w-6 h-6 text-sky-600 dark:text-[#00E5FF]" />;
    case 'predictions':
      return <Trophy className="w-6 h-6 text-emerald-600 dark:text-emerald-300" />;
    case 'tasks':
      return <CheckSquare className="w-6 h-6 text-amber-600 dark:text-amber-300" />;
    case 'champion':
      return <Crown className="w-6 h-6 text-violet-600 dark:text-[#C4B5FD]" />;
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
        glow: 'from-sky-500/18 via-violet-500/12 to-transparent dark:from-[#00E5FF]/22 dark:via-[#8B5CF6]/18 dark:to-transparent',
        emblemBg:
          'bg-gradient-to-br from-sky-500/20 to-violet-500/20 dark:from-[#00E5FF]/20 dark:to-[#8B5CF6]/28 border-sky-500/35 dark:border-[#00E5FF]/40',
        ctaText: 'text-sky-700 dark:text-[#00E5FF]',
      };
    case 'emerald-sky':
      return {
        glow: 'from-emerald-500/18 via-sky-500/12 to-transparent dark:from-emerald-400/22 dark:via-[#00E5FF]/14 dark:to-transparent',
        emblemBg:
          'bg-gradient-to-br from-emerald-500/20 to-sky-500/20 dark:from-emerald-400/22 dark:to-[#00E5FF]/22 border-emerald-500/35 dark:border-emerald-400/40',
        ctaText: 'text-emerald-700 dark:text-emerald-300',
      };
    default:
      return {
        glow: 'from-amber-500/18 via-violet-500/12 to-transparent dark:from-amber-400/20 dark:via-[#8B5CF6]/18 dark:to-transparent',
        emblemBg:
          'bg-gradient-to-br from-amber-500/20 to-violet-500/20 dark:from-amber-400/22 dark:to-[#8B5CF6]/24 border-amber-500/35 dark:border-amber-400/40',
        ctaText: 'text-violet-700 dark:text-[#C4B5FD]',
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
  const accent = getCardAccentClasses(section.accent);
  const isDisabled = !section.enabled || !section.targetView;
  const isNitroCards = section.id === 'nitro-cards';
  const isMatchPredictions = section.id === 'match-predictions';

  return (
    <button
      ref={cardRef}
      type="button"
      disabled={isDisabled}
      data-testid={`rewards-card-${section.id}`}
      {...interaction.bindCardPointerHandlers}
      onClick={() => {
        if (!section.targetView) return;
        AndroidBridge.haptic('light');
        onOpen(section.targetView);
      }}
      className="group relative text-right rounded-[24px] p-5 cyber-card overflow-hidden flex flex-col justify-between gap-4 min-h-[196px] transition-all duration-200 hover:-translate-y-1 active:scale-[0.985] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
    >
      {/* Subtle 3D glass depth glow */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -top-12 -left-10 w-40 h-40 rounded-full bg-gradient-to-br ${accent.glow} blur-2xl transition-transform duration-300 group-hover:scale-110`}
      />

      {/* Unified Architectural Optical Backdrop (`z-0`, `pointer-events: none`, `overflow: hidden`) */}
      {isNitroCards && (
        <NitroLivingLayer
          containerRef={cardRef}
          accent="cards"
          interaction={interaction}
          sceneTestId="living-scene-nitro-cards"
        >
          {(ctx) => <CardsVaultDeckScene {...ctx} />}
        </NitroLivingLayer>
      )}
      {isMatchPredictions && (
        <NitroLivingLayer
          containerRef={cardRef}
          accent="matches"
          interaction={interaction}
          sceneTestId="living-scene-match-predictions"
        >
          {(ctx) => <MatchRadarPitchScene {...ctx} />}
        </NitroLivingLayer>
      )}

      <div className="relative z-10 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          {/* Keep the Trophy icon box in "توقعات المباريات" strictly static with zero motion or anchor */}
          <div
            className={`w-13 h-13 rounded-2xl border flex items-center justify-center shadow-sm ${
              isMatchPredictions
                ? ''
                : 'transition-transform duration-200 group-hover:scale-105'
            } ${accent.emblemBg}`}
          >
            {renderSectionIcon(section.iconKey)}
          </div>
          {section.comingSoonLabel && (
            <span className="text-[11px] font-bold text-slate-500 dark:text-[#94A3B8]">
              {section.comingSoonLabel}
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="text-lg font-black text-slate-900 dark:text-white leading-snug">
            {section.title}
          </h3>
          <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-[#B4C0DC] leading-relaxed">
            {section.subtitle}
          </p>
        </div>
      </div>

      <div className="relative z-10 pt-3 border-t border-slate-200/70 dark:border-white/[0.08] space-y-2">
        <p className="text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] tabular-nums">
          {dynamicMeta}
        </p>
        <div
          className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-black ${accent.ctaText}`}
        >
          <span>{section.ctaLabel}</span>
          <ArrowLeft className="w-4 h-4 transition-transform duration-200 group-hover:-translate-x-1" />
        </div>
      </div>
    </button>
  );
}

export function RewardsHubView({
  userUid,
  isAdmin = false,
  remainingAttempts = 0,
  onNitroPointsChange,
  resetSignal = 0,
  sections = REWARDS_HUB_SECTIONS,
  luckGamesProps,
}: RewardsHubViewProps) {
  const [activeSubView, setActiveSubView] = useState<RewardsSubView>('hub');
  const [predictionPoints, setPredictionPoints] = useState<number>(0);
  const [leaderboardPoints, setLeaderboardPoints] = useState<number>(0);
  const [syncedNitroPoints, setSyncedNitroPoints] = useState<number | null>(null);
  const [profile, setProfile] = useState<UserFootballProfile | null>(null);
  const [predictions, setPredictions] = useState<UserMatchPrediction[]>([]);
  const [loadingPoints, setLoadingPoints] = useState<boolean>(true);
  const balanceHeaderRef = useRef<HTMLElement | null>(null);
  const balanceInteraction = useLivingCardInteraction();

  const unifiedNitroPoints = Math.max(0, remainingAttempts ?? syncedNitroPoints ?? 0);

  const loadPointsAndPredictions = useCallback(async () => {
    setLoadingPoints(true);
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
    } finally {
      setLoadingPoints(false);
    }
  }, [onNitroPointsChange]);

  useEffect(() => {
    void loadPointsAndPredictions();
  }, [loadPointsAndPredictions, userUid]);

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

  const handleReturnToHub = useCallback(() => {
    setActiveSubView('hub');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useHardwareBackHandler(
    activeSubView !== 'hub',
    handleReturnToHub,
    BACK_PRIORITY_SUBVIEW
  );

  const handlePredictionSaved = useCallback((saved: UserMatchPrediction) => {
    setPredictions((prev) => {
      const idx = prev.findIndex((item) => item.eventId === saved.eventId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...saved };
        return next;
      }
      return [saved, ...prev];
    });
  }, []);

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
            className="min-h-[44px] px-3.5 rounded-2xl glass-pill inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
          >
            <ArrowRight className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
            <span>رجوع إلى ربح النقاط</span>
          </button>

          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
            بطائق نيترو
          </span>
        </div>

        <LuckGamesView {...luckGamesProps} />
      </div>
    );
  }

  // Sub-view 2: Full Match Predictions screen
  if (activeSubView === 'match-predictions') {
    return (
      <MatchPredictionsView
        currentUserUid={userUid}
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
        onRefreshUserPoints={() => void loadPointsAndPredictions()}
        onBack={handleReturnToHub}
      />
    );
  }

  // Sub-view 3: Points History & Leaderboard screen
  if (activeSubView === 'points-history') {
    return (
      <PointsHistoryLeaderboardView
        currentUserUid={userUid}
        totalPoints={unifiedNitroPoints}
        predictionPoints={predictionPoints}
        leaderboardPoints={leaderboardPoints}
        profile={profile}
        predictions={predictions}
        onBack={handleReturnToHub}
        onRefreshParent={() => void loadPointsAndPredictions()}
      />
    );
  }

  // Main Hub: "ربح النقاط" / "هدايا نيترو"
  return (
    <section
      dir="rtl"
      data-testid="rewards-hub-view"
      className="space-y-5 pb-6"
    >
      {/* 1. Prominent Balance Header */}
      <header
        ref={balanceHeaderRef}
        data-testid="rewards-hub-header"
        {...balanceInteraction.bindCardPointerHandlers}
        className="relative overflow-hidden nitro-cockpit-screen rounded-[26px] p-5 sm:p-6 space-y-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -left-16 w-48 h-48 rounded-full bg-gradient-to-br from-sky-500/20 via-violet-500/18 to-transparent dark:from-[#00E5FF]/22 dark:via-[#8B5CF6]/25 dark:to-transparent blur-2xl"
        />

        <NitroLivingLayer
          containerRef={balanceHeaderRef}
          accent="balance"
          interaction={balanceInteraction}
          sceneTestId="living-scene-balance"
        >
          {(ctx) => <BalanceOrbitalScene {...ctx} />}
        </NitroLivingLayer>

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-[#00E5FF]">
              <Gift className="w-4 h-4 shrink-0" />
              <span>هدايا نيترو · ربح النقاط</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-tight">
              رصيد نقاط نيترو
            </h1>
          </div>

          <button
            type="button"
            data-testid="rewards-open-history-btn"
            onPointerDown={() => balanceInteraction.triggerPulse()}
            onClick={() => {
              AndroidBridge.haptic('light');
              setActiveSubView('points-history');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[44px] px-3.5 rounded-2xl glass-pill inline-flex items-center gap-1.5 text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD] hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC]"
          >
            <Trophy className="w-3.5 h-3.5 shrink-0" />
            <span>سجل النقاط والمتصدرين</span>
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 pt-1">
          <div className="flex items-baseline gap-2.5">
            {loadingPoints && unifiedNitroPoints === 0 ? (
              <div className="hud-skeleton h-11 w-28 rounded-xl" />
            ) : (
              <span
                data-testid="rewards-total-points-value"
                className="text-4xl sm:text-5xl font-black tabular-nums tracking-tight editorial-gradient-text"
              >
                {unifiedNitroPoints.toLocaleString('en-US')}
              </span>
            )}
            <span className="text-sm sm:text-base font-extrabold text-slate-700 dark:text-[#B4C0DC]">
              نقطة نيترو
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-[#94A3B8] tabular-nums">
            <span data-testid="rewards-prediction-points-stat" className="font-bold text-emerald-700 dark:text-emerald-300">
              {predictionPoints.toLocaleString('en-US')} / 10 نقاط التوقعات
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="rewards-leaderboard-points-stat" className="font-bold text-amber-700 dark:text-amber-300">
              {leaderboardPoints.toLocaleString('en-US')} نقاط الصدارة
            </span>
            <span aria-hidden="true">·</span>
            <span>{predictions.length} توقع مسجّل</span>
          </div>
        </div>
      </header>

      {/* Rewarded Ad Modal & Direct Earn-a-Point Button in Gifts Hub */}
      {luckGamesProps.activeWheelAd &&
        luckGamesProps.onWheelAdClose &&
        luckGamesProps.onWheelAdRewardClaimed && (
          <AdDisplayOverlay
            ad={luckGamesProps.activeWheelAd}
            placement="WHEEL"
            sessionId={luckGamesProps.wheelAdSessionId || 'wheel-default'}
            voucherCode={resolvedVoucher}
            onClose={luckGamesProps.onWheelAdClose}
            onRewardClaimed={luckGamesProps.onWheelAdRewardClaimed}
            onDailyLimitReached={luckGamesProps.onWheelAdDailyLimitReached}
          />
        )}

      {!luckGamesProps.activeWheelAd &&
      luckGamesProps.dailyWheelLimitReached &&
      (luckGamesProps.wheelAdsConfiguredCount ?? 0) > 0 ? (
        <div
          data-testid="rewards-ad-daily-limit-notice"
          className="w-full rounded-2xl hud-glass-panel border-amber-500/40 dark:border-amber-400/45 px-4 py-3 text-center"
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
            className="w-full min-h-[56px] rounded-[22px] hud-action-tile border-sky-500/45 dark:border-[#00E5FF]/50 px-4 py-3.5 text-xs sm:text-sm font-black text-sky-700 dark:text-[#00E5FF] flex items-center justify-between gap-3 cursor-pointer shadow-[0_12px_30px_-14px_rgba(2,132,199,0.4)] dark:shadow-[0_0_26px_-10px_rgba(0,229,255,0.45)] hover:scale-[1.01] active:scale-[0.99] transition-transform"
          >
            <span className="flex items-center gap-2.5 text-right">
              <span className="w-9 h-9 rounded-xl bg-sky-500/15 dark:bg-[#00E5FF]/15 border border-sky-500/40 dark:border-[#00E5FF]/45 flex items-center justify-center shrink-0">
                <PlayCircle className="w-5 h-5 text-sky-600 dark:text-[#00E5FF]" />
              </span>
              <span className="leading-snug">شاهد إعلان واربح نقطة</span>
            </span>
            {(luckGamesProps.nextWheelAdRewardAttempts ?? 0) > 0 && (
              <span className="text-xs font-black font-mono text-violet-700 dark:text-[#E9D5FF] shrink-0 whitespace-nowrap tabular-nums">
                +
                {luckGamesProps.nextWheelAdRewardAttempts}{' '}
                {luckGamesProps.nextWheelAdRewardAttempts === 1
                  ? 'نقطة نيترو'
                  : 'نقاط نيترو'}
              </span>
            )}
          </button>
        )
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
          className="grid grid-cols-1 sm:grid-cols-2 gap-4"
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
                  window.scrollTo({ top: 0, behavior: 'smooth' });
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
