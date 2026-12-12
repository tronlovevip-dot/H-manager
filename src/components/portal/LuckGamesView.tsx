import { useEffect, useRef } from 'react';
import type {
  AdCampaign,
  AdRewardClaimResult,
  GameWinnerRecord,
  PublicWinnerEntry,
  UserMyPrizeRecord,
} from '../../types/nitroFeatures';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
  WHEEL_AD_CTA_LABEL_AR,
} from '../../utils/adSystemLogic';
import { NitroScratchCardsView } from './NitroScratchCardsView';

interface LuckGamesViewProps {
  userUid?: string;
  activeVoucher: string;
  isActiveVoucherLive?: boolean;
  verifiedUsedVouchers?: ReadonlyArray<{ voucherCode: string }>;
  activeProfile: string;
  winners: Array<GameWinnerRecord | PublicWinnerEntry>;
  remainingAttemptsOverride?: number;
  onRemainingAttemptsChange?: (nextAttempts: number) => void;
  onCheckedVoucherChange?: (voucherCode: string) => void;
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
  gameEnabled?: boolean;
  revealThreshold?: number;
  savedGifts?: UserMyPrizeRecord[];
  onGiftsChanged?: (nextPrizes: UserMyPrizeRecord[]) => void;
  onOpenGiftBox?: () => void;
}

export function LuckGamesView({
  userUid = '',
  activeVoucher,
  verifiedUsedVouchers = [],
  winners,
  remainingAttemptsOverride,
  onRemainingAttemptsChange,
  onCheckedVoucherChange,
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
  gameEnabled = true,
  revealThreshold,
  savedGifts,
  onGiftsChanged,
  onOpenGiftBox,
}: LuckGamesViewProps) {
  const resolvedVoucher = (
    activeVoucher ||
    verifiedUsedVouchers[0]?.voucherCode ||
    ''
  ).trim();

  const onCheckedVoucherChangeRef = useRef(onCheckedVoucherChange);
  onCheckedVoucherChangeRef.current = onCheckedVoucherChange;
  const lastReportedVoucherRef = useRef('');

  useEffect(() => {
    if (resolvedVoucher && resolvedVoucher !== lastReportedVoucherRef.current) {
      lastReportedVoucherRef.current = resolvedVoucher;
      onCheckedVoucherChangeRef.current?.(resolvedVoucher);
    }
  }, [resolvedVoucher]);

  return (
    <NitroScratchCardsView
      userUid={userUid}
      activeVoucher={resolvedVoucher}
      winners={winners}
      remainingAttemptsOverride={remainingAttemptsOverride}
      onRemainingAttemptsChange={onRemainingAttemptsChange}
      activeWheelAd={activeWheelAd}
      wheelAdSessionId={wheelAdSessionId}
      onWheelAdClose={onWheelAdClose}
      onWheelAdRewardClaimed={onWheelAdRewardClaimed}
      onWheelAdDailyLimitReached={onWheelAdDailyLimitReached}
      onRequestNextWheelAd={onRequestNextWheelAd}
      eligibleWheelAdsCount={eligibleWheelAdsCount}
      wheelAdsConfiguredCount={wheelAdsConfiguredCount}
      nextWheelAdRewardAttempts={nextWheelAdRewardAttempts}
      dailyWheelLimitReached={dailyWheelLimitReached}
      adCtaLabelAr={WHEEL_AD_CTA_LABEL_AR}
      adDailyLimitExhaustedAr={AD_DAILY_LIMIT_EXHAUSTED_AR}
      gameEnabled={gameEnabled}
      revealThreshold={revealThreshold}
      savedGifts={savedGifts}
      onGiftsChanged={onGiftsChanged}
      onOpenGiftBox={onOpenGiftBox}
    />
  );
}
