import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  authenticateWithMikrotikGateway,
  DEFAULT_HOTSPOT_GATEWAY_HOST,
  DEFAULT_HOTSPOT_LOGIN_ENDPOINT,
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

test('parseMikrotikApiStatusPayload extracts router telemetry from JSON and HTML-wrapped payloads', () => {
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
});

test('extractMikrotikRouterError maps MikroTik HTML error messages to Arabic', () => {
  const err = extractMikrotikRouterError('<div class="err">invalid password</div>');
  assert.equal(err, 'تاكد من كتابة كلمة المرور بشكل صحيح');
  assert.equal(extractMikrotikRouterError('<html><body>OK</body></html>'), null);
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

test('AndroidManifest, network_security_config.xml, and MikrotikBridgePlugin wire cleartext 10.0.0.1 & Wi-Fi transport binding', () => {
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

  const mainActivityKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivityKt.includes('MikrotikBridgePlugin'));
});

