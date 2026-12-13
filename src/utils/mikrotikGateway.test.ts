import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  authenticateWithMikrotikGateway,
  DEFAULT_HOTSPOT_GATEWAY_HOST,
  DEFAULT_HOTSPOT_LOGIN_ENDPOINT,
  evaluateMikrotikStatusBody,
  extractMikrotikRouterError,
  logoutFromMikrotikGateway,
  migrateLegacyGatewayConfig,
  parseMikrotikApiStatusPayload,
  pollMikrotikGatewayStatus,
  resolveHotspotGatewayUrls,
} from './mikrotikGateway';
import { MSG_CONNECT_WIFI_FIRST } from './mikrotikBridge';

test('resolveHotspotGatewayUrls defaults to 10.0.0.1 and derives MikroTik endpoints cleanly', () => {
  const defaults = resolveHotspotGatewayUrls();
  assert.equal(defaults.host, DEFAULT_HOTSPOT_GATEWAY_HOST);
  assert.equal(defaults.baseUrl, 'http://10.0.0.1');
  assert.equal(defaults.loginUrl, DEFAULT_HOTSPOT_LOGIN_ENDPOINT);
  assert.equal(defaults.logoutUrl, 'http://10.0.0.1/logout');
  assert.equal(defaults.statusApiUrl, 'http://10.0.0.1/api_status.html');
  assert.equal(defaults.appUrl, 'http://10.0.0.1/app.html');

  const bareHost = resolveHotspotGatewayUrls('10.0.0.1');
  assert.equal(bareHost.loginUrl, 'http://10.0.0.1/login');
  assert.equal(bareHost.logoutUrl, 'http://10.0.0.1/logout');
});

test('migrateLegacyGatewayConfig upgrades legacy www.n.net URLs to 10.0.0.1', () => {
  const upgraded = migrateLegacyGatewayConfig({
    loginEndpoint: 'http://www.n.net/login',
    estr: 'http://www.n.net/app.html',
    welcomeMessage: 'الرجوع لصفحة الشبكة عبر الرابط التالي : www.n.net و الضغط ع ايقونة',
  });

  assert.equal(upgraded.loginEndpoint, 'http://10.0.0.1/login');
  assert.equal(upgraded.estr, 'http://10.0.0.1/app.html');
  assert.ok(upgraded.welcomeMessage?.includes('10.0.0.1'));
  assert.ok(!upgraded.welcomeMessage?.includes('www.n.net'));
});

test('parseMikrotikApiStatusPayload extracts telemetry and rejects logged_in=false or error payloads', () => {
  const payload = `<html><body>{"username":"98774102","ip":"10.0.0.145","bytes_in":153000000,"bytes_out":636000000,"remain_bytes_total":2904000000,"session_time_left":"6d18h42m15s","uptime":"1h24m10s"}</body></html>`;
  const parsed = parseMikrotikApiStatusPayload(payload);
  assert.ok(parsed);
  assert.equal(parsed?.username, '98774102');
  assert.equal(parsed?.ip, '10.0.0.145');
  assert.equal(parsed?.bytesIn, 153000000);
  assert.equal(parsed?.bytesOut, 636000000);
  assert.equal(parsed?.remainBytesTotal, 2904000000);
  assert.equal(parsed?.sessionTimeLeft, '6d18h42m15s');
  assert.equal(parsed?.uptime, '1h24m10s');

  const nitroJson = `<script type="application/json" id="nitro-status-json">{"loggedIn":true,"username":"554433","ip":"10.0.0.77","error":""}</script>`;
  const nitroParsed = parseMikrotikApiStatusPayload(nitroJson);
  assert.equal(nitroParsed?.username, '554433');
  assert.equal(nitroParsed?.ip, '10.0.0.77');

  assert.equal(
    parseMikrotikApiStatusPayload(
      '{"logged_in":"no","username":"9999","ip":"10.0.0.1"}'
    ),
    null
  );
  assert.equal(
    parseMikrotikApiStatusPayload(
      '<div id="nitro-status-json">{"loggedIn":false,"username":"9999","error":"uptime limit reached"}</div>'
    ),
    null
  );
  assert.equal(
    parseMikrotikApiStatusPayload('{"username":"$(username)","ip":"$(ip)"}'),
    null
  );
});

