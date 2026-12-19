import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  authenticateWithMikrotikGateway,
  canProbeMikrotikGateway,
  DEFAULT_HOTSPOT_GATEWAY_HOST,
  DEFAULT_HOTSPOT_LOGIN_ENDPOINT,
  evaluateMikrotikStatusBody,
  extractMikrotikRouterError,
  logoutFromMikrotikGateway,
  migrateLegacyGatewayConfig,
  parseMikrotikApiStatusPayload,
  parseMikrotikByteValue,
  parseMikrotikHtmlStatusSnapshot,
  pollMikrotikGatewayStatus,
  probeMikrotikGatewayStatusDetailed,
  resetMikrotikStatusEndpointCache,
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
  assert.ok(res.errorMessage && res.errorMessage.includes('النظام'));
  assert.ok(!res.errorMessage.includes('10.0.0.1'));
  assert.ok(!res.errorMessage.includes('بوابة'));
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

test('parseMikrotikByteValue and parseMikrotikHtmlStatusSnapshot parse RouterOS formatted byte units and standard HTML /status tables', () => {
  assert.equal(parseMikrotikByteValue(60), 60);
  assert.equal(parseMikrotikByteValue('2048'), 2048);
  assert.equal(parseMikrotikByteValue('60 B'), 60);
  assert.equal(parseMikrotikByteValue('2 KiB'), 2048);
  assert.equal(parseMikrotikByteValue('10.5 MiB'), Math.round(10.5 * 1024 * 1024));
  assert.equal(parseMikrotikByteValue('1.5 GiB'), Math.round(1.5 * 1024 * 1024 * 1024));
  assert.equal(parseMikrotikByteValue('$(bytes-out)'), undefined);

  const htmlStatus = `
    <html><body>
      <table>
        <tr><td>Username</td><td>2018689993</td></tr>
        <tr><td>IP address</td><td>10.0.14.14</td></tr>
        <tr><td>bytes up/down:</td><td>2.5 MiB / 45.0 MiB</td></tr>
        <tr><td>connected / left:</td><td>15m20s / 1d23h44m</td></tr>
        <tr><td>remaining bytes:</td><td>652.5 MiB</td></tr>
      </table>
      <form action="http://10.0.0.1/logout" name="logout"><input type="submit" value="log off"></form>
    </body></html>
  `;
  const parsed = parseMikrotikHtmlStatusSnapshot(htmlStatus);
  assert.ok(parsed);
  assert.equal(parsed?.username, '2018689993');
  assert.equal(parsed?.ip, '10.0.14.14');
  assert.equal(parsed?.bytesIn, Math.round(2.5 * 1024 * 1024));
  assert.equal(parsed?.bytesOut, Math.round(45.0 * 1024 * 1024));
  assert.equal(parsed?.remainBytesTotal, Math.round(652.5 * 1024 * 1024));
  assert.equal(parsed?.uptime, '15m20s');
  assert.equal(parsed?.sessionTimeLeft, '1d23h44m');

  // Must still reject HTML login form
  assert.equal(
    parseMikrotikHtmlStatusSnapshot(
      '<html><body><form name="login" action="/login"><input name="username"></form><a href="/logout">x</a></body></html>'
    ),
    null
  );
});

