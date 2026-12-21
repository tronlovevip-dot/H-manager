import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActiveOtaUpdateConfig, OtaUpdateRecord } from '../types/ota';
import {
  buildSafeRollbackArtifacts,
  canApproveAndPublishOtaUpdate,
  canDeleteOtaUpdate,
  canRejectOtaUpdate,
  canRollbackToOtaUpdate,
  computeNextDeploymentVersion,
  evaluateOtaClientDecision,
  isOtaLocalDemoModeAllowed,
  resolveMandatoryUpdateGatePolicy,
  sortOtaUpdatesNewestFirst,
  validateOtaComment,
  validateOtaUpdatePayload,
} from './otaLogic';

const VALID_SHA256_V1 = 'a'.repeat(64);
const VALID_SHA256_V2 = 'b'.repeat(64);

function makeRecord(overrides: Partial<OtaUpdateRecord> = {}): OtaUpdateRecord {
  return {
    id: 'ota_v1_1700000000000_abcd',
    deploymentVersion: 1,
    versionName: '1.0.1',
    zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.1.zip',
    sha256: VALID_SHA256_V1,
    minNativeVersionCode: 1,
    comment: 'إصدار مستقر أولي',
    mandatory: true,
    status: 'published',
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeActiveConfig(
  overrides: Partial<ActiveOtaUpdateConfig> = {}
): ActiveOtaUpdateConfig {
  return {
    activeUpdateId: 'ota_v2_1700000010000_efgh',
    deploymentVersion: 2,
    highestDeploymentVersion: 2,
    versionName: '1.0.2',
    zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.2.zip',
    sha256: VALID_SHA256_V2,
    minNativeVersionCode: 1,
    comment: 'إصدار ثاني',
    mandatory: true,
    createdAt: 1_700_000_010_000,
    updatedAt: 1_700_000_010_000,
    ...overrides,
  };
}

test('PROD guard strictly forbids Local Demo Mode in production builds', () => {
  assert.equal(isOtaLocalDemoModeAllowed(true, true), false);
  assert.equal(isOtaLocalDemoModeAllowed(true, false), false);
  assert.equal(isOtaLocalDemoModeAllowed(false, false), false);
  assert.equal(isOtaLocalDemoModeAllowed(false, true), true);
});

test('validateOtaUpdatePayload accepts valid OTA payload with optional apkUrl', () => {
  const res = validateOtaUpdatePayload({
    id: 'ota_v3_1700000020000_1234',
    deploymentVersion: 3,
    versionName: '1.2.0',
    zipUrl: 'https://releases.nitro5gnet.example/bundles/v1.2.0.zip',
    sha256: VALID_SHA256_V1.toUpperCase(),
    minNativeVersionCode: 2,
    apkUrl: 'https://releases.nitro5gnet.example/apk/nitro-v2.apk',
    comment: 'تحديث أمني إجباري',
    mandatory: true,
  });

  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
});

test('validateOtaUpdatePayload rejects insecure URLs, invalid sha256, and non-positive version codes', () => {
  const res = validateOtaUpdatePayload({
    deploymentVersion: 0,
    versionName: '',
    zipUrl: 'http://insecure.example/bundle.zip',
    sha256: 'not-a-sha256',
    minNativeVersionCode: 0,
    apkUrl: 'javascript:alert(1)',
    comment: 'x'.repeat(501),
    mandatory: true,
  });

  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 6);
});

test('computeNextDeploymentVersion stays strictly higher than all historical records and high-water mark', () => {
  const records = [
    makeRecord({ id: 'r1', deploymentVersion: 1 }),
    makeRecord({ id: 'r2', deploymentVersion: 4 }),
  ];
  const activeWithHigherWatermark = makeActiveConfig({
    deploymentVersion: 4,
    highestDeploymentVersion: 7,
  });

  assert.equal(computeNextDeploymentVersion(records, null), 5);
  assert.equal(computeNextDeploymentVersion(records, activeWithHigherWatermark), 8);
  assert.equal(computeNextDeploymentVersion([], null), 1);
});

test('buildSafeRollbackArtifacts mints a NEW record with strictly higher deploymentVersion preserving zipUrl and sha256', () => {
  const stableV1 = makeRecord({
    id: 'ota_v1_stable',
    deploymentVersion: 1,
    versionName: '1.0.1',
    zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.1.zip',
    sha256: VALID_SHA256_V1,
    minNativeVersionCode: 1,
    apkUrl: 'https://cdn.nitro5gnet.example/apk/v1.apk',
    mandatory: true,
  });

  const { newRecord, nextActiveConfig } = buildSafeRollbackArtifacts({
    newId: 'rb_v5_1700000099999_ab12',
    stableTarget: stableV1,
    nextDeploymentVersion: 5,
    nowMillis: 1_700_000_099_999,
    actorUid: 'admin_mt_uid',
  });

  assert.equal(newRecord.id, 'rb_v5_1700000099999_ab12');
  assert.notEqual(newRecord.id, stableV1.id);
  assert.equal(newRecord.deploymentVersion, 5);
  assert.equal(newRecord.zipUrl, stableV1.zipUrl);
  assert.equal(newRecord.sha256, stableV1.sha256);
  assert.equal(newRecord.minNativeVersionCode, stableV1.minNativeVersionCode);
  assert.equal(newRecord.apkUrl, stableV1.apkUrl);
  assert.equal(newRecord.versionName, stableV1.versionName);
  assert.equal(newRecord.status, 'published');
  assert.equal(newRecord.rollbackFromId, stableV1.id);
  assert.equal(newRecord.rollbackFromDeploymentVersion, 1);

  assert.equal(nextActiveConfig.activeUpdateId, newRecord.id);
  assert.equal(nextActiveConfig.deploymentVersion, 5);
  assert.equal(nextActiveConfig.highestDeploymentVersion, 5);
  assert.equal(nextActiveConfig.zipUrl, stableV1.zipUrl);
  assert.equal(nextActiveConfig.sha256, stableV1.sha256);
});

test('buildSafeRollbackArtifacts throws if nextDeploymentVersion is not strictly greater than target', () => {
  const stableV3 = makeRecord({ deploymentVersion: 3 });
  assert.throws(() =>
    buildSafeRollbackArtifacts({
      newId: 'rb_v3_bad',
      stableTarget: stableV3,
      nextDeploymentVersion: 3,
      nowMillis: Date.now(),
    })
  );
});

test('lifecycle guards enforce pending-only publish/reject, published-only rollback, and block active delete', () => {
  const active = makeActiveConfig({ activeUpdateId: 'ota_v2_active', deploymentVersion: 2 });
  const pendingRec = makeRecord({ id: 'ota_v3_pending', deploymentVersion: 3, status: 'pending' });
  const publishedOld = makeRecord({ id: 'ota_v1_stable', deploymentVersion: 1, status: 'published' });
  const publishedActive = makeRecord({ id: 'ota_v2_active', deploymentVersion: 2, status: 'published' });
  const rejectedRec = makeRecord({ id: 'ota_v4_rejected', deploymentVersion: 4, status: 'rejected' });

  // Publish guard
  assert.equal(canApproveAndPublishOtaUpdate(pendingRec).allowed, true);
  assert.equal(canApproveAndPublishOtaUpdate(publishedOld).allowed, false);
  assert.equal(canApproveAndPublishOtaUpdate(rejectedRec).allowed, false);

  // Reject guard
  assert.equal(canRejectOtaUpdate(pendingRec, active).allowed, true);
  assert.equal(canRejectOtaUpdate(publishedOld, active).allowed, false);
  assert.equal(canRejectOtaUpdate(publishedActive, active).allowed, false);
  assert.equal(canRejectOtaUpdate(rejectedRec, active).allowed, false);

  // Rollback guard
  assert.equal(canRollbackToOtaUpdate(publishedOld, active).allowed, true);
  assert.equal(canRollbackToOtaUpdate(publishedActive, active).allowed, false);
  assert.equal(canRollbackToOtaUpdate(pendingRec, active).allowed, false);
  assert.equal(canRollbackToOtaUpdate(rejectedRec, active).allowed, false);

  // Delete guard
  assert.equal(canDeleteOtaUpdate('ota_v2_active', active).allowed, false);
  assert.equal(canDeleteOtaUpdate('ota_v1_stable', active).allowed, true);
  assert.equal(canDeleteOtaUpdate('ota_v3_pending', active).allowed, true);
  assert.equal(canDeleteOtaUpdate('ota_v4_rejected', active).allowed, true);
});

test('evaluateOtaClientDecision strictly separates deploymentVersion from nativeVersionCode', () => {
  const active = makeActiveConfig({
    deploymentVersion: 5,
    minNativeVersionCode: 2,
    apkUrl: 'https://cdn.nitro5gnet.example/apk/v2.apk',
    mandatory: true,
  });

  // Old native Android app (versionCode 1 < minNativeVersionCode 2) => must upgrade APK even if deploymentVersion is high
  const nativeTooOld = evaluateOtaClientDecision(
    { deploymentVersion: 10, nativeVersionCode: 1 },
    active
  );
  assert.equal(nativeTooOld.action, 'NATIVE_APK_UPDATE_REQUIRED');
  if (nativeTooOld.action === 'NATIVE_APK_UPDATE_REQUIRED') {
    assert.equal(nativeTooOld.hasApkUrl, true);
    assert.equal(nativeTooOld.mandatory, true);
  }

  // Compatible native Android app (versionCode 2 >= 2) with older web deployment (3 < 5) => OTA ZIP bundle update
  const needsOta = evaluateOtaClientDecision(
    { deploymentVersion: 3, nativeVersionCode: 2 },
    active
  );
  assert.equal(needsOta.action, 'OTA_WEB_BUNDLE_UPDATE');

  // Already on latest deployment (5 >= 5) and compatible native code => UP_TO_DATE
  const upToDate = evaluateOtaClientDecision(
    { deploymentVersion: 5, nativeVersionCode: 2 },
    active
  );
  assert.equal(upToDate.action, 'UP_TO_DATE');
});

test('validateOtaComment and sortOtaUpdatesNewestFirst handle edge cases cleanly', () => {
  assert.equal(validateOtaComment('   ').valid, false);
  assert.equal(validateOtaComment('إصلاح عاجل لواجهة الدفع').valid, true);

  const sorted = sortOtaUpdatesNewestFirst([
    makeRecord({ id: 'a', deploymentVersion: 2, createdAt: 100 }),
    makeRecord({ id: 'b', deploymentVersion: 5, createdAt: 50 }),
    makeRecord({ id: 'c', deploymentVersion: 3, createdAt: 200 }),
  ]);
  assert.deepEqual(
    sorted.map((r) => r.id),
    ['b', 'c', 'a']
  );
});

test('resolveMandatoryUpdateGatePolicy hides updates on Web and shows them safely on AndroidBridge hosts', () => {
  const activeWithApk = makeActiveConfig({
    deploymentVersion: 5,
    minNativeVersionCode: 1,
    apkUrl: 'https://cdn.nitro5gnet.example/apk/v5.apk',
    mandatory: true,
  });
  const otaDecision = evaluateOtaClientDecision(
    { deploymentVersion: 0, nativeVersionCode: 1 },
    activeWithApk
  );

  // 1. Plain Web browser: NEVER checks or blocks
  const webPolicy = resolveMandatoryUpdateGatePolicy({
    hasAutomatedOtaEngine: false,
    hasNativeAndroidHostBridge: false,
    decision: otaDecision,
    activeApkUrl: activeWithApk.apkUrl,
  });
  assert.equal(webPolicy.canCheckForUpdates, false);
  assert.equal(webPolicy.isGateVisible, false);
  assert.equal(webPolicy.mode, 'hidden');

  // 2. AndroidBridge WebView host with HTTPS apkUrl: shows gate with external APK upgrade action
  const androidWithApk = resolveMandatoryUpdateGatePolicy({
    hasAutomatedOtaEngine: false,
    hasNativeAndroidHostBridge: true,
    decision: otaDecision,
    activeApkUrl: activeWithApk.apkUrl,
  });
  assert.equal(androidWithApk.canCheckForUpdates, true);
  assert.equal(androidWithApk.shouldRunBootGuard, false);
  assert.equal(androidWithApk.isGateVisible, true);
  assert.equal(androidWithApk.mode, 'apk_external');

  // 3. AndroidBridge WebView host WITHOUT apkUrl: still displays gate with clear missing-APK notice
  const androidWithoutApk = resolveMandatoryUpdateGatePolicy({
    hasAutomatedOtaEngine: false,
    hasNativeAndroidHostBridge: true,
    decision: otaDecision,
    activeApkUrl: undefined,
  });
  assert.equal(androidWithoutApk.isGateVisible, true);
  assert.equal(androidWithoutApk.mode, 'apk_missing_notice');

  // 4. Optional update (mandatory: false): hidden everywhere
  const optionalDecision = evaluateOtaClientDecision(
    { deploymentVersion: 0, nativeVersionCode: 1 },
    { ...activeWithApk, mandatory: false }
  );
  const androidOptional = resolveMandatoryUpdateGatePolicy({
    hasAutomatedOtaEngine: false,
    hasNativeAndroidHostBridge: true,
    decision: optionalDecision,
    activeApkUrl: activeWithApk.apkUrl,
  });
  assert.equal(androidOptional.isGateVisible, false);
  assert.equal(androidOptional.mode, 'hidden');

  // 5. Automated OTA engine host (NativeUpdater / Capacitor): uses ota_auto + boot guard
  const autoHost = resolveMandatoryUpdateGatePolicy({
    hasAutomatedOtaEngine: true,
    hasNativeAndroidHostBridge: false,
    decision: otaDecision,
    activeApkUrl: activeWithApk.apkUrl,
  });
  assert.equal(autoHost.shouldRunBootGuard, true);
  assert.equal(autoHost.isGateVisible, true);
  assert.equal(autoHost.mode, 'ota_auto');
});
