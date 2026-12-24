import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ROUTER_BASE_URL,
  GOOGLE_UPDATES_ACTIVE_VALUE,
  GOOGLE_UPDATES_STOPPED_VALUE,
  SPEED_OPTIONS,
  getGoogleUpdatesDisplayCopy,
  protocolValueToUpdatesBoolean,
  updatesBooleanToProtocolValue,
} from '../config/hotspotConfig';
import {
  getLastHotspotDebugSnapshot,
  hotspotHttpGet,
  isHotspotDebugEnabled,
  parseRouterResponsePayload,
  redactSensitiveHotspotUrl,
  resetHotspotDebugSnapshotForTesting,
  resolveRouterBaseUrl,
  setHotspotHttpTransportForTesting,
  type HotspotHttpResponse,
} from './hotspotHttp';
import {
  buildDomain,
  buildHotspotLoginUrl,
  fetchHotspotStatus,
  isStatusPollingPaused,
  parseSpsDomain,
  startStatusQuery,
  switchSpeedOrUpdates,
  userLogin,
} from './hotspotSpeedService';

test('hotspotConfig defines exact 6 MikroTik speed options and unified Google updates constants', () => {
  assert.deepEqual(
    SPEED_OPTIONS.map((o) => o.value),
    ['', '1M/1M', '1M/2M', '2M/4M', '4M/8M', '0M/0M']
  );
  assert.equal(GOOGLE_UPDATES_STOPPED_VALUE, '*yes**');
  assert.equal(GOOGLE_UPDATES_ACTIVE_VALUE, '*no**');
  assert.equal(updatesBooleanToProtocolValue(true), '*yes**');
  assert.equal(updatesBooleanToProtocolValue(false), '*no**');
  assert.equal(protocolValueToUpdatesBoolean('*yes**'), true);
  assert.equal(protocolValueToUpdatesBoolean('*no**'), false);

  const stoppedCopy = getGoogleUpdatesDisplayCopy(true);
  const activeCopy = getGoogleUpdatesDisplayCopy(false);
  assert.equal(stoppedCopy.titleAr, activeCopy.titleAr);
  assert.equal(stoppedCopy.protocolValue, '*yes**');
  assert.equal(activeCopy.protocolValue, '*no**');
  assert.ok(stoppedCopy.stateLabelAr.includes('موقوفة'));
  assert.ok(activeCopy.stateLabelAr.includes('تعمل'));
});

test('resolveRouterBaseUrl defaults to 10.0.0.1 and preserves www.n.net when explicitly configured', () => {
  assert.equal(resolveRouterBaseUrl(), DEFAULT_ROUTER_BASE_URL);
  assert.equal(resolveRouterBaseUrl('http://10.0.0.1/login'), 'http://10.0.0.1');
  assert.equal(resolveRouterBaseUrl('http://www.n.net/login'), 'http://www.n.net');
  assert.equal(resolveRouterBaseUrl('www.n.net'), 'http://www.n.net');
});

test('parseRouterResponsePayload handles both pure JSON and JSONP callBack(...) wrappers', () => {
  const pure = parseRouterResponsePayload(
    '{"logged_in":true,"username":"123456","sps":"2M/4M|*yes**"}'
  );
  assert.equal(pure.isJsonp, false);
  assert.equal(pure.json?.logged_in, true);
  assert.equal(pure.json?.sps, '2M/4M|*yes**');

  const jsonp = parseRouterResponsePayload(
    'callBack({"action":"onLoggedIn","logged_in":true,"sps":"4M%2F8M|*no**"});'
  );
  assert.equal(jsonp.isJsonp, true);
  assert.equal(jsonp.json?.action, 'onLoggedIn');
  assert.equal(jsonp.json?.sps, '4M%2F8M|*no**');
});

test('buildDomain and buildHotspotLoginUrl preserve /, |, and * raw inside domain and handle Manager consistently', () => {
  assert.equal(buildDomain('2M/4M', '*yes**'), '2M/4M|*yes**');
  assert.equal(buildDomain('1M/2M', '*no**'), '1M/2M|*no**');
  assert.equal(buildDomain('0M/0M', '*yes**'), '0M/0M|*yes**');
  // Manager: empty domain when updates are active, |*yes** when updates are stopped
  assert.equal(buildDomain('', '*no**'), '');
  assert.equal(buildDomain('', '*yes**'), '|*yes**');

  const firstLogin = buildHotspotLoginUrl({
    baseUrl: 'http://10.0.0.1/login',
    card: '778899',
    speedValue: '2M/4M',
    updatesValue: '*yes**',
    reloginOrder: false,
  });
  assert.equal(
    firstLogin.url,
    'http://10.0.0.1/login?username=778899&password=778899&domain=2M/4M|*yes**&var=callBack'
  );

  const relogin = buildHotspotLoginUrl({
    baseUrl: 'http://www.n.net',
    card: '778899',
    speedValue: '4M/8M',
    updatesValue: '*no**',
    reloginOrder: true,
  });
  assert.equal(
    relogin.url,
    'http://www.n.net/login?username=778899&password=778899&var=callBack&domain=4M/8M|*no**'
  );

  const managerReloginActiveUpdates = buildHotspotLoginUrl({
    baseUrl: 'http://10.0.0.1',
    card: '778899',
    speedValue: '',
    updatesValue: '*no**',
    reloginOrder: true,
  });
  assert.equal(managerReloginActiveUpdates.domainValue, '');
  assert.equal(
    managerReloginActiveUpdates.url,
    'http://10.0.0.1/login?username=778899&password=778899&var=callBack&domain='
  );
});

