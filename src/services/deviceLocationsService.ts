import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import type { CustomerWifiDeviceRecord } from '../types/nitroFeatures';
import {
  buildDeterministicWifiDocId,
  sanitizeCapturedAtUtc,
  sanitizeGeoAccuracy,
  sanitizeGeoCoordinatePair,
  sanitizeWifiBssid,
  sanitizeWifiSsid,
} from '../utils/customerWifiDevicesLogic';
import { auth, db } from './firebaseClient';

export const ADMIN_WIFI_DEVICES_CACHE_COLLECTION = 'admin_cache';
export const ADMIN_WIFI_DEVICES_INDEX_DOC_ID = 'wifi_devices_index';
export const ADMIN_WIFI_DEVICES_COLLECTION = 'wifi_devices';
export const ACCURATE_LOCATION_THRESHOLD_METERS = 100;
const MAX_MEDIAN_WINDOW_READINGS = 25;
const MAX_CACHED_DEVICES = 500;
const MAX_CACHED_CLIENTS_PER_DEVICE = 150;

export interface CustomerWifiDeviceSourceInput {
  customerId: string;
  displayName?: string | null;
  usernameOrAccountRef?: string | null;
  ssid?: unknown;
  bssid?: unknown;
  lat?: unknown;
  lng?: unknown;
  accuracy?: unknown;
  capturedAt?: unknown;
  lastSeenAt?: unknown;
  lastConnectedAtMillis?: number;
}

export interface DeviceLocationClientEntry {
  customerId: string;
  displayName: string;
  usernameOrAccountRef: string;
  lastSeenAt: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
}

export type DeviceCoordinateSource =
  | 'manual_admin'
  | 'median_accurate'
  | 'latest_valid'
  | 'unmapped';

export interface ManualAdminDevicePin {
  deviceId: string;
  docId: string;
  ssid: string | null;
  bssid: string | null;
  lat: number;
  lng: number;
  updatedAt: string;
}

export interface AggregatedWifiDeviceLocation {
  deviceId: string;
  docId: string;
  ssid: string | null;
  bssid: string | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  isMapped: boolean;
  coordinateSource: DeviceCoordinateSource;
  accurateReadingCount: number;
  totalReadingCount: number;
  clientCount: number;
  lastSeenAt: string;
  connectedClients: DeviceLocationClientEntry[];
}

export interface TopWifiDeviceSummary {
  deviceId: string;
  ssid: string | null;
  bssid: string | null;
  clientCount: number;
}

export interface DeviceLocationsSummary {
  totalDevices: number;
  mappedDevices: number;
  unmappedDevicesCount: number;
  topDevice: TopWifiDeviceSummary | null;
}

export interface DeviceLocationsAggregationResult {
  schemaVersion: 1;
  generatedAt: string;
  devices: AggregatedWifiDeviceLocation[];
  summary: DeviceLocationsSummary;
}

export interface AdminWifiDeviceCustomerRef {
  uid: string;
  displayName?: string | null;
  usernameOrAccountRef?: string | null;
}

export interface RebuildAdminWifiDevicesIndexResult {
  result: DeviceLocationsAggregationResult;
  persisted: boolean;
  customerCountScanned: number;
  failedCustomerCount: number;
  manualPinsApplied: number;
  errorMessage: string | null;
}

/**
 * Normalizes an SSID into a canonical lowercase key for device deduplication
 * when BSSID is unavailable.
 */
export function normalizeCanonicalSsidKey(rawSsid: unknown): string | null {
  const clean = sanitizeWifiSsid(rawSsid);
  if (!clean) return null;
  const normalized = clean.replace(/\s+/g, ' ').trim().toLowerCase();
  return normalized || null;
}

/**
 * Builds the unique device identifier (`deviceId`):
 * - Uses normalized lowercase `bssid` when available.
 * - Otherwise falls back to canonical normalized `ssid` only.
 * - Returns null when neither identifier is available.
 */
export function buildUniqueDeviceLocationId(
  rawSsid: unknown,
  rawBssid: unknown
): string | null {
  const cleanBssid = sanitizeWifiBssid(rawBssid);
  if (cleanBssid) return cleanBssid;
  return normalizeCanonicalSsidKey(rawSsid);
}

/**
 * Produces a deterministic, Firestore-safe document ID for an aggregated `deviceId`.
 */
export function toFirestoreDeviceLocationDocId(deviceId: string): string {
  const clean = deviceId.trim().toLowerCase();
  if (!clean) return 'wifi_unavailable';
  const isBssid = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(clean);
  const key = isBssid ? `bssid:${clean}` : `ssid:${clean}`;
  return buildDeterministicWifiDocId(key);
}

/**
 * Computes the arithmetic median of a non-empty list of finite numbers.
 */
