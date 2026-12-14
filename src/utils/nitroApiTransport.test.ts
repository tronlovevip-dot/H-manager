import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isNitroApiOriginMarkedStaticSpa,
  resetNitroApiTransportCache,
  tryFetchNitroJsonApi,
} from './nitroApiTransport';

test('tryFetchNitroJsonApi detects Cloudflare Workers static SPA HTML fallback (HTTP 200 text/html) and memoizes it', async () => {
  resetNitroApiTransportCache();

  let callCount = 0;
  const mockCloudflareFetch: typeof fetch = async () => {
    callCount += 1;
    return new Response('<!doctype html><html lang="ar"><body>SPA</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };

  const first = await tryFetchNitroJsonApi<{ ok: boolean }>(
    '/api/nitro-cards/create-round',
    { method: 'POST' },
    mockCloudflareFetch
  );
  assert.equal(first.available, false);
  if (!first.available) {
    assert.equal(first.reason, 'STATIC_SPA_HTML');
  }
  assert.equal(callCount, 1);
  assert.equal(isNitroApiOriginMarkedStaticSpa('/api/nitro-cards/reveal-card'), true);

  // Second call on the same static origin bypasses network round-trip immediately
  const second = await tryFetchNitroJsonApi<{ ok: boolean }>(
    '/api/nitro-cards/reveal-card',
    { method: 'POST' },
    mockCloudflareFetch
  );
  assert.equal(second.available, false);
  assert.equal(callCount, 1);
});

test('tryFetchNitroJsonApi returns available:true for live Express JSON API responses (200 and 409 business errors)', async () => {
  resetNitroApiTransportCache();

  const mockExpressFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        ok: false,
        errorCode: 'NO_ATTEMPTS',
        messageAr: 'نفذت محاولاتك حالياً.',
      }),
      {
        status: 409,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );

  const res = await tryFetchNitroJsonApi<{
    ok: boolean;
    errorCode: string;
    messageAr: string;
  }>('/api/nitro-cards/create-round', { method: 'POST' }, mockExpressFetch);

  assert.equal(res.available, true);
  if (res.available) {
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.equal(res.data.errorCode, 'NO_ATTEMPTS');
  }
});

test('tryFetchNitroJsonApi handles network/CORS rejection gracefully without throwing', async () => {
  resetNitroApiTransportCache();

  const mockFailingFetch: typeof fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  const res = await tryFetchNitroJsonApi<{ ok: boolean }>(
    '/api/nitro-cards/active-round',
    { method: 'GET' },
    mockFailingFetch
  );
  assert.equal(res.available, false);
  if (!res.available) {
    assert.equal(res.reason, 'NETWORK_ERROR');
  }
});

test('nitroCardsService and wheelControlService wire direct Firestore fallback for Cloudflare & Android WebView', () => {
  const root = process.cwd();
  const cardsSvc = fs.readFileSync(
    path.join(root, 'src/services/nitroCardsService.ts'),
    'utf8'
  );
  const wheelSvc = fs.readFileSync(
    path.join(root, 'src/services/wheelControlService.ts'),
    'utf8'
  );

  assert.ok(cardsSvc.includes('tryFetchNitroJsonApi'));
  assert.ok(cardsSvc.includes('fetchActiveNitroCardRoundDirect'));
  assert.ok(cardsSvc.includes('createNitroCardRoundDirect'));
  assert.ok(cardsSvc.includes('revealNitroCardDirect'));
  assert.ok(cardsSvc.includes('adminPublishFulfilledPrizeToCloudDirect'));
  assert.ok(wheelSvc.includes('tryFetchNitroJsonApi'));
  assert.ok(wheelSvc.includes('claimFirstLoginCardAttemptsDirect'));
});
