const ANDROID_ASSET_HOST = 'appassets.androidplatform.net';

function sanitizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Returns true ONLY when running inside the bundled Android WebView shell
 * (`https://appassets.androidplatform.net` or `file:`), where relative `/api/*`
 * routes do not exist and `NITRO_API_BASE_URL` may point to a static SPA host.
 * Leaves standard Web deployments completely untouched.
 */
export function isBundledAndroidWebView(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const host = (window.location?.hostname || '').toLowerCase();
  const protocol = (window.location?.protocol || '').toLowerCase();
  return host === ANDROID_ASSET_HOST || protocol === 'file:';
}

/**
 * Resolves `/api/*` endpoint URLs consistently across Web and the unified Android WebView.
 *
 * - On Web (same-origin Express/Vite server): returns the relative path unchanged (`/api/...`).
 * - Inside the bundled Android WebView (`https://appassets.androidplatform.net`):
 *   prepends the configured backend origin from `window.AndroidBridge.getApiBaseUrl()`
 *   (or `VITE_API_BASE_URL` build env) so server-side ad & Nitro Cards APIs work identically.
 */
export function resolveNitroApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window === 'undefined') {
    return normalizedPath;
  }

  if (!isBundledAndroidWebView()) {
    return normalizedPath;
  }

  const bridgeBase = sanitizeBaseUrl(window.AndroidBridge?.getApiBaseUrl?.());
  if (bridgeBase) {
    return `${bridgeBase}${normalizedPath}`;
  }

  const envBase = sanitizeBaseUrl(
    (import.meta as unknown as { env?: Record<string, unknown> })?.env
      ?.VITE_API_BASE_URL
  );
  if (envBase) {
    return `${envBase}${normalizedPath}`;
  }

  return normalizedPath;
}