export function computeMedian(values: number[]): number | null {
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface GeoReadingSample {
  lat: number;
  lng: number;
  accuracy: number | null;
  capturedAtMillis: number;
}

export interface ComputedDeviceCoordinates {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  isMapped: boolean;
  coordinateSource: DeviceCoordinateSource;
  accurateReadingCount: number;
  totalReadingCount: number;
}

/**
 * Computes a device's representative coordinates from client readings:
 * 1. Filters to valid coordinates (never `(0,0)` or `NaN`).
 * 2. Takes the latest accurate readings (`accuracy <= thresholdMeters`, default 100m)
 *    and computes the Median latitude & Median longitude to resist GPS outlier spikes.
 * 3. If no accurate readings exist, falls back to the latest valid reading outside `(0,0)`.
 * 4. If no valid readings exist, marks the device as unmapped.
 */
export function computeDeviceMedianCoordinates(
  readings: Array<{
    lat?: unknown;
    lng?: unknown;
    accuracy?: unknown;
    capturedAt?: unknown;
    capturedAtMillis?: number;
  }>,
  options?: {
    accurateThresholdMeters?: number;
    maxWindowSize?: number;
  }
): ComputedDeviceCoordinates {
  const threshold =
    typeof options?.accurateThresholdMeters === 'number' &&
    Number.isFinite(options.accurateThresholdMeters) &&
    options.accurateThresholdMeters > 0
      ? options.accurateThresholdMeters
      : ACCURATE_LOCATION_THRESHOLD_METERS;
  const windowSize =
    typeof options?.maxWindowSize === 'number' &&
    Number.isFinite(options.maxWindowSize) &&
    options.maxWindowSize >= 1
      ? Math.floor(options.maxWindowSize)
      : MAX_MEDIAN_WINDOW_READINGS;

  const validSamples: GeoReadingSample[] = [];
  for (const r of readings) {
    const coords = sanitizeGeoCoordinatePair(r.lat, r.lng);
    if (!coords) continue;
    const accuracy = sanitizeGeoAccuracy(r.accuracy);
    const iso = sanitizeCapturedAtUtc(r.capturedAt, r.capturedAtMillis);
    const capturedAtMillis = iso
      ? Date.parse(iso)
      : typeof r.capturedAtMillis === 'number' && Number.isFinite(r.capturedAtMillis)
        ? Math.floor(r.capturedAtMillis)
        : 0;
    validSamples.push({
      lat: coords.lat,
      lng: coords.lng,
      accuracy,
      capturedAtMillis,
    });
  }

  if (validSamples.length === 0) {
    return {
      lat: null,
      lng: null,
      accuracy: null,
      isMapped: false,
      coordinateSource: 'unmapped',
      accurateReadingCount: 0,
      totalReadingCount: 0,
    };
  }

  // Sort newest first; break ties by better (smaller) accuracy
  validSamples.sort((a, b) => {
    if (b.capturedAtMillis !== a.capturedAtMillis) {
      return b.capturedAtMillis - a.capturedAtMillis;
    }
    const accA = a.accuracy ?? Number.POSITIVE_INFINITY;
    const accB = b.accuracy ?? Number.POSITIVE_INFINITY;
    return accA - accB;
  });

  const accurateSamples = validSamples
    .filter((s) => s.accuracy !== null && s.accuracy <= threshold)
    .slice(0, windowSize);

  if (accurateSamples.length > 0) {
    const medLat = computeMedian(accurateSamples.map((s) => s.lat));
    const medLng = computeMedian(accurateSamples.map((s) => s.lng));
    const medAcc = computeMedian(
      accurateSamples
        .map((s) => s.accuracy)
        .filter((a): a is number => a !== null)
    );
    const sanitizedMedian = sanitizeGeoCoordinatePair(medLat, medLng);
    if (sanitizedMedian) {
      return {
        lat: sanitizedMedian.lat,
        lng: sanitizedMedian.lng,
        accuracy: sanitizeGeoAccuracy(medAcc),
        isMapped: true,
        coordinateSource: 'median_accurate',
        accurateReadingCount: accurateSamples.length,
        totalReadingCount: validSamples.length,
      };
    }
  }

  const latest = validSamples[0];
  return {
    lat: latest.lat,
    lng: latest.lng,
    accuracy: latest.accuracy,
    isMapped: true,
    coordinateSource: 'latest_valid',
    accurateReadingCount: 0,
    totalReadingCount: validSamples.length,
  };
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Pure aggregation function that groups customer Wi-Fi records by unique `deviceId`
 * (lowercase BSSID if available, else canonical SSID), deduplicates `connectedClients`
 * per customer inside each device, calculates representative device coordinates via Median,
 * and computes summary statistics ready for Phase 2 map UI.
 */
export function aggregateCustomerWifiDeviceLocations(
  entries: CustomerWifiDeviceSourceInput[],
  options?: {
    accurateThresholdMeters?: number;
    generatedAt?: string;
  }
): DeviceLocationsAggregationResult {
  const generatedAt =
    sanitizeCapturedAtUtc(options?.generatedAt, Date.now()) ??
    new Date().toISOString();

  interface DeviceBucket {
    deviceId: string;
    docId: string;
    ssid: string | null;
    ssidSeenAtMs: number;
    bssid: string | null;
    lastSeenMs: number;
    clientsByCustomerId: Map<
      string,
      {
        customerId: string;
        displayName: string;
        usernameOrAccountRef: string;
        lastSeenMs: number;
        lastSeenAt: string;
        lat: number | null;
        lng: number | null;
        accuracy: number | null;
        coordCapturedMs: number;
      }
    >;
    readings: Array<{
      lat: number;
      lng: number;
      accuracy: number | null;
      capturedAtMillis: number;
    }>;
  }

  const buckets = new Map<string, DeviceBucket>();

  for (const raw of entries) {
    const customerId = cleanText(raw.customerId, 128);
    if (!customerId) continue;

    const ssid = sanitizeWifiSsid(raw.ssid);
    const bssid = sanitizeWifiBssid(raw.bssid);
    const deviceId = buildUniqueDeviceLocationId(ssid, bssid);
    if (!deviceId) continue;

    const seenIso =
      sanitizeCapturedAtUtc(
        raw.lastSeenAt ?? raw.capturedAt,
        raw.lastConnectedAtMillis
      ) ?? generatedAt;
    const seenMs = Date.parse(seenIso);
    const coordIso =
      sanitizeCapturedAtUtc(
        raw.capturedAt ?? raw.lastSeenAt,
        raw.lastConnectedAtMillis
      ) ?? seenIso;
    const coordMs = Date.parse(coordIso);

    const coords = sanitizeGeoCoordinatePair(raw.lat, raw.lng);
    const accuracy = coords ? sanitizeGeoAccuracy(raw.accuracy) : null;
    const displayName = cleanText(raw.displayName, 120);
    const accountRef = cleanText(raw.usernameOrAccountRef, 120);

    let bucket = buckets.get(deviceId);
    if (!bucket) {
      bucket = {
        deviceId,
        docId: toFirestoreDeviceLocationDocId(deviceId),
        ssid,
        ssidSeenAtMs: ssid ? seenMs : -1,
        bssid,
        lastSeenMs: seenMs,
        clientsByCustomerId: new Map(),
        readings: [],
      };
      buckets.set(deviceId, bucket);
    } else {
      if (bssid && !bucket.bssid) {
        bucket.bssid = bssid;
      }
      if (ssid && (!bucket.ssid || seenMs >= bucket.ssidSeenAtMs)) {
        bucket.ssid = ssid;
        bucket.ssidSeenAtMs = seenMs;
      }
      if (seenMs > bucket.lastSeenMs) {
        bucket.lastSeenMs = seenMs;
      }
    }

    if (coords) {
      bucket.readings.push({
        lat: coords.lat,
        lng: coords.lng,
        accuracy,
        capturedAtMillis: coordMs,
      });
    }

    const existingClient = bucket.clientsByCustomerId.get(customerId);
    if (!existingClient) {
      bucket.clientsByCustomerId.set(customerId, {
        customerId,
        displayName,
        usernameOrAccountRef: accountRef,
        lastSeenMs: seenMs,
        lastSeenAt: seenIso,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        accuracy,
        coordCapturedMs: coords ? coordMs : -1,
      });
    } else {
      if (seenMs >= existingClient.lastSeenMs) {
        existingClient.lastSeenMs = seenMs;
        existingClient.lastSeenAt = seenIso;
        if (displayName) existingClient.displayName = displayName;
        if (accountRef) existingClient.usernameOrAccountRef = accountRef;
      } else {
        if (!existingClient.displayName && displayName) {
          existingClient.displayName = displayName;
        }
        if (!existingClient.usernameOrAccountRef && accountRef) {
          existingClient.usernameOrAccountRef = accountRef;
        }
      }

      if (coords) {
        const shouldReplaceCoord =
          existingClient.lat === null ||
          existingClient.lng === null ||
          coordMs > existingClient.coordCapturedMs ||
          (coordMs === existingClient.coordCapturedMs &&
            accuracy !== null &&
            (existingClient.accuracy === null ||
              accuracy < existingClient.accuracy));

        if (shouldReplaceCoord) {
          existingClient.lat = coords.lat;
          existingClient.lng = coords.lng;
          existingClient.accuracy = accuracy;
          existingClient.coordCapturedMs = coordMs;
        }
      }
    }
  }

  const devices: AggregatedWifiDeviceLocation[] = [];

  for (const bucket of buckets.values()) {
    const computedCoords = computeDeviceMedianCoordinates(bucket.readings, {
      accurateThresholdMeters: options?.accurateThresholdMeters,
    });

    const connectedClients: DeviceLocationClientEntry[] = Array.from(
      bucket.clientsByCustomerId.values()
    )
      .sort(
        (a, b) =>
          b.lastSeenMs - a.lastSeenMs ||
          a.customerId.localeCompare(b.customerId)
      )
      .map((c) => ({
        customerId: c.customerId,
        displayName: c.displayName,
        usernameOrAccountRef: c.usernameOrAccountRef,
        lastSeenAt: c.lastSeenAt,
        lat: c.lat,
        lng: c.lng,
        accuracy: c.accuracy,
      }));

    devices.push({
      deviceId: bucket.deviceId,
      docId: bucket.docId,
      ssid: bucket.ssid,
      bssid: bucket.bssid,
      lat: computedCoords.lat,
      lng: computedCoords.lng,
      accuracy: computedCoords.accuracy,
      isMapped: computedCoords.isMapped,
      coordinateSource: computedCoords.coordinateSource,
      accurateReadingCount: computedCoords.accurateReadingCount,
      totalReadingCount: computedCoords.totalReadingCount,
      clientCount: connectedClients.length,
      lastSeenAt: new Date(bucket.lastSeenMs).toISOString(),
      connectedClients,
    });
  }

  devices.sort(
    (a, b) =>
      b.clientCount - a.clientCount ||
      Number(b.isMapped) - Number(a.isMapped) ||
      Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) ||
      a.deviceId.localeCompare(b.deviceId)
  );

  const totalDevices = devices.length;
  const mappedDevices = devices.filter((d) => d.isMapped).length;
  const unmappedDevicesCount = totalDevices - mappedDevices;
  const topDevice: TopWifiDeviceSummary | null =
    devices.length > 0
      ? {
          deviceId: devices[0].deviceId,
          ssid: devices[0].ssid,
          bssid: devices[0].bssid,
          clientCount: devices[0].clientCount,
        }
      : null;

  return {
    schemaVersion: 1,
    generatedAt,
    devices,
    summary: {
      totalDevices,
      mappedDevices,
      unmappedDevicesCount,
      topDevice,
    },
  };
}

/**
 * Helper to convert a customer's `CustomerWifiDeviceRecord` list into aggregation inputs.
 */
export function mapCustomerWifiRecordsToLocationInputs(
  customer: AdminWifiDeviceCustomerRef,
  records: CustomerWifiDeviceRecord[]
): CustomerWifiDeviceSourceInput[] {
  return records.map((record) => ({
    customerId: customer.uid,
    displayName: customer.displayName ?? '',
    usernameOrAccountRef: customer.usernameOrAccountRef ?? '',
    ssid: record.ssid,
    bssid: record.bssid,
    lat: record.lat ?? null,
    lng: record.lng ?? null,
    accuracy: record.accuracy ?? null,
    capturedAt: record.capturedAt ?? null,
    lastConnectedAtMillis: record.lastConnectedAtMillis,
  }));
}

function parseCachedWifiDevicesIndex(
  raw: Record<string, unknown>
): DeviceLocationsAggregationResult | null {
  if (!Array.isArray(raw.devices)) return null;
  const generatedAt =
    sanitizeCapturedAtUtc(raw.generated_at ?? raw.generatedAt, Date.now()) ??
    new Date().toISOString();

  const devices: AggregatedWifiDeviceLocation[] = [];
  for (const item of raw.devices) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const ssid = sanitizeWifiSsid(d.ssid);
    const bssid = sanitizeWifiBssid(d.bssid);
    const deviceId =
      typeof d.deviceId === 'string' && d.deviceId.trim()
        ? d.deviceId.trim().toLowerCase()
        : buildUniqueDeviceLocationId(ssid, bssid);
    if (!deviceId) continue;

    const coords = sanitizeGeoCoordinatePair(d.lat, d.lng);
    const accuracy = coords ? sanitizeGeoAccuracy(d.accuracy) : null;
    const rawClients = Array.isArray(d.connectedClients)
      ? d.connectedClients
      : [];
    const connectedClients: DeviceLocationClientEntry[] = [];
    for (const rc of rawClients) {
      if (!rc || typeof rc !== 'object') continue;
      const c = rc as Record<string, unknown>;
      const customerId = cleanText(c.customerId, 128);
      if (!customerId) continue;
      const cCoords = sanitizeGeoCoordinatePair(c.lat, c.lng);
      connectedClients.push({
        customerId,
        displayName: cleanText(c.displayName, 120),
        usernameOrAccountRef: cleanText(c.usernameOrAccountRef, 120),
        lastSeenAt:
          sanitizeCapturedAtUtc(c.lastSeenAt, Date.now()) ?? generatedAt,
        lat: cCoords?.lat ?? null,
        lng: cCoords?.lng ?? null,
        accuracy: cCoords ? sanitizeGeoAccuracy(c.accuracy) : null,
      });
    }

    const rawSource = d.coordinateSource;
    const coordinateSource: DeviceCoordinateSource =
      rawSource === 'manual_admin' ||
      rawSource === 'median_accurate' ||
      rawSource === 'latest_valid' ||
      rawSource === 'unmapped'
        ? coords
          ? rawSource === 'unmapped'
            ? 'latest_valid'
            : rawSource
          : 'unmapped'
        : coords
          ? 'latest_valid'
          : 'unmapped';

    devices.push({
      deviceId,
      docId:
        typeof d.docId === 'string' && d.docId.trim()
          ? d.docId.trim()
          : toFirestoreDeviceLocationDocId(deviceId),
      ssid,
      bssid,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      accuracy,
      isMapped: Boolean(coords),
      coordinateSource,
      accurateReadingCount:
        typeof d.accurateReadingCount === 'number' &&
        Number.isFinite(d.accurateReadingCount)
          ? Math.max(0, Math.floor(d.accurateReadingCount))
          : 0,
      totalReadingCount:
        typeof d.totalReadingCount === 'number' &&
        Number.isFinite(d.totalReadingCount)
          ? Math.max(0, Math.floor(d.totalReadingCount))
          : 0,
      clientCount:
        typeof d.clientCount === 'number' && Number.isFinite(d.clientCount)
          ? Math.max(connectedClients.length, Math.floor(d.clientCount))
          : connectedClients.length,
      lastSeenAt:
        sanitizeCapturedAtUtc(d.lastSeenAt, Date.now()) ?? generatedAt,
      connectedClients,
    });
  }

  devices.sort(
    (a, b) =>
      b.clientCount - a.clientCount ||
      Number(b.isMapped) - Number(a.isMapped) ||
      Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) ||
      a.deviceId.localeCompare(b.deviceId)
  );

  const totalDevices = devices.length;
  const mappedDevices = devices.filter((d) => d.isMapped).length;
  const unmappedDevicesCount = totalDevices - mappedDevices;
  const topDevice: TopWifiDeviceSummary | null =
    devices.length > 0
      ? {
          deviceId: devices[0].deviceId,
          ssid: devices[0].ssid,
          bssid: devices[0].bssid,
          clientCount: devices[0].clientCount,
        }
      : null;

  return {
    schemaVersion: 1,
    generatedAt,
    devices,
    summary: {
      totalDevices,
      mappedDevices,
      unmappedDevicesCount,
      topDevice,
    },
  };
}

