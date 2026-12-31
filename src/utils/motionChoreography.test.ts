import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CINEMATIC_EASE,
  getStaggerDelay,
  HERO_FOCUS_PULL_VARIANTS,
  LUXURY_SPRING,
  MAX_STAGGER_DELAY_SEC,
  MODAL_DEPTH_RECESS,
  ROUTE_DURATION_SEC,
  ROUTE_TRANSITION_VARIANTS,
  SHARED_PILL_LAYOUT_IDS,
  SHEET_EASE,
  STAGGER_STEP_SEC,
  TACTILE_TAP,
} from '../lib/motion';

test('Signature weighted luxury motion curves and spring physics match specification', () => {
  assert.deepEqual(CINEMATIC_EASE, [0.22, 1, 0.36, 1]);
  assert.deepEqual(SHEET_EASE, [0.16, 1, 0.3, 1]);
  assert.equal(LUXURY_SPRING.type, 'spring');
  if (LUXURY_SPRING.type === 'spring') {
    assert.equal(LUXURY_SPRING.stiffness, 280);
    assert.equal(LUXURY_SPRING.damping, 32);
    assert.equal(LUXURY_SPRING.mass, 0.9);
  }
});

test('Route choreography settles within 360ms–480ms with translateY(10px) and micro scale(0.985)', () => {
  assert.ok(ROUTE_DURATION_SEC >= 0.36 && ROUTE_DURATION_SEC <= 0.48);
  assert.deepEqual(ROUTE_TRANSITION_VARIANTS.initial, {
    opacity: 0,
    y: 10,
    scale: 0.985,
  });
  assert.deepEqual(HERO_FOCUS_PULL_VARIANTS.initial, {
    opacity: 0,
    filter: 'blur(4px)',
    y: 6,
  });
});

test('Staggered reveal enforces tight 45ms cadence and caps total delay for long lists', () => {
  assert.equal(STAGGER_STEP_SEC, 0.045);
  assert.equal(getStaggerDelay(-2), 0);
  assert.equal(getStaggerDelay(0), 0);
  assert.ok(Math.abs(getStaggerDelay(1) - 0.045) < 1e-6);
  assert.ok(Math.abs(getStaggerDelay(3) - 0.135) < 1e-6);
  assert.equal(getStaggerDelay(10), MAX_STAGGER_DELAY_SEC);
  assert.equal(getStaggerDelay(40), MAX_STAGGER_DELAY_SEC);
});

test('Depth-of-field modal recess and tactile tap values remain restrained', () => {
  assert.equal(MODAL_DEPTH_RECESS.active.scale, 0.965);
  assert.equal(MODAL_DEPTH_RECESS.active.opacity, 0.65);
  assert.equal(MODAL_DEPTH_RECESS.rest.scale, 1);
  assert.equal(MODAL_DEPTH_RECESS.rest.opacity, 1);
  assert.equal(TACTILE_TAP.scale, 0.97);
  assert.ok(SHARED_PILL_LAYOUT_IDS.bottomNav.length > 0);
  assert.ok(SHARED_PILL_LAYOUT_IDS.consumptionHub.length > 0);
  assert.ok(SHARED_PILL_LAYOUT_IDS.speedTier.length > 0);
});
