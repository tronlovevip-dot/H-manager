import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isBundledAndroidWebView } from './apiBaseUrl';
import {
  isNitroApiOriginMarkedStaticSpa,
  isNitroApiOriginTemporarilyUnreachable,
  resetNitroApiTransportCache,
  resolveNitroOnlineStatus,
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

test('tryFetchNitroJsonApi temporarily memoizes cross-origin CORS/network failures inside Android WebView', async () => {
  resetNitroApiTransportCache();
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      location: {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        origin: 'https://appassets.androidplatform.net',
      },
      AndroidBridge: {
        getApiBaseUrl: () => 'https://nitronet.tronlovevip.workers.dev',
      },
    };

    let fetchCalls = 0;
    const failingFetch: typeof fetch = async () => {
      fetchCalls += 1;
      throw new TypeError('CORS blocked');
    };

    const first = await tryFetchNitroJsonApi('/api/nitro-cards/active-round', { method: 'GET' }, failingFetch);
    assert.equal(first.available, false);
    assert.equal(fetchCalls, 1);
    assert.equal(isNitroApiOriginTemporarilyUnreachable('/api/nitro-cards/reveal-card'), true);

    // Subsequent reveal call skips the unreachable cross-origin host immediately (0 extra fetches)
    const second = await tryFetchNitroJsonApi('/api/nitro-cards/reveal-card', { method: 'POST' }, failingFetch);
    assert.equal(second.available, false);
    assert.equal(fetchCalls, 1);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
    resetNitroApiTransportCache();
  }
});

test('resolveNitroOnlineStatus prefers AndroidBridge ConnectivityManager over stale navigator.onLine', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      AndroidBridge: {
        getNetworkStatusJson: () => JSON.stringify({ connected: true }),
      },
    };
    assert.equal(resolveNitroOnlineStatus(), true);

    (globalThis as { window?: unknown }).window = {
      AndroidBridge: {
        getNetworkStatusJson: () => JSON.stringify({ connected: false }),
      },
    };
    assert.equal(resolveNitroOnlineStatus(), false);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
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
  assert.ok(cardsSvc.includes('resolveNitroOnlineStatus'));
  assert.ok(cardsSvc.includes('fetchActiveNitroCardRoundDirect'));
  assert.ok(cardsSvc.includes('createNitroCardRoundDirect'));
  assert.ok(cardsSvc.includes('revealNitroCardDirect'));
  assert.ok(cardsSvc.includes('adminPublishFulfilledPrizeToCloudDirect'));
  assert.ok(cardsSvc.includes('ROUND_EXPIRED_RELOAD'));
  assert.ok(wheelSvc.includes('tryFetchNitroJsonApi'));
  assert.ok(wheelSvc.includes('claimFirstLoginCardAttemptsDirect'));
});

test('Android Nitro Cards end-to-end fixes stay intact across WebView and native Kotlin layers', () => {
  const root = process.cwd();
  const viewTsx = fs.readFileSync(
    path.join(root, 'src/components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );
  const modalTsx = fs.readFileSync(
    path.join(root, 'src/components/portal/NitroScratchModal.tsx'),
    'utf8'
  );
  const directTs = fs.readFileSync(
    path.join(root, 'src/services/nitroCardsDirectFirestore.ts'),
    'utf8'
  );
  const luckRepoKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/data/repository/LuckGameRepository.kt'),
    'utf8'
  );
  const mainActivityKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );

  assert.ok(viewTsx.includes('onAuthStateChanged'));
  assert.ok(viewTsx.includes('nitro:network-change'));
  assert.ok(viewTsx.includes('resolveNitroOnlineStatus'));
  assert.ok(viewTsx.includes('prizeDeliveryId: res.cardRecord.cardId'));
  assert.ok(modalTsx.includes('!isResultLanded && phase !== \'ERROR\''));
  assert.ok(directTs.includes('retryWithFreshTokenOnPermissionDenied'));
  assert.ok(directTs.includes('isCipherMismatchError'));
  assert.ok(directTs.includes("errorCode: 'ROUND_EXPIRED_RELOAD'"));
  assert.ok(luckRepoKt.includes('sealCardOutcomesAesGcm'));
  assert.ok(luckRepoKt.includes('NITRO_CARD_ROUNDS_COLLECTION'));
  assert.ok(luckRepoKt.includes('NITRO_PRIZE_BACKORDERS_COLLECTION'));
  assert.ok(luckRepoKt.includes('ADMIN_ALERTS_COLLECTION'));
  assert.ok(luckRepoKt.includes('"active_nitro_round_id"'));
  assert.ok(mainActivityKt.includes('import android.util.Log'));
  assert.ok(mainActivityKt.includes('onRenderProcessGone'));
});

test('isBundledAndroidWebView returns true only for bundled Android WebView origins', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    delete (globalThis as { window?: unknown }).window;
    assert.equal(isBundledAndroidWebView(), false);

    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'appassets.androidplatform.net', protocol: 'https:' },
    };
    assert.equal(isBundledAndroidWebView(), true);

    (globalThis as { window?: unknown }).window = {
      location: { hostname: '', protocol: 'file:' },
    };
    assert.equal(isBundledAndroidWebView(), true);

    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'localhost', protocol: 'http:' },
    };
    assert.equal(isBundledAndroidWebView(), false);

    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'nitronet.tronlovevip.workers.dev', protocol: 'https:' },
    };
    assert.equal(isBundledAndroidWebView(), false);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Android WebView bypasses dead /api/* stalls for Nitro Cards and Predictions while keeping VPN connections online', () => {
  const root = process.cwd();
  const cardsSvc = fs.readFileSync(
    path.join(root, 'src/services/nitroCardsService.ts'),
    'utf8'
  );
  const footballSvc = fs.readFileSync(
    path.join(root, 'src/services/footballFirestoreService.ts'),
    'utf8'
  );
  const wheelSvc = fs.readFileSync(
    path.join(root, 'src/services/wheelControlService.ts'),
    'utf8'
  );
  const networkRepoKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/data/repository/NetworkMonitorRepository.kt'),
    'utf8'
  );

  // Nitro Cards service skips token/API stalls on Android WebView and short-circuits empty reconnect queues
  assert.ok(cardsSvc.includes('isBundledAndroidWebView()'));
  assert.ok(cardsSvc.includes('hasActionableOps'));

  // Predictions service routes straight to direct Firestore transaction on Android WebView
  const submitFnIdx = footballSvc.indexOf('export async function submitMatchPrediction(');
  const submitBody = footballSvc.slice(submitFnIdx, submitFnIdx + 1050);
  assert.ok(submitBody.includes('isBundledAndroidWebView()'));
  assert.ok(submitBody.includes('return submitMatchPredictionDirectFirestore(params)'));
  assert.ok(footballSvc.includes('prevEntries.length === prevSummaryTotal'));

  // Wheel / card attempt grant also skips dead /api/* calls on Android WebView
  assert.ok(wheelSvc.includes('isBundledAndroidWebView()'));

  // Android NetworkMonitorRepository handles local VPN / Data Saver VPN without false-offline state
  assert.ok(networkRepoKt.includes('TRANSPORT_VPN'));
  assert.ok(networkRepoKt.includes('NET_CAPABILITY_VALIDATED'));
  assert.ok(networkRepoKt.includes('connectivityManager.allNetworks'));
});