function sortAndSummarizeDevices(
  devices: AggregatedWifiDeviceLocation[],
  generatedAt: string
): DeviceLocationsAggregationResult {
  const sorted = [...devices].sort(
    (a, b) =>
      b.clientCount - a.clientCount ||
      Number(b.isMapped) - Number(a.isMapped) ||
      Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) ||
      a.deviceId.localeCompare(b.deviceId)
  );
  const totalDevices = sorted.length;
  const mappedDevices = sorted.filter((d) => d.isMapped).length;
  const unmappedDevicesCount = totalDevices - mappedDevices;
  const topDevice: TopWifiDeviceSummary | null =
    sorted.length > 0
      ? {
          deviceId: sorted[0].deviceId,
          ssid: sorted[0].ssid,
          bssid: sorted[0].bssid,
          clientCount: sorted[0].clientCount,
        }
      : null;

  return {
    schemaVersion: 1,
    generatedAt,
    devices: sorted,
    summary: {
      totalDevices,
      mappedDevices,
      unmappedDevicesCount,
      topDevice,
    },
  };
}

/**
 * Pure merge helper: overlays Admin-pinned device coordinates onto aggregated customer devices.
 * Manual Admin pins take precedence over missing or noisy client GPS readings, and Admin-added
 * devices with 0 connected customers yet are preserved on the map.
 */
