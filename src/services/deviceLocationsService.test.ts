import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCustomerWifiDeviceLocations,
  buildUniqueDeviceLocationId,
  computeDeviceMedianCoordinates,
  computeMedian,
  mergeManualAdminPinsIntoAggregation,
  normalizeCanonicalSsidKey,
  removeManualPinFromAggregation,
  toFirestoreDeviceLocationDocId,
} from './deviceLocationsService';

test('buildUniqueDeviceLocationId prioritizes lowercase BSSID and falls back to canonical SSID', () => {
  assert.equal(
    buildUniqueDeviceLocationId('NITRO-North', 'AA:BB:CC:DD:EE:FF'),
    'aa:bb:cc:dd:ee:ff'
  );
  assert.equal(
    buildUniqueDeviceLocationId('  NITRO   North  ', '02:00:00:00:00:00'),
    'nitro north'
  );
  assert.equal(normalizeCanonicalSsidKey('"Nitro   South"'), 'nitro south');
  assert.equal(buildUniqueDeviceLocationId('<unknown ssid>', null), null);
  assert.ok(
    /^[a-zA-Z0-9_-]{4,128}$/.test(
      toFirestoreDeviceLocationDocId('aa:bb:cc:dd:ee:ff')
    )
  );
});

test('computeMedian and computeDeviceMedianCoordinates resist outlier spikes and fallback to latest valid reading', () => {
  assert.equal(computeMedian([10, 30, 20]), 20);
  assert.equal(computeMedian([10, 20, 30, 40]), 25);
  assert.equal(computeMedian([]), null);

  // Accurate readings (<=100m) use Median and ignore a huge GPS jump / (0,0) / inaccurate reading
  const medianResult = computeDeviceMedianCoordinates([
    { lat: 12.7801, lng: 45.0101, accuracy: 15, capturedAt: '2026-12-21T01:00:00Z' },
    { lat: 12.7803, lng: 45.0103, accuracy: 20, capturedAt: '2026-12-21T02:00:00Z' },
    { lat: 12.9999, lng: 45.9999, accuracy: 85, capturedAt: '2026-12-21T03:00:00Z' }, // outlier within <=100m
    { lat: 14.5, lng: 48.5, accuracy: 450, capturedAt: '2026-12-21T04:00:00Z' }, // >100m ignored for median
    { lat: 0, lng: 0, accuracy: 5, capturedAt: '2026-12-21T05:00:00Z' }, // invalid (0,0)
    { lat: Number.NaN, lng: 45.01, accuracy: 5, capturedAt: '2026-12-21T06:00:00Z' }, // invalid NaN
  ]);

  assert.equal(medianResult.isMapped, true);
  assert.equal(medianResult.coordinateSource, 'median_accurate');
  assert.equal(medianResult.lat, 12.7803);
  assert.equal(medianResult.lng, 45.0103);
  assert.equal(medianResult.accurateReadingCount, 3);
  assert.equal(medianResult.totalReadingCount, 4);

  // No reading <=100m -> falls back to latest valid reading outside (0,0)
  const fallbackResult = computeDeviceMedianCoordinates([
    { lat: 12.70, lng: 45.00, accuracy: 250, capturedAt: '2026-12-21T01:00:00Z' },
    { lat: 12.75, lng: 45.05, accuracy: 320, capturedAt: '2026-12-21T04:00:00Z' },
    { lat: 0, lng: 0, accuracy: 10, capturedAt: '2026-12-21T05:00:00Z' },
  ]);

  assert.equal(fallbackResult.isMapped, true);
  assert.equal(fallbackResult.coordinateSource, 'latest_valid');
  assert.equal(fallbackResult.lat, 12.75);
  assert.equal(fallbackResult.lng, 45.05);
  assert.equal(fallbackResult.accurateReadingCount, 0);

  // Only invalid readings -> unmapped
  const unmappedResult = computeDeviceMedianCoordinates([
    { lat: 0, lng: 0, accuracy: 5, capturedAt: '2026-12-21T01:00:00Z' },
    { lat: null, lng: null, accuracy: null, capturedAt: '2026-12-21T02:00:00Z' },
  ]);
  assert.equal(unmappedResult.isMapped, false);
  assert.equal(unmappedResult.coordinateSource, 'unmapped');
  assert.equal(unmappedResult.lat, null);
  assert.equal(unmappedResult.lng, null);
});

