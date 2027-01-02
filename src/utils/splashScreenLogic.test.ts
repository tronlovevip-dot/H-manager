import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SPLASH_APP_FEATURES,
  SPLASH_BRAND_COPY,
  SPLASH_EXIT_TRANSITION_MS,
  SPLASH_LOGO_SRC,
  SPLASH_TOTAL_DURATION_MS,
  computeSplashExitTriggerMs,
  computeSplashFeatureStepDelaysMs,
  resolveSplashActiveFeatureIndex,
  shouldShowSplashScreen,
} from './splashScreenLogic';

test('Splash duration is strictly 8 seconds (8000ms) with synchronized exit trigger', () => {
  assert.equal(SPLASH_TOTAL_DURATION_MS, 8000);
  const exitAt = computeSplashExitTriggerMs(
    SPLASH_TOTAL_DURATION_MS,
    SPLASH_EXIT_TRANSITION_MS
  );
  assert.equal(exitAt + SPLASH_EXIT_TRANSITION_MS, 8000);
  assert.equal(exitAt, 7520);
});

test('Splash feature highlights sequence transitions smoothly across all 3 app service pillars over 8 seconds', () => {
  assert.equal(SPLASH_APP_FEATURES.length, 3);
  assert.equal(SPLASH_APP_FEATURES[0].indexLabel, '01');
  assert.equal(SPLASH_APP_FEATURES[1].indexLabel, '02');
  assert.equal(SPLASH_APP_FEATURES[2].indexLabel, '03');

  const [step1, step2] = computeSplashFeatureStepDelaysMs(SPLASH_TOTAL_DURATION_MS);
  assert.ok(step1 > 2000 && step1 < 4000);
  assert.ok(step2 > step1 + 1500 && step2 < 6500);

  assert.equal(resolveSplashActiveFeatureIndex(0), 0);
  assert.equal(resolveSplashActiveFeatureIndex(1500), 0);
  assert.equal(resolveSplashActiveFeatureIndex(step1 + 50), 1);
  assert.equal(resolveSplashActiveFeatureIndex(step2 + 50), 2);
  assert.equal(resolveSplashActiveFeatureIndex(8000), 2);

  for (const feature of SPLASH_APP_FEATURES) {
    assert.ok(feature.titleAr.trim().length >= 8);
    assert.ok(feature.descriptionAr.trim().length >= 20);
  }
  assert.ok(SPLASH_BRAND_COPY.headlineAr.includes('نيترو'));
});

test('shouldShowSplashScreen displays on standard launch and skips OAuth/password-reset/autostart flows', () => {
  assert.equal(shouldShowSplashScreen({}), true);
  assert.equal(shouldShowSplashScreen({ search: '' }), true);
  assert.equal(shouldShowSplashScreen({ search: '?tab=home' }), true);
  assert.equal(shouldShowSplashScreen({ search: '?autostart=1' }), false);
  assert.equal(shouldShowSplashScreen({ search: '?skipSplash=1' }), false);
  assert.equal(shouldShowSplashScreen({ isAndroidGoogleOAuthHandoff: true }), false);
  assert.equal(shouldShowSplashScreen({ hasPasswordResetCode: true }), false);
});

test('Splash screen asset, component wiring, and CSS motion keyframes exist cleanly', () => {
  const rootDir = process.cwd();
  assert.ok(
    SPLASH_LOGO_SRC.startsWith('./assets/aistudio/'),
    'SPLASH_LOGO_SRC must use relative ./assets/aistudio/ path for base: ./ and Android WebView'
  );
  const logoFsPath = path.join(rootDir, 'public', SPLASH_LOGO_SRC.replace(/^\.?\//, ''));
  assert.ok(fs.existsSync(logoFsPath), 'Splash screen logo WebP must exist in public/assets/aistudio');

  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  const splashSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/NitroSplashScreen.tsx'),
    'utf8'
  );
  const cssSrc = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  assert.ok(appSrc.includes('NitroSplashScreen'));
  assert.ok(appSrc.includes('shouldShowSplashScreen'));
  assert.ok(splashSrc.includes('SPLASH_LOGO_SRC'));
  assert.ok(splashSrc.includes('SPLASH_APP_FEATURES'));
  assert.ok(splashSrc.includes('SPLASH_TOTAL_DURATION_MS'));
  assert.ok(cssSrc.includes('@keyframes nitro-splash-logo-reveal'));
  assert.ok(cssSrc.includes('@keyframes nitro-splash-progress-fill'));
  assert.ok(cssSrc.includes('@keyframes nitro-splash-sheen-sweep'));
  assert.ok(cssSrc.includes('@keyframes nitro-splash-circuit-pulse'));
  assert.ok(htmlSrc.includes('1797223381496_2fd1303b.webp'));

  // Luxury refinement invariants: horizontal logo-right-of-headline hero lockup,
  // untouched original logo colors (no purple tinting), circuit layer, and technical numerals
  assert.ok(splashSrc.includes('data-testid="nitro-splash-hero"'));
  assert.ok(splashSrc.includes('data-testid="nitro-splash-headline-group"'));
  assert.ok(splashSrc.includes('src={SPLASH_LOGO_SRC}'));
  assert.equal(splashSrc.includes('usePurpleRecoloredLogoSrc'), false);
  assert.ok(splashSrc.includes('data-testid="nitro-splash-circuit-layer"'));
  assert.ok(splashSrc.includes('data-testid={`nitro-splash-index-${feature.indexLabel}`}'));
  assert.ok(splashSrc.includes('IntersectionObserver'));
  assert.equal(splashSrc.includes('border-t border-white/10'), false);
});
