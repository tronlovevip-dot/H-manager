import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeParticleEdgeFade,
  createParticleSeeds,
  getResponsiveParticleCount,
  resolveParticleTier,
  stepParticle,
} from './particleFieldLogic';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function extractCssBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  return match ? match[1] : '';
}

test('hudTheme.css preserves multi-layered dark-mode frosted glass optics without background-image: none regressions', () => {
  const hudCss = readProjectFile('src/styles/hudTheme.css');

  const darkGlassSelectors = [
    '.dark .hud-glass-panel',
    '.dark .hud-subpanel',
    '.dark .hud-unified-command-form',
    '.dark .hud-control-unit',
    '.dark .hud-action-tile',
    '.dark .hud-input-chassis',
    '.dark .hud-toast-card',
    '.dark .hud-luck-stage',
  ];

  for (const selector of darkGlassSelectors) {
    const block = extractCssBlock(hudCss, selector);
    assert.ok(block.length > 0, `Expected CSS block for ${selector}`);
    assert.ok(
      block.includes('background-image:'),
      `Expected ${selector} to render specular frosted background-image gradient`
    );
    assert.ok(
      !block.includes('background-image: none'),
      `Regression: ${selector} must not gut frosted optics with background-image: none`
    );
  }
});

test('hudTheme.css enforces GPU nested backdrop-filter overdraw guard and accessibility/WebView fallbacks', () => {
  const hudCss = readProjectFile('src/styles/hudTheme.css');

  assert.match(
    hudCss,
    /:is\([\s\S]*?\.hud-glass-panel[\s\S]*?\)\s*:is\([\s\S]*?\.hud-subpanel[\s\S]*?\)\s*\{[\s\S]*?backdrop-filter:\s*none;/,
    'Expected GPU overdraw guard disabling nested backdrop-filter inside frosted panels'
  );
  assert.ok(
    hudCss.includes('@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))'),
    'Expected legacy WebView @supports not fallback for backdrop-filter'
  );
  assert.ok(
    hudCss.includes('@media (prefers-reduced-transparency: reduce)'),
    'Expected prefers-reduced-transparency accessibility media query'
  );
});

test('index.css eliminates full-screen SVG feTurbulence overlay and upgrades dark cockpit crystal glass', () => {
  const indexCss = readProjectFile('src/index.css');

  assert.ok(
    !indexCss.includes('feTurbulence'),
    'Heavy full-screen SVG feTurbulence noise filter must be removed for WebView GPU performance'
  );
  assert.ok(
    !indexCss.includes('body::before'),
    'body::before full-screen noise overlay should not exist in index.css'
  );

  const darkCockpitBlock = extractCssBlock(indexCss, '.dark .nitro-cockpit-screen');
  assert.ok(darkCockpitBlock.includes('background-image:'), 'Expected dark cockpit screen frosted gradient');
  assert.ok(!darkCockpitBlock.includes('background-image: none'), 'Dark cockpit screen must not strip background-image');
});

test('particleFieldLogic generates luminous 3-tier optical particles while preserving responsive counts & wrapping', () => {
  assert.equal(getResponsiveParticleCount(360), 24);
  assert.equal(getResponsiveParticleCount(640), 32);
  assert.equal(getResponsiveParticleCount(1280), 44);

  const darkParticles = createParticleSeeds(32, 412, 915, 'dark');
  const tiers = new Set(darkParticles.map((p) => p.tier));
  assert.deepEqual(tiers, new Set(['orb', 'star', 'spark']));

  const orbs = darkParticles.filter((p) => p.tier === 'orb');
  const stars = darkParticles.filter((p) => p.tier === 'star');
  assert.ok(orbs.length >= 6, 'Expected at least 6 atmospheric bokeh orbs for 32-particle field');
  assert.ok(stars.length >= 10, 'Expected prominent starlight nodes');
  assert.ok(orbs.every((p) => p.radius >= 6.0 && p.alpha >= 0.55), 'Orbs must have strong radius & luminance');
  assert.ok(stars.every((p) => p.alpha >= 0.75), 'Stars must have high luminance alpha in dark mode');
  assert.ok(darkParticles.every((p) => p.vy < 0), 'All particles must drift gently upward');

  assert.equal(resolveParticleTier(0), 'orb');
  assert.equal(resolveParticleTier(1), 'star');
  assert.equal(resolveParticleTier(2), 'spark');

  assert.equal(computeParticleEdgeFade(200, 400, 400, 800), 1, 'Center particles render at full opacity');
  assert.equal(computeParticleEdgeFade(-2, 400, 400, 800), 0, 'Out-of-bounds edge particles fade cleanly to 0');
  assert.ok(computeParticleEdgeFade(200, 20, 400, 800) > 0 && computeParticleEdgeFade(200, 20, 400, 800) < 1, 'Near-edge particles attenuate smoothly');

  const wrapped = stepParticle(
    { x: 425, y: 100, vx: 1, vy: -0.5, radius: 3, alpha: 0.9, color: '0, 229, 255', phase: 0, tier: 'star' },
    400,
    800,
    1
  );
  assert.equal(wrapped.x, -12, 'Particles exiting right edge must wrap cleanly to -12');
});

test('NeonParticleField uses cached offscreen glow sprites with screen blending, smooth edge fade, and zero shadowBlur', () => {
  const source = readProjectFile('src/components/portal/NeonParticleField.tsx');

  assert.ok(source.includes("document.createElement('canvas')"), 'Expected offscreen canvas glow sprite pre-rendering');
  assert.ok(source.includes('ctx.drawImage('), 'Expected GPU-accelerated drawImage texture blits');
  assert.ok(!source.includes('.shadowBlur'), 'Runtime ctx.shadowBlur must never be used in per-frame canvas loops');
  assert.ok(!source.includes('ctx.stroke('), 'Flat solid stick motion trails must not be drawn');
  assert.ok(source.includes('computeParticleEdgeFade'), 'Expected smooth edge attenuation before viewport wrap');
  assert.ok(source.includes("isDark ? 'screen' : 'source-over'"), 'Expected optical screen blending in dark mode to prevent white blowout');
  assert.ok(source.includes('prefers-reduced-motion: reduce'), 'Expected reduced-motion accessibility support');
  assert.ok(source.includes('visibilitychange'), 'Expected RAF pause/resume on document.hidden');
  assert.ok(source.includes('opacity-60 dark:opacity-95'), 'Expected balanced light/dark canvas luminance');
});

test('All forms, cards, modals, drawers, gates, and banners adopt unified frosted glassmorphism without nested blur overdraw', () => {
  const glassPanelFiles = [
    'src/components/RealSpeedTestPanel.tsx',
    'src/components/portal/LiveSessionTelemetry.tsx',
    'src/components/portal/ConsumingAppsChart.tsx',
    'src/components/portal/BroadcastTickerBar.tsx',
    'src/components/portal/WeeklyWinnerHomeBanner.tsx',
    'src/components/portal/UtilitySideDrawer.tsx',
    'src/components/MandatoryUpdateGate.tsx',
    'src/components/NitroNetworkGuardGate.tsx',
    'src/components/portal/DisableNotificationsGuideModal.tsx',
    'src/components/portal/FirstLaunchPermissionsModal.tsx',
    'src/components/portal/OnboardingGuideModal.tsx',
    'src/components/portal/PasswordResetActionView.tsx',
    'src/components/portal/MobileGoogleOAuthHandoff.tsx',
    'src/components/portal/admin/AdminSectionNotificationBanner.tsx',
    'src/components/portal/admin/WeeklyWinnerRewardsPanel.tsx',
    'src/components/portal/GiftBoxModal.tsx',
  ];

  for (const relPath of glassPanelFiles) {
    const content = readProjectFile(relPath);
    assert.ok(
      content.includes('hud-glass-panel'),
      `Expected ${relPath} to apply unified hud-glass-panel frosted glass surface`
    );
  }

  const speedSelector = readProjectFile('src/components/portal/SpeedSelectorGrid.tsx');
  assert.ok(
    speedSelector.includes('hud-glass-chip'),
    'Expected SpeedSelectorGrid buttons to use hud-glass-chip'
  );

  const speedTest = readProjectFile('src/components/RealSpeedTestPanel.tsx');
  assert.ok(
    !speedTest.includes('backdrop-blur-md'),
    'RealSpeedTestPanel must not stack nested backdrop-blur-md passes inside its frosted glass card'
  );

  const sideDrawer = readProjectFile('src/components/portal/UtilitySideDrawer.tsx');
  assert.ok(
    !sideDrawer.includes('backdrop-blur-xl'),
    'UtilitySideDrawer should use lightweight single-pass glass and hud-action-tile controls instead of stacked backdrop-blur-xl'
  );
});