test('aggregateCustomerWifiDeviceLocations deduplicates clients per device, computes median coords, and outputs summary', () => {
  const result = aggregateCustomerWifiDeviceLocations(
    [
      // Device A (BSSID match across 3 distinct customers, plus reconnect from cust_1)
      {
        customerId: 'cust_1',
        displayName: 'أحمد علي',
        usernameOrAccountRef: '771000001',
        ssid: 'NITRO-Tower-1',
        bssid: 'AA:11:22:33:44:55',
        lat: 12.7850,
        lng: 45.0180,
        accuracy: 18,
        capturedAt: '2026-12-21T06:00:00.000Z',
      },
      {
        customerId: 'cust_1',
        displayName: 'أحمد علي',
        usernameOrAccountRef: '771000001',
        ssid: 'NITRO-Tower-1',
        bssid: 'aa:11:22:33:44:55',
        lat: 0,
        lng: 0, // reconnect without GPS must not overwrite cust_1 valid coords
        accuracy: null,
        capturedAt: '2026-12-21T08:00:00.000Z',
      },
      {
        customerId: 'cust_2',
        displayName: 'سالم محمد',
        usernameOrAccountRef: '771000002',
        ssid: 'NITRO-Tower-1',
        bssid: 'aa:11:22:33:44:55',
        lat: 12.7854,
        lng: 45.0184,
        accuracy: 25,
        capturedAt: '2026-12-21T07:00:00.000Z',
      },
      {
        customerId: 'cust_3',
        displayName: 'خالد صالح',
        usernameOrAccountRef: '771000003',
        ssid: 'NITRO-Tower-1',
        bssid: 'aa:11:22:33:44:55',
        lat: 12.7852,
        lng: 45.0182,
        accuracy: 12,
        capturedAt: '2026-12-21T07:30:00.000Z',
      },

      // Device B (SSID-only canonical match, unmapped — no valid coords)
      {
        customerId: 'cust_4',
        displayName: 'ماجد حسن',
        usernameOrAccountRef: '771000004',
        ssid: '  Cafe   Central  ',
        bssid: null,
        lat: null,
        lng: null,
        capturedAt: '2026-12-21T05:00:00.000Z',
      },
      {
        customerId: 'cust_5',
        displayName: 'ناصر عمر',
        usernameOrAccountRef: '771000005',
        ssid: 'cafe central',
        bssid: '02:00:00:00:00:00',
        lat: 0,
        lng: 0,
        capturedAt: '2026-12-21T05:30:00.000Z',
      },

      // Unidentifiable Wi-Fi record (both SSID & BSSID unavailable) should be skipped
      {
        customerId: 'cust_6',
        displayName: 'مستخدم',
        ssid: '<unknown ssid>',
        bssid: '02:00:00:00:00:00',
        lat: 12.78,
        lng: 45.01,
        accuracy: 10,
      },
    ],
    { generatedAt: '2026-12-21T09:00:00.000Z' }
  );

  assert.equal(result.summary.totalDevices, 2);
  assert.equal(result.summary.mappedDevices, 1);
  assert.equal(result.summary.unmappedDevicesCount, 1);
  assert.deepEqual(result.summary.topDevice, {
    deviceId: 'aa:11:22:33:44:55',
    ssid: 'NITRO-Tower-1',
    bssid: 'aa:11:22:33:44:55',
    clientCount: 3,
  });

  const devA = result.devices[0];
  assert.equal(devA.deviceId, 'aa:11:22:33:44:55');
  assert.equal(devA.clientCount, 3);
  assert.equal(devA.connectedClients.length, 3);
  assert.equal(devA.lat, 12.7852);
  assert.equal(devA.lng, 45.0182);
  assert.equal(devA.coordinateSource, 'median_accurate');

  // Verify cust_1 was deduplicated, updated lastSeenAt to 08:00, and retained valid coordinates
  const cust1 = devA.connectedClients.find((c) => c.customerId === 'cust_1');
  assert.ok(cust1);
  assert.equal(cust1.lastSeenAt, '2026-12-21T08:00:00.000Z');
  assert.equal(cust1.lat, 12.785);
  assert.equal(cust1.lng, 45.018);

  const devB = result.devices[1];
  assert.equal(devB.deviceId, 'cafe central');
  assert.equal(devB.bssid, null);
  assert.equal(devB.isMapped, false);
  assert.equal(devB.clientCount, 2);
});

