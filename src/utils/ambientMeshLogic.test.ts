import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AMBIENT_DRIFT_DURATIONS_SEC,
  AMBIENT_GRAIN_OPACITY,
  AMBIENT_MOOD_TRANSITION_MS,
  getAmbientPoolProfile,
  normalizeAmbientMood,
  resolveAmbientMood,
  type AmbientMeshMood,
} from './ambientMeshLogic';

test('resolveAmbientMood prioritizes alert > vip > active > default', () => {
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'rewards',
      isConnected: true,
      isBlocked: true,
      hasActiveError: false,
    }),
    'alert'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'home',
      isConnected: true,
      hasActiveError: true,
    }),
    'alert'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'rewards',
      isConnected: false,
    }),
    'vip'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'games',
      isConnected: true,
    }),
    'vip'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'admin',
      isConnected: false,
    }),
    'vip'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'home',
      isConnected: true,
    }),
    'active'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'usage-analytics',
      isConnected: true,
    }),
    'active'
  );
  assert.equal(
    resolveAmbientMood({
      activeRoute: 'home',
      isConnected: false,
    }),
    'default'
  );
});

test('normalizeAmbientMood safely handles unknown inputs', () => {
  assert.equal(normalizeAmbientMood('vip'), 'vip');
  assert.equal(normalizeAmbientMood('active'), 'active');
  assert.equal(normalizeAmbientMood('alert'), 'alert');
  assert.equal(normalizeAmbientMood('default'), 'default');
  assert.equal(normalizeAmbientMood('neon'), 'default');
  assert.equal(normalizeAmbientMood(null), 'default');
});

test('getAmbientPoolProfile enforces restrained opacities and radial-only tints across moods', () => {
  const moods: AmbientMeshMood[] = ['default', 'vip', 'active', 'alert'];
  for (const theme of ['dark', 'light'] as const) {
    for (const mood of moods) {
      const profile = getAmbientPoolProfile(mood, theme);
      for (const value of [profile.poolA, profile.poolB, profile.poolC, profile.poolD]) {
        assert.ok(value >= 0 && value <= 1, `Opacity out of [0,1] for ${mood}/${theme}: ${value}`);
      }
      assert.ok(
        profile.poolDTint === 'transparent' || profile.poolDTint.startsWith('radial-gradient('),
        `Pool D tint must be transparent or a radial-gradient for ${mood}/${theme}`
      );
      assert.equal(
        profile.poolDTint.includes('linear-gradient'),
        false,
        `Pool D must never use linear gradients`
      );
    }
  }

  // Exact default orb opacities for unified Smoked Obsidian + Ice Cyan + Deep Midnight Indigo ambient depth
  const defaultDark = getAmbientPoolProfile('default', 'dark');
  assert.equal(defaultDark.poolA, 0.14);
  assert.equal(defaultDark.poolB, 0.18);
  assert.equal(defaultDark.poolC, 0.10);
  assert.equal(defaultDark.poolD, 0);

  // VIP elevates gold Pool D over cyan; active elevates cyan Pool A over sapphire; alert elevates amber Pool D over cyan
  const vipDark = getAmbientPoolProfile('vip', 'dark');
  const activeDark = getAmbientPoolProfile('active', 'dark');
  const alertDark = getAmbientPoolProfile('alert', 'dark');
  assert.ok(vipDark.poolD > vipDark.poolA);
  assert.ok(activeDark.poolA > activeDark.poolC);
  assert.ok(alertDark.poolD > alertDark.poolA);
});

test('Ambient mesh timing and film grain constants stay within specification', () => {
  assert.equal(AMBIENT_MOOD_TRANSITION_MS, 900);
  assert.equal(AMBIENT_GRAIN_OPACITY, 0.035);

  const durations = Object.values(AMBIENT_DRIFT_DURATIONS_SEC);
  for (const sec of durations) {
    assert.ok(sec >= 16 && sec <= 24, `Drift cycle ${sec}s must be between 16s and 24s`);
  }
  // Asynchronous cycles: all 4 durations are distinct so pools never drift in lockstep
  assert.equal(new Set(durations).size, durations.length);
});
