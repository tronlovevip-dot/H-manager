import { useCallback, useMemo, useState } from 'react';
import type { ConsumptionHubSubTab } from '../components/portal/ConsumptionHubView';
import type { PortalSubRoute } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import type {
  BottomNavPopoverContext,
  BottomNavSubActionId,
} from '../utils/bottomNavPopoverLogic';
import { resolveLiveBroadcastAccessPolicy } from '../utils/liveBroadcastLockLogic';
import type { RewardsSubView } from '../utils/rewardsHubConfig';
import { scrollToTopInstant } from '../utils/sectionPreloadLogic';
import type { ThemeMode } from '../utils/themeMode';

interface UseBottomNavPopoverActionsParams {
  activeRoute: PortalSubRoute;
  setActiveRoute: (route: PortalSubRoute) => void;
  consumptionSubTab: ConsumptionHubSubTab;
  setConsumptionSubTab: (subTab: ConsumptionHubSubTab) => void;
  bumpConsumptionSubTabSignal: () => void;
  isConsumptionLocked: boolean;
  isHotspotLoggedIn: boolean;
  isCloudAdmin: boolean;
  liveBroadcastUrl: string;
  themeMode: ThemeMode;
  isCheckingForUpdates: boolean;
  onShowNotice: (msg: string) => void;
  onToggleThemeMode?: () => void;
  onOpenPermissionsModal: () => void;
  onCheckForUpdates: () => Promise<unknown> | void;
}

export function useBottomNavPopoverActions({
  activeRoute,
  setActiveRoute,
  consumptionSubTab,
  setConsumptionSubTab,
  bumpConsumptionSubTabSignal,
  isConsumptionLocked,
  isHotspotLoggedIn,
  isCloudAdmin,
  liveBroadcastUrl,
  themeMode,
  isCheckingForUpdates,
  onShowNotice,
  onToggleThemeMode,
  onOpenPermissionsModal,
  onCheckForUpdates,
}: UseBottomNavPopoverActionsParams) {
  const [rewardsSubView, setRewardsSubView] = useState<RewardsSubView>('hub');
  const [rewardsSubViewSignal, setRewardsSubViewSignal] = useState(0);
  const bumpRewardsSubViewSignal = useCallback(() => {
    setRewardsSubViewSignal((n) => n + 1);
  }, []);

  const bottomNavPopoverContext: BottomNavPopoverContext = useMemo(
    () => ({
      isConsumptionLocked,
      hasLiveBroadcast: Boolean(liveBroadcastUrl.trim()),
      isLiveBroadcastLocked: resolveLiveBroadcastAccessPolicy({
        isHotspotLoggedIn,
        isCloudAdmin,
      }).locked,
      themeMode,
      activeRoute,
      activeConsumptionSubTab: consumptionSubTab,
      activeRewardsSubView: rewardsSubView,
      isCheckingForUpdates,
    }),
    [
      activeRoute,
      consumptionSubTab,
      isCheckingForUpdates,
      isCloudAdmin,
      isConsumptionLocked,
      isHotspotLoggedIn,
      liveBroadcastUrl,
      rewardsSubView,
      themeMode,
    ]
  );

  const handleSelectBottomNavPopoverAction = useCallback(
    (actionId: BottomNavSubActionId) => {
      switch (actionId) {
        case 'consumption-all':
        case 'consumption-apps':
        case 'consumption-cards': {
          const subTab: ConsumptionHubSubTab =
            actionId === 'consumption-apps'
              ? 'apps'
              : actionId === 'consumption-cards'
              ? 'cards'
              : 'all';
          setConsumptionSubTab(subTab);
          bumpConsumptionSubTabSignal();
          setActiveRoute('usage-analytics');
          scrollToTopInstant();
          return;
        }
        case 'rewards-cards':
        case 'rewards-predictions':
        case 'rewards-history':
        case 'rewards-hub': {
          const targetSubView: RewardsSubView =
            actionId === 'rewards-cards'
              ? 'nitro-cards'
              : actionId === 'rewards-predictions'
              ? 'match-predictions'
              : actionId === 'rewards-history'
              ? 'points-history'
              : 'hub';
          setRewardsSubView(targetSubView);
          bumpRewardsSubViewSignal();
          setActiveRoute('rewards');
          scrollToTopInstant();
          return;
        }
        case 'more-broadcast': {
          const livePolicy = resolveLiveBroadcastAccessPolicy({
            isHotspotLoggedIn,
            isCloudAdmin,
          });
          if (livePolicy.locked) {
            onShowNotice(livePolicy.alertMessageAr);
            return;
          }
          const broadcastUrl = liveBroadcastUrl.trim();
          if (!broadcastUrl) {
            setActiveRoute('more');
            scrollToTopInstant();
            return;
          }
          if (AndroidBridge.hasNativeInterface()) {
            AndroidBridge.openExternalUrl(broadcastUrl);
            return;
          }
          const anchor = document.createElement('a');
          anchor.href = broadcastUrl;
          anchor.target = '_blank';
          anchor.rel = 'noreferrer';
          anchor.click();
          return;
        }
        case 'more-protection': {
          setActiveRoute('more');
          window.setTimeout(() => {
            const target = document.querySelector(
              '[data-testid="multi-use-protection-section"]'
            );
            if (target instanceof HTMLElement) {
              target.scrollIntoView({ behavior: 'auto', block: 'start' });
            } else {
              scrollToTopInstant();
            }
          }, 120);
          return;
        }
        case 'settings-theme': {
          onToggleThemeMode?.();
          return;
        }
        case 'settings-permissions': {
          onOpenPermissionsModal();
          return;
        }
        case 'settings-updates': {
          setActiveRoute('settings');
          scrollToTopInstant();
          void onCheckForUpdates();
          return;
        }
        case 'settings-all': {
          setActiveRoute('settings');
          scrollToTopInstant();
          return;
        }
      }
    },
    [
      bumpConsumptionSubTabSignal,
      bumpRewardsSubViewSignal,
      isCloudAdmin,
      isHotspotLoggedIn,
      liveBroadcastUrl,
      onCheckForUpdates,
      onOpenPermissionsModal,
      onShowNotice,
      onToggleThemeMode,
      setActiveRoute,
      setConsumptionSubTab,
      setRewardsSubView,
    ]
  );

  return {
    rewardsSubView,
    setRewardsSubView,
    rewardsSubViewSignal,
    handleSelectBottomNavPopoverAction,
    bottomNavPopoverContext,
  };
}