test('pollMikrotikGatewayStatus queries /status?var=callBack, handles HTTP 200 non-JSON /api_status.html, and memoizes the working endpoint', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  resetMikrotikStatusEndpointCache();

  try {
    // 1) Native Android bridge: /api_status.html returns HTTP 200 redirect stub, /status?var=callBack returns live increasing telemetry
    const requestedNativeUrls: string[] = [];
    let pollStep = 0;
    (globalThis as { window?: unknown }).window = {
      MikrotikBridge: {
        isWifiConnected: () => true,
        status: (url: string) => {
          requestedNativeUrls.push(url);
          if (url.includes('/status?var=callBack')) {
            pollStep += 1;
            return JSON.stringify({
              ok: true,
              wifiConnected: true,
              statusCode: 200,
              body: JSON.stringify({
                loggedIn: true,
                username: '2018689993',
                ip: '10.0.14.14',
                bytes_in: pollStep === 1 ? 2_000_000 : 4_500_000,
                bytes_out: pollStep === 1 ? 25_000_000 : 60_000_000,
                remain_bytes_total: pollStep === 1 ? 707_000_000 : 669_500_000,
                uptime: pollStep === 1 ? '5m10s' : '12m45s',
                session_time_left: '1d23h47m',
              }),
            });
          }
          return JSON.stringify({
            ok: true,
            wifiConnected: true,
            statusCode: 200,
            body: '<script>window.location.href="index.html";</script>',
          });
        },
      },
    };

    const firstPoll = await pollMikrotikGatewayStatus('http://10.0.0.1/login');
    assert.ok(firstPoll);
    assert.equal(firstPoll?.username, '2018689993');
    assert.equal(firstPoll?.bytesOut, 25_000_000);
    assert.equal(firstPoll?.remainBytesTotal, 707_000_000);

    const secondPoll = await pollMikrotikGatewayStatus('http://10.0.0.1/login');
    assert.ok(secondPoll);
    assert.equal(secondPoll?.bytesOut, 60_000_000);
    assert.equal(secondPoll?.remainBytesTotal, 669_500_000);
    // Both polls hit /status?var=callBack in 1 single request each
    assert.equal(requestedNativeUrls.length, 2);
    assert.ok(requestedNativeUrls.every((u) => u.includes('/status?var=callBack')));

    // 2) Web fetch fallback when /status?var=callBack returns HTTP 200 HTML redirect stub and /api_status.html returns live JSON
    resetMikrotikStatusEndpointCache();
    const requestedWebUrls: string[] = [];
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      requestedWebUrls.push(u);
      if (u.includes('/status?var=callBack')) {
        return new Response('<script>window.location.href="index.html";</script>', {
          status: 200,
        });
      }
      if (u.includes('/api_status.html')) {
        return new Response(
          '{"loggedIn":true,"username":"2018689993","bytes_in":150000,"bytes_out":8500000,"remain_bytes_total":725000000,"uptime":"3m0s"}',
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const webPoll1 = await pollMikrotikGatewayStatus('http://10.0.0.1/login');
    assert.equal(webPoll1?.bytesOut, 8_500_000);
    assert.equal(requestedWebUrls.length, 2);

    // Second web poll uses memoized /api_status.html directly (only 1 request)
    requestedWebUrls.length = 0;
    const webPoll2 = await pollMikrotikGatewayStatus('http://10.0.0.1/login');
    assert.equal(webPoll2?.bytesOut, 8_500_000);
    assert.equal(requestedWebUrls.length, 1);
    assert.ok(requestedWebUrls[0].includes('/api_status.html'));

    // Verify Kotlin MikrotikBridgePlugin resolves Wi-Fi gateway IP for status/logout too
    const bridgeKt = fs.readFileSync(
      path.join(process.cwd(), 'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt'),
      'utf8'
    );
    assert.ok(bridgeKt.includes('executeGetOverWifiWithGatewayFallback'));
    assert.ok(bridgeKt.includes('"Pragma", "no-cache"'));
  } finally {
    resetMikrotikStatusEndpointCache();
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('external/isolated login detection supports minimal logged_in JSON, standard RouterOS Welcome HTML, and unquoted/relative logout indicators', () => {
  // 1) Minimal JSON with logged_in="yes" and placeholders/no username must be accepted
  const minimalJson = parseMikrotikApiStatusPayload(
    '{"logged_in":"yes","username":"$(username)","ip":"10.0.14.8"}'
  );
  assert.ok(minimalJson);
  assert.equal(minimalJson?.loggedIn, true);
  assert.equal(minimalJson?.username, undefined);
  assert.equal(minimalJson?.ip, '10.0.14.8');

  const bareYesJson = parseMikrotikApiStatusPayload('{"logged_in":"yes"}');
  assert.ok(bareYesJson);
  assert.equal(bareYesJson?.loggedIn, true);

  // Still reject logged_in="no"
  assert.equal(
    parseMikrotikApiStatusPayload('{"logged_in":"no","ip":"10.0.14.8"}'),
    null
  );

  // 2) Standard RouterOS status.html with "Welcome <user>!", nested label tags, and unquoted action=http://10.0.0.1/logout
  const standardRouterOsHtml = `
    <html><body>
      <div>Welcome 55443322!</div>
      <table>
        <tr><td><b>IP address:</b></td><td>10.0.22.9</td></tr>
        <tr><td>bytes up/down:</td><td>1.0 MiB / 12.0 MiB</td></tr>
        <tr><td>connected / left:</td><td>4m10s / 23h55m</td></tr>
      </table>
      <form action=http://10.0.0.1/logout method=get onSubmit="return openLogout()">
        <input type=submit value="log off">
      </form>
    </body></html>
  `;
  const parsedStd = parseMikrotikHtmlStatusSnapshot(standardRouterOsHtml);
  assert.ok(parsedStd);
  assert.equal(parsedStd?.loggedIn, true);
  assert.equal(parsedStd?.username, '55443322');
  assert.equal(parsedStd?.ip, '10.0.22.9');
  assert.equal(parsedStd?.uptime, '4m10s');
  assert.equal(parsedStd?.sessionTimeLeft, '23h55m');

  // 3) Relative logout link without Username row & "Welcome trial user!" does not synthesize fake username "trial"
  const trialHtml = `
    <html><body>
      <div>Welcome trial user!</div>
      <table>
        <tr><td>IP address</td><td>10.0.22.15</td></tr>
        <tr><td>connected</td><td>2m0s</td></tr>
      </table>
      <a href="logout">تسجيل الخروج</a>
    </body></html>
  `;
  const parsedTrial = parseMikrotikHtmlStatusSnapshot(trialHtml);
  assert.ok(parsedTrial);
  assert.equal(parsedTrial?.loggedIn, true);
  assert.equal(parsedTrial?.username, undefined);
  assert.equal(parsedTrial?.ip, '10.0.22.15');

  // 4) Relative login form must still be rejected even with logout link
  assert.equal(
    evaluateMikrotikStatusBody(
      '<html><body><form action="login"><input name="card"></form><a href="logout">out</a></body></html>',
      200
    ).verifiedLoggedIn,
    false
  );
});

test('canProbeMikrotikGateway and session resume hooks cover Android native, HTTP LAN, and external browser return', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  try {
    // HTTPS browser without native bridge -> false (no mixed content polling spam)
    globalThis.fetch = (async () => new Response('', { status: 200 })) as typeof fetch;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:' },
    };
    assert.equal(canProbeMikrotikGateway('http://10.0.0.1/login'), false);

    // HTTP LAN/localhost portal -> true when origin matches or location.origin is unset; false for localhost->10.0.0.1 without bridge
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:' },
    };
    assert.equal(canProbeMikrotikGateway('http://10.0.0.1/login'), true);

    (globalThis as { window?: unknown }).window = {
      location: {
        protocol: 'http:',
        hostname: '127.0.0.1',
        origin: 'http://127.0.0.1:4173',
      },
    };
    assert.equal(canProbeMikrotikGateway('http://10.0.0.1/login'), false);

    (globalThis as { window?: unknown }).window = {
      location: {
        protocol: 'http:',
        hostname: '10.0.0.1',
        origin: 'http://10.0.0.1',
      },
    };
    assert.equal(canProbeMikrotikGateway('http://10.0.0.1/login'), true);

    // HTTPS WebView WITH native MikrotikBridge -> true
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:' },
      MikrotikBridge: { isWifiConnected: () => true },
    };
    assert.equal(canProbeMikrotikGateway('http://10.0.0.1/login'), true);

    // Verify source contracts for external/isolated login discovery
    const root = process.cwd();
    const sessionDomainTs = fs.readFileSync(
      path.join(root, 'src/state/useHotspotSessionDomain.ts'),
      'utf8'
    );
    assert.ok(sessionDomainTs.includes('canProbeMikrotikGateway'));
    assert.ok(sessionDomainTs.includes('resolveGatewaySessionTransition'));
    assert.ok(sessionDomainTs.includes("'nitro:app-resume'"));
    assert.ok(sessionDomainTs.includes("'nitro:wifi-change'"));
    assert.ok(sessionDomainTs.includes("'nitro:network-change'"));
    assert.ok(sessionDomainTs.includes('logoutCooldownUntilRef'));

    const mainActivityKt = fs.readFileSync(
      path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
      'utf8'
    );
    assert.ok(mainActivityKt.includes('dispatchAppResumeToWeb'));
    assert.ok(mainActivityKt.includes("'nitro:app-resume'"));

    const bridgeKt = fs.readFileSync(
      path.join(root, 'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt'),
      'utf8'
    );
    assert.ok(bridgeKt.includes('isMikrotikPortalStatusResponse'));
    assert.ok(bridgeKt.includes('replaceUrlHostPreservingPath'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('parseMikrotikApiStatusPayload and HTML parser extract real quota/time/validity across alternate keys and nested markup', async () => {
  // 1) Alternate JSON keys + RouterOS nice units + validity
  const altJson = parseMikrotikApiStatusPayload(
    JSON.stringify({
      'logged-in': 'yes',
      userName: '55443322',
      remain_bytes_nice: '1.5 GiB',
      timeLeft: '2h30m0s',
      card_validity: '30 يوماً',
      bytes_in_nice: '12 MiB',
      bytes_out_nice: '140 MiB',
    })
  );
  assert.ok(altJson);
  assert.equal(altJson?.username, '55443322');
  assert.equal(altJson?.remainBytesTotal, Math.round(1.5 * 1024 * 1024 * 1024));
  assert.equal(altJson?.sessionTimeLeft, '2h30m0s');
  assert.equal(altJson?.validity, '30 يوماً');
  assert.equal(altJson?.hasTelemetryMetrics, true);

  // 2) Explicit unlimited vs genuinely missing telemetry
  const unlimJson = parseMikrotikApiStatusPayload(
    JSON.stringify({
      logged_in: true,
      username: 'VIP999',
      remain_bytes_total: 'unlimited',
      session_time_left: 'غير محدود',
    })
  );
  assert.ok(unlimJson);
  assert.equal(unlimJson?.hasUnlimitedData, true);
  assert.equal(unlimJson?.hasUnlimitedTime, true);
  assert.equal(unlimJson?.remainBytesTotal, undefined);
  assert.equal(unlimJson?.sessionTimeLeft, undefined);

  const missingJson = parseMikrotikApiStatusPayload('{"logged_in":true,"ip":"10.0.0.22"}');
  assert.ok(missingJson);
  assert.equal(missingJson?.remainBytesTotal, undefined);
  assert.equal(missingJson?.hasUnlimitedData, false);
  assert.equal(missingJson?.hasUnlimitedTime, false);
  assert.equal(missingJson?.hasTelemetryMetrics, false);

  // 3) Nested HTML inside <td> + unquoted JS number vars
  const nestedHtml = `
    <html><body>
      <table>
        <tr><td><span class="lbl"><b>رقم الكرت:</b></span></td><td><span>77665544</span></td></tr>
        <tr><td><span>الرصيد المتبقي</span></td><td><strong>750 MiB</strong></td></tr>
        <tr><td><span>الوقت المتبقي</span></td><td><span>5h15m</span></td></tr>
        <tr><td><span>صلاحية الكرت</span></td><td><span>7 أيام</span></td></tr>
      </table>
      <a href="/logout">خروج</a>
    </body></html>
  `;
  const parsedNested = parseMikrotikHtmlStatusSnapshot(nestedHtml);
  assert.ok(parsedNested);
  assert.equal(parsedNested?.username, '77665544');
  assert.equal(parsedNested?.remainBytesTotal, Math.round(750 * 1024 * 1024));
  assert.equal(parsedNested?.sessionTimeLeft, '5h15m');
  assert.equal(parsedNested?.validity, '7 أيام');

  // 4) probeMikrotikGatewayStatusDetailed enriches partial /status stub using /status?var=callBack
  const prevWindow = (globalThis as { window?: unknown }).window;
  resetMikrotikStatusEndpointCache();
  try {
    (globalThis as { window?: unknown }).window = {
      MikrotikBridge: {
        isWifiConnected: () => true,
        status: (url: string) => {
          if (url.includes('/status?var=callBack')) {
            return JSON.stringify({
              ok: true,
              wifiConnected: true,
              statusCode: 200,
              body: JSON.stringify({
                loggedIn: true,
                username: '99887766',
                remain_bytes_total: 524288000,
                session_time_left: '4h0m0s',
                validity: '14 يوماً',
              }),
            });
          }
          return JSON.stringify({
            ok: true,
            wifiConnected: true,
            statusCode: 200,
            body: '<html><body><a href="/logout">logout</a></body></html>',
          });
        },
      },
    };
    const detailed = await probeMikrotikGatewayStatusDetailed('http://10.0.0.1/login');
    assert.ok(detailed.snapshot);
    assert.equal(detailed.snapshot?.username, '99887766');
    assert.equal(detailed.snapshot?.remainBytesTotal, 524288000);
    assert.equal(detailed.snapshot?.sessionTimeLeft, '4h0m0s');
    assert.equal(detailed.snapshot?.validity, '14 يوماً');
  } finally {
    resetMikrotikStatusEndpointCache();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});





