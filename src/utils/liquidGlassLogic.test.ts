import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildGlassButtonClasses,
  buildGlassPillClasses,
  buildGlassSheetClasses,
  buildGlassSurfaceClasses,
  getNextGlassBlurDepth,
  MAX_GLASS_BLUR_DEPTH,
  shouldDisableNestedGlassBlur,
} from './liquidGlassLogic';

const ROOT = process.cwd();

test('Liquid Glass nested blur depth guard caps live backdrop-filter ancestors at 2', () => {
  assert.equal(MAX_GLASS_BLUR_DEPTH, 2);
  assert.equal(shouldDisableNestedGlassBlur(0), false);
  assert.equal(shouldDisableNestedGlassBlur(1), false);
  assert.equal(shouldDisableNestedGlassBlur(2), true);
  assert.equal(shouldDisableNestedGlassBlur(3), true);
  assert.equal(shouldDisableNestedGlassBlur(0, true), true);

  assert.equal(getNextGlassBlurDepth(0, false), 1);
  assert.equal(getNextGlassBlurDepth(1, false), 2);
  assert.equal(getNextGlassBlurDepth(2, false), 2);
  assert.equal(getNextGlassBlurDepth(1, true), 1);
});

test('buildGlassSurfaceClasses produces accurate tier, concentric radius, specular edge, and blur safety classes', () => {
  const card = buildGlassSurfaceClasses();
  assert.ok(card.includes('glass-tier-1'));
  assert.ok(card.includes('glass-radius-card'));
  assert.ok(card.includes('glass-specular-edge'));
  assert.equal(card.includes('glass-sheen'), false);
  assert.equal(card.includes('glass-no-blur'), false);

  const deepNested = buildGlassSurfaceClasses({
    tier: 1,
    ancestorBlurDepth: 2,
    accent: 'gold',
  });
  assert.ok(deepNested.includes('glass-no-blur'));
  assert.ok(deepNested.includes('glass-accent-gold'));
});

test('buildGlassButtonClasses defaults to tier 3 with cyan hairline and interactive sheen', () => {
  const cta = buildGlassButtonClasses({ accent: 'gold', size: 'lg', fullWidth: true });
  assert.ok(cta.includes('glass-tier-3'));
  assert.ok(cta.includes('glass-accent-gold'));
  assert.ok(cta.includes('glass-specular-edge'));
  assert.ok(cta.includes('glass-sheen'));
  assert.ok(cta.includes('glass-interactive'));
  assert.ok(cta.includes('w-full'));
});

test('buildGlassPillClasses promotes active interactive hero pills to tier 3 with sheen', () => {
  const passivePill = buildGlassPillClasses();
  assert.ok(passivePill.includes('glass-tier-1'));
  assert.ok(passivePill.includes('glass-radius-pill'));
  assert.equal(passivePill.includes('glass-sheen'), false);

  const activeHeroPill = buildGlassPillClasses({ active: true, interactive: true, accent: 'cyan' });
  assert.ok(activeHeroPill.includes('glass-tier-3'));
  assert.ok(activeHeroPill.includes('glass-accent-cyan'));
  assert.ok(activeHeroPill.includes('glass-sheen'));
});

test('buildGlassSheetClasses defaults to tier 2 with shell radius and placement rules', () => {
  const bottomSheet = buildGlassSheetClasses({ placement: 'bottom' });
  assert.ok(bottomSheet.includes('glass-tier-2'));
  assert.ok(bottomSheet.includes('glass-specular-edge'));
  assert.ok(bottomSheet.includes('rounded-b-none'));
  assert.equal(bottomSheet.includes('glass-sheen'), false);
});

test('liquidGlass.css declares all 3 optical tiers, RTL specular edge, sheen, fallbacks, and index.css imports it cleanly', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/liquidGlass.css'), 'utf8');
  const indexCss = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');

  assert.ok(css.includes('.glass-tier-1'));
  assert.ok(css.includes('.glass-tier-2'));
  assert.ok(css.includes('.glass-tier-3'));
  assert.ok(css.includes('blur(var(--glass-blur, 24px)) saturate(var(--glass-sat, 130%))'));
  assert.ok(css.includes('rgba(11, 14, 22, 0.58)'));
  assert.ok(css.includes('var(--specular-strength, 0.20)'));
  assert.ok(css.includes('.glass-specular-edge::after'));
  assert.ok(css.includes('225deg'));
  assert.ok(css.includes('mask-composite: exclude'));
  assert.ok(css.includes('.glass-sheen'));
  assert.ok(css.includes('@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))'));
  assert.ok(css.includes('rgba(10, 13, 22, 0.92)'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));

  const noirIdx = indexCss.indexOf('@import "./styles/nitroNoirTheme.css";');
  const glassIdx = indexCss.indexOf('@import "./styles/liquidGlass.css";');
  assert.ok(noirIdx >= 0 && glassIdx > noirIdx, 'liquidGlass.css must be imported in index.css after nitroNoirTheme.css');
});