test('parseSpsDomain decodes URI-encoded speed segment and matches SPEED_OPTIONS by value', () => {
  const encoded = parseSpsDomain('2M%2F4M|*yes**', SPEED_OPTIONS);
  assert.ok(encoded);
  assert.equal(encoded?.speedValue, '2M/4M');
  assert.equal(encoded?.matchedOption?.value, '2M/4M');
  assert.equal(encoded?.googleUpdatesStopped, true);

  const raw = parseSpsDomain('0M/0M|*no**', SPEED_OPTIONS);
  assert.ok(raw);
  assert.equal(raw?.speedValue, '0M/0M');
  assert.equal(raw?.googleUpdatesStopped, false);

  const manager = parseSpsDomain('|*yes**', SPEED_OPTIONS);
  assert.ok(manager);
  assert.equal(manager?.speedValue, '');
  assert.equal(manager?.matchedOption?.value, '');
  assert.equal(manager?.googleUpdatesStopped, true);
});

test('userLogin sends real GET /login with var=callBack and unencoded domain characters', async () => {
  const seenUrls: string[] = [];
  setHotspotHttpTransportForTesting(async (url): Promise<HotspotHttpResponse> => {
    seenUrls.push(url);
    return {
      ok: true,
      statusCode: 200,
      body: 'callBack({"action":"onLoggedIn","logged_in":true})',
      transport: 'custom',
    };
  });

  try {
    const result = await userLogin({
      card: '55443322',
      speedValue: '1M/2M',
      updatesValue: '*yes**',
      baseUrl: 'http://10.0.0.1',
    });
    assert.equal(result.ok, true);
    assert.equal(result.loggedIn, true);
    assert.deepEqual(seenUrls, [
      'http://10.0.0.1/login?username=55443322&password=55443322&domain=1M/2M|*yes**&var=callBack',
    ]);
  } finally {
    setHotspotHttpTransportForTesting(null);
  }
});

test('switchSpeedOrUpdates pauses /status, logs out, waits, re-logs in, and ALWAYS resumes polling in finally', async () => {
  const calls: Array<{ url: string; pausedDuringCall: boolean; at: number }> = [];
  const pauseEvents: boolean[] = [];

  setHotspotHttpTransportForTesting(async (url): Promise<HotspotHttpResponse> => {
    calls.push({ url, pausedDuringCall: isStatusPollingPaused(), at: Date.now() });
    if (url.includes('/logout')) {
      return {
        ok: true,
        statusCode: 200,
        body: 'callBack({"action":"onLoggedOut","logged_in":false})',
        transport: 'custom',
      };
    }
    return {
      ok: true,
      statusCode: 200,
      body: 'callBack({"action":"onLoggedIn","logged_in":true})',
      transport: 'custom',
    };
  });

  try {
    assert.equal(isStatusPollingPaused(), false);
    const res = await switchSpeedOrUpdates({
      card: '99887766',
      speedValue: '4M/8M',
      updatesValue: '*yes**',
      baseUrl: 'http://10.0.0.1',
      reloginDelayMs: 60,
      onPauseChange: (paused) => pauseEvents.push(paused),
    });

    assert.equal(res.ok, true);
    assert.equal(isStatusPollingPaused(), false);
    assert.deepEqual(pauseEvents, [true, false]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'http://10.0.0.1/logout?var=callBack');
    assert.equal(calls[0].pausedDuringCall, true);
    assert.equal(
      calls[1].url,
      'http://10.0.0.1/login?username=99887766&password=99887766&var=callBack&domain=4M/8M|*yes**'
    );
    assert.equal(calls[1].pausedDuringCall, true);
    assert.ok(calls[1].at - calls[0].at >= 50);

    // Verify finally restores statusPollingPaused even when transport throws
    setHotspotHttpTransportForTesting(async () => {
      throw new Error('simulated router disconnect');
    });
    await assert.rejects(
      switchSpeedOrUpdates({
        card: '99887766',
        speedValue: '2M/4M',
        updatesValue: '*no**',
        reloginDelayMs: 10,
      })
    );
    assert.equal(isStatusPollingPaused(), false);
  } finally {
    setHotspotHttpTransportForTesting(null);
  }
});

