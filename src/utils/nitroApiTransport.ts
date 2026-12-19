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

// Memoize static-SPA detection per resolved API origin so Cloudflare Workers / Android APK
// never wastes round-trips requesting HTML from non-existent `/api/*` endpoints.
const staticSpaOriginsCache = new Set<string>();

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

export function resetNitroApiTransportCache(): void {
  staticSpaOriginsCache.clear();
}

export function isNitroApiOriginMarkedStaticSpa(apiPath: string): boolean {
  const resolvedUrl = resolveNitroApiUrl(apiPath);
  return staticSpaOriginsCache.has(extractOriginKey(resolvedUrl));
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

  if (staticSpaOriginsCache.has(originKey)) {
    return {
      available: false,
      reason: 'STATIC_SPA_HTML',
    };
  }

  let res: Response;
  const controller =
    !init.signal && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timeoutId =
    controller !== null
      ? setTimeout(() => {
          controller.abort();
        }, 6500)
      : null;

  try {
    res = await fetchImpl(
      resolvedUrl,
      controller ? { ...init, signal: controller.signal } : init
    );
  } catch {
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
      return {
        available: false,
        reason: 'UNAVAILABLE_STATUS',
        status: res.status,
      };
    }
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
