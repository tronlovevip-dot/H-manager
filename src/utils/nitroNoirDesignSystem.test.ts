import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampNoirPercent,
  getRolloutPhaseForRoute,
  isProtectedNoirRoute,
  NITRO_NOIR_COLOR_BUDGET,
  NITRO_NOIR_IDENTITY,
  NITRO_NOIR_PALETTE,
  NOIR_PROTECTED_ROUTES,
  NOIR_ROLLOUT_PHASES,
  resolveNoirScopeForRoute,
} from '../design-system/nitroNoirTokens';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('NITRO NOIR palette and color budget are balanced and complete', () => {
  assert.equal(NITRO_NOIR_IDENTITY.name, 'NITRO NOIR | LUXURY TECHNOLOGY');
  assert.equal(NITRO_NOIR_IDENTITY.cssNamespace, 'nn-');

  const budgetSum =
    NITRO_NOIR_COLOR_BUDGET.structuralDepthPct +
    NITRO_NOIR_COLOR_BUDGET.titaniumMaterialPct +
    NITRO_NOIR_COLOR_BUDGET.electricCyanSignalPct +
    NITRO_NOIR_COLOR_BUDGET.champagneGoldPrestigePct +
    NITRO_NOIR_COLOR_BUDGET.royalVioletSecondaryPct;
  assert.equal(budgetSum, 100);

  assert.equal(NITRO_NOIR_PALETTE.obsidianBlack, '#020306');
  assert.equal(NITRO_NOIR_PALETTE.midnightNavy, '#070A10');
  assert.equal(NITRO_NOIR_PALETTE.deepCobalt, '#0D111A');
  assert.equal(NITRO_NOIR_PALETTE.champagneGold, '#D4AF37');
  assert.equal(NITRO_NOIR_PALETTE.champagneGoldBright, '#F3D999');
  assert.equal(NITRO_NOIR_PALETTE.electricCyan, '#00F3FF');
  assert.equal(NITRO_NOIR_PALETTE.royalViolet, '#7B5CFF');
  assert.equal(NITRO_NOIR_PALETTE.inkDarkPrimary, '#F4F6FB');
});

test('Protected route guards block rewards & games even when explicitly requested', () => {
  for (const route of NOIR_PROTECTED_ROUTES) {
    assert.equal(isProtectedNoirRoute(route), true);
    assert.equal(
      resolveNoirScopeForRoute(route, new Set([route, 'home'])),
      'protected'
    );
    assert.equal(getRolloutPhaseForRoute(route), null);
  }

  assert.equal(isProtectedNoirRoute('home'), false);
  assert.equal(isProtectedNoirRoute('usage-analytics'), false);
  assert.equal(isProtectedNoirRoute('settings'), false);
  assert.equal(isProtectedNoirRoute('admin'), false);

  assert.equal(resolveNoirScopeForRoute('home', new Set(['home'])), 'luxury');
  assert.equal(resolveNoirScopeForRoute('settings', new Set(['home'])), 'legacy');
  assert.equal(getRolloutPhaseForRoute('admin')?.id, 'phase-4-admin-command');

  for (const phase of NOIR_ROLLOUT_PHASES) {
    for (const route of phase.routes) {
      assert.equal(
        isProtectedNoirRoute(route),
        false,
        `Rollout phase ${phase.id} must never include protected route ${route}`
      );
    }
  }
});

test('clampNoirPercent normalizes telemetry meter inputs safely', () => {
  assert.equal(clampNoirPercent(-15), 0);
  assert.equal(clampNoirPercent(0), 0);
  assert.equal(clampNoirPercent(42.36), 42.4);
  assert.equal(clampNoirPercent(145), 100);
  assert.equal(clampNoirPercent(Number.NaN), 0);
  assert.equal(clampNoirPercent(Number.POSITIVE_INFINITY), 0);
});

test('nitroNoirTheme.css is 100% isolated from global, legacy HUD, and protected CSS selectors', () => {
  const rawCss = readProjectFile('src/styles/nitroNoirTheme.css');
  const css = stripCssComments(rawCss);

  assert.ok(css.includes('[data-noir-scope="true"]'));
  assert.ok(css.includes('.dark [data-noir-scope="true"]'));

  const forbiddenPatterns: Array<[RegExp, string]> = [
    [/(^|\n)\s*:root\b/, 'must not declare :root rules'],
    [/(^|\n)\s*body\b/, 'must not style body globally'],
    [/(^|\n)\s*html\s*\{/, 'must not style html globally'],
    [/\.hud-/, 'must not touch legacy .hud-* classes'],
    [/\.cyber-/, 'must not touch legacy .cyber-* classes'],
    [/\.glass-/, 'must not touch legacy .glass-* classes'],
    [/\.nitro-card-/, 'must not touch protected Nitro Cards classes'],
    [/\.nitro-optical-/, 'must not touch protected Rewards Hub optical classes'],
    [/\.nitro-cockpit-screen/, 'must not touch protected cockpit screen class'],
    [/feTurbulence/, 'must not introduce heavy SVG feTurbulence filters'],
  ];

  for (const [pattern, reason] of forbiddenPatterns) {
    assert.equal(
      pattern.test(css),
      false,
      `Isolation violation in nitroNoirTheme.css: ${reason}`
    );
  }

  // Android WebView GPU & accessibility safeguards
  assert.match(
    css,
    /:is\(\.nn-surface-smoked,\s*\.nn-surface-floating\)\s*:is\([\s\S]*?\)\s*\{[\s\S]*?backdrop-filter:\s*none;/
  );
  assert.ok(
    css.includes('@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))')
  );
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(css.includes('@media (prefers-reduced-transparency: reduce)'));
});

test('index.css imports nitroNoirTheme.css without removing hudTheme.css or protected styles', () => {
  const indexCss = readProjectFile('src/index.css');
  const hudIdx = indexCss.indexOf('@import "./styles/hudTheme.css";');
  const noirIdx = indexCss.indexOf('@import "./styles/nitroNoirTheme.css";');
  assert.ok(hudIdx >= 0, 'hudTheme.css import must stay intact');
  assert.ok(noirIdx > hudIdx, 'nitroNoirTheme.css must load cleanly after hudTheme.css');
});

test('Protected sections and original NITRO logos remain untouched by NITRO NOIR scope', () => {
  const protectedFiles = [
    'src/components/portal/RewardsHubView.tsx',
    'src/components/portal/PointsHistoryLeaderboardView.tsx',
    'src/components/portal/LuckGamesView.tsx',
    'src/components/portal/NitroScratchCardsView.tsx',
    'src/components/portal/NitroScratchCardTile.tsx',
    'src/components/portal/NitroScratchModal.tsx',
    'src/components/portal/GiftBoxModal.tsx',
    'src/components/portal/MatchPredictionsView.tsx',
    'src/components/football/FootballPredictionsArena.tsx',
    'src/components/football/MatchDetailsModal.tsx',
    'src/components/NitroLogo.tsx',
    'src/components/NitroSplashScreen.tsx',
    'src/components/portal/NitroCardsBrandLogo.tsx',
  ];

  for (const relPath of protectedFiles) {
    const src = readProjectFile(relPath);
    assert.equal(
      src.includes('data-noir-scope'),
      false,
      `${relPath} must not apply data-noir-scope`
    );
    assert.equal(
      src.includes('design-system'),
      false,
      `${relPath} must not import NITRO NOIR design-system modules`
    );
    assert.equal(
      src.includes('nn-surface-'),
      false,
      `${relPath} must not use nn-surface-* classes`
    );
  }
});