test('fetchHotspotStatus and startStatusQuery parse sps and respect loggedIn && !paused', async () => {
  let hits = 0;
  setHotspotHttpTransportForTesting(async (url): Promise<HotspotHttpResponse> => {
    hits += 1;
    assert.equal(url, 'http://10.0.0.1/status?var=callBack');
    return {
      ok: true,
      statusCode: 200,
      body: 'callBack({"logged_in":true,"username":"112233","sps":"2M/4M|*yes**"})',
      transport: 'custom',
    };
  });

  try {
    const status = await fetchHotspotStatus('http://10.0.0.1', SPEED_OPTIONS);
    assert.equal(status.ok, true);
    assert.equal(status.loggedIn, true);
    assert.equal(status.sps?.speedValue, '2M/4M');
    assert.equal(status.sps?.googleUpdatesStopped, true);

    const received: string[] = [];
    let paused = true;
    const stop = startStatusQuery({
      baseUrl: 'http://10.0.0.1',
      intervalMs: 25,
      isLoggedIn: () => true,
      isPaused: () => paused,
      onStatus: (res) => {
        if (res.sps?.speedValue) received.push(res.sps.speedValue);
      },
    });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(received.length, 0);
    paused = false;
    await new Promise((r) => setTimeout(r, 60));
    stop();
    assert.ok(received.length >= 1);
    assert.equal(received[0], '2M/4M');
    assert.ok(hits >= 2);

    // Verify dynamic admin-edited speedOptions are forwarded by startStatusQuery
    setHotspotHttpTransportForTesting(async (): Promise<HotspotHttpResponse> => ({
      ok: true,
      statusCode: 200,
      body: 'callBack({"logged_in":true,"username":"112233","sps":"6M/12M|*no**"})',
      transport: 'custom',
    }));
    let matchedName = '';
    const stopCustom = startStatusQuery({
      baseUrl: 'http://10.0.0.1',
      intervalMs: 25,
      getSpeedOptions: () => [
        { name: 'سرعة فائقة مخصصة', value: '6M/12M', visible: true, default: true },
      ],
      isLoggedIn: () => true,
      onStatus: (res) => {
        matchedName = res.sps?.matchedOption?.name ?? '';
      },
    });
    await new Promise((r) => setTimeout(r, 45));
    stopCustom();
    assert.equal(matchedName, 'سرعة فائقة مخصصة');
  } finally {
    setHotspotHttpTransportForTesting(null);
  }
});

test('hotspotHttpGet routes through window.AndroidBridge.hotspotHttpGet when present', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const listeners = new Map<string, Array<(ev: Event) => void>>();
  let bridgedUrl = '';

  const mockWindow: Record<string, unknown> = {
    addEventListener: (name: string, fn: (ev: Event) => void) => {
      const list = listeners.get(name) ?? [];
      list.push(fn);
      listeners.set(name, list);
    },
    AndroidBridge: {
      hotspotHttpGet: (url: string, callbackId: string) => {
        bridgedUrl = url;
        const receiver = mockWindow.__onAndroidHotspotHttpResult as
          | ((id: string, json: string) => void)
          | undefined;
        receiver?.(
          callbackId,
          JSON.stringify({
            ok: true,
            statusCode: 200,
            body: 'callBack({"logged_in":true,"sps":"1M/1M|*no**"})',
            finalUrl: url,
          })
        );
      },
    },
  };

  try {
    (globalThis as { window?: unknown }).window = mockWindow;
    const res = await hotspotHttpGet('http://10.0.0.1/status?var=callBack');
    assert.equal(res.transport, 'android-bridge');
    assert.equal(res.ok, true);
    assert.equal(bridgedUrl, 'http://10.0.0.1/status?var=callBack');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Android network_security_config.xml and NitroWebBridge.kt enforce strict host/path security for hotspotHttpGet', () => {
  const root = process.cwd();
  const netSec = fs.readFileSync(
    path.join(root, 'app/src/main/res/xml/network_security_config.xml'),
    'utf8'
  );
  assert.ok(netSec.includes('<domain-config cleartextTrafficPermitted="false">'));
  assert.ok(netSec.includes('googleapis.com'));
  assert.ok(netSec.includes('<domain-config cleartextTrafficPermitted="true">'));
  assert.ok(netSec.includes('10.0.0.1'));
  assert.ok(netSec.includes('www.n.net'));

  const bridgeKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(bridgeKt.includes('fun hotspotHttpGet(url: String, callbackId: String)'));
  assert.ok(bridgeKt.includes('Dispatchers.IO'));
  assert.ok(bridgeKt.includes('TRANSPORT_WIFI'));
  assert.ok(bridgeKt.includes('NET_CAPABILITY_NOT_VPN'));
  assert.ok(bridgeKt.includes('activeWifiNetwork.openConnection'));
  assert.ok(bridgeKt.includes('validateAllowedHotspotUrl'));
  assert.ok(bridgeKt.includes('normalizedPath == "/login"'));
  assert.ok(bridgeKt.includes('normalizedPath == "/logout"'));
  assert.ok(bridgeKt.includes('normalizedPath == "/status"'));
  assert.ok(bridgeKt.includes('HOTSPOT_HTTP_TIMEOUT_MS = 5000'));
  assert.ok(bridgeKt.includes('JSONObject.quote'));
});

