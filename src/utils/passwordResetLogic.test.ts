import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPasswordResetActionCodeSettings,
  DEFAULT_PASSWORD_RESET_CONTINUE_URL,
  isContinueUriConfigError,
  parseFirebaseActionUrl,
} from './passwordResetLogic';

test('parseFirebaseActionUrl detects resetPassword oobCode and ignores non-reset URLs', () => {
  const validReset = parseFirebaseActionUrl(
    '?mode=resetPassword&oobCode=abc123XYZ&continueUrl=https%3A%2F%2Fnitronet.tronlovevip.workers.dev'
  );
  assert.equal(validReset.mode, 'resetPassword');
  assert.equal(validReset.oobCode, 'abc123XYZ');
  assert.equal(validReset.isPasswordResetAction, true);

  const missingCode = parseFirebaseActionUrl('?mode=resetPassword');
  assert.equal(missingCode.isPasswordResetAction, false);

  const verifyMode = parseFirebaseActionUrl('?mode=verifyEmail&oobCode=xyz');
  assert.equal(verifyMode.mode, 'verifyEmail');
  assert.equal(verifyMode.isPasswordResetAction, false);

  const empty = parseFirebaseActionUrl('');
  assert.equal(empty.mode, null);
  assert.equal(empty.isPasswordResetAction, false);
});

test('buildPasswordResetActionCodeSettings always uses a permanent HTTPS domain and rejects temporary preview origins', () => {
  const def = buildPasswordResetActionCodeSettings();
  assert.equal(def.url, DEFAULT_PASSWORD_RESET_CONTINUE_URL);
  assert.equal(def.handleCodeInApp, false);

  const rejectedRunApp = buildPasswordResetActionCodeSettings(
    'https://ais-pre-example.europe-west3.run.app/'
  );
  assert.equal(rejectedRunApp.url, DEFAULT_PASSWORD_RESET_CONTINUE_URL);

  const rejectedLocalhost = buildPasswordResetActionCodeSettings('https://localhost:3000');
  assert.equal(rejectedLocalhost.url, DEFAULT_PASSWORD_RESET_CONTINUE_URL);

  const customDomain = buildPasswordResetActionCodeSettings('https://portal.nitronet.ye/');
  assert.equal(customDomain.url, 'https://portal.nitronet.ye');
});

test('isContinueUriConfigError accurately identifies Firebase continue-URI config failures', () => {
  assert.equal(isContinueUriConfigError({ code: 'auth/unauthorized-continue-uri' }), true);
  assert.equal(isContinueUriConfigError({ code: 'auth/invalid-continue-uri' }), true);
  assert.equal(isContinueUriConfigError({ code: 'auth/user-not-found' }), false);
  assert.equal(isContinueUriConfigError({ code: 'auth/too-many-requests' }), false);
});
