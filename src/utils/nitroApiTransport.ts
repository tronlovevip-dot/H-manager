import { resolveNitroApiUrl } from './apiBaseUrl';

export type NitroJsonApiFetchResult<T> =
  | {
      available: true;
      ok: boolean;
      status: number;
      data: T;
    }
  | {
      available: false;
      reason: 'STATIC_SPA_HTML' | 'UNAVAILABLE_STATUS' | 'NETWORK_ERROR' | 'INVALID_JSON';
      status?: number;
    };

const STATIC_API_UNAVAILABLE_STATUSES = new Set([404, 405, 500, 501, 502, 503, 504]);
const SAME_ORIGIN_TIMEOUT_MS = 6500;
const CROSS_ORIGIN_TIMEOUT_MS = 2200;
const UNREACHABLE_ORIGIN_TTL_MS = 5 * 60 * 1000;

// Memoize static-SPA detection per resolved API origin so Cloudflare Workers / Android APK
// never wastes round-trips requesting HTML from non-existent `/api/*` endpoints.
const staticSpaOriginsCache = new Set<string>();
// Short-lived memoization for cross-origin API hosts that fail CORS/network/5xx probes
// so reveal/create calls fall back to direct Firestore in 0ms instead of stalling repeatedly.
const unreachableOriginsCache = new Map<string, number>();

function extractOriginKey(resolvedUrl: string): string {
  try {
    if (/^https?:\/\//i.test(resolvedUrl)) {
      return new URL(resolvedUrl).origin.toLowerCase();
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin.toLowerCase();
    }
  } catch {
    // Fallback to relative key
  }
  return 'same-origin';
}

