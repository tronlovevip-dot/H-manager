import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVpnTogglePlan,
  isPackageBlockableForVpn,
  normalizeBlockedPackages,
  resolveAppControlStatus,
  shouldAutoStopVpn,
} from './firewallLogic.ts';

test('isPackageBlockableForVpn allows user packages and rejects system, virtual, and self packages', () => {
  assert.equal(isPackageBlockableForVpn('com.whatsapp'), true);
  assert.equal(isPackageBlockableForVpn('com.google.android.youtube'), true);
  assert.equal(isPackageBlockableForVpn('android'), false);
  assert.equal(isPackageBlockableForVpn('android.tethering'), false);
  assert.equal(isPackageBlockableForVpn('android.removed'), false);
  assert.equal(isPackageBlockableForVpn('unknown.package'), false);
  assert.equal(isPackageBlockableForVpn('uid.1000'), false);
  assert.equal(isPackageBlockableForVpn('com.nitro.hotspot'), false);
  assert.equal(isPackageBlockableForVpn('com.nitro.hotspot.dnaoop'), false);
  assert.equal(isPackageBlockableForVpn(''), false);
  assert.equal(isPackageBlockableForVpn('invalid package'), false);
});

test('normalizeBlockedPackages deduplicates, trims, and sorts package names', () => {
  assert.deepEqual(
    normalizeBlockedPackages([' com.whatsapp ', 'com.android.chrome', 'com.whatsapp', 'bad pkg']),
    ['com.android.chrome', 'com.whatsapp']
  );
});

test('computeVpnTogglePlan checks consent, third-party VPN conflict, and auto-stop when empty', () => {
  const enablePlan = computeVpnTogglePlan({
    snapshot: {
      supported: true,
      vpnPermissionGranted: false,
      vpnActive: false,
      anotherVpnActive: true,
      blockedPackages: [],
      blockedCount: 0,
      lastUpdatedMillis: 0,
      osBackgroundRestrictionSupported: true,
    },
    packageName: 'com.zhiliaoapp.musically',
    block: true,
  });
  assert.deepEqual(enablePlan.nextBlockedPackages, ['com.zhiliaoapp.musically']);
  assert.equal(enablePlan.requiresVpnConsent, true);
  assert.equal(enablePlan.requiresReplaceWarning, true);
  assert.equal(enablePlan.willStopVpnWhenEmpty, false);

  const disableLastPlan = computeVpnTogglePlan({
    snapshot: {
      supported: true,
      vpnPermissionGranted: true,
      vpnActive: true,
      anotherVpnActive: false,
      blockedPackages: ['com.zhiliaoapp.musically'],
      blockedCount: 1,
      lastUpdatedMillis: 0,
      osBackgroundRestrictionSupported: true,
    },
    packageName: 'com.zhiliaoapp.musically',
    block: false,
  });
  assert.deepEqual(disableLastPlan.nextBlockedPackages, []);
  assert.equal(disableLastPlan.willStopVpnWhenEmpty, true);
  assert.equal(
    shouldAutoStopVpn({
      supported: true,
      vpnPermissionGranted: true,
      vpnActive: true,
      anotherVpnActive: false,
      blockedPackages: [],
      blockedCount: 0,
      lastUpdatedMillis: 0,
      osBackgroundRestrictionSupported: true,
    }),
    true
  );
});

test('resolveAppControlStatus cleanly separates VPN block from OS background restriction', () => {
  assert.equal(
    resolveAppControlStatus({
      packageName: 'com.whatsapp',
      blockedPackages: ['com.whatsapp'],
      isBackgroundRestrictedSystem: false,
    }),
    'vpn-blocked'
  );
  assert.equal(
    resolveAppControlStatus({
      packageName: 'com.android.chrome',
      blockedPackages: [],
      isBackgroundRestrictedSystem: true,
    }),
    'background-restricted-system'
  );
  assert.equal(
    resolveAppControlStatus({
      packageName: 'com.google.android.youtube',
      blockedPackages: [],
      isBackgroundRestrictedSystem: false,
    }),
    'allowed'
  );
});
