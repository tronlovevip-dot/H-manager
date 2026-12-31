import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lazyWithRetry } from './lazyWithRetry';
import {
  createTtlMemoryCache,
  getIdlePreloadTargets,
} from './sectionPreloadLogic';

test('getIdlePreloadTargets returns strictly role-scoped chunk preload queues', () => {
  assert.deepEqual(
    getIdlePreloadTargets({ isAuthenticated: false, isAdmin: false }),
    ['profile']
  );

  assert.deepEqual(
    getIdlePreloadTargets({ isAuthenticated: true, isAdmin: true }),
    ['admin', 'profile']
  );

  assert.deepEqual(
    getIdlePreloadTargets({ isAuthenticated: true, isAdmin: false }),
    ['consumption', 'rewards', 'more', 'voucher-protection', 'settings', 'chat', 'profile']
  );
});

test('createTtlMemoryCache serves fresh hits, marks stale hits after TTL, enforces maxEntries, and invalidates cleanly', () => {
  const cache = createTtlMemoryCache<string, { score: number }>(5_000, 2);
  assert.equal(cache.get('u1', 1000), null);

  cache.set('u1', { score: 10 }, 1000);
  assert.deepEqual(cache.get('u1', 4000), {
    value: { score: 10 },
    isFresh: true,
  });
  assert.deepEqual(cache.get('u1', 7000), {
    value: { score: 10 },
    isFresh: false,
  });

  // Bounded eviction removes oldest key when maxEntries exceeded
  cache.set('u2', { score: 20 }, 2000);
  cache.set('u3', { score: 30 }, 3000);
  assert.equal(cache.get('u1', 3500), null);
  assert.deepEqual(cache.get('u2', 3500)?.value, { score: 20 });
  assert.deepEqual(cache.get('u3', 3500)?.value, { score: 30 });

  cache.invalidate('u2');
  assert.equal(cache.get('u2', 3500), null);
  cache.invalidate();
  assert.equal(cache.get('u3', 3500), null);
});

test('lazyWithRetry.preload deduplicates concurrent calls and resets cleanly after a failure', async () => {
  let calls = 0;
  const FakeView = () => null;
  const LazyView = lazyWithRetry(
    async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('Fatal module error');
      }
      return { default: FakeView };
    },
    { retries: 0, retryDelayMs: 0 }
  );

  await assert.rejects(() => LazyView.preload(), /Fatal module error/);
  assert.equal(calls, 1);

  // Subsequent preload after failure retries cleanly and deduplicates concurrent callers
  const [r1, r2] = await Promise.all([LazyView.preload(), LazyView.preload()]);
  assert.equal(calls, 2);
  assert.equal(r1.default, FakeView);
  assert.equal(r2.default, FakeView);

  // Already resolved module returns cached promise without re-invoking factory
  const r3 = await LazyView.preload();
  assert.equal(calls, 2);
  assert.equal(r3.default, FakeView);
});

test('Section performance architecture splits AdminDashboardView & RewardsHubView and removes stagger/smooth-scroll lag', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');

  const adminView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/AdminDashboardView.tsx'),
    'utf8'
  );
  assert.ok(adminView.includes('lazyWithRetry'));
  assert.ok(adminView.includes('preloadAdminSectionChunk'));
  assert.ok(adminView.includes("import('./admin/AdminDeviceLocationsSection')"));
  assert.ok(adminView.includes('needsHubMetrics'));
  assert.equal(adminView.includes("from 'motion/react'"), false);

  const adminHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/admin/AdminControlHub.tsx'),
    'utf8'
  );
  assert.ok(adminHub.includes('onPreloadSection'));
  assert.equal(adminHub.includes("from 'motion/react'"), false);

  const rewardsHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/RewardsHubView.tsx'),
    'utf8'
  );
  assert.ok(rewardsHub.includes('lazyWithRetry'));
  assert.ok(rewardsHub.includes('rewardsProfileCache'));
  assert.ok(rewardsHub.includes('scrollToTopInstant'));
  assert.equal(rewardsHub.includes("behavior: 'smooth'"), false);

  const portalPreview = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );
  assert.ok(portalPreview.includes('scheduleIdlePrefetch'));
  assert.ok(portalPreview.includes('scrollToTopInstant'));
  assert.equal(portalPreview.includes("behavior: 'smooth'"), false);
});