export function mergeManualAdminPinsIntoAggregation(
  aggregation: DeviceLocationsAggregationResult,
  manualPins: ReadonlyArray<ManualAdminDevicePin>
): {
  result: DeviceLocationsAggregationResult;
  appliedCount: number;
} {
  if (manualPins.length === 0) {
    return { result: aggregation, appliedCount: 0 };
  }

  const nextDevices = aggregation.devices.map((d) => ({ ...d }));
  let appliedCount = 0;

  for (const pin of manualPins) {
    const coords = sanitizeGeoCoordinatePair(pin.lat, pin.lng);
    if (!coords) continue;
    const cleanDeviceId = pin.deviceId.trim().toLowerCase();
    const cleanDocId = pin.docId.trim() || toFirestoreDeviceLocationDocId(cleanDeviceId);
    const pinSsidKey = normalizeCanonicalSsidKey(pin.ssid);

    let matchIndex = nextDevices.findIndex(
      (d) => d.deviceId === cleanDeviceId || d.docId === cleanDocId
    );
    if (matchIndex < 0 && pinSsidKey) {
      matchIndex = nextDevices.findIndex(
        (d) =>
          (!d.bssid || !pin.bssid) &&
          normalizeCanonicalSsidKey(d.ssid) === pinSsidKey
      );
    }

    if (matchIndex >= 0) {
      const target = nextDevices[matchIndex];
      nextDevices[matchIndex] = {
        ...target,
        ssid: target.ssid || pin.ssid,
        bssid: target.bssid || pin.bssid,
        lat: coords.lat,
        lng: coords.lng,
        accuracy: 5,
        isMapped: true,
        coordinateSource: 'manual_admin',
      };
      appliedCount += 1;
    } else if (cleanDeviceId) {
      nextDevices.push({
        deviceId: cleanDeviceId,
        docId: cleanDocId,
        ssid: pin.ssid,
        bssid: pin.bssid,
        lat: coords.lat,
        lng: coords.lng,
        accuracy: 5,
        isMapped: true,
        coordinateSource: 'manual_admin',
        accurateReadingCount: 1,
        totalReadingCount: 1,
        clientCount: 0,
        lastSeenAt:
          sanitizeCapturedAtUtc(pin.updatedAt, Date.now()) ??
          aggregation.generatedAt,
        connectedClients: [],
      });
      appliedCount += 1;
    }
  }

  return {
    result: sortAndSummarizeDevices(nextDevices, aggregation.generatedAt),
    appliedCount,
  };
}

