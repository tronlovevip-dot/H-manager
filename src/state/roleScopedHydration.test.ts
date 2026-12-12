import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveHydrationRole,
  getStoreGroupsForRole,
  shouldHydrateStoreGroup,
} from './roleScopedHydration';

test('resolveHydrationRole distinguishes guest, subscriber, and admin_mt', () => {
  assert.equal(
    resolveHydrationRole({ isVerifiedSession: false, isCloudAdmin: false }),
    'guest'
  );
  // Even if isCloudAdmin flag were stale/true, unverified sessions must stay guest
  assert.equal(
    resolveHydrationRole({ isVerifiedSession: false, isCloudAdmin: true }),
    'guest'
  );
  assert.equal(
    resolveHydrationRole({ isVerifiedSession: true, isCloudAdmin: false }),
    'subscriber'
  );
  assert.equal(
    resolveHydrationRole({ isVerifiedSession: true, isCloudAdmin: true }),
    'admin_mt'
  );
});

test('guest role hydrates zero heavy IndexedDB stores for instant cold start', () => {
  assert.deepEqual(getStoreGroupsForRole('guest'), []);
  assert.equal(shouldHydrateStoreGroup('guest', 'daily_usage'), false);
  assert.equal(shouldHydrateStoreGroup('guest', 'admin_customers'), false);
  assert.equal(shouldHydrateStoreGroup('guest', 'prize_vouchers_encrypted'), false);
});

test('subscriber role hydrates only subscriber stores and excludes admin-only vaults', () => {
  const stores = getStoreGroupsForRole('subscriber');
  assert.ok(stores.includes('daily_usage'));
  assert.ok(stores.includes('used_vouchers'));
  assert.ok(stores.includes('voucher_sessions'));
  assert.ok(stores.includes('support_threads'));
  assert.ok(stores.includes('wheel_winners'));
  assert.ok(stores.includes('sync_queue'));

  assert.equal(shouldHydrateStoreGroup('subscriber', 'admin_customers'), false);
  assert.equal(shouldHydrateStoreGroup('subscriber', 'customer_voucher_usages'), false);
  assert.equal(shouldHydrateStoreGroup('subscriber', 'prize_vouchers_encrypted'), false);
  assert.equal(shouldHydrateStoreGroup('subscriber', 'db_metrics'), false);
  assert.equal(shouldHydrateStoreGroup('subscriber', 'weekly_top_consumers'), false);
  assert.equal(shouldHydrateStoreGroup('subscriber', 'reset_epoch'), false);
});

test('admin_mt role hydrates full subscriber and admin vaults', () => {
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'daily_usage'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'admin_customers'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'customer_voucher_usages'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'prize_vouchers_encrypted'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'db_metrics'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'weekly_top_consumers'), true);
  assert.equal(shouldHydrateStoreGroup('admin_mt', 'reset_epoch'), true);
});
