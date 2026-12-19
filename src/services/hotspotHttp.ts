import {
  DEFAULT_ROUTER_BASE_URL,
  HOTSPOT_HTTP_TIMEOUT_MS,
} from '../config/hotspotConfig';

export interface HotspotHttpResponse {
  ok: boolean;
  statusCode: number;
  body: string;
  finalUrl?: string;
  transport: 'android-bridge' | 'fetch' | 'xhr' | 'custom';
  errorMessage?: string;
}

export interface ParsedRouterPayload {
  json: Record<string, unknown> | null;
  rawText: string;
  isJsonp: boolean;
}

export type HotspotHttpTransportFn = (
  url: string,
  timeoutMs: number
) => Promise<HotspotHttpResponse>;

export type HotspotTransportChannelLabel =
  | 'AndroidBridge'
  | 'Browser fetch'
  | 'Browser XHR'
  | 'Custom transport';

export interface HotspotDebugSnapshot {
  lastRedactedUrl: string | null;
  channel: HotspotTransportChannelLabel | null;
  lastStatusCode: number | null;
  lastOk: boolean | null;
  lastSps: string | null;
  lastSpsSpeedValue: string | null;
  lastSpsGoogleUpdatesStopped: boolean | null;
  updatedAt: number | null;
}

export const HOTSPOT_DEBUG_STORAGE_KEY = 'nitro_hotspot_debug';

interface PendingAndroidCallback {
  resolve: (response: HotspotHttpResponse) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingAndroidCallbacks = new Map<string, PendingAndroidCallback>();
let androidCallbackCounter = 0;
let androidReceiverInitialized = false;
let customTransportOverride: HotspotHttpTransportFn | null = null;
let lastHotspotDebugSnapshot: HotspotDebugSnapshot = {
  lastRedactedUrl: null,
  channel: null,
  lastStatusCode: null,
  lastOk: null,
  lastSps: null,
  lastSpsSpeedValue: null,
  lastSpsGoogleUpdatesStopped: null,
  updatedAt: null,
};

declare global {
  interface Window {
    __onAndroidHotspotHttpResult?: (callbackId: string, payloadJson: string) => void;
    __NITRO_HOTSPOT_DEBUG__?: boolean;
    __NITRO_HOTSPOT_LAST_DEBUG__?: HotspotDebugSnapshot;
  }
}

/**
 * Checks whether the optional, console-only field diagnostic flag is enabled.
 * Always disabled by default and never exposed as visible UI to subscribers.
 *
 * Enable via DevTools console:
 *   `window.__NITRO_HOTSPOT_DEBUG__ = true`
 * or persist across reloads:
 *   `localStorage.setItem('nitro_hotspot_debug', '1')`
 */
export function isHotspotDebugEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.__NITRO_HOTSPOT_DEBUG__ === true) return true;
  try {
    const flag = window.localStorage?.getItem(HOTSPOT_DEBUG_STORAGE_KEY);
    return flag === '1' || flag === 'true';
  } catch {
    return false;
  }
}

/**
 * Masks sensitive `username` and `password` query parameter values while preserving
 * router host, path, `domain` (including raw `/`, `|`, `*`), and `var=callBack`.
 */