/**
 * Pure helper to remove a manual Admin pin from an existing aggregation snapshot,
 * reverting the device to client-derived GPS coordinates (if any) or removing a manual-only device.
 */
export function removeManualPinFromAggregation(
  aggregation: DeviceLocationsAggregationResult,
  deviceId: string
): DeviceLocationsAggregationResult {
  const cleanId = deviceId.trim().toLowerCase();
  const nextDevices: AggregatedWifiDeviceLocation[] = [];

  for (const device of aggregation.devices) {
    if (device.deviceId !== cleanId) {
      nextDevices.push(device);
      continue;
    }

    // Manual-only device with zero customer connections -> remove completely
    if (device.connectedClients.length === 0 && device.clientCount === 0) {
      continue;
    }

    const recomputed = computeDeviceMedianCoordinates(
      device.connectedClients.map((c) => ({
        lat: c.lat,
        lng: c.lng,
        accuracy: c.accuracy,
        capturedAt: c.lastSeenAt,
      }))
    );

    nextDevices.push({
      ...device,
      lat: recomputed.lat,
      lng: recomputed.lng,
      accuracy: recomputed.accuracy,
      isMapped: recomputed.isMapped,
      coordinateSource: recomputed.coordinateSource,
      accurateReadingCount: recomputed.accurateReadingCount,
      totalReadingCount: recomputed.totalReadingCount,
    });
  }

  return sortAndSummarizeDevices(nextDevices, new Date().toISOString());
}

