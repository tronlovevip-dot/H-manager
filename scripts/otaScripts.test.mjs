import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertMatchingFirebaseProject,
  computeNextMonotonicDeploymentVersion,
  parseServiceAccountInput,
  validateRegistrationEnv,
} from './register-ota-update.mjs';
import {
  buildUpdatedAdminClaims,
  parseSetAdminArgs,
} from './set-admin.js';

const VALID_SA = JSON.stringify({
  type: 'service_account',
  project_id: 'demo-project',
  client_email: 'ci@demo-project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
});

test('parseServiceAccountInput accepts raw JSON and base64-encoded JSON and rejects missing fields', () => {
  const fromRaw = parseServiceAccountInput(VALID_SA);
  assert.equal(fromRaw.project_id, 'demo-project');

  const fromB64 = parseServiceAccountInput(
    Buffer.from(VALID_SA, 'utf8').toString('base64')
  );
  assert.equal(fromB64.client_email, 'ci@demo-project.iam.gserviceaccount.com');

  assert.throws(() => parseServiceAccountInput(''), /Missing FIREBASE_SERVICE_ACCOUNT/);
  assert.throws(() => parseServiceAccountInput('{"project_id":"only"}'), /missing required fields/);
});

test('validateRegistrationEnv enforces HTTPS URLs, 64-hex SHA-256, and positive minNativeVersionCode', () => {
  const valid = validateRegistrationEnv({
    OTA_VERSION_NAME: '1.2.3+45',
    OTA_ZIP_URL: 'https://github.com/org/repo/releases/download/ota-v1/update.zip',
    OTA_SHA256: 'A'.repeat(64),
    OTA_MIN_NATIVE_VERSION_CODE: '2',
    OTA_APK_URL: 'https://github.com/org/repo/releases/download/ota-v1/app-update.apk',
    OTA_COMMENT: 'إصدار تجريبي',
  });
  assert.equal(valid.sha256, 'a'.repeat(64));
  assert.equal(valid.minNativeVersionCode, 2);
  assert.equal(valid.mandatory, true);
  assert.ok(valid.apkUrl?.startsWith('https://'));

  assert.throws(
    () =>
      validateRegistrationEnv({
        OTA_VERSION_NAME: '1.0.0',
        OTA_ZIP_URL: 'http://insecure.example.com/update.zip',
        OTA_SHA256: 'a'.repeat(64),
        OTA_MIN_NATIVE_VERSION_CODE: '1',
      }),
    /Invalid OTA_ZIP_URL/
  );

  assert.throws(
    () =>
      validateRegistrationEnv({
        OTA_VERSION_NAME: '1.0.0',
        OTA_ZIP_URL: 'https://example.com/update.zip',
        OTA_SHA256: 'not-a-sha',
        OTA_MIN_NATIVE_VERSION_CODE: '1',
      }),
    /Invalid OTA_SHA256/
  );

  assert.throws(
    () =>
      validateRegistrationEnv({
        OTA_VERSION_NAME: '1.0.0',
        OTA_ZIP_URL: 'https://example.com/update.zip',
        OTA_SHA256: 'a'.repeat(64),
        OTA_MIN_NATIVE_VERSION_CODE: '0',
      }),
    /Invalid OTA_MIN_NATIVE_VERSION_CODE/
  );
});

test('computeNextMonotonicDeploymentVersion stays strictly above both updates max and active high-water mark', () => {
  assert.equal(computeNextMonotonicDeploymentVersion(0, null), 1);
  assert.equal(
    computeNextMonotonicDeploymentVersion(4, {
      deploymentVersion: 3,
      highestDeploymentVersion: 7,
    }),
    8
  );
  assert.equal(
    computeNextMonotonicDeploymentVersion(9, {
      deploymentVersion: 6,
      highestDeploymentVersion: 6,
    }),
    10
  );
});

test('parseSetAdminArgs and buildUpdatedAdminClaims validate CLI flags and preserve existing claims', () => {
  const parsed = parseSetAdminArgs(['--email=owner@nitro.net']);
  assert.equal(parsed.email, 'owner@nitro.net');
  assert.equal(parsed.uid, null);
  assert.equal(parsed.revoke, false);

  assert.throws(() => parseSetAdminArgs([]), /Specify either --email/);
  assert.throws(
    () => parseSetAdminArgs(['--email=a@b.com', '--uid=123']),
    /only one of --email or --uid/
  );

  const granted = buildUpdatedAdminClaims({ tier: 'founder' }, false);
  assert.deepEqual(granted, { tier: 'founder', admin: true });

  const revoked = buildUpdatedAdminClaims(granted, true);
  assert.deepEqual(revoked, { tier: 'founder' });
});

test('assertMatchingFirebaseProject catches mismatched Service Account project_id early', () => {
  const sa = parseServiceAccountInput(VALID_SA);
  assert.equal(assertMatchingFirebaseProject(sa, 'demo-project'), 'demo-project');
  assert.throws(
    () => assertMatchingFirebaseProject(sa, 'speedy-surf-98spf'),
    /belongs to project "demo-project".*Firebase project "speedy-surf-98spf"/
  );
  assert.equal(
    assertMatchingFirebaseProject(sa, 'speedy-surf-98spf', { ALLOW_CROSS_PROJECT_SA: 'true' }),
    'speedy-surf-98spf'
  );
});

