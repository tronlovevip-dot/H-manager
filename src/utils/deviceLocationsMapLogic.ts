import type {
  AggregatedWifiDeviceLocation,
  DeviceCoordinateSource,
  DeviceLocationClientEntry,
} from '../services/deviceLocationsService';

export const ADEN_DEFAULT_CENTER = {
  lat: 12.7855,
  lng: 45.0187,
  zoom: 13,
} as const;

export type MapLayerStyleId = 'dark' | 'satellite' | 'streets';

export type DeviceLocationFilterMode = 'all' | 'mapped' | 'unmapped' | 'crowded';

export type ApLoadTier = 'idle' | 'active' | 'crowded';

export const AP_CROWDED_THRESHOLD = 12;

export function classifyApLoadTier(clientCount: number): {
  tier: ApLoadTier;
  labelAr: string;
  colorClass: string;
} {
  const safeCount = Number.isFinite(clientCount) ? Math.max(0, Math.floor(clientCount)) : 0;
  if (safeCount >= AP_CROWDED_THRESHOLD) {
    return {
      tier: 'crowded',
      labelAr: 'مزدحم',
      colorClass: 'text-rose-600 dark:text-rose-300',
    };
  }
  if (safeCount >= 4) {
    return {
      tier: 'active',
      labelAr: 'نشط',
      colorClass: 'text-purple-700 dark:text-[#C084FC]',
    };
  }
  return {
    tier: 'idle',
    labelAr: 'هادئ',
    colorClass: 'text-emerald-700 dark:text-[#2FE3A7]',
  };
}

export interface MapTileProviderSpec {
  id: string;
  url: string;
  attribution: string;
  maxZoom: number;
  maxNativeZoom: number;
  applyDarkFilter: boolean;
}

export interface MapLayerOption {
  id: MapLayerStyleId;
  labelAr: string;
  providers: MapTileProviderSpec[];
}

/**
 * Keyless, high-availability map tile catalog (zero CartoDB API-key walls).
 * - `dark` uses OpenStreetMap standard tiles styled via cyber-navy CSS filter for rich Arabic street detail in Yemen,
 *   with automatic failover to Esri World Street Map and Esri Dark Gray Canvas.
 * - `satellite` uses Esri World Imagery aerial tiles so ISP admins can pinpoint exact towers and rooftops.
 * - `streets` uses OpenStreetMap standard daylight tiles with Esri World Street Map failover.
 */
export const MAP_TILE_LAYERS: Record<MapLayerStyleId, MapLayerOption> = {
  dark: {
    id: 'dark',
    labelAr: 'ليلي',
    providers: [
      {
        id: 'osm-night',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        maxNativeZoom: 19,
        applyDarkFilter: true,
      },
      {
        id: 'esri-streets-night',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        maxNativeZoom: 18,
        applyDarkFilter: true,
      },
      {
        id: 'esri-dark-gray',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        maxNativeZoom: 16,
        applyDarkFilter: false,
      },
    ],
  },
  satellite: {
    id: 'satellite',
    labelAr: 'قمر صناعي',
    providers: [
      {
        id: 'esri-world-imagery',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
        maxZoom: 19,
        maxNativeZoom: 18,
        applyDarkFilter: false,
      },
      {
        id: 'osm-fallback',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        maxNativeZoom: 19,
        applyDarkFilter: false,
      },
    ],
  },
  streets: {
    id: 'streets',
    labelAr: 'قياسي',
    providers: [
      {
        id: 'osm-standard',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        maxNativeZoom: 19,
        applyDarkFilter: false,
      },
      {
        id: 'esri-world-streets',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        maxNativeZoom: 18,
        applyDarkFilter: false,
      },
    ],
  },
};

export const MAP_LAYER_OPTIONS: ReadonlyArray<MapLayerOption> = [
  MAP_TILE_LAYERS.dark,
  MAP_TILE_LAYERS.satellite,
  MAP_TILE_LAYERS.streets,
];

export function getMapTileProvider(
  layerId: MapLayerStyleId,
  fallbackIndex = 0
): MapTileProviderSpec {
  const layer = MAP_TILE_LAYERS[layerId] ?? MAP_TILE_LAYERS.dark;
  const clampedIndex = Math.max(
    0,
    Math.min(layer.providers.length - 1, Math.floor(fallbackIndex))
  );
  return layer.providers[clampedIndex];
}

export interface PositionedDeviceMarker {
  device: AggregatedWifiDeviceLocation;
  label: string;
  markerLat: number;
  markerLng: number;
  wasJittered: boolean;
}

/**
 * Safely escapes HTML entities before embedding an SSID into a Leaflet divIcon string.
 */
