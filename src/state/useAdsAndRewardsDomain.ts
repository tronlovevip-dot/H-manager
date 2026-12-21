import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { HotspotConfig } from '../types/hotspot';
import type {
  AdAnalyticsPeriod,
  AdCampaign,
  AdDailyCapRecord,
  AdDailyStatRecord,
  PortalSubRoute,
  PrizeVoucherRecord,
  UsedVoucherRecord,
  UserMyPrizeRecord,
  WheelGovernanceConfig,
} from '../types/nitroFeatures';
import {
  subscribeAdDailyStats,
  subscribeAdminAds,
  subscribeClientEligibleAds,
  subscribeUserDailyAdCaps,
} from '../services/adSystemService';
import { subscribeWheelGovernance } from '../services/wheelControlService';
import {
  loadCustomerMyPrizesMerged,
  softDeleteCustomerGift,
} from '../services/nitroCardsService';
import {
  aggregateAdAnalytics,
  computeVoucherHashHex,
  formatAdenYmd,
  getEligibleAdsForPlacement,
  pickNextRotatedAd,
  pickSmartRotatedAd,
} from '../utils/adSystemLogic';
import { createDefaultWheelGovernanceConfig } from '../utils/wheelControlLogic';

export interface UseAdsAndRewardsDomainParams {
  firebaseUser: FirebaseUser | null;
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
  localActorUid: string;
  localStoreHydrated: boolean;
  activeRoute: PortalSubRoute;
  sessionUsername: string;
  configPackages: HotspotConfig['packages'];
  prizeInventory: PrizeVoucherRecord[];
  usedVouchers: UsedVoucherRecord[];
  onBriefNotice: (msg: string) => void;
}

