import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FAST_DIRECT_LOGIN_TIMEOUT_MS,
  POST_LOGIN_STATUS_SETTLE_DELAY_MS,
  PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS,
  REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS,
  interpretDirectGetLoginOutcome,
  shouldRetryPostLoginStatusConfirmation,
  withFastTimeout,
} from './hotspotLoginFlowLogic';
import type { HotspotLoginResult } from '../services/hotspotSpeedService';

test('hotspot login timeout constants stay snappy for captive portals', () => {
  assert.ok(PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS > 0 && PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS <= 1000);
  assert.ok(
    REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS > 0 &&
      REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS <= 1500
  );
  assert.ok(POST_LOGIN_STATUS_SETTLE_DELAY_MS >= 150 && POST_LOGIN_STATUS_SETTLE_DELAY_MS <= 400);
  assert.ok(FAST_DIRECT_LOGIN_TIMEOUT_MS >= 2000 && FAST_DIRECT_LOGIN_TIMEOUT_MS <= 4000);
});

test('withFastTimeout resolves fast values and falls back promptly on stalled cloud requests', async () => {
  const fast = await withFastTimeout(Promise.resolve('ok'), 200, 'fallback');
  assert.equal(fast, 'ok');

  const rejected = await withFastTimeout(Promise.reject(new Error('offline')), 200, 'fallback');
  assert.equal(rejected, 'fallback');

  const start = Date.now();
  const stalled = await withFastTimeout(new Promise<string>(() => undefined), 40, 'timed-out');
  const elapsed = Date.now() - start;
  assert.equal(stalled, 'timed-out');
  assert.ok(elapsed < 400, `expected fast fallback, got ${elapsed}ms`);
});

test('interpretDirectGetLoginOutcome accepts JSON logged-in callback immediately', () => {
  const result: HotspotLoginResult = {
    ok: true,
    loggedIn: true,
    url: 'http://10.0.0.1/login?username=123456&var=callBack',
    domainValue: '2m/1',
    payload: {
      logged_in: 'yes',
      username: '123456',
      ip: '10.0.0.55',
    },
    response: {
      ok: true,
      statusCode: 200,
      finalUrl: 'http://10.0.0.1/login?username=123456&var=callBack',
      transport: 'android-bridge',
      body: 'callBack({"logged_in":"yes","username":"123456","ip":"10.0.0.55","uptime":"00:00:02"})',
    },
  };

  const outcome = interpretDirectGetLoginOutcome(result);
  assert.equal(outcome.decision, 'logged-in');
  if (outcome.decision === 'logged-in') {
    assert.equal(outcome.snapshot?.username, '123456');
  }
});

test('interpretDirectGetLoginOutcome accepts HTML status page without triggering a redundant second POST login', () => {
  const result: HotspotLoginResult = {
    ok: true,
    loggedIn: false,
    url: 'http://10.0.0.1/login?username=778899&var=callBack',
    domainValue: '2m/1',
    payload: null,
    response: {
      ok: true,
      statusCode: 200,
      finalUrl: 'http://10.0.0.1/status',
      transport: 'android-bridge',
      body: `
        <html>
          <head><title>mikrotik hotspot > status</title></head>
          <body>
            <div>Welcome 778899</div>
            <table>
              <tr><td>IP address</td><td>10.0.0.42</td></tr>
              <tr><td>bytes up/down</td><td>12 KiB / 34 KiB</td></tr>
              <tr><td>connected</td><td>3s</td></tr>
            </table>
            <form action="/logout" name="logout"></form>
          </body>
        </html>
      `,
    },
  };

  const outcome = interpretDirectGetLoginOutcome(result);
  assert.equal(outcome.decision, 'logged-in');
});

test('interpretDirectGetLoginOutcome forwards explicit router rejections and falls back on login form', () => {
  const rejectedResult: HotspotLoginResult = {
    ok: true,
    loggedIn: false,
    url: 'http://10.0.0.1/login?username=999&var=callBack',
    domainValue: '2m/1',
    payload: null,
    routerError: 'invalid username or password',
    response: {
      ok: true,
      statusCode: 200,
      transport: 'android-bridge',
      body: '',
    },
  };
  const rejected = interpretDirectGetLoginOutcome(rejectedResult);
  assert.equal(rejected.decision, 'router-rejected');
  if (rejected.decision === 'router-rejected') {
    assert.equal(rejected.errorMessage, 'invalid username or password');
  }

  const loginFormResult: HotspotLoginResult = {
    ok: true,
    loggedIn: false,
    url: 'http://10.0.0.1/login?username=999&var=callBack',
    domainValue: '2m/1',
    payload: null,
    response: {
      ok: true,
      statusCode: 200,
      finalUrl: 'http://10.0.0.1/login',
      transport: 'android-bridge',
      body: '<html><body><form name="login" action="/login"><input name="username"/><input name="password"/></form></body></html>',
    },
  };
  assert.equal(interpretDirectGetLoginOutcome(loginFormResult).decision, 'fallback-auth');
});

test('shouldRetryPostLoginStatusConfirmation retries once only when unverified and no router error', () => {
  assert.equal(
    shouldRetryPostLoginStatusConfirmation({ verifiedLoggedIn: false, routerError: null }),
    true
  );
  assert.equal(
    shouldRetryPostLoginStatusConfirmation({ verifiedLoggedIn: false, routerError: '' }),
    true
  );
  assert.equal(
    shouldRetryPostLoginStatusConfirmation({ verifiedLoggedIn: true, routerError: null }),
    false
  );
  assert.equal(
    shouldRetryPostLoginStatusConfirmation({
      verifiedLoggedIn: false,
      routerError: 'no more sessions are allowed for user',
    }),
    false
  );
});

test('VoucherCommandDeck login button uses native touch-friendly button without Framer Motion whileTap cancellation', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/portal/VoucherCommandDeck.tsx'),
    'utf8'
  );
  const btnIdx = src.indexOf('data-testid="fingerprint-login-btn"');
  assert.ok(btnIdx !== -1, 'fingerprint-login-btn must exist');
  const snippet = src.slice(Math.max(0, btnIdx - 260), btnIdx + 360);
  assert.ok(snippet.includes('<button'), 'fingerprint-login-btn must be a native <button>');
  assert.equal(snippet.includes('<motion.button'), false);
  assert.ok(snippet.includes('touch-manipulation'));
});