test('redactSensitiveHotspotUrl masks username and password while preserving domain and var=callBack', () => {
  const loginUrl =
    'http://10.0.0.1/login?username=77889911&password=77889911&domain=2M/4M|*yes**&var=callBack';
  const redacted = redactSensitiveHotspotUrl(loginUrl);
  assert.equal(
    redacted,
    'http://10.0.0.1/login?username=***&password=***&domain=2M/4M|*yes**&var=callBack'
  );
  assert.ok(!redacted.includes('77889911'));

  const reloginUrl =
    'http://www.n.net/login?username=secret%20card&password=secret%20card&var=callBack&domain=4M/8M|*no**';
  const redactedRelogin = redactSensitiveHotspotUrl(reloginUrl);
  assert.equal(
    redactedRelogin,
    'http://www.n.net/login?username=***&password=***&var=callBack&domain=4M/8M|*no**'
  );
  assert.ok(!redactedRelogin.includes('secret'));
});

test('console-only hotspot debug logger tracks redacted URL, AndroidBridge vs Browser fetch channel, and last sps only when debug flag is enabled', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevConsoleDebug = console.debug;
  const debugLogs: unknown[][] = [];

  resetHotspotDebugSnapshotForTesting();
  console.debug = (...args: unknown[]) => {
    debugLogs.push(args);
  };

  try {
    // 1) Disabled by default: nothing printed to console.debug
    const mockWindowDisabled: Record<string, unknown> = {
      localStorage: { getItem: () => null },
    };
    (globalThis as { window?: unknown }).window = mockWindowDisabled;
    assert.equal(isHotspotDebugEnabled(), false);

    setHotspotHttpTransportForTesting(async () => ({
      ok: true,
      statusCode: 200,
      body: 'callBack({"logged_in":true,"sps":"1M/2M|*yes**"})',
      transport: 'fetch',
    }));

    await fetchHotspotStatus('http://10.0.0.1', SPEED_OPTIONS);
    assert.equal(debugLogs.length, 0);

    const snapshotAfterFetch = getLastHotspotDebugSnapshot();
    assert.equal(
      snapshotAfterFetch.lastRedactedUrl,
      'http://10.0.0.1/status?var=callBack'
    );
    assert.equal(snapshotAfterFetch.channel, 'Browser fetch');
    assert.equal(snapshotAfterFetch.lastSps, '1M/2M|*yes**');
    assert.equal(snapshotAfterFetch.lastSpsSpeedValue, '1M/2M');
    assert.equal(snapshotAfterFetch.lastSpsGoogleUpdatesStopped, true);

    // 2) Enabled via window.__NITRO_HOTSPOT_DEBUG__ = true: logs redacted URL & AndroidBridge channel
    const mockWindowEnabled: Record<string, unknown> = {
      __NITRO_HOTSPOT_DEBUG__: true,
      localStorage: { getItem: () => null },
    };
    (globalThis as { window?: unknown }).window = mockWindowEnabled;
    assert.equal(isHotspotDebugEnabled(), true);

    setHotspotHttpTransportForTesting(async () => ({
      ok: true,
      statusCode: 200,
      body: 'callBack({"action":"onLoggedIn","logged_in":true})',
      transport: 'android-bridge',
    }));

    await userLogin({
      card: '99881122',
      speedValue: '4M/8M',
      updatesValue: '*no**',
      baseUrl: 'http://10.0.0.1',
    });

    assert.ok(debugLogs.length >= 1);
    const snapshotAfterBridge = getLastHotspotDebugSnapshot();
    assert.equal(snapshotAfterBridge.channel, 'AndroidBridge');
    assert.equal(
      snapshotAfterBridge.lastRedactedUrl,
      'http://10.0.0.1/login?username=***&password=***&domain=4M/8M|*no**&var=callBack'
    );
    assert.ok(!JSON.stringify(debugLogs).includes('99881122'));
    assert.ok(mockWindowEnabled.__NITRO_HOTSPOT_LAST_DEBUG__);
  } finally {
    console.debug = prevConsoleDebug;
    setHotspotHttpTransportForTesting(null);
    resetHotspotDebugSnapshotForTesting();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