export function useAdsAndRewardsDomain({
  firebaseUser,
  isVerifiedSession,
  isCloudAdmin,
  localActorUid,
  localStoreHydrated,
  activeRoute,
  sessionUsername,
  configPackages,
  prizeInventory,
  usedVouchers,
  onBriefNotice,
}: UseAdsAndRewardsDomainParams) {
  const [adminAds, setAdminAds] = useState<AdCampaign[]>([]);
  const [clientEligibleAds, setClientEligibleAds] = useState<AdCampaign[]>([]);
  const [userDailyAdCaps, setUserDailyAdCaps] = useState<AdDailyCapRecord[]>(
    []
  );
  const [adStats, setAdStats] = useState<AdDailyStatRecord[]>([]);
  const [adAnalyticsPeriod, setAdAnalyticsPeriod] =
    useState<AdAnalyticsPeriod>('today');
  const [activeOverlayAd, setActiveOverlayAd] = useState<AdCampaign | null>(
    null
  );
  const [overlaySessionId, setOverlaySessionId] = useState('');
  const [overlayRotationIndex, setOverlayRotationIndex] = useState(0);
  const [activeWheelAd, setActiveWheelAd] = useState<AdCampaign | null>(null);
  const [wheelAdSessionId, setWheelAdSessionId] = useState('');
  const [wheelRotationIndex, setWheelRotationIndex] = useState(0);
  const [overlayShownForSession, setOverlayShownForSession] = useState(false);
  const [checkedWheelVoucher, setCheckedWheelVoucher] = useState('');
  const [activeCardVoucherHash, setActiveCardVoucherHash] = useState('');
  const [remoteWheelGovernance, setRemoteWheelGovernance] =
    useState<WheelGovernanceConfig | null>(null);
  const [customerMyPrizes, setCustomerMyPrizes] = useState<UserMyPrizeRecord[]>(
    []
  );
  const [giftBoxModalOpen, setGiftBoxModalOpen] = useState(false);
  const [isRefreshingGiftBox, setIsRefreshingGiftBox] = useState(false);

  const lastWheelAdIdRef = useRef<string | null>(null);
  const wheelSessionViewCountsRef = useRef<Map<string, number>>(new Map());
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  const activeWheelCardCode = sessionUsername || checkedWheelVoucher || '';

  useEffect(() => {
    let cancelled = false;
    void computeVoucherHashHex(activeWheelCardCode)
      .then((hash) => {
        if (!cancelled) setActiveCardVoucherHash(hash);
      })
      .catch(() => {
        if (!cancelled) setActiveCardVoucherHash('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeWheelCardCode]);

  const todayAdClaimCounts = useMemo(() => {
    const todayAdenYmd = formatAdenYmd();
    const map = new Map<string, number>();
    for (const cap of userDailyAdCaps) {
      if (
        cap.dateYmd === todayAdenYmd &&
        cap.adId &&
        (!cap.voucherHash ||
          !activeCardVoucherHash ||
          cap.voucherHash === activeCardVoucherHash)
      ) {
        map.set(cap.adId, (map.get(cap.adId) ?? 0) + cap.claimsCount);
      }
    }
    return map;
  }, [userDailyAdCaps, activeCardVoucherHash]);

  const todayCardAdClaimCounts = useMemo(() => {
    const todayAdenYmd = formatAdenYmd();
    const map = new Map<string, number>();
    for (const cap of userDailyAdCaps) {
      if (cap.dateYmd !== todayAdenYmd || !cap.adId) continue;
      if (activeCardVoucherHash && cap.voucherHash === activeCardVoucherHash) {
        map.set(cap.adId, (map.get(cap.adId) ?? 0) + cap.claimsCount);
      } else if (!activeCardVoucherHash && !cap.voucherHash) {
        map.set(cap.adId, (map.get(cap.adId) ?? 0) + cap.claimsCount);
      }
    }
    return map;
  }, [userDailyAdCaps, activeCardVoucherHash]);

  const wheelAdsConfigured = useMemo(
    () =>
      clientEligibleAds.filter(
        (ad) => ad.isEnabled && !ad.isArchived && ad.showInWheel
      ),
    [clientEligibleAds]
  );

  const eligibleOverlayAds = useMemo(
    () =>
      getEligibleAdsForPlacement(
        clientEligibleAds,
        'OVERLAY',
        todayAdClaimCounts
      ),
    [clientEligibleAds, todayAdClaimCounts]
  );

  const eligibleWheelAds = useMemo(
    () =>
      getEligibleAdsForPlacement(
        clientEligibleAds,
        'WHEEL',
        todayCardAdClaimCounts
      ),
    [clientEligibleAds, todayCardAdClaimCounts]
  );

  const nextWheelAdPreview = useMemo(
    () =>
      pickSmartRotatedAd(eligibleWheelAds, wheelRotationIndex, {
        lastShownAdId: lastWheelAdIdRef.current,
        viewCountsByAdId: wheelSessionViewCountsRef.current,
      }).ad,
    [eligibleWheelAds, wheelRotationIndex]
  );

  const dailyWheelLimitReached =
    wheelAdsConfigured.some((ad) => ad.requirementMode === 'MANDATORY') &&
    eligibleWheelAds.length === 0;

  const adAnalyticsSummary = useMemo(
    () => aggregateAdAnalytics(adminAds, adStats, adAnalyticsPeriod),
    [adminAds, adStats, adAnalyticsPeriod]
  );

  const firebaseUserUid = firebaseUser?.uid ?? '';

  // Real-time Client Ad Subscriptions
  useEffect(() => {
    if (!isVerifiedSession || !firebaseUserUid || isCloudAdmin) {
      setClientEligibleAds([]);
      setUserDailyAdCaps([]);
      setActiveOverlayAd(null);
      setActiveWheelAd(null);
      setOverlayShownForSession(false);
      return;
    }
    const unsubClientAds = subscribeClientEligibleAds(setClientEligibleAds);
    const unsubDailyCaps = subscribeUserDailyAdCaps(
      firebaseUserUid,
      setUserDailyAdCaps
    );
    return () => {
      unsubClientAds();
      unsubDailyCaps();
    };
  }, [isVerifiedSession, firebaseUserUid, isCloudAdmin]);

  // Real-time Admin Ad Subscriptions
  useEffect(() => {
    if (!isCloudAdmin || !isVerifiedSession) {
      setAdminAds([]);
      setAdStats([]);
      return;
    }
    const unsubAds = subscribeAdminAds(setAdminAds);
    const unsubStats = subscribeAdDailyStats(setAdStats);
    return () => {
      unsubAds();
      unsubStats();
    };
  }, [isCloudAdmin, isVerifiedSession]);

  // Real-time Nitro Cards Governance Subscription
  useEffect(() => {
    if (!isVerifiedSession || !firebaseUserUid) {
      setRemoteWheelGovernance(null);
      return;
    }
    return subscribeWheelGovernance(setRemoteWheelGovernance);
  }, [isVerifiedSession, firebaseUserUid]);

  const refreshCustomerGiftBox = useCallback(async () => {
    if (!isVerifiedSession || !firebaseUser || isCloudAdmin) {
      setCustomerMyPrizes([]);
      return;
    }
    setIsRefreshingGiftBox(true);
    try {
      const merged = await loadCustomerMyPrizesMerged(firebaseUser.uid);
      setCustomerMyPrizes(merged);
    } finally {
      setIsRefreshingGiftBox(false);
    }
  }, [isVerifiedSession, firebaseUser, isCloudAdmin]);

  useEffect(() => {
    if (!isVerifiedSession || !firebaseUser || isCloudAdmin) {
      setCustomerMyPrizes([]);
      setGiftBoxModalOpen(false);
      return;
    }
    void refreshCustomerGiftBox();
  }, [
    isVerifiedSession,
    firebaseUser,
    isCloudAdmin,
    localStoreHydrated,
    refreshCustomerGiftBox,
  ]);

  const effectiveWheelGovernance = useMemo<WheelGovernanceConfig>(
    () =>
      remoteWheelGovernance ??
      createDefaultWheelGovernanceConfig({
        packages: configPackages,
        prizes: prizeInventory,
        usedVouchers,
      }),
    [remoteWheelGovernance, configPackages, prizeInventory, usedVouchers]
  );

  // Dynamic Overlay Ad Trigger (non-blocking, priority-rotated, excluded for Admin and on admin/profile/games)
  useEffect(() => {
    if (
      !isVerifiedSession ||
      isCloudAdmin ||
      overlayShownForSession ||
      activeOverlayAd ||
      activeWheelAd ||
      activeRoute === 'admin' ||
      activeRoute === 'profile' ||
      activeRoute === 'games' ||
      eligibleOverlayAds.length === 0
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const picked = pickNextRotatedAd(eligibleOverlayAds, overlayRotationIndex);
      if (picked.ad) {
        setOverlayRotationIndex(picked.nextRotationIndex);
        setOverlaySessionId(
          `ovl_${picked.ad.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        );
        setActiveOverlayAd(picked.ad);
        setOverlayShownForSession(true);
      }
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [
    isVerifiedSession,
    isCloudAdmin,
    overlayShownForSession,
    activeOverlayAd,
    activeWheelAd,
    activeRoute,
    eligibleOverlayAds,
    overlayRotationIndex,
  ]);

  const stableCloseWheelAd = useCallback(() => {
    setActiveWheelAd(null);
  }, []);

  const stableOpenGiftBox = useCallback(() => {
    void refreshCustomerGiftBox();
    setGiftBoxModalOpen(true);
  }, [refreshCustomerGiftBox]);

  const handleSoftDeleteCustomerGift = useCallback(
    async (prizeDeliveryId: string) => {
      if (!localActorUid) return;
      const res = await softDeleteCustomerGift({
        uid: localActorUid,
        prizeDeliveryId,
      });
      setCustomerMyPrizes(res.prizes);
      onBriefNoticeRef.current(res.messageAr);
    },
    [localActorUid]
  );

  const handleRequestNextWheelAd = useCallback(() => {
    if (eligibleWheelAds.length === 0) return;
    setActiveOverlayAd(null);
    const picked = pickSmartRotatedAd(eligibleWheelAds, wheelRotationIndex, {
      lastShownAdId: lastWheelAdIdRef.current,
      viewCountsByAdId: wheelSessionViewCountsRef.current,
    });
    if (picked.ad) {
      lastWheelAdIdRef.current = picked.ad.id;
      wheelSessionViewCountsRef.current.set(
        picked.ad.id,
        (wheelSessionViewCountsRef.current.get(picked.ad.id) ?? 0) + 1
      );
      setWheelRotationIndex(picked.nextRotationIndex);
      setWheelAdSessionId(
        `whl_${picked.ad.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      );
      setActiveWheelAd(picked.ad);
    }
  }, [eligibleWheelAds, wheelRotationIndex]);

  return {
    adminAds,
    adStats,
    setAdStats,
    adAnalyticsPeriod,
    setAdAnalyticsPeriod,
    adAnalyticsSummary,
    activeOverlayAd,
    setActiveOverlayAd,
    overlaySessionId,
    activeWheelAd,
    wheelAdSessionId,
    wheelAdsConfigured,
    eligibleWheelAds,
    nextWheelAdPreview,
    dailyWheelLimitReached,
    setCheckedWheelVoucher,
    setActiveCardVoucherHash,
    remoteWheelGovernance,
    setRemoteWheelGovernance,
    effectiveWheelGovernance,
    customerMyPrizes,
    setCustomerMyPrizes,
    giftBoxModalOpen,
    setGiftBoxModalOpen,
    isRefreshingGiftBox,
    refreshCustomerGiftBox,
    stableCloseWheelAd,
    stableOpenGiftBox,
    handleSoftDeleteCustomerGift,
    handleRequestNextWheelAd,
  };
}
