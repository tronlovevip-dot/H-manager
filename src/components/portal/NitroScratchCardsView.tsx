import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Gift,
  History,
  Layers,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import type {
  AdCampaign,
  AdRewardClaimResult,
  GameWinnerRecord,
  NitroScratchCardPublicView,
  NitroScratchCardRecord,
  NitroScratchRoundPublicState,
  PublicWinnerEntry,
  UserMyPrizeRecord,
} from '../../types/nitroFeatures';
import { NitroPointIcon } from './PointIcons';
import {
  createNitroCardRound,
  fetchActiveNitroCardRound,
  loadCustomerMyPrizesMerged,
  reconcileAndFlushOfflineNitroCardOps,
  revealNitroCard,
  softDeleteCustomerGift,
} from '../../services/nitroCardsService';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../services/firebaseClient';
import {
  loadLatestLocalNitroCardRoundForUser,
  loadLocalNitroCardRoundsForUser,
  saveLocalUserMyPrize,
} from '../../services/localNitroDb';
import { resolveNitroOnlineStatus } from '../../utils/nitroApiTransport';
import { getLatestTenWinners } from '../../utils/adminManagementLogic';
import { gameTypeArabicLabel } from '../../utils/nitroFeaturesLogic';
import { filterVisibleCustomerGifts } from '../../utils/nitroGiftBoxLogic';
import {
  buildPrizeSignatureList,
  DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  resolveAirborneCardTiming,
  resolveNitroEffectsPerformanceProfile,
  shouldShowScratchGridSpinner,
} from '../../utils/nitroScratchCanvasLogic';
import { NitroScratchSoundEngine } from '../../utils/nitroScratchAudio';
import { AdDisplayOverlay } from './AdDisplayOverlay';
import { GiftBoxModal } from './GiftBoxModal';
import { NitroScratchCardTile } from './NitroScratchCardTile';
import { NitroCardsBrandLogo } from './NitroCardsBrandLogo';
import {
  NitroScratchModal,
  type NitroScratchRevealCallbackResult,
} from './NitroScratchModal';

const LIGHT_EFFECTS_STORAGE_KEY = 'nitro_scratch_light_effects_v1';

function readStoredLightEffectsPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(LIGHT_EFFECTS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readPrefersReducedMotion(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function buildLockedPreviewCards(): NitroScratchCardPublicView[] {
  return Array.from({ length: 6 }, (_, index) => ({
    cardId: `locked_preview_${index}`,
    cardIndex: index,
    status: 'HIDDEN' as const,
  }));
}

export interface NitroScratchCardsViewProps {
  userUid?: string;
  activeVoucher: string;
  winners: Array<GameWinnerRecord | PublicWinnerEntry>;
  remainingAttemptsOverride?: number;
  onRemainingAttemptsChange?: (nextAttempts: number) => void;
  activeWheelAd?: AdCampaign | null;
  wheelAdSessionId?: string;
  onWheelAdClose?: () => void;
  onWheelAdRewardClaimed?: (result: AdRewardClaimResult) => void;
  onWheelAdDailyLimitReached?: (messageAr: string) => void;
  onRequestNextWheelAd?: () => void;
  eligibleWheelAdsCount?: number;
  wheelAdsConfiguredCount?: number;
  nextWheelAdRewardAttempts?: number;
  dailyWheelLimitReached?: boolean;
  adCtaLabelAr: string;
  adDailyLimitExhaustedAr: string;
  revealThreshold?: number;
  gameEnabled?: boolean;
  savedGifts?: UserMyPrizeRecord[];
  onGiftsChanged?: (nextPrizes: UserMyPrizeRecord[]) => void;
  onOpenGiftBox?: () => void;
}

export function NitroScratchCardsView({
  userUid = '',
  activeVoucher,
  winners,
  remainingAttemptsOverride,
  onRemainingAttemptsChange,
  activeWheelAd = null,
  wheelAdSessionId = 'wheel-default',
  onWheelAdClose,
  onWheelAdRewardClaimed,
  onWheelAdDailyLimitReached,
  onRequestNextWheelAd,
  eligibleWheelAdsCount = 0,
  wheelAdsConfiguredCount = 0,
  nextWheelAdRewardAttempts = 0,
  dailyWheelLimitReached = false,
  adCtaLabelAr,
  adDailyLimitExhaustedAr,
  revealThreshold = DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  gameEnabled = true,
  savedGifts,
  onGiftsChanged,
  onOpenGiftBox,
}: NitroScratchCardsViewProps) {
  const soundEngineRef = useRef<NitroScratchSoundEngine | null>(null);
  if (!soundEngineRef.current) {
    soundEngineRef.current = new NitroScratchSoundEngine();
  }
  const soundEngine = soundEngineRef.current;

  const [isMuted, setIsMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [manualLightEffects, setManualLightEffects] = useState<boolean>(
    readStoredLightEffectsPreference
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readPrefersReducedMotion
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    resolveNitroOnlineStatus()
  );
  const [authReadyUid, setAuthReadyUid] = useState<string>(
    () => auth.currentUser?.uid ?? ''
  );
  const [authEmailVerified, setAuthEmailVerified] = useState<boolean>(
    () => Boolean(auth.currentUser?.emailVerified)
  );

  const [remainingAttempts, setRemainingAttempts] = useState<number>(() =>
    Math.max(0, remainingAttemptsOverride ?? 0)
  );
  const [activeRound, setActiveRound] =
    useState<NitroScratchRoundPublicState | null>(null);
  const [previousRounds, setPreviousRounds] = useState<
    NitroScratchRoundPublicState[]
  >([]);
  const [myPrizes, setMyPrizes] = useState<UserMyPrizeRecord[]>(
    () => savedGifts ?? []
  );

  const [isLoadingRound, setIsLoadingRound] = useState<boolean>(true);
  const [isCreatingRound, setIsCreatingRound] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [shatteringCardIds, setShatteringCardIds] = useState<
    Record<string, boolean>
  >({});
  const [disintegratedCardIds, setDisintegratedCardIds] = useState<
    Record<string, boolean>
  >({});

  const [showGiftBoxModal, setShowGiftBoxModal] = useState<boolean>(false);
  const [isRefreshingGifts, setIsRefreshingGifts] = useState<boolean>(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState<boolean>(false);

  const shatterTimersRef = useRef<number[]>([]);
  const onRemainingAttemptsChangeRef = useRef(onRemainingAttemptsChange);
  onRemainingAttemptsChangeRef.current = onRemainingAttemptsChange;
  const onGiftsChangedRef = useRef(onGiftsChanged);
  onGiftsChangedRef.current = onGiftsChanged;

  const activeRoundRef = useRef<NitroScratchRoundPublicState | null>(activeRound);
  activeRoundRef.current = activeRound;
  const lastReportedAttemptsRef = useRef<number | null>(
    typeof remainingAttemptsOverride === 'number'
      ? Math.max(0, remainingAttemptsOverride)
      : null
  );
  const lastGiftSigRef = useRef<string>(
    buildPrizeSignatureList(savedGifts ?? [])
  );

  const notifyRemainingAttempts = useCallback((nextAttempts: number) => {
    const clamped = Math.max(0, nextAttempts);
    setRemainingAttempts((prev) => (prev === clamped ? prev : clamped));
    if (lastReportedAttemptsRef.current !== clamped) {
      lastReportedAttemptsRef.current = clamped;
      onRemainingAttemptsChangeRef.current?.(clamped);
    }
  }, []);

  // Cleanup sound engine & shatter timers on unmount
  useEffect(() => {
    const timers = shatterTimersRef.current;
    return () => {
      for (const t of timers) {
        window.clearTimeout(t);
      }
      soundEngine.dispose();
    };
  }, [soundEngine]);

  // Listen for OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const perf = useMemo(
    () =>
      resolveNitroEffectsPerformanceProfile({
        prefersReducedMotion,
        userLowEffectsToggle: manualLightEffects,
        hardwareConcurrency:
          typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8,
        deviceMemoryGb:
          typeof navigator !== 'undefined'
            ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
            : undefined,
      }),
    [prefersReducedMotion, manualLightEffects]
  );

  // Sync remaining attempts override from parent (e.g., after rewarded ad claim or admin grant)
  useEffect(() => {
    if (typeof remainingAttemptsOverride === 'number') {
      const clamped = Math.max(0, remainingAttemptsOverride);
      lastReportedAttemptsRef.current = clamped;
      setRemainingAttempts((prev) => (prev === clamped ? prev : clamped));
    }
  }, [remainingAttemptsOverride]);

  useEffect(() => {
    if (savedGifts) {
      const nextSig = buildPrizeSignatureList(savedGifts);
      if (nextSig !== lastGiftSigRef.current) {
        lastGiftSigRef.current = nextSig;
        setMyPrizes(savedGifts);
      }
    }
  }, [savedGifts]);

  const refreshMyPrizesAndHistory = useCallback(async () => {
    if (!userUid) return;
    setIsRefreshingGifts(true);
    try {
      const [prizes, rounds] = await Promise.all([
        loadCustomerMyPrizesMerged(userUid),
        loadLocalNitroCardRoundsForUser(userUid),
      ]);
      const nextSig = buildPrizeSignatureList(prizes);
      if (nextSig !== lastGiftSigRef.current) {
        lastGiftSigRef.current = nextSig;
        setMyPrizes(prizes);
        onGiftsChangedRef.current?.(prizes);
      }
      setPreviousRounds(rounds);
    } catch {
      // Non-fatal cache read fallback
    } finally {
      setIsRefreshingGifts(false);
    }
  }, [userUid]);

  const refreshMyPrizesAndHistoryRef = useRef(refreshMyPrizesAndHistory);
  refreshMyPrizesAndHistoryRef.current = refreshMyPrizesAndHistory;

  const autoCreateAttemptKeyRef = useRef<string | null>(null);
  const handleLoadMoreBatchRef = useRef<(() => Promise<void>) | null>(null);

  // Re-sync cleanly once Firebase Auth finishes hydrating inside Android WebView
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthReadyUid(user?.uid ?? '');
      setAuthEmailVerified(Boolean(user?.emailVerified));
    });
    return () => unsubscribe();
  }, []);

  const effectiveUid =
    authReadyUid ||
    (userUid && userUid !== 'local-device-subscriber' ? userUid : '');

  // Initial load: pre-hydrate cached round immediately, then fetch active 6-card round from server/Firestore
  // Strictly keyed by (effectiveUid, authReadyUid, authEmailVerified, gameEnabled) so unstable parent callbacks never re-run bootstrap.
  useEffect(() => {
    let cancelled = false;
    autoCreateAttemptKeyRef.current = null;

    const applyRoundState = (round: NitroScratchRoundPublicState) => {
      setActiveRound(round);
      const spentMap: Record<string, boolean> = {};
      for (const c of round.cards) {
        if (c.status === 'REVEALED' && c.outcome === 'LOSS') {
          spentMap[c.cardId] = true;
        }
      }
      setDisintegratedCardIds(spentMap);
    };

    async function bootstrap() {
      if (!effectiveUid) {
        setIsLoadingRound(false);
        return;
      }
      if (!activeRoundRef.current && effectiveUid) {
        try {
          const localCached = await loadLatestLocalNitroCardRoundForUser(effectiveUid);
          if (!cancelled && localCached) {
            applyRoundState(localCached);
            setIsLoadingRound(false);
          }
        } catch {
          // Non-fatal local cache miss
        }
      }
      if (!activeRoundRef.current) {
        setIsLoadingRound(true);
      }

      const timeoutHandle =
        typeof window !== 'undefined'
          ? window.setTimeout(() => {
              if (!cancelled) {
                setIsLoadingRound(false);
              }
            }, 9000)
          : null;

      try {
        const res = await fetchActiveNitroCardRound();
        if (cancelled) return;

        if (typeof res.remainingAttempts === 'number' && res.ok) {
          notifyRemainingAttempts(res.remainingAttempts);
        }

        if (res.round) {
          applyRoundState(res.round);
          if (res.offlineFallback && res.messageAr) {
            setStatusNotice(res.messageAr);
          } else {
            setStatusNotice(null);
          }
        } else if (
          res.ok &&
          res.gameEnabled !== false &&
          gameEnabled &&
          res.canCreateNewRound &&
          !res.offlineFallback &&
          res.remainingAttempts > 0
        ) {
          const created = await createNitroCardRound();
          if (cancelled) return;
          if (created.ok && created.round) {
            setActiveRound(created.round);
            setDisintegratedCardIds({});
            setStatusNotice(null);
            if (typeof created.remainingAttempts === 'number') {
              notifyRemainingAttempts(created.remainingAttempts);
            }
          } else if (created.messageAr) {
            setStatusNotice(created.messageAr);
          }
        } else if (!res.ok && res.messageAr) {
          setStatusNotice(res.messageAr);
        }
      } catch {
        if (!cancelled && !activeRoundRef.current) {
          setStatusNotice('تعذر تحميل مجموعة بطائق نيترو حالياً — اضغط على أي بطاقة لإعادة المحاولة.');
        }
      } finally {
        if (timeoutHandle !== null) {
          window.clearTimeout(timeoutHandle);
        }
        if (!cancelled) {
          setIsLoadingRound(false);
        }
      }

      if (!cancelled) {
        await refreshMyPrizesAndHistoryRef.current();
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [effectiveUid, authReadyUid, authEmailVerified, gameEnabled, notifyRemainingAttempts]);

  // Offline / online network listeners + automatic safe reconciliation on reconnect
  useEffect(() => {
    let cancelled = false;
    const handleOffline = () => {
      if (cancelled) return;
      setIsOnline(false);
      setStatusNotice(
        'انقطع الاتصال بالإنترنت؛ لن يتم كشف أو خصم أي بطاقة قبل استعادة الاتصال.'
      );
    };
    const handleOnline = async () => {
      if (cancelled) return;
      setIsOnline(true);
      setStatusNotice('تمت استعادة الاتصال — جاري مزامنة حالة بطائق نيترو...');
      try {
        const syncRes = await reconcileAndFlushOfflineNitroCardOps();
        if (cancelled) return;
        if (syncRes.latestRound) {
          setActiveRound(syncRes.latestRound);
          notifyRemainingAttempts(syncRes.latestRound.remainingAttempts);
        }
        if (syncRes.recoveredCount > 0 || syncRes.replayedCount > 0) {
          setStatusNotice('تمت استعادة ومزامنة نتائج بطائقك بنجاح دون أي خصم مكرر.');
        } else {
          setStatusNotice(null);
        }
        await refreshMyPrizesAndHistoryRef.current();
      } catch {
        if (!cancelled) {
          setStatusNotice('تعذرت مزامنة حالة بطائق نيترو بعد عودة الاتصال. حاول التحديث.');
        }
      }
    };

    const handleNativeNetworkChange = (event: Event) => {
      if (cancelled) return;
      const detailOnline = (event as CustomEvent<{ online?: boolean }>)?.detail
        ?.online;
      const connected =
        typeof detailOnline === 'boolean'
          ? detailOnline
          : resolveNitroOnlineStatus();
      if (!connected) {
        handleOffline();
      } else {
        autoCreateAttemptKeyRef.current = null;
        void handleOnline();
      }
    };

    const handleVisibilityChange = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const connected = resolveNitroOnlineStatus();
      setIsOnline(connected);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('nitro:network-change', handleNativeNetworkChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('nitro:network-change', handleNativeNetworkChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [notifyRemainingAttempts]);

  const handleToggleMute = () => {
    soundEngine.unlockFromUserGesture();
    const nextMuted = soundEngine.toggleMute();
    setIsMuted(nextMuted);
  };

  const handleToggleLightEffects = () => {
    const next = !manualLightEffects;
    setManualLightEffects(next);
    try {
      window.localStorage.setItem(LIGHT_EFFECTS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
  };

  const effectiveGameEnabled =
    gameEnabled && activeRound?.gameEnabled !== false;
  const effectiveRevealThreshold =
    typeof activeRound?.revealThresholdPercent === 'number'
      ? Math.max(0.2, Math.min(0.9, activeRound.revealThresholdPercent / 100))
      : revealThreshold;

  const handleSelectHiddenCard = useCallback(
    (cardId: string) => {
      if (selectedCardId !== null) return;
      if (!effectiveGameEnabled) {
        setStatusNotice('لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة.');
        return;
      }
      if (!activeRound) {
        if (remainingAttempts <= 0) {
          setStatusNotice(
            'نفذت نقاط نيترو حالياً — يمكنك ربح نقاط التوقعات من توقعات المباريات أو الحصول على نقاط نيترو من الإعلانات أو الإدارة.'
          );
          return;
        }
        if (!isOnline) {
          setStatusNotice('يتطلب تجهيز بطائق نيترو اتصالاً بالإنترنت.');
          return;
        }
        void handleLoadMoreBatchRef.current?.();
        return;
      }
      if (!isOnline) {
        setStatusNotice('يرجى الاتصال بالإنترنت لفتح البطاقة وتأكيد النتيجة.');
        return;
      }
      if (remainingAttempts <= 0) {
        setStatusNotice(
          'نفذت نقاط نيترو حالياً ولا يمكن فتح بطاقة جديدة قبل توفر نقطة واحدة على الأقل.'
        );
        return;
      }
      soundEngine.unlockFromUserGesture();
      soundEngine.playCardSelect();
      setStatusNotice(null);
      setSelectedCardId(cardId);
    },
    [
      activeRound,
      effectiveGameEnabled,
      isOnline,
      remainingAttempts,
      selectedCardId,
      soundEngine,
    ]
  );

  const handleInspectWonCard = useCallback(
    (card: Extract<NitroScratchCardPublicView, { status: 'REVEALED' }>) => {
      if (selectedCardId !== null) return;
      soundEngine.unlockFromUserGesture();
      soundEngine.playCardSelect();
      setSelectedCardId(card.cardId);
    },
    [selectedCardId, soundEngine]
  );

  const handleCommitServerReveal = useCallback(
    async (
      cardId: string,
      requestId: string
    ): Promise<NitroScratchRevealCallbackResult> => {
      const currentRound = activeRoundRef.current;
      if (!currentRound) {
        return {
          ok: false,
          messageAr: 'لا توجد جولة نشطة حالياً.',
        };
      }

      const res = await revealNitroCard({
        roundId: currentRound.roundId,
        cardId,
        requestId,
      });

      if (res.round) {
        setActiveRound(res.round);
      }
      if (typeof res.remainingAttempts === 'number') {
        notifyRemainingAttempts(res.remainingAttempts);
      }

      if (!res.ok && res.errorCode === 'ROUND_EXPIRED_RELOAD') {
        setStatusNotice(res.messageAr);
        const refreshed = await fetchActiveNitroCardRound();
        if (refreshed.ok && refreshed.round) {
          setActiveRound(refreshed.round);
          notifyRemainingAttempts(refreshed.remainingAttempts);
        } else if (refreshed.ok && refreshed.canCreateNewRound && refreshed.remainingAttempts > 0) {
          const recreated = await createNitroCardRound();
          if (recreated.ok && recreated.round) {
            setActiveRound(recreated.round);
            setDisintegratedCardIds({});
            setStatusNotice('تم تحديث مجموعة بطائق نيترو تلقائياً — يمكنك الآن اختيار بطاقة.');
            if (typeof recreated.remainingAttempts === 'number') {
              notifyRemainingAttempts(recreated.remainingAttempts);
            }
          } else {
            setActiveRound(null);
          }
        } else {
          setActiveRound(null);
        }
        setSelectedCardId(null);
      }

      if (res.ok && res.cardRecord) {
        try {
          if (
            res.cardRecord.outcome === 'WIN' &&
            res.cardRecord.prizeCode &&
            effectiveUid
          ) {
            const delivery: UserMyPrizeRecord = {
              prizeDeliveryId: res.cardRecord.cardId,
              uid: effectiveUid,
              cardId: res.cardRecord.cardId,
              roundId: currentRound.roundId,
              prizeId: res.cardRecord.prizeId ?? '',
              prizeProfile: res.cardRecord.prizeProfile ?? 'هدية نيترو',
              prizeCode: res.cardRecord.prizeCode,
              maskedCode: res.cardRecord.maskedPrizeCode ?? '••••',
              sourceGame: 'NITRO_CARDS',
              status: 'DELIVERED',
              awardedAtMillis: res.cardRecord.revealedAtMillis || Date.now(),
              deliveredAtMillis: Date.now(),
              acknowledgedAtMillis: null,
              fulfilledFromBackorder: false,
            };
            await saveLocalUserMyPrize(delivery);
          }
          await refreshMyPrizesAndHistoryRef.current();
        } catch {
          // Local cache sync failure must never hide an already-confirmed reveal result
        }
      }

      return {
        ok: res.ok,
        offlineQueued: res.offlineQueued,
        cardRecord: res.cardRecord,
        diagCode: res.diagCode,
        messageAr: res.messageAr,
      };
    },
    [effectiveUid, notifyRemainingAttempts]
  );

  const handleCloseScratchModal = useCallback(
    (params: { cardId: string; revealedRecord: NitroScratchCardRecord | null }) => {
      setSelectedCardId(null);

      // If this card was a LOSS, trigger the preserved dissolve fade-out + luminous shard shatter on the grid tile
      if (
        params.revealedRecord &&
        params.revealedRecord.outcome === 'LOSS' &&
        !disintegratedCardIds[params.cardId]
      ) {
        if (perf.reducedMotion) {
          setDisintegratedCardIds((prev) => ({ ...prev, [params.cardId]: true }));
        } else {
          const { dissolveFadeMs } = resolveAirborneCardTiming(perf);
          setShatteringCardIds((prev) => ({ ...prev, [params.cardId]: true }));
          const timerId = window.setTimeout(() => {
            setShatteringCardIds((prev) => {
              const next = { ...prev };
              delete next[params.cardId];
              return next;
            });
            setDisintegratedCardIds((prev) => ({
              ...prev,
              [params.cardId]: true,
            }));
          }, dissolveFadeMs);
          shatterTimersRef.current.push(timerId);
        }
      }
    },
    [disintegratedCardIds, perf]
  );

  const creatingRoundRef = useRef(false);

  const handleLoadMoreBatch = async () => {
    if (isCreatingRound || creatingRoundRef.current) return;
    if (!effectiveGameEnabled) {
      setStatusNotice('لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة.');
      return;
    }
    if (!isOnline) {
      setStatusNotice('يتطلب إنشاء مجموعة جديدة اتصالاً بالإنترنت.');
      return;
    }
    if (remainingAttempts < 1) {
      setStatusNotice('نفذت نقاط نيترو حالياً — تحتاج نقطة واحدة على الأقل لبدء مجموعة جديدة.');
      return;
    }

    creatingRoundRef.current = true;
    soundEngine.unlockFromUserGesture();
    soundEngine.playCardSelect();
    setIsCreatingRound(true);
    setStatusNotice(null);

    try {
      const res = await createNitroCardRound();

      if (!res.ok || !res.round) {
        setStatusNotice(res.messageAr || 'تعذر إنشاء مجموعة بطائق جديدة.');
        if (typeof res.remainingAttempts === 'number') {
          notifyRemainingAttempts(res.remainingAttempts);
        }
        return;
      }

      // Replace active grid cleanly with the 6 brand-new cards (never mixing previous batch cards)
      setActiveRound(res.round);
      setShatteringCardIds({});
      setDisintegratedCardIds({});
      setSelectedCardId(null);

      if (typeof res.remainingAttempts === 'number') {
        notifyRemainingAttempts(res.remainingAttempts);
      }

      await refreshMyPrizesAndHistory();
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'تعذر إنشاء مجموعة بطائق جديدة حالياً.'
      );
    } finally {
      creatingRoundRef.current = false;
      setIsCreatingRound(false);
    }
  };
  handleLoadMoreBatchRef.current = handleLoadMoreBatch;

  // Auto-create a 6-card batch if attempts become available after mount (e.g. profile hydration or ad reward)
  useEffect(() => {
    if (
      !effectiveUid ||
      activeRound ||
      isLoadingRound ||
      isCreatingRound ||
      !effectiveGameEnabled ||
      !isOnline ||
      remainingAttempts < 1
    ) {
      return;
    }
    const attemptKey = `${effectiveUid}:${remainingAttempts}`;
    if (autoCreateAttemptKeyRef.current === attemptKey) {
      return;
    }
    autoCreateAttemptKeyRef.current = attemptKey;
    void handleLoadMoreBatchRef.current?.();
  }, [
    effectiveUid,
    activeRound,
    isLoadingRound,
    isCreatingRound,
    effectiveGameEnabled,
    isOnline,
    remainingAttempts,
  ]);

  const handleSoftDeleteLocalGift = useCallback(
    async (prizeDeliveryId: string) => {
      if (!userUid) return;
      const res = await softDeleteCustomerGift({
        uid: userUid,
        prizeDeliveryId,
      });
      lastGiftSigRef.current = buildPrizeSignatureList(res.prizes);
      setMyPrizes(res.prizes);
      onGiftsChangedRef.current?.(res.prizes);
    },
    [userUid]
  );

  const visibleGifts = useMemo(
    () => filterVisibleCustomerGifts(myPrizes, userUid || undefined),
    [myPrizes, userUid]
  );

  const cardsToRender: NitroScratchCardPublicView[] = activeRound
    ? activeRound.cards
    : buildLockedPreviewCards();

  const selectedCardObj = useMemo(() => {
    if (!selectedCardId || !activeRound) return null;
    return activeRound.cards.find((c) => c.cardId === selectedCardId) ?? null;
  }, [activeRound, selectedCardId]);

  const revealedCount = activeRound?.revealedCount ?? 0;
  const allSixRevealed = Boolean(
    activeRound &&
      (activeRound.status === 'COMPLETED' ||
        activeRound.revealedCount >= activeRound.totalCards)
  );
  const canLoadMore =
    effectiveGameEnabled && allSixRevealed && remainingAttempts >= 1 && isOnline;
  const completedHistoryRounds = useMemo(
    () =>
      previousRounds.filter(
        (r) => r.roundId !== activeRound?.roundId && r.revealedCount > 0
      ),
    [previousRounds, activeRound?.roundId]
  );

  const recentTenWinners = useMemo(() => getLatestTenWinners(winners, 10), [winners]);

  return (
    <div
      data-testid="nitro-scratch-cards-view"
      className="space-y-4 pb-2"
    >
      {/* SECTION 1: Main Game Hero Stage Header */}
      <section className="relative rounded-[26px] nitro-cockpit-screen border border-purple-400/45 dark:border-[#C084FC]/26 p-4 sm:p-5 overflow-hidden">
        {/* Ambient refined cyan/champagne radial backlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[min(340px,100%)] h-[180px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(192,132,252,0.18)_0%,rgba(212,178,116,0.08)_48%,transparent_75%)] blur-2xl"
        />

        {/* Unified Brand Header Form: Larger NITRO Logo + Title + Subtitles + Attempts Counter */}
        <div
          data-testid="nitro-cards-brand-header-form"
          className="relative z-10 rounded-2xl bg-slate-900/[0.035] dark:bg-[#0A101D]/82 border border-purple-400/35 dark:border-[#C084FC]/22 p-3.5 sm:p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center">
                <NitroCardsBrandLogo
                  size="hero"
                  testId="nitro-cards-hero-logo"
                />
              </div>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                  بطائق نيترو
                </h1>
                <p className="text-xs sm:text-sm font-extrabold text-purple-700 dark:text-[#C084FC]">
                  اختر بطاقتك واكتشف حظك
                </p>
                <p className="text-[11.5px] text-slate-600 dark:text-[#A5B4D4]">
                  جوائز نيترو بانتظار اكتشافها
                </p>
              </div>
            </div>

            <div
              data-testid="nitro-attempts-counter"
              className={`shrink-0 rounded-2xl px-3.5 py-2 text-center tabular-nums border ${
                remainingAttempts > 0
                  ? 'bg-gradient-to-b from-purple-500/14 to-purple-500/10 dark:from-[#0E243D]/85 dark:to-[#081526]/90 border-purple-400/45 dark:border-[#C084FC]/38 shadow-[0_8px_22px_-12px_rgba(192,132,252,0.35)]'
                  : 'bg-rose-500/10 dark:bg-rose-500/15 border-rose-400/45'
              }`}
            >
              <div className="inline-flex items-center justify-center gap-1 text-[10.5px] font-bold text-slate-600 dark:text-purple-100/90">
                <NitroPointIcon size="xs" alt="" />
                <span>نقاط نيترو المتاحة</span>
              </div>
              <div
                className={`text-xl sm:text-2xl font-bold font-mono leading-tight mt-0.5 ${
                  remainingAttempts > 0
                    ? 'text-purple-800 dark:text-white'
                    : 'text-rose-700 dark:text-rose-200'
                }`}
              >
                {remainingAttempts}
              </div>
            </div>
          </div>
        </div>

        {/* Instruction cue & progress summary */}
        <div className="relative z-10 mt-3 pt-3 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            اختر بطاقة لتلتف في الهواء وتكشف نتيجتك
          </span>
          {activeRound && (
            <span className="text-[11px] font-mono font-bold text-purple-700 dark:text-[#D8B4FE] tabular-nums whitespace-nowrap shrink-0">
              المكشوف: {revealedCount} / {activeRound.totalCards}
            </span>
          )}
        </div>

        {/* Offline / Status Notice */}
        {(!isOnline || statusNotice) && (
          <div
            data-testid="nitro-scratch-status-notice"
            className="relative z-10 mt-3 rounded-xl bg-amber-500/12 dark:bg-amber-400/14 border border-amber-500/35 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200"
          >
            {!isOnline ? (
              <WifiOff className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span className="leading-relaxed">
              {statusNotice ||
                'أنت غير متصل بالإنترنت حالياً؛ يتم عرض آخر حالة محفوظة.'}
            </span>
          </div>
        )}

        {/* Game Disabled Banner when Super Admin disables «بطائق نيترو» */}
        {!effectiveGameEnabled && (
          <div
            data-testid="nitro-game-disabled-banner"
            className="relative z-10 mt-3 rounded-2xl bg-rose-500/12 dark:bg-rose-500/18 border border-rose-500/40 px-4 py-3 flex items-center gap-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-200"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة. تظل جوائزك السابقة متاحة في صندوق الهدايا.
            </span>
          </div>
        )}

        {/* SECTION 2: 6-Card 3×2 Interactive Metallic Grid */}
        <div className="relative z-10 mt-4">
          {shouldShowScratchGridSpinner({
            isLoadingRound,
            hasActiveRound: Boolean(activeRound),
          }) ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-bold text-slate-600 dark:text-purple-100/85">
              <Loader2 className="w-6 h-6 animate-spin text-purple-600 dark:text-[#C084FC]" />
              <span>جاري تجهيز مجموعة بطائق نيترو...</span>
            </div>
          ) : (
            <>
              <div
                data-testid="nitro-cards-grid"
                className="grid grid-cols-3 gap-2.5 sm:gap-4 max-w-lg mx-auto"
              >
                {cardsToRender.map((card, idx) => (
                  <NitroScratchCardTile
                    key={card.cardId}
                    card={card}
                    slotNumber={idx + 1}
                    disabled={
                      !effectiveGameEnabled ||
                      selectedCardId !== null ||
                      isCreatingRound ||
                      remainingAttempts <= 0 ||
                      !isOnline
                    }
                    isShattering={Boolean(shatteringCardIds[card.cardId])}
                    isDisintegrated={Boolean(disintegratedCardIds[card.cardId])}
                    perf={perf}
                    onSelectCard={handleSelectHiddenCard}
                    onInspectWonCard={handleInspectWonCard}
                  />
                ))}
              </div>

              {/* Start first batch button if user gained attempts after arriving with 0 */}
              {!activeRound && remainingAttempts > 0 && (
                <div className="mt-4 max-w-lg mx-auto">
                  <button
                    type="button"
                    data-testid="nitro-start-first-round-btn"
                    disabled={isCreatingRound || !isOnline}
                    onClick={() => void handleLoadMoreBatch()}
                    className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#C084FC] text-white dark:text-[#04101B] text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_-12px_rgba(192,132,252,0.45)] disabled:opacity-50"
                  >
                    {isCreatingRound ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Layers className="w-4 h-4" />
                    )}
                    <span>ابدأ مجموعة بطائق نيترو الآن</span>
                  </button>
                </div>
              )}

              {/* Out-of-attempts clear banner when attempts == 0 and round is not completed */}
              {remainingAttempts <= 0 && !allSixRevealed && (
                <div
                  data-testid="nitro-out-of-attempts-banner"
                  className="mt-4 max-w-lg mx-auto rounded-2xl bg-rose-500/10 dark:bg-rose-500/14 border border-rose-400/40 px-4 py-3 text-center space-y-1"
                >
                  <div className="text-xs sm:text-sm font-black text-rose-700 dark:text-rose-200">
                    نفذت نقاط نيترو المتاحة حالياً
                  </div>
                  <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    للمتابعة وفتح بطائق جديدة، اربح نقاط التوقعات من توقعات المباريات أو احصل على نقاط نيترو عبر الإعلانات أو تواصل مع الإدارة.
                  </p>
                </div>
              )}

              {/* SECTION 8: End-of-Batch («انتهت هذه المجموعة» + «عرض المزيد») */}
              {allSixRevealed && (
                <div
                  data-testid="nitro-batch-completed-panel"
                  className="mt-4 max-w-lg mx-auto rounded-2xl bg-gradient-to-b from-purple-500/12 to-purple-500/8 dark:from-[#0E1B30]/94 dark:to-[#08101E]/96 border border-purple-400/40 dark:border-[#C084FC]/38 p-4 text-center space-y-3"
                >
                  <div className="space-y-1">
                    <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                      انتهت هذه المجموعة
                    </div>
                    <div className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 dark:text-purple-100/85 tabular-nums">
                      <NitroPointIcon size="xs" alt="" />
                      <span>نقاط نيترو المتبقية في رصيدك: {remainingAttempts}</span>
                    </div>
                  </div>

                  {remainingAttempts >= 1 ? (
                    <button
                      type="button"
                      data-testid="nitro-load-more-btn"
                      disabled={!canLoadMore || isCreatingRound}
                      onClick={() => void handleLoadMoreBatch()}
                      className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#C084FC] text-white dark:text-[#04101B] text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_-12px_rgba(192,132,252,0.45)] disabled:opacity-50 active:scale-[0.99] transition-transform"
                    >
                      {isCreatingRound ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جاري تجهيز 6 بطائق جديدة...</span>
                        </>
                      ) : (
                        <>
                          <Layers className="w-4 h-4" />
                          <span>عرض المزيد</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <div
                      data-testid="nitro-load-more-blocked-notice"
                      className="rounded-xl bg-rose-500/12 border border-rose-400/40 px-3 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-200"
                    >
                      نفذت نقاط نيترو حالياً — يلزم توفر نقطة نيترو واحدة على الأقل لفتح مجموعة بطائق جديدة.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Rewarded Ads Section (Preserves existing ad campaigns & daily limit system) */}
      {activeWheelAd && onWheelAdClose && onWheelAdRewardClaimed && (
        <AdDisplayOverlay
          ad={activeWheelAd}
          placement="WHEEL"
          sessionId={wheelAdSessionId}
          voucherCode={activeVoucher}
          onClose={onWheelAdClose}
          onRewardClaimed={onWheelAdRewardClaimed}
          onDailyLimitReached={onWheelAdDailyLimitReached}
        />
      )}

      {!activeWheelAd && dailyWheelLimitReached && wheelAdsConfiguredCount > 0 ? (
        <div
          data-testid="wheel-ad-daily-limit-notice"
          className="w-full rounded-2xl hud-glass-panel border-amber-500/40 dark:border-amber-400/45 px-4 py-3 text-center space-y-1"
        >
          <div className="inline-flex items-center justify-center gap-1.5 text-xs font-black text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{adDailyLimitExhaustedAr}</span>
          </div>
        </div>
      ) : (
        !activeWheelAd &&
        eligibleWheelAdsCount > 0 &&
        onRequestNextWheelAd && (
          <button
            type="button"
            onClick={onRequestNextWheelAd}
            data-testid="wheel-watch-rewarded-ad-btn"
            className="w-full min-h-[54px] rounded-2xl hud-action-tile border-purple-500/45 dark:border-[#C084FC]/50 px-4 py-3 text-xs sm:text-sm font-black text-purple-700 dark:text-[#C084FC] flex items-center justify-between gap-3 cursor-pointer shadow-[0_10px_28px_-12px_rgba(109,40,217,0.35)] dark:shadow-[0_0_24px_-8px_rgba(192,132,252,0.4)] hover:scale-[1.01] transition-transform"
          >
            <span className="flex items-center gap-2.5 text-right">
              <span className="w-8 h-8 rounded-xl bg-purple-500/15 dark:bg-[#C084FC]/15 border border-purple-500/40 dark:border-[#C084FC]/45 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
              </span>
              <span>{adCtaLabelAr}</span>
            </span>
            {nextWheelAdRewardAttempts > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold font-mono text-[#9E7835] dark:text-[#E8C98F] shrink-0 whitespace-nowrap tabular-nums">
                <NitroPointIcon size="xs" alt="" />
                <span>
                  +{nextWheelAdRewardAttempts}{' '}
                  {nextWheelAdRewardAttempts === 1 ? 'نقطة نيترو' : 'نقاط نيترو'}
                </span>
              </span>
            )}
          </button>
        )
      )}

      {/* Utility Controls Form directly above Info & History Logs (Gifts, Effects, Audio) */}
      <section
        data-testid="nitro-cards-info-toolbar"
        aria-label="أدوات الجوائز والمؤثرات والصوت"
        className="rounded-[20px] hud-glass-panel px-3.5 py-2.5 flex items-center justify-between gap-2"
      >
        <button
          type="button"
          data-testid="nitro-my-prizes-toggle-btn"
          onClick={() => {
            if (onOpenGiftBox) {
              onOpenGiftBox();
            } else {
              setShowGiftBoxModal(true);
            }
          }}
          className="min-h-[40px] px-3 rounded-xl bg-amber-500/12 dark:bg-amber-400/15 border border-amber-500/35 dark:border-amber-300/40 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:bg-amber-500/20"
        >
          <Gift className="w-3.5 h-3.5 shrink-0" />
          <span>صندوق الهدايا</span>
          {visibleGifts.length > 0 && (
            <span className="font-mono text-[10.5px] font-black tabular-nums">
              ({visibleGifts.length})
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="nitro-light-effects-btn"
            aria-pressed={manualLightEffects}
            title={
              manualLightEffects
                ? 'المؤثرات المخففة مفعّلة'
                : 'تخفيف المؤثرات البصرية'
            }
            onClick={handleToggleLightEffects}
            className={`min-h-[40px] px-3 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              manualLightEffects
                ? 'bg-purple-500/18 border-purple-400/50 text-purple-700 dark:text-[#D8B4FE]'
                : 'bg-slate-900/5 dark:bg-white/[0.06] border-slate-300/60 dark:border-white/15 text-slate-700 dark:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{manualLightEffects ? 'مؤثرات خفيفة' : 'مؤثرات كاملة'}</span>
          </button>

          <button
            type="button"
            data-testid="nitro-audio-mute-btn"
            aria-label={isMuted ? 'تفعيل صوت اللعبة' : 'كتم صوت اللعبة'}
            aria-pressed={isMuted}
            onClick={handleToggleMute}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-900/5 dark:bg-white/[0.06] border border-slate-300/60 dark:border-white/15 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors hover:bg-slate-900/10 dark:hover:bg-white/12"
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-rose-500 dark:text-rose-300" />
            ) : (
              <Volume2 className="w-4 h-4 text-purple-600 dark:text-[#D8B4FE]" />
            )}
          </button>
        </div>
      </section>

      {/* Previous Completed Rounds History Log */}
      {completedHistoryRounds.length > 0 && (
        <section className="rounded-[22px] hud-glass-panel p-3.5 space-y-2.5">
          <button
            type="button"
            data-testid="nitro-rounds-history-toggle"
            onClick={() => setShowHistoryDrawer((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-white cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <History className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
              <span>سجل المجموعات السابقة ({completedHistoryRounds.length})</span>
            </span>
            {showHistoryDrawer ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
          </button>

          {showHistoryDrawer && (
            <div className="space-y-1.5 pt-1">
              {completedHistoryRounds.slice(0, 8).map((round, index) => {
                const winsCount = round.cards.filter(
                  (c) => c.status === 'REVEALED' && c.isWinner
                ).length;
                const dateLabel = new Date(round.createdAtMillis).toLocaleDateString(
                  'ar-YE',
                  { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
                );
                return (
                  <div
                    key={round.roundId}
                    className="rounded-xl hud-subpanel px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="font-bold text-slate-800 dark:text-slate-100">
                      مجموعة سابقة #{completedHistoryRounds.length - index}
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mr-2">
                        · {dateLabel}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono font-bold text-purple-700 dark:text-[#D8B4FE] tabular-nums">
                      فوز: {winsCount} · مكشوف: {round.revealedCount}/{round.totalCards}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Latest 10 Public Winners Feed */}
      {recentTenWinners.length > 0 && (
        <section
          data-testid="recent-winners-list"
          className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              <Trophy className="w-4 h-4 text-[#A9833C] dark:text-[#D4B274] shrink-0" />
              <span>أسماء حسابات آخر 10 فائزين</span>
            </div>
            <span className="text-[11px] font-black font-mono text-[#9E7835] dark:text-[#E8C98F] tabular-nums shrink-0">
              {recentTenWinners.length} / 10
            </span>
          </div>

          <div className="space-y-1.5">
            {recentTenWinners.map((w, idx) => (
              <div
                key={w.id}
                data-testid="recent-winner-row"
                className="rounded-xl hud-subpanel px-3 py-2 flex items-center gap-2.5"
              >
                <span
                  className={`w-6 h-6 rounded-lg text-[11px] font-black font-mono flex items-center justify-center shrink-0 tabular-nums border ${
                    idx === 0
                      ? 'bg-[#D4B274]/20 dark:bg-[#D4B274]/22 border-[#D4B274]/50 dark:border-[#D4B274]/55 text-[#8D6A2A] dark:text-[#F6E3B8]'
                      : idx < 3
                      ? 'bg-purple-500/14 dark:bg-[#C084FC]/16 border-purple-400/40 dark:border-[#C084FC]/40 text-purple-700 dark:text-[#D8B4FE]'
                      : 'bg-slate-900/5 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.10] text-slate-600 dark:text-[#9CA8C7]'
                  }`}
                >
                  {idx + 1}
                </span>

                <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                    {w.accountName}
                  </span>
                  <span className="text-[10.5px] font-semibold text-slate-600 dark:text-[#9CA8C7] sm:text-left">
                    {gameTypeArabicLabel(w.gameType)} · {w.prizeProfile}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 3-7: Zoomed Card Cinema Scratch Modal */}
      {selectedCardObj && (
        <NitroScratchModal
          key={selectedCardObj.cardId}
          card={selectedCardObj}
          slotNumber={selectedCardObj.cardIndex + 1}
          revealThreshold={effectiveRevealThreshold}
          perf={perf}
          soundEngine={soundEngine}
          onCommitServerReveal={handleCommitServerReveal}
          onClose={handleCloseScratchModal}
        />
      )}

      {/* Standalone Fallback Gift Box Modal (when parent does not provide onOpenGiftBox) */}
      {!onOpenGiftBox && (
        <GiftBoxModal
          isOpen={showGiftBoxModal}
          onClose={() => setShowGiftBoxModal(false)}
          uid={userUid}
          prizes={myPrizes}
          onSoftDeleteGift={handleSoftDeleteLocalGift}
          onRefresh={refreshMyPrizesAndHistory}
          isRefreshing={isRefreshingGifts}
        />
      )}
    </div>
  );
}
