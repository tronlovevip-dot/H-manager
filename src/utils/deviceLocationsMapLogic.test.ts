import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADEN_DEFAULT_CENTER,
  MAP_LAYER_OPTIONS,
  MAP_TILE_LAYERS,
  buildGoogleMapsUrl,
  computeNonOverlappingMarkerPositions,
  escapeHtmlForLeafletLabel,
  filterDeviceClientsByQuery,
  filterDeviceLocationsByQuery,
  filterDeviceLocationsByStatus,
  formatAdenTimestampAr,
  formatCoordinatesLabel,
  getCoordinateSourceMeta,
  getDeviceDisplayLabel,
  getMapTileProvider,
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

test('multi-layer tile catalog uses keyless providers with zero CartoDB API-key URLs and clean failover', () => {
  assert.equal(MAP_LAYER_OPTIONS.length, 3);
  for (const layer of MAP_LAYER_OPTIONS) {
    assert.ok(layer.providers.length >= 2, `Layer ${layer.id} must have a failover provider`);
    for (const provider of layer.providers) {
      assert.equal(
        provider.url.includes('cartocdn.com'),
        false,
        `Broken CartoDB tile URL must not be used: ${provider.url}`
      );
      assert.ok(provider.url.startsWith('https://'));
    }
  }

  assert.equal(getMapTileProvider('dark', 0).applyDarkFilter, true);
  assert.equal(getMapTileProvider('satellite', 0).applyDarkFilter, false);
  assert.equal(getMapTileProvider('streets', 0).applyDarkFilter, false);
  // Clamping beyond fallback length returns last provider safely
  const lastDark = MAP_TILE_LAYERS.dark.providers[MAP_TILE_LAYERS.dark.providers.length - 1];
  assert.equal(getMapTileProvider('dark', 99).id, lastDark.id);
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

test('filterDeviceLocationsByQuery, filterDeviceLocationsByStatus, and coordinate helpers work accurately', () => {
  const d1 = makeDevice({ ssid: 'NITRO-Crater', bssid: '11:22:33:44:55:66', isMapped: true });
  const d2 = makeDevice({
    deviceId: 'nitro-mansoura',
    ssid: 'NITRO-Mansoura',
    bssid: null,
    lat: null,
    lng: null,
    isMapped: false,
    coordinateSource: 'unmapped',
  });

  assert.equal(filterDeviceLocationsByQuery([d1, d2], 'crater').length, 1);
  assert.equal(filterDeviceLocationsByQuery([d1, d2], '').length, 2);
  assert.equal(filterDeviceLocationsByStatus([d1, d2], 'all').length, 2);
  assert.equal(filterDeviceLocationsByStatus([d1, d2], 'mapped').length, 1);
  assert.equal(filterDeviceLocationsByStatus([d1, d2], 'unmapped').length, 1);

  assert.equal(formatCoordinatesLabel(12.7855123, 45.0187123), '12.78551, 45.01871');
  assert.equal(formatCoordinatesLabel(null, null), '—');
  assert.ok(buildGoogleMapsUrl(12.7855, 45.0187).includes('google.com/maps'));
  assert.equal(getCoordinateSourceMeta('manual_admin').tone, 'manual');
  assert.equal(getCoordinateSourceMeta('median_accurate', 4).tone, 'accurate');
  assert.equal(getCoordinateSourceMeta('unmapped').tone, 'unmapped');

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

test('Android Wi-Fi + GPS capture pipeline preserves coordinates and triggers live foreground location fixes', () => {
  const networkRepo = fs.readFileSync(
    path.resolve('app/src/main/java/com/nitro/hotspot/data/repository/NetworkMonitorRepository.kt'),
    'utf8'
  );
  const sysBridge = fs.readFileSync(
    path.resolve('app/src/main/java/com/nitro/hotspot/utils/AndroidSystemBridge.kt'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.resolve('app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );

  assert.ok(networkRepo.includes('put("lat", lat ?: JSONObject.NULL)'));
  assert.ok(networkRepo.includes('put("lng", lng ?: JSONObject.NULL)'));
  assert.ok(sysBridge.includes('fun requestFreshForegroundLocationAsync'));
  assert.ok(sysBridge.includes('LocationManagerCompat.getCurrentLocation'));
  assert.ok(mainActivity.includes('requestFreshForegroundLocationAsync'));
});

