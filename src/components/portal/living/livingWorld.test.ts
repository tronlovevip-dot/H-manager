import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { computeLivingPlayState } from './useInViewPause';

test('computeLivingPlayState pauses when off-screen, backgrounded, or reduced motion is enabled', () => {
  assert.deepEqual(
    computeLivingPlayState({
      inView: true,
      pageVisible: true,
      prefersReducedMotion: false,
    }),
    { isActive: true, isPaused: false, prefersReducedMotion: false }
  );

  assert.equal(
    computeLivingPlayState({
      inView: false,
      pageVisible: true,
      prefersReducedMotion: false,
    }).isPaused,
    true
  );

  assert.equal(
    computeLivingPlayState({
      inView: true,
      pageVisible: false,
      prefersReducedMotion: false,
    }).isPaused,
    true
  );

  assert.deepEqual(
    computeLivingPlayState({
      inView: true,
      pageVisible: true,
      prefersReducedMotion: true,
    }),
    { isActive: false, isPaused: true, prefersReducedMotion: true }
  );
});

test('Unified optical scenes enforce strict invariants: zero SVG <text>, zero feGaussianBlur, zero cartoon sprites, zero points coupling, static trophy', () => {
  const sceneFiles = [
    'src/components/portal/living/NitroLivingLayer.tsx',
    'src/components/portal/living/scenes/BalanceOrbitalScene.tsx',
    'src/components/portal/living/scenes/CardsVaultDeckScene.tsx',
    'src/components/portal/living/scenes/MatchRadarPitchScene.tsx',
  ];

  for (const relPath of sceneFiles) {
    const src = readFileSync(resolve(process.cwd(), relPath), 'utf8');
    assert.equal(src.includes('<text'), false, `${relPath} must not contain static SVG <text>`);
    assert.equal(src.includes('feGaussianBlur'), false, `${relPath} must not use heavy feGaussianBlur`);
    assert.equal(src.includes('drop-shadow'), false, `${relPath} must not stack drop-shadow filters`);
    assert.equal(src.includes('NitroSprite'), false, `${relPath} must not reference legacy cartoon NitroSprite`);
    assert.equal(src.includes('unifiedNitroPoints'), false, `${relPath} must not couple animations to points`);
    assert.equal(src.includes('predictionPoints'), false, `${relPath} must not couple animations to predictionPoints`);
  }

  // Verify RewardsHubView replaces all 3 form icons with their interactive animated optical emblems
  const hubSrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/RewardsHubView.tsx'),
    'utf8'
  );
  assert.equal(hubSrc.includes('<BalanceOrbitalScene'), false, 'BalanceOrbitalScene removed per user request for frameless balance header');
  assert.ok(hubSrc.includes('bg-transparent border-0 shadow-none'), 'Balance header should be frameless with no background or border');
  assert.ok(hubSrc.includes('<CardsVaultDeckScene {...emblemCtx} variant="icon" />'));
  assert.ok(hubSrc.includes('<MatchRadarPitchScene {...emblemCtx} variant="icon" />'));
  assert.equal(hubSrc.includes('<Gift '), false, 'Static Gift icon must not appear in balance header');
  assert.equal(hubSrc.includes('NitroSprite'), false);
  assert.equal(hubSrc.includes('BalanceEngineersScene'), false);
  assert.equal(hubSrc.includes('CardsGuardiansScene'), false);
  assert.equal(hubSrc.includes('MatchStadiumScene'), false);

  // Verify FloatingSupportButton stays z-40 strictly above cards (z-0 / z-10)
  const supportSrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/FloatingSupportButton.tsx'),
    'utf8'
  );
  assert.ok(supportSrc.includes('z-40'));
});