async function fetchQueryDocsSafe(
  q: Query,
  preferServer: boolean
): Promise<QuerySnapshot> {
  if (preferServer) {
    try {
      return await getDocsFromServer(q);
    } catch {
      return await getDocs(q);
    }
  }
  return await getDocs(q);
}

/**
 * Loads Admin-pinned device coordinates from top-level `wifi_devices` (bounded to 500 docs).
 */
export async function loadManualAdminDevicePins(options?: {
  fromServer?: boolean;
}): Promise<ManualAdminDevicePin[]> {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, ADMIN_WIFI_DEVICES_COLLECTION),
      limit(MAX_CACHED_DEVICES)
    );
    const snap = await fetchQueryDocsSafe(q, options?.fromServer === true);
    const pins: ManualAdminDevicePin[] = [];
    for (const docSnap of snap.docs) {
      const d = docSnap.data() as Record<string, unknown>;
      if (d.coordinate_source !== 'manual_admin') continue;
      const coords = sanitizeGeoCoordinatePair(d.lat, d.lng);
      if (!coords) continue;
      const ssid = sanitizeWifiSsid(d.ssid);
      const bssid = sanitizeWifiBssid(d.bssid);
      const deviceId =
        typeof d.device_id === 'string' && d.device_id.trim()
          ? d.device_id.trim().toLowerCase()
          : buildUniqueDeviceLocationId(ssid, bssid);
      if (!deviceId) continue;

      pins.push({
        deviceId,
        docId: docSnap.id,
        ssid,
        bssid,
        lat: coords.lat,
        lng: coords.lng,
        updatedAt:
          sanitizeCapturedAtUtc(d.last_seen_at, Date.now()) ??
          new Date().toISOString(),
      });
    }
    return pins;
  } catch {
    return [];
  }
}

/**
 * Saves an Admin-pinned location for an existing or newly added Wi-Fi device into
 * top-level `wifi_devices/{docId}` (matching `isValidAggregatedWifiDeviceDoc` in firestore.rules)
 * and updates the cached index `admin_cache/wifi_devices_index` atomically.
 */
export async function saveManualAdminDeviceLocation(params: {
  currentIndex: DeviceLocationsAggregationResult | null;
  device?: AggregatedWifiDeviceLocation | null;
  ssid?: string | null;
  bssid?: string | null;
  lat: number;
  lng: number;
}): Promise<{
  updatedIndex: DeviceLocationsAggregationResult;
  pinnedDeviceId: string;
}> {
  if (!auth.currentUser) {
    throw new Error('يتطلب تثبيت موقع الجهاز تسجيل دخول المشرف.');
  }

  const coords = sanitizeGeoCoordinatePair(params.lat, params.lng);
  if (!coords) {
    throw new Error('الإحداثيات المحددة غير صالحة.');
  }

  const ssid = sanitizeWifiSsid(params.ssid ?? params.device?.ssid ?? null);
  const bssid = sanitizeWifiBssid(params.bssid ?? params.device?.bssid ?? null);
  const deviceId =
    params.device?.deviceId?.trim().toLowerCase() ||
    buildUniqueDeviceLocationId(ssid, bssid);

  if (!deviceId) {
    throw new Error('يرجى إدخال اسم الشبكة (SSID) أو عنوان BSSID صالح.');
  }

  const docId =
    params.device?.docId?.trim() || toFirestoreDeviceLocationDocId(deviceId);
  const nowIso = new Date().toISOString();
  const baseClients = params.device?.connectedClients ?? [];
  const clientCount = Math.max(
    baseClients.length,
    params.device?.clientCount ?? 0
  );
  const lastSeenAt =
    sanitizeCapturedAtUtc(params.device?.lastSeenAt, Date.now()) ?? nowIso;

  // Strictly conforms to `isValidAggregatedWifiDeviceDoc` in firestore.rules
  const wifiDocRef = doc(db, ADMIN_WIFI_DEVICES_COLLECTION, docId);
  await setDoc(wifiDocRef, {
    device_id: deviceId,
    doc_id: docId,
    ssid,
    bssid,
    lat: coords.lat,
    lng: coords.lng,
    accuracy: 5,
    is_mapped: true,
    coordinate_source: 'manual_admin',
    accurate_reading_count: Math.max(1, params.device?.accurateReadingCount ?? 1),
    total_reading_count: Math.max(1, params.device?.totalReadingCount ?? 1),
    client_count: clientCount,
    last_seen_at: lastSeenAt,
    connected_clients: baseClients.slice(0, MAX_CACHED_CLIENTS_PER_DEVICE),
    updated_at: serverTimestamp(),
  });

  const baseIndex: DeviceLocationsAggregationResult = params.currentIndex ?? {
    schemaVersion: 1,
    generatedAt: nowIso,
    devices: [],
    summary: {
      totalDevices: 0,
      mappedDevices: 0,
      unmappedDevicesCount: 0,
      topDevice: null,
    },
  };

  const merged = mergeManualAdminPinsIntoAggregation(
    { ...baseIndex, generatedAt: nowIso },
    [
      {
        deviceId,
        docId,
        ssid,
        bssid,
        lat: coords.lat,
        lng: coords.lng,
        updatedAt: nowIso,
      },
    ]
  );

  await saveAdminWifiDevicesIndex(merged.result).catch(() => false);

  return {
    updatedIndex: merged.result,
    pinnedDeviceId: deviceId,
  };
}

