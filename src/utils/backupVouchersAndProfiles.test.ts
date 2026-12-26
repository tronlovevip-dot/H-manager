import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_BACKUP_VOUCHERS,
  addBackupVoucherToList,
  getPrimaryBackupVoucher,
  loadBackupVouchers,
  removeBackupVoucherFromList,
  saveBackupVouchers,
  validateBackupVoucherCode,
} from './backupVouchersLogic';
import {
  FIREWALL_SMART_PROFILES,
  computeFirewallProfilePlan,
} from './firewallLogic';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test('backupVouchersLogic validates, deduplicates, caps, persists, and selects backup cards', () => {
  assert.equal(validateBackupVoucherCode('').ok, false);
  assert.equal(validateBackupVoucherCode('12').ok, false);
  assert.equal(validateBackupVoucherCode('8844 2299').ok, true);
  assert.equal(validateBackupVoucherCode('8844 2299').code, '88442299');

  const first = addBackupVoucherToList([], {
    code: '88442299',
    label: 'للطوارئ',
    nowMillis: 1000,
  });
  assert.equal(first.ok, true);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].label, 'للطوارئ');

  // Updating an existing code updates label & moves it to the front without duplicating
  const updated = addBackupVoucherToList(first.items, {
    code: '88442299',
    label: 'كرت المساء',
    nowMillis: 2000,
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.items.length, 1);
  assert.equal(updated.items[0].label, 'كرت المساء');

  // Round-trip persistence
  const mem = createMemoryStorage();
  saveBackupVouchers(updated.items, mem);
  const reloaded = loadBackupVouchers(mem);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].code, '88442299');

  // Primary suggestion excludes active voucher
  assert.equal(getPrimaryBackupVoucher(reloaded, '88442299'), null);
  assert.equal(getPrimaryBackupVoucher(reloaded, '11112222')?.code, '88442299');

  // Cap at MAX_BACKUP_VOUCHERS
  let list = reloaded;
  for (let i = 1; i < MAX_BACKUP_VOUCHERS; i += 1) {
    const res = addBackupVoucherToList(list, { code: `CARD${1000 + i}`, label: `كرت ${i}` });
    assert.equal(res.ok, true);
    list = res.items;
  }
  assert.equal(list.length, MAX_BACKUP_VOUCHERS);
  const overflow = addBackupVoucherToList(list, { code: 'OVER9999', label: 'زائد' });
  assert.equal(overflow.ok, false);

  // Removal
  const afterRemove = removeBackupVoucherFromList(list, '88442299');
  assert.equal(afterRemove.length, MAX_BACKUP_VOUCHERS - 1);
});

test('computeFirewallProfilePlan builds accurate real-device package plans and protects system packages', () => {
  assert.equal(FIREWALL_SMART_PROFILES.length, 4);

  const deviceApps = [
    'com.whatsapp',
    'org.telegram.messenger',
    'com.google.android.youtube',
    'com.android.vending',
    'com.facebook.katana',
    'com.tencent.ig',
    'com.nitro.hotspot',
    'android',
  ];

  const saver = computeFirewallProfilePlan({
    profileId: 'saver',
    availablePackages: deviceApps,
    currentBlockedPackages: [],
  });
  assert.deepEqual(saver.targetBlockedPackages.sort(), [
    'com.android.vending',
    'com.facebook.katana',
    'com.google.android.youtube',
  ]);
  assert.equal(saver.targetBlockedPackages.includes('com.nitro.hotspot'), false);
  assert.equal(saver.targetBlockedPackages.includes('android'), false);

  const chatOnly = computeFirewallProfilePlan({
    profileId: 'chat-only',
    availablePackages: deviceApps,
    currentBlockedPackages: ['com.android.vending'],
  });
  assert.equal(chatOnly.targetBlockedPackages.includes('com.whatsapp'), false);
  assert.equal(chatOnly.targetBlockedPackages.includes('org.telegram.messenger'), false);
  assert.equal(chatOnly.targetBlockedPackages.includes('com.facebook.katana'), true);
  assert.equal(chatOnly.targetBlockedPackages.includes('com.tencent.ig'), true);
  assert.equal(chatOnly.toBlock.includes('com.android.vending'), false);
  assert.equal(chatOnly.toUnblock.length, 0);

  const gaming = computeFirewallProfilePlan({
    profileId: 'gaming',
    availablePackages: deviceApps,
    currentBlockedPackages: ['com.tencent.ig'],
  });
  assert.equal(gaming.targetBlockedPackages.includes('com.tencent.ig'), false);
  assert.deepEqual(gaming.toUnblock, ['com.tencent.ig']);
  assert.equal(gaming.targetBlockedPackages.includes('com.google.android.youtube'), true);

  const allowAll = computeFirewallProfilePlan({
    profileId: 'allow-all',
    availablePackages: deviceApps,
    currentBlockedPackages: ['com.facebook.katana', 'com.android.vending'],
  });
  assert.equal(allowAll.targetBlockedPackages.length, 0);
  assert.equal(allowAll.toUnblock.length, 2);
});

test('PortalPreview decomposition & new features wiring contracts hold', () => {
  const root = process.cwd();
  const portal = fs.readFileSync(path.join(root, 'src/components/PortalPreview.tsx'), 'utf8');
  const deck = fs.readFileSync(path.join(root, 'src/components/portal/VoucherCommandDeck.tsx'), 'utf8');
  const telemetry = fs.readFileSync(path.join(root, 'src/components/portal/LiveSessionTelemetry.tsx'), 'utf8');
  const appUsage = fs.readFileSync(path.join(root, 'src/components/portal/AppDataUsageView.tsx'), 'utf8');

  assert.ok(portal.includes('usePortalSupportActions'));
  assert.ok(portal.includes('usePortalAdminRouteHandlers'));
  assert.ok(portal.includes('PortalOverlaysHost'));
  assert.ok(portal.includes('PortalLazyComponents'));
  assert.ok(portal.includes('onQuickSwitchVoucher='));
  assert.ok(portal.split('\n').length < 3100, 'PortalPreview must remain significantly decomposed');

  assert.ok(deck.includes('BackupVouchersTray'));
  assert.ok(deck.includes('backup-vouchers-toggle'));

  assert.ok(telemetry.includes('BackupVouchersTray'));
  assert.ok(telemetry.includes('status-backup-voucher-card'));

  assert.ok(appUsage.includes('SmartFirewallProfilesBar'));
  assert.ok(appUsage.includes('computeFirewallProfilePlan'));
});
