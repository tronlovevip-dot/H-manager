import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADEN_DEFAULT_CENTER,
  computeNonOverlappingMarkerPositions,
  escapeHtmlForLeafletLabel,
  filterDeviceClientsByQuery,
  filterDeviceLocationsByQuery,
  formatAdenTimestampAr,
  getDeviceDisplayLabel,
} from './deviceLocationsMapLogic';
import type { AggregatedWifiDeviceLocation } from '../services/deviceLocationsService';

function makeDevice(
  overrides: Partial<AggregatedWifiDeviceLocation>
): AggregatedWifiDeviceLocation {
  return {
    deviceId: 'aa:bb:cc:dd:ee:01',
    docId: 'wifi_1',
    ssid: 'NITRO-Tower-1',
    bssid: 'aa:bb:cc:dd:ee:01',
    lat: 12.7855,
    lng: 45.0187,
    accuracy: 15,
    isMapped: true,
    coordinateSource: 'median_accurate',
    accurateReadingCount: 3,
    totalReadingCount: 3,
    clientCount: 4,
    lastSeenAt: '2026-12-21T08:00:00.000Z',
    connectedClients: [],
    ...overrides,
  };
}

test('ADEN_DEFAULT_CENTER defaults to Aden, Yemen and HTML escaping blocks XSS in SSID labels', () => {
  assert.equal(ADEN_DEFAULT_CENTER.lat, 12.7855);
  assert.equal(ADEN_DEFAULT_CENTER.lng, 45.0187);
  assert.equal(
    escapeHtmlForLeafletLabel('<script>alert("x")</script>'),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
  );
  assert.equal(
    getDeviceDisplayLabel({
      ssid: 'NITRO-5G',
      bssid: 'aa:bb:cc:dd:ee:01',
      deviceId: 'aa:bb:cc:dd:ee:01',
    }),
    'NITRO-5G'
  );
});

test('computeNonOverlappingMarkerPositions preserves isolated markers and spreads identical coordinates cleanly', () => {
  const d1 = makeDevice({
    deviceId: 'aa:bb:cc:dd:ee:01',
    ssid: 'AP-North',
    lat: 12.7855,
    lng: 45.0187,
  });
  const d2 = makeDevice({
    deviceId: 'aa:bb:cc:dd:ee:02',
    ssid: 'AP-North-2',
    lat: 12.7855,
    lng: 45.0187,
  });
  const d3 = makeDevice({
    deviceId: 'aa:bb:cc:dd:ee:03',
    ssid: 'AP-South',
    lat: 12.7955,
    lng: 45.0287,
  });
  const unmapped = makeDevice({
    deviceId: 'ssid-only',
    ssid: 'AP-NoGPS',
    lat: null,
    lng: null,
    isMapped: false,
  });

  const markers = computeNonOverlappingMarkerPositions([d1, d2, d3, unmapped]);
  assert.equal(markers.length, 3);

  const m1 = markers.find((m) => m.device.deviceId === d1.deviceId)!;
  const m2 = markers.find((m) => m.device.deviceId === d2.deviceId)!;
  const m3 = markers.find((m) => m.device.deviceId === d3.deviceId)!;

  assert.equal(m1.wasJittered, true);
  assert.equal(m2.wasJittered, true);
  assert.notEqual(
    `${m1.markerLat}:${m1.markerLng}`,
    `${m2.markerLat}:${m2.markerLng}`
  );
  assert.equal(m3.wasJittered, false);
  assert.equal(m3.markerLat, 12.7955);
  assert.equal(m3.markerLng, 45.0287);
});

test('filterDeviceLocationsByQuery, filterDeviceClientsByQuery, and formatAdenTimestampAr work accurately', () => {
  const d1 = makeDevice({ ssid: 'NITRO-Crater', bssid: '11:22:33:44:55:66' });
  const d2 = makeDevice({ ssid: 'NITRO-Mansoura', bssid: 'aa:bb:cc:dd:ee:ff' });

  assert.equal(filterDeviceLocationsByQuery([d1, d2], 'crater').length, 1);
  assert.equal(filterDeviceLocationsByQuery([d1, d2], '').length, 2);

  const clients = [
    {
      customerId: 'u1',
      displayName: 'أحمد سعيد',
      usernameOrAccountRef: '771234567',
      lastSeenAt: '2026-12-21T08:00:00.000Z',
      lat: null,
      lng: null,
      accuracy: null,
    },
    {
      customerId: 'u2',
      displayName: 'سالم علي',
      usernameOrAccountRef: '779876543',
      lastSeenAt: '2026-12-21T07:00:00.000Z',
      lat: null,
      lng: null,
      accuracy: null,
    },
  ];

  assert.equal(filterDeviceClientsByQuery(clients, 'سالم').length, 1);
  assert.equal(filterDeviceClientsByQuery(clients, '771234').length, 1);

  assert.notEqual(formatAdenTimestampAr('2026-12-21T08:00:00.000Z'), '—');
  assert.equal(formatAdenTimestampAr(null), '—');
});
