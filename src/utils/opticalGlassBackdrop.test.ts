import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBokehField,
  computeRibbonSamplePoints,
  getOpticalBackdropPalette,
} from './opticalGlassBackdrop';
import type { AmbientMeshMood } from './ambientMeshLogic';

test('getOpticalBackdropPalette returns distinct, complete palettes across all moods and themes', () => {
  const moods: AmbientMeshMood[] = ['default', 'active', 'vip', 'alert'];
  for (const theme of ['dark', 'light'] as const) {
    for (const mood of moods) {
      const palette = getOpticalBackdropPalette(mood, theme);
      assert.equal(palette.ribbons.length, 3, `Expected 3 silk ribbons for ${mood}/${theme}`);
      assert.equal(palette.bokehColors.length, 3);
      assert.equal(palette.blendMode, theme === 'dark' ? 'screen' : 'source-over');
      assert.ok(palette.filamentColor.startsWith('rgba('));
      assert.ok(palette.filamentHighlight.startsWith('rgba('));
      for (const ribbon of palette.ribbons) {
        assert.equal(ribbon.stops.length, 3);
        assert.ok(ribbon.widthRatio > 0.2 && ribbon.widthRatio < 0.5);
        assert.ok(ribbon.speed > 0.15 && ribbon.speed < 0.5);
      }
    }
  }

  const darkDefault = getOpticalBackdropPalette('default', 'dark');
  const darkVip = getOpticalBackdropPalette('vip', 'dark');
  const lightDefault = getOpticalBackdropPalette('default', 'light');
  assert.notEqual(darkDefault.ribbons[0].stops[1], darkVip.ribbons[0].stops[1]);
  assert.notEqual(darkDefault.baseEdge, lightDefault.baseEdge);
});

test('computeRibbonSamplePoints generates smooth continuous motion over time', () => {
  const pointsT0 = computeRibbonSamplePoints({
    width: 1440,
    height: 900,
    timeSec: 0,
    baseYRatio: 0.3,
    amplitudeRatio: 0.12,
    speed: 0.35,
    phase: 0.4,
    tilt: -0.14,
    segments: 10,
  });

  const pointsT3 = computeRibbonSamplePoints({
    width: 1440,
    height: 900,
    timeSec: 3.0,
    baseYRatio: 0.3,
    amplitudeRatio: 0.12,
    speed: 0.35,
    phase: 0.4,
    tilt: -0.14,
    segments: 10,
  });

  assert.equal(pointsT0.length, 11);
  assert.equal(pointsT3.length, 11);
  // Bleeds past left and right viewport edges for seamless glass refraction
  assert.ok(pointsT0[0].x < 0);
  assert.ok(pointsT0[pointsT0.length - 1].x > 1440);
  // Waves actually move over time
  const maxDeltaY = Math.max(
    ...pointsT0.map((pt, idx) => Math.abs(pt.y - pointsT3[idx].y))
  );
  assert.ok(maxDeltaY > 12, `Expected visible ribbon motion > 12px, got ${maxDeltaY}`);
});

test('computeBokehField bounds coordinates, animates smoothly, and reduces particle count in lite mode', () => {
  const fullT0 = computeBokehField({ width: 390, height: 844, timeSec: 0, liteMode: false });
  const fullT4 = computeBokehField({ width: 390, height: 844, timeSec: 4, liteMode: false });
  const liteT0 = computeBokehField({ width: 390, height: 844, timeSec: 0, liteMode: true });

  assert.ok(fullT0.length > liteT0.length);
  assert.equal(liteT0.length, 10);

  for (const orb of fullT0) {
    assert.ok(orb.x >= 0 && orb.x <= 390);
    assert.ok(orb.y >= 0 && orb.y <= 844);
    assert.ok(orb.radius > 0);
    assert.ok(orb.alpha >= 0 && orb.alpha <= 1);
  }

  const movedCount = fullT0.filter(
    (orb, idx) =>
      Math.hypot(orb.x - fullT4[idx].x, orb.y - fullT4[idx].y) > 4
  ).length;
  assert.equal(movedCount, fullT0.length, 'Every optical bokeh orb should drift over time');
});