export function escapeHtmlForLeafletLabel(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Returns the pure device name label shown on map markers (SSID first, then BSSID/deviceId).
 */
export function getDeviceDisplayLabel(device: {
  ssid: string | null;
  bssid: string | null;
  deviceId: string;
}): string {
  const ssid = typeof device.ssid === 'string' ? device.ssid.trim() : '';
  if (ssid) return ssid;
  const bssid = typeof device.bssid === 'string' ? device.bssid.trim() : '';
  if (bssid) return bssid;
  return device.deviceId.trim() || 'جهاز واي فاي';
}

/**
 * Formats an ISO UTC timestamp or epoch millis in Asia/Aden (UTC+3) Arabic locale.
 */
export function formatAdenTimestampAr(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined || value === '') return '—';
  const millis =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Date.parse(value)
        : Number.NaN;
  if (!Number.isFinite(millis) || millis <= 0) return '—';

  try {
    return new Intl.DateTimeFormat('ar-YE', {
      timeZone: 'Asia/Aden',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(millis));
  } catch {
    const adenDate = new Date(millis + 3 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${adenDate.getUTCFullYear()}-${pad(adenDate.getUTCMonth() + 1)}-${pad(
      adenDate.getUTCDate()
    )} ${pad(adenDate.getUTCHours())}:${pad(adenDate.getUTCMinutes())}`;
  }
}

export function formatCoordinatesLabel(
  lat: number | null | undefined,
  lng: number | null | undefined
): string {
  if (
    typeof lat !== 'number' ||
    !Number.isFinite(lat) ||
    typeof lng !== 'number' ||
    !Number.isFinite(lng)
  ) {
    return '—';
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${lat.toFixed(6)},${lng.toFixed(6)}`
  )}`;
}

export function getCoordinateSourceMeta(
  source: DeviceCoordinateSource,
  accurateReadingCount = 0
): {
  labelAr: string;
  tone: 'manual' | 'accurate' | 'approx' | 'unmapped';
} {
  switch (source) {
    case 'manual_admin':
      return { labelAr: 'مثبّت يدوياً من الإدارة', tone: 'manual' };
    case 'median_accurate':
      return {
        labelAr:
          accurateReadingCount > 1
            ? `متوسط GPS دقيق (${accurateReadingCount} قراءات)`
            : 'موقع GPS دقيق',
        tone: 'accurate',
      };
    case 'latest_valid':
      return { labelAr: 'آخر قراءة GPS متاحة', tone: 'approx' };
    default:
      return { labelAr: 'بدون موقع جغرافي بعد', tone: 'unmapped' };
  }
}

/**
 * Computes map marker coordinates for mapped devices.
 * When two or more devices land on virtually the exact same spot (within ~5m),
 * applies a subtle deterministic circular offset (~22m) so every SSID label stays legible and tappable.
 */
export function computeNonOverlappingMarkerPositions(
  devices: ReadonlyArray<AggregatedWifiDeviceLocation>
): PositionedDeviceMarker[] {
  const mapped = devices.filter(
    (d) =>
      d.isMapped &&
      typeof d.lat === 'number' &&
      Number.isFinite(d.lat) &&
      typeof d.lng === 'number' &&
      Number.isFinite(d.lng)
  );

  const buckets = new Map<string, AggregatedWifiDeviceLocation[]>();
  for (const device of mapped) {
    const latKey = Math.round((device.lat as number) * 20_000);
    const lngKey = Math.round((device.lng as number) * 20_000);
    const bucketKey = `${latKey}:${lngKey}`;
    const list = buckets.get(bucketKey);
    if (list) {
      list.push(device);
    } else {
      buckets.set(bucketKey, [device]);
    }
  }

  const output: PositionedDeviceMarker[] = [];

  for (const group of buckets.values()) {
    if (group.length === 1) {
      const device = group[0];
      output.push({
        device,
        label: getDeviceDisplayLabel(device),
        markerLat: device.lat as number,
        markerLng: device.lng as number,
        wasJittered: false,
      });
      continue;
    }

    const baseRadiusDeg = Math.min(0.00038, 0.0002 + group.length * 0.000025);
    for (let i = 0; i < group.length; i += 1) {
      const device = group[i];
      const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
      const latRad = ((device.lat as number) * Math.PI) / 180;
      const cosLat = Math.max(0.25, Math.cos(latRad));
      const dLat = Math.sin(angle) * baseRadiusDeg;
      const dLng = (Math.cos(angle) * baseRadiusDeg) / cosLat;

      output.push({
        device,
        label: getDeviceDisplayLabel(device),
        markerLat: Math.round(((device.lat as number) + dLat) * 1e7) / 1e7,
        markerLng: Math.round(((device.lng as number) + dLng) * 1e7) / 1e7,
        wasJittered: true,
      });
    }
  }

  return output;
}

/**
 * Filters aggregated devices by mapping status (`all` / `mapped` / `unmapped`).
 */
export function filterDeviceLocationsByStatus(
  devices: ReadonlyArray<AggregatedWifiDeviceLocation>,
  mode: DeviceLocationFilterMode
): AggregatedWifiDeviceLocation[] {
  if (mode === 'mapped') return devices.filter((d) => d.isMapped);
  if (mode === 'unmapped') return devices.filter((d) => !d.isMapped);
  if (mode === 'crowded') {
    return devices.filter((d) => d.clientCount >= AP_CROWDED_THRESHOLD);
  }
  return [...devices];
}

/**
 * Filters aggregated devices by SSID (primary) or BSSID / deviceId.
 */
export function filterDeviceLocationsByQuery(
  devices: ReadonlyArray<AggregatedWifiDeviceLocation>,
  rawQuery: string
): AggregatedWifiDeviceLocation[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...devices];
  return devices.filter((device) => {
    const ssid = (device.ssid ?? '').toLowerCase();
    const bssid = (device.bssid ?? '').toLowerCase();
    const id = device.deviceId.toLowerCase();
    return ssid.includes(q) || bssid.includes(q) || id.includes(q);
  });
}

/**
 * Filters a device's connected clients by display name, phone/username ref, or customer ID.
 */
export function filterDeviceClientsByQuery(
  clients: ReadonlyArray<DeviceLocationClientEntry>,
  rawQuery: string
): DeviceLocationClientEntry[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...clients];
  return clients.filter((client) => {
    return (
      client.displayName.toLowerCase().includes(q) ||
      client.usernameOrAccountRef.toLowerCase().includes(q) ||
      client.customerId.toLowerCase().includes(q)
    );
  });
}