/**
 * Clears an Admin manual pin from `wifi_devices/{docId}`, reverting the device
 * back to customer GPS readings (or removing it if it was a manual-only device).
 */
export async function clearManualAdminDeviceLocation(params: {
  currentIndex: DeviceLocationsAggregationResult;
  device: AggregatedWifiDeviceLocation;
}): Promise<DeviceLocationsAggregationResult> {
  if (!auth.currentUser) {
    throw new Error('يتطلب تعديل موقع الجهاز تسجيل دخول المشرف.');
  }

  const wifiDocRef = doc(db, ADMIN_WIFI_DEVICES_COLLECTION, params.device.docId);
  await deleteDoc(wifiDocRef);

  const nextIndex = removeManualPinFromAggregation(
    params.currentIndex,
    params.device.deviceId
  );
  await saveAdminWifiDevicesIndex(nextIndex).catch(() => false);
  return nextIndex;
}

/**
 * Low-read Admin fetch (1 Firestore read via `getDoc` — NO open `onSnapshot` listener).
 * Reads the pre-aggregated `admin_cache/wifi_devices_index` document.
 */
export async function loadAdminWifiDevicesIndex(options?: {
  fromServer?: boolean;
}): Promise<{
  data: DeviceLocationsAggregationResult | null;
  errorMessage: string | null;
}> {
  if (!auth.currentUser) {
    return {
      data: null,
      errorMessage: 'يتطلب عرض أماكن الأجهزة تسجيل دخول المشرف.',
    };
  }

  try {
    const ref = doc(
      db,
      ADMIN_WIFI_DEVICES_CACHE_COLLECTION,
      ADMIN_WIFI_DEVICES_INDEX_DOC_ID
    );
    const snap = options?.fromServer
      ? await getDocFromServer(ref).catch(() => getDoc(ref))
      : await getDoc(ref);
    if (!snap.exists()) {
      return { data: null, errorMessage: null };
    }
    const parsed = parseCachedWifiDevicesIndex(
      snap.data() as Record<string, unknown>
    );
    return { data: parsed, errorMessage: null };
  } catch (err) {
    const raw = err instanceof Error ? err.message : '';
    const lower = raw.toLowerCase();
    const message =
      lower.includes('permission') || lower.includes('insufficient')
        ? 'صلاحية المشرف مطلوبة لقراءة فهرس أماكن الأجهزة.'
        : raw || 'تعذر قراءة فهرس أماكن الأجهزة حالياً.';
    return { data: null, errorMessage: message };
  }
}

/**
 * Persists a compact aggregated index to `admin_cache/wifi_devices_index`
 * (Admin-only write, keeping document size safely bounded under Firestore's 1 MiB limit).
 */
