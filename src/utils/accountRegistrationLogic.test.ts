import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canManageVerifiedAccountDetails,
  shouldWriteDeviceRegistryOnSignup,
  shouldWriteUniquenessIndexEntry,
  validateAccountRegistrationInput,
  validateGoogleProfileCompletionInput,
  validateRegistrationEmail,
} from './accountRegistrationLogic';
import { mapFirebaseAuthErrorToArabic } from './nitroFeaturesLogic';

const ROOT = process.cwd();

test('validateRegistrationEmail rejects @nitro.local placeholder emails and malformed inputs', () => {
  assert.equal(validateRegistrationEmail('customer@gmail.com').valid, true);
  assert.equal(validateRegistrationEmail('  Customer@Example.COM ').normalized, 'customer@example.com');

  const localRes = validateRegistrationEmail('user123@nitro.local');
  assert.equal(localRes.valid, false);
  assert.match(localRes.error ?? '', /حقيقي|مؤقتاً/);

  const upperLocalRes = validateRegistrationEmail('USER@NITRO.LOCAL');
  assert.equal(upperLocalRes.valid, false);

  assert.equal(validateRegistrationEmail('').valid, false);
  assert.equal(validateRegistrationEmail('not-an-email').valid, false);
});

test('validateAccountRegistrationInput validates all fields and normalizes Arabic digits and spacing', () => {
  const ok = validateAccountRegistrationInput({
    fullName: '  أحمد   صالح  ',
    phone: '+967 ٧٧١٢٣٤٥٦٧',
    email: '  Ahmad@Gmail.com ',
    password: '  secret123 ',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.field, null);
  assert.deepEqual(ok.normalized, {
    fullName: 'أحمد صالح',
    phone: '771234567',
    email: 'ahmad@gmail.com',
    password: 'secret123',
  });

  const badName = validateAccountRegistrationInput({
    fullName: 'أ',
    phone: '771234567',
    email: 'a@b.com',
    password: 'password1',
  });
  assert.equal(badName.valid, false);
  assert.equal(badName.field, 'fullName');

  const badPhone = validateAccountRegistrationInput({
    fullName: 'أحمد علي',
    phone: '711234567',
    email: 'a@b.com',
    password: 'password1',
  });
  assert.equal(badPhone.valid, false);
  assert.equal(badPhone.field, 'phone');

  const badEmail = validateAccountRegistrationInput({
    fullName: 'أحمد علي',
    phone: '771234567',
    email: 'ghost@nitro.local',
    password: 'password1',
  });
  assert.equal(badEmail.valid, false);
  assert.equal(badEmail.field, 'email');

  const badPass = validateAccountRegistrationInput({
    fullName: 'أحمد علي',
    phone: '771234567',
    email: 'a@b.com',
    password: '123',
  });
  assert.equal(badPass.valid, false);
  assert.equal(badPass.field, 'password');
});

test('validateGoogleProfileCompletionInput validates name, Yemen phone, and real email', () => {
  const ok = validateGoogleProfileCompletionInput({
    fullName: 'خالد محمد',
    phone: '00967771234567',
    email: 'khaled@gmail.com',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized.phone, '771234567');

  const placeholderEmail = validateGoogleProfileCompletionInput({
    fullName: 'خالد محمد',
    phone: '771234567',
    email: 'khaled@nitro.local',
  });
  assert.equal(placeholderEmail.valid, false);
  assert.equal(placeholderEmail.field, 'email');
});

test('shouldWriteDeviceRegistryOnSignup prevents overwriting an already-ACTIVE device record on retry', () => {
  const hash = 'a'.repeat(64);
  assert.equal(shouldWriteDeviceRegistryOnSignup(null, 'uid_1'), true);
  assert.equal(
    shouldWriteDeviceRegistryOnSignup(
      {
        deviceHash: hash,
        activeUid: null,
        status: 'RELEASED',
        welcomeGiftClaimed: true,
        lastDeletedUid: 'old_uid',
        updatedAtMillis: 1000,
      },
      'uid_1'
    ),
    true
  );
  assert.equal(
    shouldWriteDeviceRegistryOnSignup(
      {
        deviceHash: hash,
        activeUid: null,
        status: 'ACTIVE',
        welcomeGiftClaimed: false,
        lastDeletedUid: null,
        updatedAtMillis: 1000,
      },
      'uid_1'
    ),
    true
  );
  assert.equal(
    shouldWriteDeviceRegistryOnSignup(
      {
        deviceHash: hash,
        activeUid: 'uid_1',
        status: 'ACTIVE',
        welcomeGiftClaimed: false,
        lastDeletedUid: null,
        updatedAtMillis: 1000,
      },
      'uid_1'
    ),
    false
  );
  assert.equal(
    shouldWriteDeviceRegistryOnSignup(
      {
        deviceHash: hash,
        activeUid: 'other_uid',
        status: 'ACTIVE',
        welcomeGiftClaimed: false,
        lastDeletedUid: null,
        updatedAtMillis: 1000,
      },
      'uid_1'
    ),
    false
  );
});

test('shouldWriteUniquenessIndexEntry skips writes when doc already exists', () => {
  assert.equal(
    shouldWriteUniquenessIndexEntry({ exists: false, ownerUid: null, currentUid: 'u1' }),
    true
  );
  assert.equal(
    shouldWriteUniquenessIndexEntry({ exists: true, ownerUid: 'u1', currentUid: 'u1' }),
    false
  );
  assert.equal(
    shouldWriteUniquenessIndexEntry({ exists: true, ownerUid: 'u2', currentUid: 'u1' }),
    false
  );
  assert.equal(
    shouldWriteUniquenessIndexEntry({ exists: false, ownerUid: null, currentUid: '' }),
    false
  );
});

test('canManageVerifiedAccountDetails only permits editing for verified complete accounts', () => {
  assert.equal(canManageVerifiedAccountDetails('verified', false), true);
  assert.equal(canManageVerifiedAccountDetails('verified', true), false);
  assert.equal(canManageVerifiedAccountDetails('unverified', false), false);
  assert.equal(canManageVerifiedAccountDetails('loading', false), false);
  assert.equal(canManageVerifiedAccountDetails('unauthenticated', false), false);
});

test('mapFirebaseAuthErrorToArabic maps Firestore codes and offline errors to clean Arabic', () => {
  const permDenied = mapFirebaseAuthErrorToArabic({ code: 'permission-denied' });
  assert.match(permDenied, /تعذر إتمام العملية/);
  assert.doesNotMatch(permDenied, /permission-denied/i);

  const unavailable = mapFirebaseAuthErrorToArabic({ code: 'unavailable' });
  assert.match(unavailable, /الإنترنت|الخادم/);

  const offlineErr = mapFirebaseAuthErrorToArabic(
    new Error('Failed to get document because the client is offline.')
  );
  assert.match(offlineErr, /الإنترنت/);
  assert.doesNotMatch(offlineErr, /offline/i);

  const rawEnglish = mapFirebaseAuthErrorToArabic(
    new Error('Missing or insufficient permissions.'),
    'تعذر إنشاء الحساب'
  );
  assert.match(rawEnglish, /تعذر إتمام العملية/);
  assert.doesNotMatch(rawEnglish, /Missing or insufficient/i);
});

test('account creation security & resilience contracts stay wired across Web, Android, and Firestore rules', () => {
  const webSvc = fs.readFileSync(
    path.join(ROOT, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.match(webSvc, /strictServer:\s*true/);
  assert.match(webSvc, /shouldWriteDeviceRegistryOnSignup/);
  assert.match(webSvc, /shouldWriteUniquenessIndexEntry/);
  assert.match(webSvc, /validateAccountRegistrationInput/);
  assert.match(webSvc, /validateGoogleProfileCompletionInput/);

  const authView = fs.readFileSync(
    path.join(ROOT, 'src/components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.match(authView, /canManageVerifiedAccountDetails/);
  assert.match(authView, /validateAccountRegistrationInput/);
  assert.match(authView, /showRegisterPassword/);

  const androidRepo = fs.readFileSync(
    path.join(
      ROOT,
      'app/src/main/java/com/nitro/hotspot/data/repository/AuthRepository.kt'
    ),
    'utf8'
  );
  assert.match(androidRepo, /@nitro\.local/);
  assert.match(androidRepo, /createdUser\.getIdToken\(true\)\.await\(\)/);

  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.match(
    rules,
    /existing\(\)\.status == 'RELEASED' \|\| existing\(\)\.active_uid == ''/
  );
});
