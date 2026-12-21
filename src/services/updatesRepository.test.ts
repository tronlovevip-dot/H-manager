import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDemoOtaController,
  readDemoOtaState,
} from './updatesRepository';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

const SHA_V1 = '1'.repeat(64);
const SHA_V2 = '2'.repeat(64);
const SHA_V3 = '3'.repeat(64);

test('full OTA lifecycle: pending -> publish -> rollback (new higher version) -> edit comment -> reject -> safe delete', () => {
  const storage = createMemoryStorage();
  const repo = createDemoOtaController(storage);

  // 1. Create pending v1 and approve/publish
  const pending1 = repo.createPendingUpdate(
    {
      versionName: '1.0.1',
      zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.1.zip',
      sha256: SHA_V1,
      minNativeVersionCode: 1,
      comment: 'الإصدار المستقر الأول',
      mandatory: true,
    },
    1_700_000_001_000
  );
  assert.equal(pending1.status, 'pending');
  assert.equal(pending1.deploymentVersion, 1);

  const pub1 = repo.approveAndPublishUpdate(pending1.id, undefined, 1_700_000_002_000);
  assert.equal(pub1.record.status, 'published');
  assert.equal(pub1.activeUpdate.activeUpdateId, pending1.id);
  assert.equal(pub1.activeUpdate.deploymentVersion, 1);

  // 2. Create pending v2 and publish
  const pending2 = repo.createPendingUpdate(
    {
      versionName: '1.0.2',
      zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.2.zip',
      sha256: SHA_V2,
      minNativeVersionCode: 1,
      apkUrl: 'https://cdn.nitro5gnet.example/apk/v1.apk',
      comment: 'إصدار فيه خطأ غير متوقع',
      mandatory: true,
    },
    1_700_000_003_000
  );
  assert.equal(pending2.deploymentVersion, 2);

  const pub2 = repo.approveAndPublishUpdate(pending2.id, undefined, 1_700_000_004_000);
  assert.equal(pub2.activeUpdate.activeUpdateId, pending2.id);
  assert.equal(pub2.activeUpdate.deploymentVersion, 2);

  // 3. Create pending v3 and reject it
  const pending3 = repo.createPendingUpdate(
    {
      versionName: '1.0.3-beta',
      zipUrl: 'https://cdn.nitro5gnet.example/ota/v1.0.3-beta.zip',
      sha256: SHA_V3,
      minNativeVersionCode: 1,
      comment: 'نسخة تجريبية',
      mandatory: false,
    },
    1_700_000_005_000
  );
  assert.equal(pending3.deploymentVersion, 3);
  const rejected3 = repo.rejectPendingUpdate(
    pending3.id,
    'تم الرفض لعدم اجتياز الاختبار',
    1_700_000_006_000
  );
  assert.equal(rejected3.status, 'rejected');

  // Cannot reject already published record
  assert.throws(() => repo.rejectPendingUpdate(pending2.id));

  // 4. Safe Rollback to v1 MUST create a NEW record with deploymentVersion = 4 (> 3!)
  //    pointing to v1's exact zipUrl & sha256 while preserving full history.
  const rb = repo.rollbackToUpdate(
    pending1.id,
    { comment: 'تراجع فوري إلى النسخة المستقرة 1.0.1' },
    1_700_000_007_000
  );
  assert.notEqual(rb.record.id, pending1.id);
  assert.equal(rb.record.deploymentVersion, 4);
  assert.equal(rb.record.zipUrl, pending1.zipUrl);
  assert.equal(rb.record.sha256, pending1.sha256);
  assert.equal(rb.record.status, 'published');
  assert.equal(rb.record.rollbackFromId, pending1.id);
  assert.equal(rb.record.rollbackFromDeploymentVersion, 1);

  assert.equal(rb.activeUpdate.activeUpdateId, rb.record.id);
  assert.equal(rb.activeUpdate.deploymentVersion, 4);
  assert.equal(rb.activeUpdate.highestDeploymentVersion, 4);

  // Verify history is completely intact (4 documents: v1, v2, v3-rejected, v4-rollback)
  const afterRbState = readDemoOtaState(storage);
  assert.equal(afterRbState.updates.length, 4);
  assert.ok(afterRbState.updates.some((u) => u.id === pending1.id && u.deploymentVersion === 1));

  // 5. Update active comment syncs both config/active_update and linked active doc
  const updatedActive = repo.updateActiveUpdateComment(
    'تحديث مستقر ومعتمد — يرجى التحديث الآن',
    1_700_000_008_000
  );
  assert.equal(updatedActive.comment, 'تحديث مستقر ومعتمد — يرجى التحديث الآن');
  const syncedLinked = readDemoOtaState(storage).updates.find((u) => u.id === rb.record.id);
  assert.equal(syncedLinked?.comment, 'تحديث مستقر ومعتمد — يرجى التحديث الآن');

  // 5b. Toggle mandatory flag false -> true syncs both config/active_update and linked active doc
  const disabledMandatory = repo.updateActiveUpdateMandatory(false, 1_700_000_008_500);
  assert.equal(disabledMandatory.mandatory, false);
  const linkedAfterDisable = readDemoOtaState(storage).updates.find((u) => u.id === rb.record.id);
  assert.equal(linkedAfterDisable?.mandatory, false);
  assert.equal(readDemoOtaState(storage).activeUpdate?.mandatory, false);

  const enabledMandatory = repo.updateActiveUpdateMandatory(true, 1_700_000_008_800);
  assert.equal(enabledMandatory.mandatory, true);
  const linkedAfterEnable = readDemoOtaState(storage).updates.find((u) => u.id === rb.record.id);
  assert.equal(linkedAfterEnable?.mandatory, true);
  assert.equal(readDemoOtaState(storage).activeUpdate?.mandatory, true);

  // 6. Deleting the ACTIVE update MUST be strictly blocked
  assert.throws(() => repo.deleteInactiveUpdate(rb.record.id));

  // 7. Deleting an INACTIVE update (rejected v3 and old v2) succeeds cleanly
  repo.deleteInactiveUpdate(pending3.id);
  repo.deleteInactiveUpdate(pending2.id);
  const finalState = readDemoOtaState(storage);
  assert.equal(finalState.updates.length, 2);
  assert.equal(finalState.activeUpdate?.activeUpdateId, rb.record.id);
});