export async function saveAdminWifiDevicesIndex(
  aggregation: DeviceLocationsAggregationResult
): Promise<boolean> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) return false;

  const boundedDevices = aggregation.devices
    .slice(0, MAX_CACHED_DEVICES)
    .map((device) => ({
      deviceId: device.deviceId,
      docId: device.docId,
      ssid: device.ssid,
      bssid: device.bssid,
      lat: device.lat,
      lng: device.lng,
      accuracy: device.accuracy,
      isMapped: device.isMapped,
      coordinateSource: device.coordinateSource,
      accurateReadingCount: device.accurateReadingCount,
      totalReadingCount: device.totalReadingCount,
      clientCount: device.clientCount,
      lastSeenAt: device.lastSeenAt,
      connectedClients: device.connectedClients
        .slice(0, MAX_CACHED_CLIENTS_PER_DEVICE)
        .map((c) => ({
          customerId: c.customerId,
          displayName: c.displayName,
          usernameOrAccountRef: c.usernameOrAccountRef,
          lastSeenAt: c.lastSeenAt,
          lat: c.lat,
          lng: c.lng,
          accuracy: c.accuracy,
        })),
    }));

  const ref = doc(
    db,
    ADMIN_WIFI_DEVICES_CACHE_COLLECTION,
    ADMIN_WIFI_DEVICES_INDEX_DOC_ID
  );

  await setDoc(ref, {
    id: ADMIN_WIFI_DEVICES_INDEX_DOC_ID,
    schema_version: 1,
    generated_at: aggregation.generatedAt,
    updated_by_uid: adminUid,
    total_devices: aggregation.summary.totalDevices,
    mapped_devices: aggregation.summary.mappedDevices,
    unmapped_devices_count: aggregation.summary.unmappedDevicesCount,
    top_device: aggregation.summary.topDevice,
    devices: boundedDevices,
    updated_at: serverTimestamp(),
  });

  return true;
}

/**
 * On-demand Admin rebuild: fetches customer `users/{uid}/wifi_devices` in bounded
 * one-shot `getDocs` batches (NO `onSnapshot`), merges any Admin-pinned coordinates
 * from top-level `wifi_devices`, runs the pure aggregation, and writes
 * the compact cache document `admin_cache/wifi_devices_index` so subsequent reads cost 1 read.
 */
export async function rebuildAdminWifiDevicesIndexFromCustomers(
  customers: AdminWifiDeviceCustomerRef[],
  options?: {
    batchSize?: number;
    perCustomerLimit?: number;
    persistToCache?: boolean;
    fromServer?: boolean;
  }
): Promise<RebuildAdminWifiDevicesIndexResult> {
  const uniqueCustomers = new Map<string, AdminWifiDeviceCustomerRef>();
  for (const c of customers) {
    const uid = cleanText(c.uid, 128);
    if (!uid) continue;
    uniqueCustomers.set(uid, {
      uid,
      displayName: c.displayName ?? '',
      usernameOrAccountRef: c.usernameOrAccountRef ?? '',
    });
  }

  const list = Array.from(uniqueCustomers.values());
  const batchSize = Math.min(
    20,
    Math.max(1, Math.floor(options?.batchSize ?? 10))
  );
  const perCustomerLimit = Math.min(
    100,
    Math.max(1, Math.floor(options?.perCustomerLimit ?? 50))
  );
  const preferServer = options?.fromServer === true;

  const manualPinsPromise = loadManualAdminDevicePins({ fromServer: preferServer });

  const inputs: CustomerWifiDeviceSourceInput[] = [];
  let failedCustomerCount = 0;

  for (let i = 0; i < list.length; i += batchSize) {
    const chunk = list.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      chunk.map(async (customer) => {
        const colRef = collection(db, 'users', customer.uid, 'wifi_devices');
        let snap: QuerySnapshot;
        try {
          const orderedQuery = query(
            colRef,
            orderBy('last_connected_at_millis', 'desc'),
            limit(perCustomerLimit)
          );
          snap = await fetchQueryDocsSafe(orderedQuery, preferServer);
          if (snap.empty) {
            // Fallback for legacy documents missing `last_connected_at_millis`
            const fallbackQuery = query(colRef, limit(perCustomerLimit));
            snap = await fetchQueryDocsSafe(fallbackQuery, preferServer);
          }
        } catch {
          const fallbackQuery = query(colRef, limit(perCustomerLimit));
          snap = await fetchQueryDocsSafe(fallbackQuery, preferServer);
        }

        return snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          return {
            customerId: customer.uid,
            displayName: customer.displayName ?? '',
            usernameOrAccountRef: customer.usernameOrAccountRef ?? '',
            ssid: d.ssid,
            bssid: d.bssid,
            lat: d.lat,
            lng: d.lng,
            accuracy: d.accuracy,
            capturedAt: d.captured_at ?? d.capturedAt,
            lastConnectedAtMillis:
              typeof d.last_connected_at_millis === 'number'
                ? d.last_connected_at_millis
                : undefined,
          } satisfies CustomerWifiDeviceSourceInput;
        });
      })
    );

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        inputs.push(...outcome.value);
      } else {
        failedCustomerCount += 1;
      }
    }
  }

  const baseResult = aggregateCustomerWifiDeviceLocations(inputs);
  const manualPins = await manualPinsPromise;
  const merged = mergeManualAdminPinsIntoAggregation(baseResult, manualPins);

  let persisted = false;
  let errorMessage: string | null = null;
  if (options?.persistToCache !== false) {
    try {
      persisted = await saveAdminWifiDevicesIndex(merged.result);
    } catch (err) {
      errorMessage =
        err instanceof Error
          ? err.message
          : 'تعذر حفظ الفهرس المجمّع في السحابة.';
    }
  }

  return {
    result: merged.result,
    persisted,
    customerCountScanned: list.length,
    failedCustomerCount,
    manualPinsApplied: merged.appliedCount,
    errorMessage,
  };
}