export function redactSensitiveHotspotUrl(rawUrl: string): string {
  const input = (rawUrl || '').trim();
  if (!input) return '';
  return input.replace(
    /([?&](?:username|password|user|pass)=)[^&#]*/gi,
    '$1***'
  );
}

export function formatHotspotTransportChannel(
  transport: HotspotHttpResponse['transport']
): HotspotTransportChannelLabel {
  switch (transport) {
    case 'android-bridge':
      return 'AndroidBridge';
    case 'fetch':
      return 'Browser fetch';
    case 'xhr':
      return 'Browser XHR';
    default:
      return 'Custom transport';
  }
}

export function getLastHotspotDebugSnapshot(): HotspotDebugSnapshot {
  return { ...lastHotspotDebugSnapshot };
}

export function resetHotspotDebugSnapshotForTesting(): void {
  lastHotspotDebugSnapshot = {
    lastRedactedUrl: null,
    channel: null,
    lastStatusCode: null,
    lastOk: null,
    lastSps: null,
    lastSpsSpeedValue: null,
    lastSpsGoogleUpdatesStopped: null,
    updatedAt: null,
  };
}

function publishHotspotDebugLog(event: 'http' | 'sps'): void {
  if (!isHotspotDebugEnabled()) return;
  const snapshot = getLastHotspotDebugSnapshot();
  if (typeof window !== 'undefined') {
    window.__NITRO_HOTSPOT_LAST_DEBUG__ = snapshot;
  }
  if (typeof console !== 'undefined' && typeof console.debug === 'function') {
    console.debug(`[NITRO:Hotspot:${event}]`, {
      lastUrl: snapshot.lastRedactedUrl,
      channel: snapshot.channel,
      statusCode: snapshot.lastStatusCode,
      ok: snapshot.lastOk,
      lastSps: snapshot.lastSps,
      speedValue: snapshot.lastSpsSpeedValue,
      googleUpdatesStopped: snapshot.lastSpsGoogleUpdatesStopped,
    });
  }
}

export function recordHotspotSpsDebug(
  rawSps: string | null | undefined,
  parsed?: { speedValue?: string | null; googleUpdatesStopped?: boolean }
): void {
  const trimmed = typeof rawSps === 'string' ? rawSps.trim() : '';
  if (!trimmed || /^\$\([^)]+\)$/.test(trimmed)) return;
  lastHotspotDebugSnapshot = {
    ...lastHotspotDebugSnapshot,
    lastSps: trimmed,
    lastSpsSpeedValue:
      parsed && parsed.speedValue !== undefined
        ? parsed.speedValue
        : lastHotspotDebugSnapshot.lastSpsSpeedValue,
    lastSpsGoogleUpdatesStopped:
      parsed && parsed.googleUpdatesStopped !== undefined
        ? parsed.googleUpdatesStopped
        : lastHotspotDebugSnapshot.lastSpsGoogleUpdatesStopped,
    updatedAt: Date.now(),
  };
  publishHotspotDebugLog('sps');
}

function recordHotspotHttpDebug(
  rawUrl: string,
  response: HotspotHttpResponse
): void {
  const redactedUrl = redactSensitiveHotspotUrl(rawUrl);
  const channel = formatHotspotTransportChannel(response.transport);

  let detectedSps: string | null = null;
  if (response.body && rawUrl.includes('/status')) {
    const parsed = parseRouterResponsePayload(response.body);
    const candidate = parsed.json?.sps ?? parsed.json?.domain;
    if (
      typeof candidate === 'string' &&
      candidate.trim() &&
      !/^\$\([^)]+\)$/.test(candidate.trim())
    ) {
      detectedSps = candidate.trim();
    }
  }

  lastHotspotDebugSnapshot = {
    ...lastHotspotDebugSnapshot,
    lastRedactedUrl: redactedUrl,
    channel,
    lastStatusCode: response.statusCode,
    lastOk: response.ok,
    lastSps: detectedSps ?? lastHotspotDebugSnapshot.lastSps,
    updatedAt: Date.now(),
  };
  publishHotspotDebugLog('http');
}

/**
 * Allows deterministic unit tests to inject a mock transport without introducing
 * any mock code into production execution paths.
 */
export function setHotspotHttpTransportForTesting(
  transport: HotspotHttpTransportFn | null
): void {
  customTransportOverride = transport;
}

/**
 * Normalizes a router base URL or login endpoint (e.g. `http://10.0.0.1/login`
 * or `http://www.n.net/login`) into a clean origin (`http://10.0.0.1` or `http://www.n.net`).
 */
