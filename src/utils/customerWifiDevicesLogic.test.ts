import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WIFI_UNAVAILABLE_LABEL_AR,
  buildCustomerWifiNetworkKey,
  buildDeterministicWifiDocId,
  formatWifiFieldOrUnavailable,
  mergeCustomerWifiDeviceLists,
  sanitizeCapturedAtUtc,
  sanitizeGeoAccuracy,
  sanitizeGeoCoordinatePair,
  sanitizeWifiBssid,
  sanitizeWifiSsid,
  upsertCustomerWifiDeviceRecord,
} from './customerWifiDevicesLogic';
import type { CustomerWifiDeviceRecord } from '../types/nitroFeatures';

test('Sanitizes Android SSID and BSSID and rejects redacted placeholders without fabricating values', () => {
  assert.equal(sanitizeWifiSsid('"NITRO-5G"'), 'NITRO-5G');
  assert.equal(sanitizeWifiSsid('  Cafe_Wifi  '), 'Cafe_Wifi');
  assert.equal(sanitizeWifiSsid('<unknown ssid>'), null);
  assert.equal(sanitizeWifiSsid('"<unknown ssid>"'), null);
  assert.equal(sanitizeWifiSsid('   '), null);
  assert.equal(sanitizeWifiSsid(null), null);

  assert.equal(sanitizeWifiBssid('AA:BB:CC:DD:EE:FF'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(sanitizeWifiBssid('02:00:00:00:00:00'), null);
  assert.equal(sanitizeWifiBssid('00:00:00:00:00:00'), null);
  assert.equal(sanitizeWifiBssid('invalid-mac'), null);
  assert.equal(sanitizeWifiBssid(undefined), null);

  assert.equal(formatWifiFieldOrUnavailable(null), WIFI_UNAVAILABLE_LABEL_AR);
  assert.equal(formatWifiFieldOrUnavailable(''), WIFI_UNAVAILABLE_LABEL_AR);
  assert.equal(formatWifiFieldOrUnavailable('NITRO'), 'NITRO');
});

test('Sanitizes foreground GPS coordinates, accuracy, and UTC timestamps while rejecting (0,0) and NaN', () => {
  assert.equal(sanitizeGeoCoordinatePair(0, 0), null);
  assert.equal(sanitizeGeoCoordinatePair(0.0000001, -0.0000001), null);
  assert.equal(sanitizeGeoCoordinatePair(Number.NaN, 45.0), null);
  assert.equal(sanitizeGeoCoordinatePair(12.78, Number.POSITIVE_INFINITY), null);
  assert.equal(sanitizeGeoCoordinatePair(95, 45), null);
  assert.equal(sanitizeGeoCoordinatePair(12.78, 190), null);
  assert.equal(sanitizeGeoCoordinatePair('12.78', '45.03'), null);

  assert.deepEqual(sanitizeGeoCoordinatePair(12.78549691, 45.01865481), {
    lat: 12.7854969,
    lng: 45.0186548,
  });

  assert.equal(sanitizeGeoAccuracy(18.44), 18.4);
  assert.equal(sanitizeGeoAccuracy(0), 0);
  assert.equal(sanitizeGeoAccuracy(-5), null);
  assert.equal(sanitizeGeoAccuracy(60_000), null);
  assert.equal(sanitizeGeoAccuracy(Number.NaN), null);

  assert.equal(
    sanitizeCapturedAtUtc('2026-12-21T08:00:00Z'),
    '2026-12-21T08:00:00.000Z'
  );
  assert.equal(
    sanitizeCapturedAtUtc('invalid', 1_700_000_000_000),
    new Date(1_700_000_000_000).toISOString()
  );
});

test('Deduplicates network by BSSID when available, otherwise by SSID, and increments count on reconnect', () => {
  const uid = 'cust_101';
  const t1 = 1_700_000_000_000;
  const t2 = 1_700_000_500_000;
  const t3 = 1_700_001_000_000;

  // 1. First connection with BSSID and valid foreground location
  const step1 = upsertCustomerWifiDeviceRecord({
    existingRecords: [],
    uid,
    rawSsid: '"NITRO-Main"',
    rawBssid: '10:22:33:44:55:66',
    connectedAtMillis: t1,
    rawLat: 12.7855,
    rawLng: 45.0186,
    rawAccuracy: 22.5,
    rawCapturedAt: '2026-12-21T08:00:00.000Z',
  });
  assert.equal(step1.records.length, 1);
  assert.equal(step1.record.connectionCount, 1);
  assert.equal(step1.record.ssid, 'NITRO-Main');
  assert.equal(step1.record.bssid, '10:22:33:44:55:66');
  assert.equal(step1.record.networkKey, 'bssid:10:22:33:44:55:66');
  assert.equal(step1.record.lat, 12.7855);
  assert.equal(step1.record.lng, 45.0186);
  assert.equal(step1.record.accuracy, 22.5);
  assert.equal(step1.record.capturedAt, '2026-12-21T08:00:00.000Z');

  // 2. Reconnect to same BSSID without GPS fix preserves previous valid coordinates
  const step2 = upsertCustomerWifiDeviceRecord({
    existingRecords: step1.records,
    uid,
    rawSsid: '"NITRO-Main"',
    rawBssid: '10:22:33:44:55:66',
    connectedAtMillis: t2,
    rawLat: 0,
    rawLng: 0,
  });
  assert.equal(step2.records.length, 1);
  assert.equal(step2.record.firstConnectedAtMillis, t1);
  assert.equal(step2.record.lastConnectedAtMillis, t2);
  assert.equal(step2.record.connectionCount, 2);
  assert.equal(step2.record.lat, 12.7855);
  assert.equal(step2.record.lng, 45.0186);
  assert.equal(step2.record.accuracy, 22.5);

  // 3. Connect to another AP without BSSID -> deduplicated by SSID
  const step3 = upsertCustomerWifiDeviceRecord({
    existingRecords: step2.records,
    uid,
    rawSsid: '"HomeFiber"',
    rawBssid: '02:00:00:00:00:00',
    connectedAtMillis: t3,
  });
  assert.equal(step3.records.length, 2);
  assert.equal(step3.records[0].ssid, 'HomeFiber'); // sorted newest first
  assert.equal(step3.records[0].bssid, null);
  assert.equal(step3.records[0].networkKey, 'ssid:homefiber');
  assert.equal(step3.records[0].lat, null);
  assert.equal(step3.records[0].lng, null);

  // 4. Reconnect to HomeFiber without BSSID increments its count cleanly
  const step4 = upsertCustomerWifiDeviceRecord({
    existingRecords: step3.records,
    uid,
    rawSsid: '"homefiber"',
    rawBssid: null,
    connectedAtMillis: t3 + 60_000,
  });
  assert.equal(step4.records.length, 2);
  assert.equal(step4.record.connectionCount, 2);
  assert.equal(step4.record.firstConnectedAtMillis, t3);
});

test('Unavailable Wi-Fi identifiers generate deterministic wifi_unavailable key with null fields', () => {
  const key = buildCustomerWifiNetworkKey('<unknown ssid>', '02:00:00:00:00:00');
  assert.equal(key, 'unavailable');
  assert.equal(buildDeterministicWifiDocId(key), 'wifi_unavailable');

  const res = upsertCustomerWifiDeviceRecord({
    existingRecords: [],
    uid: 'cust_2',
    rawSsid: '<unknown ssid>',
    rawBssid: '02:00:00:00:00:00',
    connectedAtMillis: 1_700_000_000_000,
  });
  assert.equal(res.record.ssid, null);
  assert.equal(res.record.bssid, null);
  assert.equal(res.record.id, 'wifi_unavailable');
});

test('Merges cloud and offline pending records strictly per customer UID and sorts newest first', () => {
  const remote: CustomerWifiDeviceRecord[] = [
    {
      id: buildDeterministicWifiDocId('bssid:aa:bb:cc:dd:ee:01'),
      uid: 'cust_A',
      networkKey: 'bssid:aa:bb:cc:dd:ee:01',
      ssid: 'Cafe-1',
      bssid: 'aa:bb:cc:dd:ee:01',
      firstConnectedAtMillis: 1000,
      lastConnectedAtMillis: 2000,
      connectionCount: 3,
      updatedAtMillis: 2000,
      lat: 12.79,
      lng: 45.02,
      accuracy: 30,
      capturedAt: '2026-12-20T10:00:00.000Z',
    },
    {
      id: buildDeterministicWifiDocId('bssid:aa:bb:cc:dd:ee:99'),
      uid: 'cust_B', // different customer must be filtered out!
      networkKey: 'bssid:aa:bb:cc:dd:ee:99',
      ssid: 'OtherCustomerWifi',
      bssid: 'aa:bb:cc:dd:ee:99',
      firstConnectedAtMillis: 9000,
      lastConnectedAtMillis: 9500,
      connectionCount: 1,
      updatedAtMillis: 9500,
    },
  ];

  const local: CustomerWifiDeviceRecord[] = [
    {
      id: buildDeterministicWifiDocId('bssid:aa:bb:cc:dd:ee:01'),
      uid: 'cust_A',
      networkKey: 'bssid:aa:bb:cc:dd:ee:01',
      ssid: 'Cafe-1',
      bssid: 'aa:bb:cc:dd:ee:01',
      firstConnectedAtMillis: 1000,
      lastConnectedAtMillis: 5000,
      connectionCount: 4,
      pendingIncrement: 2,
      syncState: 'PENDING_SYNC',
      updatedAtMillis: 5000,
      lat: null,
      lng: null,
    },
    {
      id: buildDeterministicWifiDocId('ssid:offline-ap'),
      uid: 'cust_A',
      networkKey: 'ssid:offline-ap',
      ssid: 'Offline-AP',
      bssid: null,
      firstConnectedAtMillis: 6000,
      lastConnectedAtMillis: 6000,
      connectionCount: 1,
      pendingIncrement: 1,
      syncState: 'PENDING_SYNC',
      updatedAtMillis: 6000,
      lat: 12.81,
      lng: 45.05,
      accuracy: 15,
      capturedAt: '2026-12-21T07:00:00.000Z',
    },
  ];

  const merged = mergeCustomerWifiDeviceLists({
    uid: 'cust_A',
    remoteRecords: remote,
    localRecords: local,
  });

  assert.equal(merged.length, 2);
  assert.ok(merged.every((r) => r.uid === 'cust_A'));
  assert.equal(merged[0].ssid, 'Offline-AP'); // newest (6000) first
  assert.equal(merged[0].lat, 12.81);
  assert.equal(merged[1].ssid, 'Cafe-1'); // older (5000) second
  assert.equal(merged[1].connectionCount, 5); // 3 remote + 2 offline pending
  assert.equal(merged[1].syncState, 'PENDING_SYNC');
  assert.equal(merged[1].lat, 12.79); // remote valid coords preserved even when local had null
  assert.equal(merged[1].lng, 45.02);
});
