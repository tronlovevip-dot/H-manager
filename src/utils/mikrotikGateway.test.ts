import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateWithMikrotikGateway,
  DEFAULT_HOTSPOT_GATEWAY_HOST,
  DEFAULT_HOTSPOT_LOGIN_ENDPOINT,
  extractMikrotikRouterError,
  migrateLegacyGatewayConfig,
  parseMikrotikApiStatusPayload,
  resolveHotspotGatewayUrls,
} from './mikrotikGateway';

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
