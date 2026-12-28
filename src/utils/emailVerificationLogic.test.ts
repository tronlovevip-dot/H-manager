import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmailVerificationActionCodeSettings,
  buildEmailVerificationSentMessage,
  computeResendCooldownRemainingSeconds,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  hasEmailVerifiedReturnParam,
  mapEmailVerificationErrorToArabic,
} from './emailVerificationLogic';
import {
  DEFAULT_PASSWORD_RESET_CONTINUE_URL,
  parseFirebaseActionUrl,
} from './passwordResetLogic';
import { shouldShowSplashScreen } from './splashScreenLogic';

test('buildEmailVerificationActionCodeSettings uses permanent HTTPS origin with emailVerified=1 and rejects preview/localhost URLs', () => {
  const def = buildEmailVerificationActionCodeSettings();
  assert.equal(def.url, `${DEFAULT_PASSWORD_RESET_CONTINUE_URL}?emailVerified=1`);
  assert.equal(def.handleCodeInApp, false);

  const rejectedRunApp = buildEmailVerificationActionCodeSettings(
    'https://ais-dev-demo.europe-west3.run.app/'
  );
  assert.equal(
    rejectedRunApp.url,
    `${DEFAULT_PASSWORD_RESET_CONTINUE_URL}?emailVerified=1`
  );

  const rejectedAsset = buildEmailVerificationActionCodeSettings(
    'https://appassets.androidplatform.net'
  );
  assert.equal(
    rejectedAsset.url,
    `${DEFAULT_PASSWORD_RESET_CONTINUE_URL}?emailVerified=1`
  );

  const custom = buildEmailVerificationActionCodeSettings(
    'https://portal.nitronet.ye/'
  );
  assert.equal(custom.url, 'https://portal.nitronet.ye?emailVerified=1');
});

test('computeResendCooldownRemainingSeconds enforces 60s window and handles invalid/expired timestamps safely', () => {
  const now = 1_700_000_060_000;
  assert.equal(computeResendCooldownRemainingSeconds(0, now), 0);
  assert.equal(computeResendCooldownRemainingSeconds(null, now), 0);
  assert.equal(computeResendCooldownRemainingSeconds(now + 5000, now), 0);
  assert.equal(
    computeResendCooldownRemainingSeconds(now - 10_000, now),
    Math.ceil((EMAIL_VERIFICATION_RESEND_COOLDOWN_MS - 10_000) / 1000)
  );
  assert.equal(computeResendCooldownRemainingSeconds(now - 59_100, now), 1);
  assert.equal(computeResendCooldownRemainingSeconds(now - 60_000, now), 0);
});

test('mapEmailVerificationErrorToArabic maps Firebase verification errors cleanly into Arabic with no raw English leaks', () => {
  const tooMany = mapEmailVerificationErrorToArabic({
    code: 'auth/too-many-requests',
  });
  assert.ok(tooMany.includes('Spam / Junk'));
  assert.ok(!tooMany.includes('Firebase: Error'));

  const expired = mapEmailVerificationErrorToArabic({
    code: 'auth/expired-action-code',
  });
  assert.ok(expired.includes('انتهت صلاحية'));

  const invalid = mapEmailVerificationErrorToArabic({
    code: 'auth/invalid-action-code',
  });
  assert.ok(invalid.includes('تحقق من التفعيل'));

  const netErr = mapEmailVerificationErrorToArabic({
    code: 'auth/network-request-failed',
  });
  assert.ok(netErr.includes('الإنترنت'));
});

test('buildEmailVerificationSentMessage includes recipient email and Spam/Junk guidance', () => {
  const initial = buildEmailVerificationSentMessage('user@example.com');
  assert.ok(initial.includes('user@example.com'));
  assert.ok(initial.includes('Spam / Junk'));

  const withGift = buildEmailVerificationSentMessage('user@example.com', {
    welcomeGiftDelivered: true,
  });
  assert.ok(withGift.includes('هديتك الترحيبية'));
  assert.ok(withGift.includes('Spam / Junk'));

  const resend = buildEmailVerificationSentMessage('user@example.com', {
    isResend: true,
  });
  assert.ok(resend.includes('إعادة إرسال'));
  assert.ok(resend.includes('Spam / Junk'));
});

test('parseFirebaseActionUrl and splashScreenLogic detect verifyEmail oobCode links and skip splash screen', () => {
  const parsed = parseFirebaseActionUrl(
    '?mode=verifyEmail&oobCode=VERIFY_CODE_123'
  );
  assert.equal(parsed.mode, 'verifyEmail');
  assert.equal(parsed.oobCode, 'VERIFY_CODE_123');
  assert.equal(parsed.isEmailVerificationAction, true);
  assert.equal(parsed.isPasswordResetAction, false);

  const missingCode = parseFirebaseActionUrl('?mode=verifyEmail');
  assert.equal(missingCode.isEmailVerificationAction, false);

  assert.equal(
    shouldShowSplashScreen({ hasEmailVerificationCode: true }),
    false
  );
  assert.equal(hasEmailVerifiedReturnParam('?emailVerified=1'), true);
  assert.equal(hasEmailVerifiedReturnParam('?foo=bar'), false);
});

test('Web and Android email verification contracts isolate signup send, render unverified feedback, handle verifyEmail links, and auto-check on return', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = process.cwd();

  const serviceTs = fs.readFileSync(
    path.join(root, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(serviceTs.includes('sendVerificationEmailWithFallback'));
  assert.ok(serviceTs.includes('applyEmailVerificationActionCode'));
  assert.ok(serviceTs.includes("status: 'already_verified'"));
  assert.ok(serviceTs.includes('mapEmailVerificationErrorToArabic'));
  assert.ok(serviceTs.includes('verificationEmailSent'));

  const profileTsx = fs.readFileSync(
    path.join(root, 'src/components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  const cardIdx = profileTsx.indexOf('data-testid="email-verification-card"');
  const fbIdx = profileTsx.indexOf('data-testid="email-verification-feedback"');
  assert.ok(cardIdx > 0 && fbIdx > cardIdx, 'Feedback banner must render inside the unverified email card');
  assert.ok(profileTsx.includes('resendCooldownSec'));

  const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(appTsx.includes('EmailVerificationActionView'));
  assert.ok(appTsx.includes('isEmailVerificationAction'));

  const authDomainTs = fs.readFileSync(
    path.join(root, 'src/state/useAuthDomain.ts'),
    'utf8'
  );
  assert.ok(authDomainTs.includes('checkCurrentEmailVerification'));
  assert.ok(authDomainTs.includes('hasEmailVerifiedReturnParam'));

  const authRepoKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/data/repository/AuthRepository.kt'),
    'utf8'
  );
  assert.ok(authRepoKt.includes('sendVerificationEmailWithFallback'));
  assert.ok(authRepoKt.includes('emailVerified=1'));
});

