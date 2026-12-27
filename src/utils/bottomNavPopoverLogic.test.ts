import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBottomNavPopoverConfig,
  computeClampedPopoverPosition,
  getPopoverHorizontalBiasPx,
  getStaggerDelaySeconds,
  POPOVER_EDGE_MARGIN_PX,
  tabHasPopover,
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

test('buildBottomNavPopoverConfig returns the exact geometric layouts and sub-items per tab', () => {
  const usageCfg = buildBottomNavPopoverConfig('usage-analytics', {
    activeRoute: 'usage-analytics',
    activeConsumptionSubTab: 'apps',
  });
  assert.equal(usageCfg.geometry, 'inward-arc');
  assert.equal(usageCfg.items.length, 3);
  assert.deepEqual(
    usageCfg.items.map((i) => i.id),
    ['consumption-all', 'consumption-apps', 'consumption-cards']
  );
  assert.equal(usageCfg.items[1].isActive, true);

  const rewardsCfg = buildBottomNavPopoverConfig('rewards', {
    activeRoute: 'rewards',
    activeRewardsSubView: 'match-predictions',
  });
  assert.equal(rewardsCfg.geometry, 'bento-2x2');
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
  assert.equal(moreWithBroadcast.geometry, 'dual-capsule');
  assert.equal(moreWithBroadcast.items.length, 2);
  assert.equal(moreWithBroadcast.items[0].locked, true);

  const moreNoBroadcast = buildBottomNavPopoverConfig('more', {
    hasLiveBroadcast: false,
  });
  assert.equal(moreNoBroadcast.items.length, 1);
  assert.equal(moreNoBroadcast.items[0].id, 'more-protection');

  const settingsDark = buildBottomNavPopoverConfig('settings', { themeMode: 'dark' });
  assert.equal(settingsDark.geometry, 'vertical-stack');
  assert.equal(settingsDark.items.length, 4);
  assert.equal(settingsDark.items[0].label, 'الوضع النهاري');

  const settingsLight = buildBottomNavPopoverConfig('settings', { themeMode: 'light' });
  assert.equal(settingsLight.items[0].label, 'الوضع الليلي');
});

test('computeClampedPopoverPosition prevents clipping on narrow 360px RTL phones for all edge tabs', () => {
  const viewportWidth = 360;
  const viewportHeight = 780;
  const dockTopY = 706;

  // Far-left edge tab (الإعدادات in RTL, col 6 -> center ~ 34px)
  const leftEdgePos = computeClampedPopoverPosition({
    anchorCenterX: 34,
    dockTopY,
    viewportWidth,
    viewportHeight,
    preferredWidth: 236,
    horizontalBiasPx: getPopoverHorizontalBiasPx('vertical-stack'),
  });
  assert.ok(leftEdgePos.left >= POPOVER_EDGE_MARGIN_PX);
  assert.ok(leftEdgePos.left + leftEdgePos.width <= viewportWidth - POPOVER_EDGE_MARGIN_PX);
  assert.ok(leftEdgePos.pointerOffsetPx >= 22);
  assert.ok(leftEdgePos.originXPercent <= 25);

  // Near-right edge tab (الاستهلاك in RTL, col 2 -> center ~ 265px)
  const rightEdgePos = computeClampedPopoverPosition({
    anchorCenterX: 265,
    dockTopY,
    viewportWidth,
    viewportHeight,
    preferredWidth: 306,
    horizontalBiasPx: getPopoverHorizontalBiasPx('inward-arc'),
  });
  assert.ok(rightEdgePos.left >= POPOVER_EDGE_MARGIN_PX);
  assert.ok(rightEdgePos.left + rightEdgePos.width <= viewportWidth - POPOVER_EDGE_MARGIN_PX);
  assert.ok(rightEdgePos.pointerOffsetPx <= rightEdgePos.width - 22);
  assert.ok(rightEdgePos.originXPercent >= 55);

  // Center tab (هدايا نيترو in RTL -> center ~ 210px)
  const centerPos = computeClampedPopoverPosition({
    anchorCenterX: 210,
    dockTopY,
    viewportWidth,
    viewportHeight,
    preferredWidth: 316,
  });
  assert.ok(centerPos.left >= POPOVER_EDGE_MARGIN_PX);
  assert.ok(centerPos.left + centerPos.width <= viewportWidth - POPOVER_EDGE_MARGIN_PX);
  assert.equal(centerPos.bottom, 780 - 706 + 12);
});

test('computeClampedPopoverPosition centers cleanly on 1440px desktop', () => {
  const pos = computeClampedPopoverPosition({
    anchorCenterX: 720,
    dockTopY: 820,
    viewportWidth: 1440,
    viewportHeight: 900,
    preferredWidth: 316,
  });
  assert.equal(pos.left, 720 - 158);
  assert.equal(pos.pointerOffsetPx, 158);
  assert.equal(pos.originXPercent, 50);
});

test('getStaggerDelaySeconds maintains 30–50ms staggered cadence', () => {
  const d0 = getStaggerDelaySeconds(0);
  const d1 = getStaggerDelaySeconds(1);
  const d2 = getStaggerDelaySeconds(2);
  const diff1 = Math.round((d1 - d0) * 1000);
  const diff2 = Math.round((d2 - d1) * 1000);
  assert.ok(diff1 >= 30 && diff1 <= 50);
  assert.ok(diff2 >= 30 && diff2 <= 50);
});
