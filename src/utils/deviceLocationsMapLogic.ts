import type {
  AggregatedWifiDeviceLocation,
  DeviceLocationClientEntry,
} from '../services/deviceLocationsService';

export const ADEN_DEFAULT_CENTER = {
  lat: 12.7855,
  lng: 45.0187,
  zoom: 13,
} as const;

export const CARTO_DARK_MATTER_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

export const CARTO_DARK_MATTER_ATTRIBUTION =
  '&copy; OpenStreetMap contributors &copy; CARTO';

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
 * Returns the pure device name label shown on map markers (SSID only; never numbers or coordinates).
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
    // Fallback manual UTC+3 offset if ICU timezone data is missing
    const adenDate = new Date(millis + 3 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${adenDate.getUTCFullYear()}-${pad(adenDate.getUTCMonth() + 1)}-${pad(
      adenDate.getUTCDate()
    )} ${pad(adenDate.getUTCHours())}:${pad(adenDate.getUTCMinutes())}`;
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

  // Cluster by ~5.5m grid bucket (0.00005 deg)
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

    // Subtle deterministic ring spread (~22-35m) around the shared coordinate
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
