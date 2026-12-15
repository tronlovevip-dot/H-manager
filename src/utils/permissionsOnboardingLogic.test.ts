import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { NativePermissionsStatus, StorageLike } from './androidBridge';
import {
  buildPermissionsChecklist,
  countGrantedPermissions,
  getNextPendingPermissionId,
  hasSeenFirstLaunchPermissions,
  markFirstLaunchPermissionsSeen,
  shouldAutoShowFirstLaunchPermissions,
} from './permissionsOnboardingLogic';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('permissions checklist prioritizes battery optimization, notifications, and usage access without camera', () => {
  const status: NativePermissionsStatus = {
    supported: true,
    sdkInt: 34,
    notificationsGranted: false,
    batteryOptimizationDisabled: false,
    usageAccessGranted: false,
    cameraGranted: false,
    allCriticalGranted: false,
    allGranted: false,
  };

  const list = buildPermissionsChecklist(status);
  assert.equal(list.length, 3);
  assert.deepEqual(
    list.map((item) => item.id),
    ['battery', 'notifications', 'usage_access']
  );
  assert.equal(list[0].required, true);
  assert.equal(getNextPendingPermissionId(status), 'battery');
  assert.deepEqual(countGrantedPermissions(status), {
    grantedCount: 0,
    totalCount: 3,
    criticalPendingCount: 3,
  });

  const partial: NativePermissionsStatus = {
    ...status,
    batteryOptimizationDisabled: true,
    notificationsGranted: true,
  };
  assert.equal(getNextPendingPermissionId(partial), 'usage_access');
  assert.deepEqual(countGrantedPermissions(partial), {
    grantedCount: 2,
    totalCount: 3,
    criticalPendingCount: 1,
  });

  const criticalGrantedWithoutCamera: NativePermissionsStatus = {
    ...status,
    batteryOptimizationDisabled: true,
    notificationsGranted: true,
    usageAccessGranted: true,
    cameraGranted: false,
    allCriticalGranted: true,
    allGranted: false,
  };
  assert.equal(getNextPendingPermissionId(criticalGrantedWithoutCamera), null);
  assert.equal(
    shouldAutoShowFirstLaunchPermissions({
      storage: createMemoryStorage(),
      status: criticalGrantedWithoutCamera,
      isNativeAndroid: true,
    }),
    false
  );
});

test('first-launch permissions modal shows once on fresh launch and stays closed once handled', () => {
  const storage = createMemoryStorage();
  const pendingStatus: NativePermissionsStatus = {
    supported: true,
    sdkInt: 34,
    notificationsGranted: false,
    batteryOptimizationDisabled: false,
    usageAccessGranted: false,
    cameraGranted: false,
    allCriticalGranted: false,
    allGranted: false,
  };

  assert.equal(hasSeenFirstLaunchPermissions(storage), false);
  assert.equal(
    shouldAutoShowFirstLaunchPermissions({
      storage,
      status: pendingStatus,
      isNativeAndroid: true,
    }),
    true
  );

  markFirstLaunchPermissionsSeen(storage);
  assert.equal(hasSeenFirstLaunchPermissions(storage), true);
  assert.equal(
    shouldAutoShowFirstLaunchPermissions({
      storage,
      status: pendingStatus,
      isNativeAndroid: true,
    }),
    false
  );
});

test('Android native layer declares REQUEST_IGNORE_BATTERY_OPTIMIZATIONS and routes settings intents', () => {
  const root = process.cwd();
  const manifest = fs.readFileSync(path.join(root, 'app/src/main/AndroidManifest.xml'), 'utf8');
  const systemBridge = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/utils/AndroidSystemBridge.kt'),
    'utf8'
  );
  const webBridge = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );

  assert.match(manifest, /android\.permission\.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  assert.match(systemBridge, /ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  assert.match(systemBridge, /ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS/);
  assert.match(systemBridge, /isIgnoringBatteryOptimizations/);
  assert.match(webBridge, /fun requestBatteryOptimizationExemption/);
  assert.match(webBridge, /fun getPermissionsStatusJson/);
  assert.match(mainActivity, /nitro:permissions-updated/);
});

test('mandatory post-signup permissions gate requires Usage Access + Notifications on Android only (battery recommended)', async () => {
  const mod = await import('./permissionsOnboardingLogic');
  const storage = createMemoryStorage();
  const baseStatus: NativePermissionsStatus = {
    supported: true,
    sdkInt: 34,
    notificationsGranted: false,
    batteryOptimizationDisabled: false,
    usageAccessGranted: false,
    cameraGranted: false,
    allCriticalGranted: false,
    allGranted: false,
  };

  const postSignupList = mod.buildPermissionsChecklist(baseStatus, {
    mandatoryPostSignup: true,
  });
  assert.deepEqual(
    postSignupList.map((item) => [item.id, item.required]),
    [
      ['usage_access', true],
      ['notifications', true],
      ['battery', false],
    ]
  );

  // Before signup pending marker -> not enforced
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: false,
      hasNativeAndroidBridge: true,
      status: baseStatus,
      storage,
    }),
    false
  );

  // Mark pending after registration -> strictly enforced on Android for non-admin
  mod.markPostSignupPermissionsPending('new_cust_1', storage);
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: false,
      hasNativeAndroidBridge: true,
      status: baseStatus,
      storage,
    }),
    true
  );

  // Never blocks Web browsers or Admin accounts
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: false,
      hasNativeAndroidBridge: false,
      status: { ...baseStatus, supported: false },
      storage,
    }),
    false
  );
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: true,
      hasNativeAndroidBridge: true,
      status: baseStatus,
      storage,
    }),
    false
  );

  // Only Usage Access granted -> still blocked (Notifications missing)
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: false,
      hasNativeAndroidBridge: true,
      status: { ...baseStatus, usageAccessGranted: true },
      storage,
    }),
    true
  );

  // Both Usage Access + Notifications granted (even with Battery still off) -> UNLOCKED!
  assert.equal(
    mod.shouldEnforceMandatoryPostSignupPermissions({
      uid: 'new_cust_1',
      isCloudAdmin: false,
      hasNativeAndroidBridge: true,
      status: {
        ...baseStatus,
        usageAccessGranted: true,
        notificationsGranted: true,
        batteryOptimizationDisabled: false,
      },
      storage,
    }),
    false
  );

  mod.markPostSignupPermissionsCompleted('new_cust_1', storage);
  assert.equal(mod.isPostSignupPermissionsPending('new_cust_1', storage), false);
});

