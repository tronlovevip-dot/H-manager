import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDynamicImportError,
  runDynamicImportWithRetry,
} from './lazyWithRetry';

test('isDynamicImportError detects browser dynamic import and chunk load failures', () => {
  assert.equal(
    isDynamicImportError(
      new TypeError(
        'Failed to fetch dynamically imported module: https://example.com/src/components/portal/RewardsHubView.tsx'
      )
    ),
    true
  );
  assert.equal(
    isDynamicImportError(new Error('Importing a module script failed.')),
    true
  );
  assert.equal(
    isDynamicImportError(new Error('Loading chunk 14 failed.')),
    true
  );
  assert.equal(
    isDynamicImportError(new Error('Cannot read properties of undefined')),
    false
  );
});

test('runDynamicImportWithRetry retries transient dynamic import errors and succeeds', async () => {
  let calls = 0;
  const result = await runDynamicImportWithRetry(
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new TypeError('Failed to fetch dynamically imported module: /RewardsHubView.tsx');
      }
      return { default: 'OK' };
    },
    { retries: 2, retryDelayMs: 1 }
  );

  assert.equal(calls, 3);
  assert.deepEqual(result, { default: 'OK' });
});

test('runDynamicImportWithRetry does not retry non-chunk runtime errors', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      runDynamicImportWithRetry(
        async () => {
          calls += 1;
          throw new Error('Unexpected null reference');
        },
        { retries: 2, retryDelayMs: 1 }
      ),
    /Unexpected null reference/
  );
  assert.equal(calls, 1);
});
