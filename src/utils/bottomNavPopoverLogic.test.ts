import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBottomNavPopoverConfig,
  computeClampedPopoverPosition,
  CONSUMPTION_SUBTAB_STORAGE_KEY,
  getPopoverHorizontalBiasForTab,
  getStaggerDelaySeconds,
  loadStoredConsumptionSubTab,
  POPOVER_EDGE_MARGIN_PX,
  resolveUnifiedPopoverPreferredWidth,
  saveStoredConsumptionSubTab,
  tabHasPopover,
  type PopoverTabId,
} from './bottomNavPopoverLogic';

test('tabHasPopover enables popovers strictly on tabs with sub-branches and skips direct/locked tabs', () => {
  assert.equal(tabHasPopover('home'), false);
  assert.equal(tabHasPopover('chat'), false);
  assert.equal(tabHasPopover('profile'), false);

  assert.equal(tabHasPopover('usage-analytics'), true);
  assert.equal(tabHasPopover('usage-analytics', { isConsumptionLocked: true }), false);
  assert.equal(tabHasPopover('rewards'), true);
  assert.equal(tabHasPopover('more'), true);
  assert.equal(tabHasPopover('settings'), true);
});

test('buildBottomNavPopoverConfig unifies all 4 section popovers to vertical-stack layout with gold isolated to rewards', () => {
  const usageCfg = buildBottomNavPopoverConfig('usage-analytics', {
    activeRoute: 'usage-analytics',
    activeConsumptionSubTab: 'apps',
  });
  assert.equal(usageCfg.geometry, 'vertical-stack');
  assert.equal(usageCfg.tone, 'cyan');
  assert.equal(usageCfg.headerPrompt, 'اختر طريقة العرض');
  assert.equal(usageCfg.items.length, 3);
  assert.deepEqual(
    usageCfg.items.map((i) => i.id),
    ['consumption-all', 'consumption-apps', 'consumption-cards']
  );
  assert.equal(usageCfg.items[0].subtitle, 'نظرة شاملة');
  assert.equal(usageCfg.items[1].subtitle, 'التطبيقات والجدار الناري');
  assert.equal(usageCfg.items[2].subtitle, 'سجل الاستهلاك');
  assert.equal(usageCfg.items[1].isActive, true);
  assert.equal(usageCfg.items[1].isSelected, true);

  // Even when opened from Home, the remembered selection remains highlighted via isSelected
  const usageFromHome = buildBottomNavPopoverConfig('usage-analytics', {
    activeRoute: 'home',
    activeConsumptionSubTab: 'cards',
  });
  assert.equal(usageFromHome.items[2].isActive, false);
  assert.equal(usageFromHome.items[2].isSelected, true);
  assert.equal(usageFromHome.items[0].isSelected, false);
  assert.equal(usageFromHome.items[1].isSelected, false);

  const rewardsCfg = buildBottomNavPopoverConfig('rewards', {
    activeRoute: 'rewards',
    activeRewardsSubView: 'match-predictions',
  });
  assert.equal(rewardsCfg.geometry, 'vertical-stack');
  assert.equal(rewardsCfg.tone, 'gold');
  assert.equal(rewardsCfg.items.length, 4);
  assert.deepEqual(
    rewardsCfg.items.map((i) => i.id),
    ['rewards-cards', 'rewards-predictions', 'rewards-history', 'rewards-hub']
  );
  assert.equal(rewardsCfg.items[1].isActive, true);

  const moreWithBroadcast = buildBottomNavPopoverConfig('more', {
    hasLiveBroadcast: true,
    isLiveBroadcastLocked: true,
  });
  assert.equal(moreWithBroadcast.geometry, 'vertical-stack');
  assert.equal(moreWithBroadcast.tone, 'cyan');
  assert.equal(moreWithBroadcast.items.length, 2);
  assert.equal(moreWithBroadcast.items[0].locked, true);

  const moreNoBroadcast = buildBottomNavPopoverConfig('more', {
    hasLiveBroadcast: false,
  });
  assert.equal(moreNoBroadcast.geometry, 'vertical-stack');
  assert.equal(moreNoBroadcast.tone, 'cyan');
  assert.equal(moreNoBroadcast.items.length, 1);
  assert.equal(moreNoBroadcast.items[0].id, 'more-protection');

  const settingsDark = buildBottomNavPopoverConfig('settings', { themeMode: 'dark' });
  assert.equal(settingsDark.geometry, 'vertical-stack');
  assert.equal(settingsDark.tone, 'cyan');
  assert.equal(settingsDark.items.length, 4);
  assert.equal(settingsDark.items[0].label, 'الوضع النهاري');

  const settingsLight = buildBottomNavPopoverConfig('settings', { themeMode: 'light' });
  assert.equal(settingsLight.items[0].label, 'الوضع الليلي');
});

