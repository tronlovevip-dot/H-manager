import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_OFFLINE_OUTBOX_ATTEMPTS,
  enqueueOutboxItem,
  getPendingOutboxCountForUser,
  isPermanentOutboxError,
  loadOutboxQueue,
  markOutboxItemFailed,
  removeOutboxItem,
  saveOutboxQueue,
} from './offlineOutboxLogic';
import { evaluateConnectionDiagnostics } from './connectionDiagnosticsLogic';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test('offlineOutboxLogic deduplicates, persists, drops permanent errors, and caps retries', () => {
  let queue = enqueueOutboxItem([], {
    kind: 'backup_voucher_upsert',
    dedupeKey: 'bak_u1_998877',
    uid: 'u1',
    payload: { code: '998877', label: 'أول' },
    nowMillis: 1000,
  });
  queue = enqueueOutboxItem(queue, {
    kind: 'backup_voucher_upsert',
    dedupeKey: 'bak_u1_998877',
    uid: 'u1',
    payload: { code: '998877', label: 'محدّث' },
    nowMillis: 2000,
  });
  queue = enqueueOutboxItem(queue, {
    kind: 'daily_checkin_sync',
    dedupeKey: 'checkin_u2_2026-12-28',
    uid: 'u2',
    payload: { dateId: '2026-12-28' },
    nowMillis: 3000,
  });

  assert.equal(queue.length, 2);
  assert.equal(queue[0].payload.label, 'محدّث');
  assert.equal(getPendingOutboxCountForUser(queue, 'u1'), 1);
  assert.equal(getPendingOutboxCountForUser(queue, 'u2'), 1);

  const mem = createMemoryStorage();
  saveOutboxQueue(queue, mem);
  const reloaded = loadOutboxQueue(mem);
  assert.equal(reloaded.length, 2);

  // Permanent error prunes immediately
  assert.equal(isPermanentOutboxError(new Error('FirebaseError: permission-denied')), true);
  const afterPerm = markOutboxItemFailed(reloaded, reloaded[0].id, new Error('permission-denied'));
  assert.equal(afterPerm.length, 1);

  // Transient errors increment attempts and drop once maxAttempts reached
  let transient = afterPerm;
  const targetId = transient[0].id;
  for (let i = 0; i < MAX_OFFLINE_OUTBOX_ATTEMPTS - 1; i += 1) {
    transient = markOutboxItemFailed(transient, targetId, new Error('unavailable'));
    assert.equal(transient.length, 1);
    assert.equal(transient[0].attempts, i + 1);
  }
  transient = markOutboxItemFailed(transient, targetId, new Error('unavailable'));
  assert.equal(transient.length, 0);

  // Removal helper works by dedupeKey too
  const afterRemove = removeOutboxItem(reloaded, 'bak_u1_998877');
  assert.equal(afterRemove.length, 1);
});

test('evaluateConnectionDiagnostics accurately diagnoses healthy, offline Wi-Fi, gateway failure, and firewall blocking', () => {
  const healthy = evaluateConnectionDiagnostics({
    wifiConnected: true,
    ssid: 'NITRO 5G',
    isNitroNetwork: true,
    isNativeAndroid: true,
    gatewayReachable: true,
    gatewayLatencyMs: 14,
    internetReachable: true,
    internetLatencyMs: 65,
    firewallActive: false,
    firewallBlockedCount: 0,
    isVoucherLoggedIn: true,
  });
  assert.equal(healthy.overallTone, 'healthy');
  assert.equal(healthy.steps.every((s) => s.status === 'ok'), true);

  const noWifi = evaluateConnectionDiagnostics({
    wifiConnected: false,
    ssid: null,
    isNitroNetwork: false,
    isNativeAndroid: true,
    gatewayReachable: false,
    internetReachable: false,
    firewallActive: false,
    firewallBlockedCount: 0,
    isVoucherLoggedIn: false,
  });
  assert.equal(noWifi.overallTone, 'blocked');
  assert.equal(noWifi.primaryAction?.actionType, 'open_wifi');

  const gatewayDown = evaluateConnectionDiagnostics({
    wifiConnected: true,
    ssid: 'NITRO 5G',
    isNitroNetwork: true,
    isNativeAndroid: true,
    gatewayReachable: false,
    internetReachable: false,
    firewallActive: false,
    firewallBlockedCount: 0,
    isVoucherLoggedIn: true,
  });
  assert.equal(gatewayDown.overallTone, 'blocked');
  assert.equal(gatewayDown.steps.find((s) => s.id === 'gateway')?.status, 'fail');
  assert.equal(gatewayDown.primaryAction?.actionType, 'recheck_portal');

  const firewallWarn = evaluateConnectionDiagnostics({
    wifiConnected: true,
    ssid: 'NITRO 5G',
    isNitroNetwork: true,
    isNativeAndroid: true,
    gatewayReachable: true,
    internetReachable: true,
    firewallActive: true,
    firewallBlockedCount: 4,
    isVoucherLoggedIn: true,
  });
  assert.equal(firewallWarn.overallTone, 'attention');
  assert.equal(firewallWarn.steps.find((s) => s.id === 'firewall')?.status, 'warn');
  assert.equal(firewallWarn.primaryAction?.actionType, 'open_firewall');
});