function isCrossOriginResolvedUrl(resolvedUrl: string): boolean {
  if (!/^https?:\/\//i.test(resolvedUrl)) return false;
  if (typeof window === 'undefined' || !window.location?.origin) return true;
  try {
    return (
      new URL(resolvedUrl).origin.toLowerCase() !==
      window.location.origin.toLowerCase()
    );
  } catch {
    return true;
  }
}

/**
 * Authoritative online check that prefers Android's native `ConnectivityManager`
 * via `window.AndroidBridge.getNetworkStatusJson()` when running inside the APK WebView,
 * because `navigator.onLine` can falsely report offline or stay stale in Android WebView.
 */
export function resolveNitroOnlineStatus(): boolean {
  if (typeof window !== 'undefined') {
    const bridge = (
      window as unknown as {
        AndroidBridge?: { getNetworkStatusJson?: () => string };
      }
    ).AndroidBridge;
    if (bridge && typeof bridge.getNetworkStatusJson === 'function') {
      try {
        const raw = bridge.getNetworkStatusJson();
        if (raw) {
          const parsed = JSON.parse(raw) as { connected?: unknown };
          if (typeof parsed.connected === 'boolean') {
            return parsed.connected;
          }
        }
      } catch {
        // Fall through to navigator.onLine
      }
    }
  }
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function resetNitroApiTransportCache(): void {
  staticSpaOriginsCache.clear();
  unreachableOriginsCache.clear();
}

export function isNitroApiOriginMarkedStaticSpa(apiPath: string): boolean {
  const resolvedUrl = resolveNitroApiUrl(apiPath);
  return staticSpaOriginsCache.has(extractOriginKey(resolvedUrl));
}

export function isNitroApiOriginTemporarilyUnreachable(
  apiPath: string,
  nowMillis: number = Date.now()
): boolean {
  const resolvedUrl = resolveNitroApiUrl(apiPath);
  const originKey = extractOriginKey(resolvedUrl);
  const expiresAt = unreachableOriginsCache.get(originKey);
  if (expiresAt === undefined) return false;
  if (nowMillis >= expiresAt) {
    unreachableOriginsCache.delete(originKey);
    return false;
  }
  return true;
}

/**
 * Attempts to call a Nitro JSON `/api/*` endpoint.
 *
 * Distinguishes between:
 *  - A live JSON backend (returns `{ available: true, ok, status, data }`, including real 4xx business responses)
 *  - A static SPA host such as Cloudflare Workers Assets (`200 text/html` returning `index.html`) or
 *    an unreachable backend (`404/405` non-JSON or network/CORS error), returning `{ available: false, reason }`
 *    so callers can seamlessly execute the authoritative direct-Firestore fallback.
 */
export async function tryFetchNitroJsonApi<T>(
  apiPath: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<NitroJsonApiFetchResult<T>> {
  const resolvedUrl = resolveNitroApiUrl(apiPath);
  const originKey = extractOriginKey(resolvedUrl);
  const isCrossOrigin = isCrossOriginResolvedUrl(resolvedUrl);

  if (staticSpaOriginsCache.has(originKey)) {
    return {
      available: false,
      reason: 'STATIC_SPA_HTML',
    };
  }

  if (isCrossOrigin) {
    const cachedExpiry = unreachableOriginsCache.get(originKey);
    if (cachedExpiry !== undefined) {
      if (Date.now() < cachedExpiry) {
        return {
          available: false,
          reason: 'NETWORK_ERROR',
        };
      }
      unreachableOriginsCache.delete(originKey);
    }
  }

  let res: Response;
  const controller =
    !init.signal && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timeoutMs = isCrossOrigin
    ? CROSS_ORIGIN_TIMEOUT_MS
    : SAME_ORIGIN_TIMEOUT_MS;
  const timeoutId =
    controller !== null
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    res = await fetchImpl(
      resolvedUrl,
      controller ? { ...init, signal: controller.signal } : init
    );
  } catch {
    if (isCrossOrigin) {
      unreachableOriginsCache.set(originKey, Date.now() + UNREACHABLE_ORIGIN_TTL_MS);
    }
    return {
      available: false,
      reason: 'NETWORK_ERROR',
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJsonHeader = contentType.includes('application/json');

  if (!isJsonHeader) {
    if (contentType.includes('text/html') || res.status === 404 || res.status === 405) {
      staticSpaOriginsCache.add(originKey);
      return {
        available: false,
        reason: 'STATIC_SPA_HTML',
        status: res.status,
      };
    }
    if (STATIC_API_UNAVAILABLE_STATUSES.has(res.status)) {
      if (isCrossOrigin) {
        unreachableOriginsCache.set(originKey, Date.now() + UNREACHABLE_ORIGIN_TTL_MS);
      }
      return {
        available: false,
        reason: 'UNAVAILABLE_STATUS',
        status: res.status,
      };
    }
  }

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    if (isCrossOrigin) {
      unreachableOriginsCache.set(originKey, Date.now() + UNREACHABLE_ORIGIN_TTL_MS);
    }
    return {
      available: false,
      reason: 'NETWORK_ERROR',
      status: res.status,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    staticSpaOriginsCache.add(originKey);
    return {
      available: false,
      reason: 'STATIC_SPA_HTML',
      status: res.status,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        available: false,
        reason: 'INVALID_JSON',
        status: res.status,
      };
    }
    const parsedObj = parsed as Record<string, unknown>;
    if (
      res.status >= 500 ||
      ((res.status === 404 || res.status === 405) &&
        parsedObj.errorCode === 'API_NOT_FOUND')
    ) {
      if (isCrossOrigin && res.status >= 500) {
        unreachableOriginsCache.set(originKey, Date.now() + UNREACHABLE_ORIGIN_TTL_MS);
      }
      return {
        available: false,
        reason: 'UNAVAILABLE_STATUS',
        status: res.status,
      };
    }
    unreachableOriginsCache.delete(originKey);
    return {
      available: true,
      ok: res.ok,
      status: res.status,
      data: parsed as T,
    };
  } catch {
    if (!isJsonHeader) {
      staticSpaOriginsCache.add(originKey);
    }
    return {
      available: false,
      reason: 'INVALID_JSON',
      status: res.status,
    };
  }
}