test('extractMikrotikRouterError maps MikroTik HTML, JSON, and #nitro-status-json errors to Arabic', () => {
  assert.equal(
    extractMikrotikRouterError('<div class="err">invalid password</div>'),
    'تاكد من كتابة كلمة المرور بشكل صحيح'
  );
  assert.equal(
    extractMikrotikRouterError(
      '{"logged_in":"no","error":"no more sessions are allowed","action":"onLoginError"}'
    ),
    'المعذرة ، هذا الكرت مستخدم حالياً في جهاز آخر'
  );
  assert.equal(
    extractMikrotikRouterError(
      '<script id="nitro-status-json">{"loggedIn":false,"error":"uptime limit reached"}</script>'
    ),
    'عذراً لقد انتهى الوقت المتاح لك'
  );
  assert.equal(
    extractMikrotikRouterError('<html><body><p>OK</p></body></html>'),
    null
  );
});

test('evaluateMikrotikStatusBody never accepts HTTP 200 blindly without active session confirmation', () => {
  // Login form returned with 200 OK -> must reject
  const loginFormRes = evaluateMikrotikStatusBody(
    '<html><body><form name="login" action="/login"><input name="username"><input name="password"></form></body></html>',
    200
  );
  assert.equal(loginFormRes.verifiedLoggedIn, false);
  assert.equal(loginFormRes.hasLoginForm, true);

  // Ambiguous empty 200 OK -> must reject
  assert.equal(evaluateMikrotikStatusBody('<html><body>OK</body></html>', 200).verifiedLoggedIn, false);

  // #nitro-status-json loggedIn=false -> must reject even if error is empty
  assert.equal(
    evaluateMikrotikStatusBody(
      '<script id="nitro-status-json">{"loggedIn":false,"error":""}</script>',
      200
    ).verifiedLoggedIn,
    false
  );

  // #nitro-status-json loggedIn=true with empty error -> must accept
  const nitroOk = evaluateMikrotikStatusBody(
    '<script id="nitro-status-json">{"loggedIn":true,"username":"11223344","error":""}</script>',
    200
  );
  assert.equal(nitroOk.verifiedLoggedIn, true);
  assert.equal(nitroOk.snapshot?.username, '11223344');

  // link-logout without login form and without error -> must accept
  const logoutLinkOk = evaluateMikrotikStatusBody(
    '<html><body><a id="link-logout" href="/logout">Logout</a></body></html>',
    200
  );
  assert.equal(logoutLinkOk.verifiedLoggedIn, true);
  assert.equal(logoutLinkOk.hasLogoutIndicator, true);
});

test('authenticateWithMikrotikGateway rejects unreachable gateway instead of allowing fake offline login', async () => {
  const res = await authenticateWithMikrotikGateway({
    username: '2989944566',
    password: '2989944566',
    speedValue: '1M/2M',
    loginEndpoint: 'http://10.0.0.1/login',
    timeoutMs: 250,
  });
  assert.equal(res.ok, false);
  assert.equal(res.liveRouterConnected, false);
  assert.ok(res.errorMessage && res.errorMessage.includes('10.0.0.1'));
});