export function resolveRouterBaseUrl(endpointOrBase?: string): string {
  const raw = (endpointOrBase ?? '').trim();
  if (!raw) return DEFAULT_ROUTER_BASE_URL;

  const candidate = /^https?:\/\//i.test(raw)
    ? raw
    : `http://${raw.replace(/^\/+/, '')}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_ROUTER_BASE_URL;
    }
    if (!parsed.host) return DEFAULT_ROUTER_BASE_URL;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return DEFAULT_ROUTER_BASE_URL;
  }
}

/**
 * Parses a MikroTik router response flexibly whether it returns pure JSON (`{...}`)
 * or JSONP wrapped in a callback (`callBack({...});` / `window.callBack({...})`).
 */
export function parseRouterResponsePayload(rawText: string): ParsedRouterPayload {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return { json: null, rawText: trimmed, isJsonp: false };
  }

  // 1) Pure JSON object
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return {
          json: parsed as Record<string, unknown>,
          rawText: trimmed,
          isJsonp: false,
        };
      }
    } catch {
      // Fall through to JSONP/embedded extraction
    }
  }

  // 2) JSONP wrapper: e.g. `callBack({...});` or `window.callBack({...})`
  const jsonpMatch = trimmed.match(
    /^(?:window\.)?[A-Za-z_$][A-Za-z0-9_$.]*\s*\(\s*(\{[\s\S]*\})\s*\)\s*;?\s*$/
  );
  if (jsonpMatch?.[1]) {
    try {
      const parsed = JSON.parse(jsonpMatch[1]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return {
          json: parsed as Record<string, unknown>,
          rawText: trimmed,
          isJsonp: true,
        };
      }
    } catch {
      // Fall through
    }
  }

  // 3) Embedded JSON object inside HTML/script wrapper (e.g. `callBack({...})` inside <script>)
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(slice);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const isJsonp = /[A-Za-z_$][A-Za-z0-9_$.]*\s*\(\s*\{/.test(
          trimmed.slice(0, firstBrace + 1)
        );
        return {
          json: parsed as Record<string, unknown>,
          rawText: trimmed,
          isJsonp,
        };
      }
    } catch {
      // Not valid JSON
    }
  }

  return { json: null, rawText: trimmed, isJsonp: false };
}

export function hasAndroidHotspotHttpBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidBridge?.hotspotHttpGet === 'function'
  );
}

function handleNativeHttpResultPayload(
  callbackId: string,
  payloadInput: string | Record<string, unknown>
): void {
  const pending = pendingAndroidCallbacks.get(callbackId);
  if (!pending) return;

  pendingAndroidCallbacks.delete(callbackId);
  clearTimeout(pending.timer);

  try {
    const parsed: Record<string, unknown> =
      typeof payloadInput === 'string'
        ? (JSON.parse(payloadInput) as Record<string, unknown>)
        : payloadInput;

    const statusCode =
      typeof parsed.statusCode === 'number' && Number.isFinite(parsed.statusCode)
        ? parsed.statusCode
        : 0;
    const body = typeof parsed.body === 'string' ? parsed.body : '';
    const ok =
      typeof parsed.ok === 'boolean'
        ? parsed.ok
        : statusCode >= 200 && statusCode < 400;
    const finalUrl =
      typeof parsed.finalUrl === 'string' ? parsed.finalUrl : undefined;
    const errorMessage =
      typeof parsed.errorMessage === 'string'
        ? parsed.errorMessage
        : typeof parsed.error === 'string'
          ? parsed.error
          : undefined;

    pending.resolve({
      ok,
      statusCode,
      body,
      finalUrl,
      transport: 'android-bridge',
      errorMessage,
    });
  } catch (err) {
    pending.resolve({
      ok: false,
      statusCode: 0,
      body: '',
      transport: 'android-bridge',
      errorMessage:
        err instanceof Error ? err.message : 'Invalid native bridge JSON response',
    });
  }
}

function ensureAndroidHotspotHttpReceiver(): void {
  if (androidReceiverInitialized || typeof window === 'undefined') return;
  androidReceiverInitialized = true;

  window.__onAndroidHotspotHttpResult = (
    callbackId: string,
    payloadJson: string
  ) => {
    handleNativeHttpResultPayload(callbackId, payloadJson);
  };

  window.addEventListener('nitro:hotspot-http-result', (event: Event) => {
    const customEvent = event as CustomEvent<{
      callbackId?: string;
      payload?: string | Record<string, unknown>;
    }>;
    const detail = customEvent.detail;
    if (!detail || typeof detail.callbackId !== 'string') return;
    handleNativeHttpResultPayload(
      detail.callbackId,
      detail.payload ?? (detail as unknown as Record<string, unknown>)
    );
  });
}

function executeAndroidBridgeGet(
  url: string,
  timeoutMs: number
): Promise<HotspotHttpResponse> {
  return new Promise((resolve) => {
    if (
      typeof window === 'undefined' ||
      typeof window.AndroidBridge?.hotspotHttpGet !== 'function'
    ) {
      resolve({
        ok: false,
        statusCode: 0,
        body: '',
        transport: 'android-bridge',
        errorMessage: 'AndroidBridge.hotspotHttpGet is unavailable',
      });
      return;
    }

    ensureAndroidHotspotHttpReceiver();

    androidCallbackCounter += 1;
    const callbackId = `hs_${Date.now()}_${androidCallbackCounter}`;
    const effectiveTimeout = Math.max(1500, timeoutMs + 2000);

    const timer = setTimeout(() => {
      if (!pendingAndroidCallbacks.has(callbackId)) return;
      pendingAndroidCallbacks.delete(callbackId);
      resolve({
        ok: false,
        statusCode: 0,
        body: '',
        transport: 'android-bridge',
        errorMessage: 'Native hotspot HTTP request timed out',
      });
    }, effectiveTimeout);

    pendingAndroidCallbacks.set(callbackId, { resolve, timer });

    try {
      window.AndroidBridge.hotspotHttpGet(url, callbackId);
    } catch (err) {
      pendingAndroidCallbacks.delete(callbackId);
      clearTimeout(timer);
      resolve({
        ok: false,
        statusCode: 0,
        body: '',
        transport: 'android-bridge',
        errorMessage:
          err instanceof Error ? err.message : 'Native bridge invocation failed',
      });
    }
  });
}

async function executeWebFetchGet(
  url: string,
  timeoutMs: number
): Promise<HotspotHttpResponse> {
  if (typeof fetch === 'function') {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

    try {
      const response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal,
      });
      const body = await response.text();
      return {
        ok: response.status >= 200 && response.status < 400,
        statusCode: response.status,
        body,
        finalUrl: response.url || url,
        transport: 'fetch',
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: 0,
        body: '',
        transport: 'fetch',
        errorMessage:
          err instanceof Error ? err.message : 'Network request failed',
      };
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  if (typeof XMLHttpRequest !== 'undefined') {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.timeout = timeoutMs;
      xhr.onreadystatechange = () => {
        if (xhr.readyState !== 4) return;
        const status = xhr.status || 0;
        resolve({
          ok: status >= 200 && status < 400,
          statusCode: status,
          body: xhr.responseText || '',
          finalUrl: xhr.responseURL || url,
          transport: 'xhr',
          errorMessage: status === 0 ? 'XHR network error' : undefined,
        });
      };
      xhr.ontimeout = () => {
        resolve({
          ok: false,
          statusCode: 0,
          body: '',
          transport: 'xhr',
          errorMessage: 'XHR request timed out',
        });
      };
      xhr.onerror = () => {
        resolve({
          ok: false,
          statusCode: 0,
          body: '',
          transport: 'xhr',
          errorMessage: 'XHR request failed',
        });
      };
      xhr.send();
    });
  }

  return {
    ok: false,
    statusCode: 0,
    body: '',
    transport: 'fetch',
    errorMessage: 'No HTTP transport available in this environment',
  };
}

/**
 * Unified HTTP GET transport for MikroTik hotspot endpoints (`/login`, `/logout`, `/status`).
 *
 * - Inside Android WebView: routes through `window.AndroidBridge.hotspotHttpGet(url, callbackId)`
 *   to bind directly to the Wi-Fi network and avoid WebView Mixed Content / CORS / VPN issues.
 * - Outside Android: executes direct browser `fetch` / `XMLHttpRequest` with zero mock fallbacks.
 */
export async function hotspotHttpGet(
  url: string,
  options?: { timeoutMs?: number }
): Promise<HotspotHttpResponse> {
  const timeoutMs = options?.timeoutMs ?? HOTSPOT_HTTP_TIMEOUT_MS;

  let response: HotspotHttpResponse;
  if (customTransportOverride) {
    response = await customTransportOverride(url, timeoutMs);
  } else if (hasAndroidHotspotHttpBridge()) {
    response = await executeAndroidBridgeGet(url, timeoutMs);
  } else {
    response = await executeWebFetchGet(url, timeoutMs);
  }

  recordHotspotHttpDebug(url, response);
  return response;
}