test('mergeManualAdminPinsIntoAggregation pins unmapped devices, adds manual-only APs, and removeManualPinFromAggregation reverts cleanly', () => {
  const base = aggregateCustomerWifiDeviceLocations(
    [
      {
        customerId: 'c1',
        displayName: 'عميل 1',
        ssid: '5G NITRO 300',
        bssid: null,
        lat: null,
        lng: null,
        capturedAt: '2026-12-28T10:00:00.000Z',
      },
      {
        customerId: 'c2',
        displayName: 'عميل 2',
        ssid: 'NITRO-GPS',
        bssid: 'bb:cc:dd:ee:ff:01',
        lat: 12.781,
        lng: 45.012,
        accuracy: 15,
        capturedAt: '2026-12-28T10:05:00.000Z',
      },
    ],
    { generatedAt: '2026-12-28T10:10:00.000Z' }
  );

  assert.equal(base.summary.totalDevices, 2);
  assert.equal(base.summary.mappedDevices, 1);
  assert.equal(base.summary.unmappedDevicesCount, 1);

  const merged = mergeManualAdminPinsIntoAggregation(base, [
    // Pin previously unmapped customer device
    {
      deviceId: '5g nitro 300',
      docId: toFirestoreDeviceLocationDocId('5g nitro 300'),
      ssid: '5G NITRO 300',
      bssid: null,
      lat: 12.7901,
      lng: 45.0211,
      updatedAt: '2026-12-28T10:12:00.000Z',
    },
    // Override existing GPS device with manual admin pin
    {
      deviceId: 'bb:cc:dd:ee:ff:01',
      docId: toFirestoreDeviceLocationDocId('bb:cc:dd:ee:ff:01'),
      ssid: 'NITRO-GPS',
      bssid: 'bb:cc:dd:ee:ff:01',
      lat: 12.7922,
      lng: 45.0233,
      updatedAt: '2026-12-28T10:13:00.000Z',
    },
    // Add brand-new manual-only AP before any customer connects
    {
      deviceId: 'nitro-new-tower',
      docId: toFirestoreDeviceLocationDocId('nitro-new-tower'),
      ssid: 'NITRO-New-Tower',
      bssid: null,
      lat: 12.8011,
      lng: 45.0311,
      updatedAt: '2026-12-28T10:14:00.000Z',
    },
  ]);

  assert.equal(merged.appliedCount, 3);
  assert.equal(merged.result.summary.totalDevices, 3);
  assert.equal(merged.result.summary.mappedDevices, 3);
  assert.equal(merged.result.summary.unmappedDevicesCount, 0);

  const pinnedUnmapped = merged.result.devices.find((d) => d.deviceId === '5g nitro 300')!;
  assert.equal(pinnedUnmapped.isMapped, true);
  assert.equal(pinnedUnmapped.coordinateSource, 'manual_admin');
  assert.equal(pinnedUnmapped.lat, 12.7901);

  const pinnedOverride = merged.result.devices.find((d) => d.deviceId === 'bb:cc:dd:ee:ff:01')!;
  assert.equal(pinnedOverride.coordinateSource, 'manual_admin');
  assert.equal(pinnedOverride.lat, 12.7922);

  // Removing manual pin from GPS device reverts back to customer GPS coordinates
  const revertedGps = removeManualPinFromAggregation(merged.result, 'bb:cc:dd:ee:ff:01');
  const revertedDev = revertedGps.devices.find((d) => d.deviceId === 'bb:cc:dd:ee:ff:01')!;
  assert.equal(revertedDev.coordinateSource, 'median_accurate');
  assert.equal(revertedDev.lat, 12.781);

  // Removing manual pin from unmapped customer device marks it unmapped again
  const revertedUnmapped = removeManualPinFromAggregation(revertedGps, '5g nitro 300');
  const backToUnmapped = revertedUnmapped.devices.find((d) => d.deviceId === '5g nitro 300')!;
  assert.equal(backToUnmapped.isMapped, false);
  assert.equal(backToUnmapped.coordinateSource, 'unmapped');

  // Removing manual-only device (0 clients) removes it completely
  const removedManualOnly = removeManualPinFromAggregation(revertedUnmapped, 'nitro-new-tower');
  assert.equal(removedManualOnly.summary.totalDevices, 2);
});