test('authenticateWithMikrotikGateway rejects HTTP 200 login if /status returns login form or loggedIn=false (Web & Android)', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  try {
    // 1) Android native bridge: /login returns HTTP 200 without explicit error, /status returns login form -> MUST REJECT
    (globalThis as { window?: unknown }).window = {
      MikrotikBridge: {
        isWifiConnected: () => true,
        login: () =>
          JSON.stringify({
            ok: false,
            wifiConnected: true,
            statusCode: 200,
            body: '<html><body><form name="login"><input name="username"></form></body></html>',
          }),
        status: () =>
          JSON.stringify({
            ok: true,
            wifiConnected: true,
            statusCode: 200,
            body: '<html><body><form name="login" action="/login"><input name="username"><input name="password"></form></body></html>',
          }),
      },
    };

    const fake200Android = await authenticateWithMikrotikGateway({
      username: '00000000',
      password: '00000000',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(fake200Android.ok, false);
    assert.equal(fake200Android.rejectedByRouter, true);

    // 2) Web fetch: /login returns HTTP 200, confirmatory GET /status returns #nitro-status-json error -> MUST REJECT
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      requestedUrls.push(u);
      if (u.endsWith('/login')) {
        return new Response('<html><body>Submitting...</body></html>', { status: 200 });
      }
      if (u.endsWith('/status')) {
        return new Response(
          '<script id="nitro-status-json">{"loggedIn":false,"error":"invalid username or password"}</script>',
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const fakeWebRes = await authenticateWithMikrotikGateway({
      username: '99999999',
      password: '99999999',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(fakeWebRes.ok, false);
    assert.equal(fakeWebRes.rejectedByRouter, true);
    assert.ok(fakeWebRes.errorMessage?.includes('غير صحيحة'));
    assert.deepEqual(requestedUrls, ['http://10.0.0.1/login', 'http://10.0.0.1/status']);

    // 3) Web fetch: /login HTTP 200 + confirmatory GET /status returns loggedIn:true -> MUST ACCEPT
    requestedUrls.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      requestedUrls.push(u);
      if (u.endsWith('/login')) {
        return new Response('{"logged_in":"yes","action":"onLoginStart"}', { status: 200 });
      }
      if (u.endsWith('/status')) {
        return new Response(
          '<div id="nitro-status-json">{"loggedIn":true,"username":"77889900","ip":"10.0.0.88","remain_bytes_total":900000,"error":""}</div>',
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const validWebRes = await authenticateWithMikrotikGateway({
      username: '77889900',
      password: '77889900',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(validWebRes.ok, true);
    assert.equal(validWebRes.liveRouterConnected, true);
    assert.equal(validWebRes.statusSnapshot?.username, '77889900');
    assert.equal(validWebRes.statusSnapshot?.remainBytesTotal, 900000);
    assert.deepEqual(requestedUrls, ['http://10.0.0.1/login', 'http://10.0.0.1/status']);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('authenticateWithMikrotikGateway uses native MikrotikBridge on Android and enforces Wi-Fi connection check', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  let capturedUrl = '';
  try {
    (globalThis as { window?: unknown }).window = {
      MikrotikBridge: {
        isWifiConnected: () => false,
        login: () => {
          throw new Error('Should not call login when Wi-Fi is disconnected');
        },
      },
    };

    const noWifiRes = await authenticateWithMikrotikGateway({
      username: '12345678',
      password: '12345678',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(noWifiRes.ok, false);
    assert.equal(noWifiRes.liveRouterConnected, false);
    assert.equal(noWifiRes.errorMessage, MSG_CONNECT_WIFI_FIRST);

    (globalThis as { window?: unknown }).window = {
      MikrotikBridge: {
        isWifiConnected: () => true,
        login: (url: string) => {
          capturedUrl = url;
          return JSON.stringify({
            ok: true,
            wifiConnected: true,
            statusCode: 200,
            body: '<html><body><div class="err">invalid username or password</div></body></html>',
          });
        },
      },
    };

    const rejectedRes = await authenticateWithMikrotikGateway({
      username: '12345678',
      password: '12345678',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(capturedUrl, 'http://10.0.0.1/login');
    assert.equal(rejectedRes.ok, false);
    assert.equal(rejectedRes.liveRouterConnected, true);
    assert.equal(rejectedRes.rejectedByRouter, true);

    (globalThis as { window?: unknown }).window = {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          MikrotikBridge: {
            isWifiConnected: () => true,
            login: () =>
              JSON.stringify({
                ok: true,
                wifiConnected: true,
                statusCode: 200,
                body: '<html><body>Logged in</body></html>',
              }),
            status: () =>
              JSON.stringify({
                ok: true,
                wifiConnected: true,
                statusCode: 200,
                body: '{"username":"12345678","ip":"10.0.0.50","bytes_in":1024,"bytes_out":2048,"remain_bytes_total":500000}',
              }),
            logout: () =>
              JSON.stringify({
                ok: true,
                wifiConnected: true,
                statusCode: 200,
                body: '<html>Logged out</html>',
              }),
          },
        },
      },
    };

    const okRes = await authenticateWithMikrotikGateway({
      username: '12345678',
      password: '12345678',
      speedValue: '1M/2M',
      loginEndpoint: 'http://10.0.0.1/login',
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.liveRouterConnected, true);

    const status = await pollMikrotikGatewayStatus('http://10.0.0.1/login');
    assert.equal(status?.username, '12345678');
    assert.equal(status?.ip, '10.0.0.50');

    const loggedOut = await logoutFromMikrotikGateway('http://10.0.0.1/login');
    assert.equal(loggedOut, true);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('AndroidManifest, network_security_config.xml, MikrotikBridgePlugin, HotspotRepository, and HotspotLogic enforce strict /status verification', () => {
  const root = process.cwd();
  const manifest = fs.readFileSync(
    path.join(root, 'app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('android:usesCleartextTraffic="true"'));
  assert.ok(manifest.includes('android:networkSecurityConfig="@xml/network_security_config"'));
  assert.ok(manifest.includes('android.permission.ACCESS_WIFI_STATE'));
  assert.ok(manifest.includes('android.permission.CHANGE_NETWORK_STATE'));

  const netSecXml = fs.readFileSync(
    path.join(root, 'app/src/main/res/xml/network_security_config.xml'),
    'utf8'
  );
  assert.ok(netSecXml.includes('cleartextTrafficPermitted="true"'));
  assert.ok(netSecXml.includes('10.0.0.1'));

  const bridgeKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt'),
    'utf8'
  );
  assert.ok(bridgeKt.includes('NetworkCapabilities.TRANSPORT_WIFI'));
  assert.ok(bridgeKt.includes('wifiNetwork.openConnection'));
  assert.ok(bridgeKt.includes('bindProcessToNetwork'));
  assert.ok(bridgeKt.includes('executeVerifiedLoginOverWifi'));
  assert.ok(bridgeKt.includes('"$baseUrl/status"'));
  assert.ok(bridgeKt.includes('HotspotLogic.evaluateMikrotikStatusBody'));
  assert.ok(bridgeKt.includes('HotspotLogic.extractMikrotikChapChallenge'));
  assert.ok(bridgeKt.includes('HotspotLogic.computeMikrotikChapResponse'));
  assert.ok(bridgeKt.includes('detectWifiGatewayIp'));
  assert.ok(bridgeKt.includes('getWifiGatewayIp'));

  const hotspotLogicKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/utils/HotspotLogic.kt'),
    'utf8'
  );
  assert.ok(hotspotLogicKt.includes('nitro-status-json'));
  assert.ok(hotspotLogicKt.includes('link-logout'));
  assert.ok(hotspotLogicKt.includes('hasMikrotikLoginForm'));
  assert.ok(hotspotLogicKt.includes('evaluateMikrotikStatusBody'));
  assert.ok(hotspotLogicKt.includes('fun computeMikrotikChapResponse'));
  assert.ok(hotspotLogicKt.includes('fun extractMikrotikChapChallenge'));

  const repoKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/data/repository/HotspotRepository.kt'),
    'utf8'
  );
  assert.ok(repoKt.includes('HotspotLogic.evaluateMikrotikStatusBody'));
  assert.ok(repoKt.includes('HotspotLogic.extractMikrotikChapChallenge'));
  assert.ok(repoKt.includes('buildWifiBoundHttpClient'));
  assert.ok(!repoKt.includes('if (response.isSuccessful)'));

  const mainActivityKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivityKt.includes('MikrotikBridgePlugin'));
});

test('authenticateWithMikrotikGateway automatically upgrades to HTTP CHAP when router returns a CHAP challenge', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const postedBodies: string[] = [];
  try {
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    let postCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith('/login')) {
        postCount += 1;
        postedBodies.push(String(init?.body ?? ''));
        if (postCount === 1) {
          // Simulate CHAP-only router rejecting PAP and returning CHAP challenge HTML
          return new Response(
            `<html><body><div class="err">web browser did not send challenge response</div><form name="sendin" action="http://10.0.0.1/login"><script>document.sendin.password.value = hexMD5('\\001' + document.login.password.value + '\\002\\003');</script></form></body></html>`,
            { status: 200 }
          );
        }
        return new Response('{"logged_in":"yes"}', { status: 200 });
      }
      if (u.endsWith('/status')) {
        return new Response(
          '<script id="nitro-status-json">{"loggedIn":true,"username":"55667788","ip":"10.0.0.22","error":""}</script>',
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const res = await authenticateWithMikrotikGateway({
      username: '55667788',
      password: '55667788',
      speedValue: '1M/2M',
      blockGoogleUpdates: true,
      loginEndpoint: 'http://10.0.0.1/login',
    });

    assert.equal(res.ok, true);
    assert.equal(res.liveRouterConnected, true);
    assert.equal(postedBodies.length, 2);
    // First attempt sent plain password, second sent 32-char MD5 CHAP digest + NITRO updates-blocker domain
    const secondParams = new URLSearchParams(postedBodies[1]);
    assert.match(secondParams.get('password') ?? '', /^[0-9a-f]{32}$/);
    assert.equal(secondParams.get('domain'), '1M/2M|*yes**');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});