test('unified popover stays within viewport margins across 320px–tablet for all 4 popover tabs', () => {
  const tabs: Array<{ id: PopoverTabId; anchorFraction: number }> = [
    { id: 'usage-analytics', anchorFraction: 0.75 },
    { id: 'rewards', anchorFraction: 0.58 },
    { id: 'more', anchorFraction: 0.25 },
    { id: 'settings', anchorFraction: 0.08 },
  ];

  for (const width of [320, 360, 393, 430, 820]) {
    const preferredWidth = resolveUnifiedPopoverPreferredWidth(width);
    for (const tab of tabs) {
      const pos = computeClampedPopoverPosition({
        anchorCenterX: Math.round(width * tab.anchorFraction),
        dockTopY: 740,
        viewportWidth: width,
        viewportHeight: 820,
        preferredWidth,
        gapAboveDock: 10,
        horizontalBiasPx: getPopoverHorizontalBiasForTab(tab.id),
      });
      assert.ok(
        pos.left >= POPOVER_EDGE_MARGIN_PX,
        `left margin violated for ${tab.id} at ${width}px`
      );
      assert.ok(
        pos.left + pos.width <= width - POPOVER_EDGE_MARGIN_PX,
        `right overflow for ${tab.id} at ${width}px`
      );
      assert.equal(pos.bottom, 90, `dock clearance exact for ${tab.id} at ${width}px`);
    }
  }
});

test('consumption sub-tab persists safely via storage helpers with strict validation', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };

  assert.equal(loadStoredConsumptionSubTab(mockStorage), 'all');
  saveStoredConsumptionSubTab('apps', mockStorage);
  assert.equal(store.get(CONSUMPTION_SUBTAB_STORAGE_KEY), 'apps');
  assert.equal(loadStoredConsumptionSubTab(mockStorage), 'apps');

  store.set(CONSUMPTION_SUBTAB_STORAGE_KEY, 'invalid-tab');
  assert.equal(loadStoredConsumptionSubTab(mockStorage), 'all');
});

test('computeClampedPopoverPosition centers cleanly on 1440px desktop', () => {
  const pos = computeClampedPopoverPosition({
    anchorCenterX: 720,
    dockTopY: 820,
    viewportWidth: 1440,
    viewportHeight: 900,
    preferredWidth: 284,
  });
  assert.equal(pos.left, 720 - 142);
  assert.equal(pos.pointerOffsetPx, 142);
  assert.equal(pos.originXPercent, 50);
});

test('getStaggerDelaySeconds maintains crisp 30–50ms staggered cadence', () => {
  const d0 = getStaggerDelaySeconds(0);
  const d1 = getStaggerDelaySeconds(1);
  const d2 = getStaggerDelaySeconds(2);
  const diff1 = Math.round((d1 - d0) * 1000);
  const diff2 = Math.round((d2 - d1) * 1000);
  assert.ok(diff1 >= 30 && diff1 <= 50);
  assert.ok(diff2 >= 30 && diff2 <= 50);
});
