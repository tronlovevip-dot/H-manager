import { toArabicError } from './hotspotLogic';
import {
  hasNativeMikrotikBridge,
  MSG_CONNECT_WIFI_FIRST,
  nativeMikrotikLogin,
  nativeMikrotikLogout,
  nativeMikrotikStatus,
} from './mikrotikBridge';

export const DEFAULT_HOTSPOT_GATEWAY_HOST = '10.0.0.1';
export const DEFAULT_HOTSPOT_BASE_URL = `http://${DEFAULT_HOTSPOT_GATEWAY_HOST}`;
export const DEFAULT_HOTSPOT_LOGIN_ENDPOINT = `${DEFAULT_HOTSPOT_BASE_URL}/login`;
export const DEFAULT_HOTSPOT_APP_URL = `${DEFAULT_HOTSPOT_BASE_URL}/app.html`;

export interface HotspotGatewayUrls {
  host: string;
  baseUrl: string;
  loginUrl: string;
  logoutUrl: string;
  statusApiUrl: string;
  appUrl: string;
}

export interface MikrotikStatusSnapshot {
  username?: string;
  ip?: string;
  bytesIn?: number;
  bytesOut?: number;
  remainBytesTotal?: number;
  sessionTimeLeft?: string;
  uptime?: string;
}

export interface GatewayAuthResult {
  ok: boolean;
  liveRouterConnected: boolean;
  rejectedByRouter?: boolean;
  errorMessage?: string;
}

export function resolveHotspotGatewayUrls(loginEndpoint?: string): HotspotGatewayUrls {
  const raw = (loginEndpoint ?? '').trim();
  const normalizedInput =
    raw.length === 0
      ? DEFAULT_HOTSPOT_LOGIN_ENDPOINT
      : /^https?:\/\//i.test(raw)
        ? raw
        : `http://${raw.replace(/^\/+/, '')}`;

  try {
    const parsed = new URL(normalizedInput);
    const baseUrl = `${parsed.protocol}//${parsed.host}`;
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/login';
    const loginUrl = `${baseUrl}${path}`;
    const logoutPath = path.includes('/login')
      ? path.replace('/login', '/logout')
      : '/logout';

    return {
      host: parsed.hostname || DEFAULT_HOTSPOT_GATEWAY_HOST,
      baseUrl,
      loginUrl,
      logoutUrl: `${baseUrl}${logoutPath}`,
      statusApiUrl: `${baseUrl}/api_status.html`,
      appUrl: `${baseUrl}/app.html`,
    };
  } catch {
    return {
      host: DEFAULT_HOTSPOT_GATEWAY_HOST,
      baseUrl: DEFAULT_HOTSPOT_BASE_URL,
      loginUrl: DEFAULT_HOTSPOT_LOGIN_ENDPOINT,
      logoutUrl: `${DEFAULT_HOTSPOT_BASE_URL}/logout`,
      statusApiUrl: `${DEFAULT_HOTSPOT_BASE_URL}/api_status.html`,
      appUrl: DEFAULT_HOTSPOT_APP_URL,
    };
  }
}

export function migrateLegacyGatewayConfig<
  T extends { loginEndpoint?: string; estr?: string; welcomeMessage?: string }
>(config: T): T {
  const next = { ...config };

  if (!next.loginEndpoint || /\/\/www\.n\.net(\/|$)/i.test(next.loginEndpoint)) {
    next.loginEndpoint = DEFAULT_HOTSPOT_LOGIN_ENDPOINT;
  }

  if (typeof next.estr === 'string' && /\/\/www\.n\.net(\/|$)/i.test(next.estr)) {
    next.estr = next.estr.replace(/https?:\/\/www\.n\.net/gi, DEFAULT_HOTSPOT_BASE_URL);
  }

  if (typeof next.welcomeMessage === 'string' && /www\.n\.net/i.test(next.welcomeMessage)) {
    next.welcomeMessage = next.welcomeMessage.replace(/www\.n\.net/gi, DEFAULT_HOTSPOT_GATEWAY_HOST);
  }

  return next;
}

export function parseMikrotikApiStatusPayload(rawText: string): MikrotikStatusSnapshot | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const data = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    const toNum = (val: unknown): number | undefined => {
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
      if (typeof val === 'string' && val.trim() !== '') {
        const parsed = Number(val.trim());
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
      return undefined;
    };

    const strOrUndef = (val: unknown): string | undefined =>
      typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;

    return {
      username: strOrUndef(data.username ?? data.user),
      ip: strOrUndef(data.ip),
      bytesIn: toNum(data.bytes_in ?? data.bytesIn),
      bytesOut: toNum(data.bytes_out ?? data.bytesOut),
      remainBytesTotal: toNum(data.remain_bytes_total ?? data.remainBytesTotal),
      sessionTimeLeft: strOrUndef(data.session_time_left ?? data.sessionTimeLeft),
      uptime: strOrUndef(data.uptime),
    };
  } catch {
    return null;
  }
}

export function extractMikrotikRouterError(htmlBody: string): string | null {
  if (!htmlBody) return null;
  const match = htmlBody.match(/class=["']err["'][^>]*>([^<]+)</i);
  const raw = match?.[1]?.trim();
  return raw ? toArabicError(raw) : null;
}

function canAttemptGatewayHttpFetch(targetUrl: string): boolean {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  const isHttpTarget = targetUrl.toLowerCase().startsWith('http://');
  const pageIsHttps = window.location.protocol === 'https:';
  // Avoid Mixed-Content browser errors in HTTPS cloud previews while allowing direct HTTP/LAN & native Android WebView calls
  if (isHttpTarget && pageIsHttps && !window.AndroidBridge) {
    return false;
  }
  return true;
}

export async function authenticateWithMikrotikGateway(params: {
  username: string;
  password: string;
  speedValue: string;
  loginEndpoint?: string;
  timeoutMs?: number;
}): Promise<GatewayAuthResult> {
  const urls = resolveHotspotGatewayUrls(params.loginEndpoint);

  if (hasNativeMikrotikBridge()) {
    const nativeRes = await nativeMikrotikLogin({
      loginUrl: urls.loginUrl,
      username: params.username,
      password: params.password,
      domain: params.speedValue,
      timeoutMs: params.timeoutMs ?? 6000,
    });

    if (nativeRes) {
      if (!nativeRes.wifiConnected || nativeRes.errorCode === 'NO_WIFI') {
        return {
          ok: false,
          liveRouterConnected: false,
          rejectedByRouter: false,
          errorMessage: MSG_CONNECT_WIFI_FIRST,
        };
      }

      const routerErr = extractMikrotikRouterError(nativeRes.body);
      if (routerErr) {
        return {
          ok: false,
          liveRouterConnected: true,
          rejectedByRouter: true,
          errorMessage: routerErr,
        };
      }

      if (nativeRes.ok || nativeRes.redirectedExternal) {
        return { ok: true, liveRouterConnected: true };
      }

      if (nativeRes.statusCode >= 400) {
        return {
          ok: false,
          liveRouterConnected: true,
          rejectedByRouter: true,
          errorMessage:
            'رفضت بوابة الهوتسبوت (10.0.0.1) إتمام تسجيل الدخول. تأكد من صلاحية الكرت.',
        };
      }

      return {
        ok: false,
        liveRouterConnected: false,
        rejectedByRouter: false,
        errorMessage:
          nativeRes.errorMessage ||
          `تعذر الوصول إلى بوابة الشبكة (${urls.host}) عبر الواي فاي. تأكد من اتصالك بشبكة نيترو.`,
      };
    }
  }

  if (!canAttemptGatewayHttpFetch(urls.loginUrl)) {
    return {
      ok: false,
      liveRouterConnected: false,
      rejectedByRouter: false,
      errorMessage:
        'تعذر الاتصال ببوابة الشبكة الفعلية (10.0.0.1). تأكد من اتصالك بشبكة نيترو عبر Wi-Fi وأن الكرت صالح.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 2000);

  try {
    const body = new URLSearchParams({
      username: params.username,
      password: params.password,
      domain: params.speedValue,
      dst: '',
      popup: 'true',
    });

    const response = await fetch(urls.loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: body.toString(),
      cache: 'no-store',
      signal: controller.signal,
    });

    const html = await response.text();
    const routerErr = extractMikrotikRouterError(html);
    if (routerErr) {
      return {
        ok: false,
        liveRouterConnected: true,
        rejectedByRouter: true,
        errorMessage: routerErr,
      };
    }

    if (response.ok) {
      return { ok: true, liveRouterConnected: true };
    }

    return {
      ok: false,
      liveRouterConnected: false,
      rejectedByRouter: false,
      errorMessage:
        'رفضت بوابة الهوتسبوت (10.0.0.1) إتمام تسجيل الدخول. تأكد من صلاحية الكرت.',
    };
  } catch {
    return {
      ok: false,
      liveRouterConnected: false,
      rejectedByRouter: false,
      errorMessage:
        'تعذر الوصول إلى بوابة الشبكة (10.0.0.1). تأكد من اتصالك بشبكة نيترو — لا يُسمح بالدخول بكروت وهمية.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function logoutFromMikrotikGateway(loginEndpoint?: string): Promise<boolean> {
  const urls = resolveHotspotGatewayUrls(loginEndpoint);
  if (hasNativeMikrotikBridge()) {
    const nativeRes = await nativeMikrotikLogout(urls.logoutUrl);
    if (nativeRes !== null) {
      return Boolean(nativeRes.ok);
    }
  }

  if (!canAttemptGatewayHttpFetch(urls.logoutUrl)) {
    return false;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1600);
  try {
    const res = await fetch(urls.logoutUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pollMikrotikGatewayStatus(
  loginEndpoint?: string
): Promise<MikrotikStatusSnapshot | null> {
  const urls = resolveHotspotGatewayUrls(loginEndpoint);
  if (hasNativeMikrotikBridge()) {
    const nativeRes = await nativeMikrotikStatus(`${urls.statusApiUrl}?t=${Date.now()}`);
    if (nativeRes !== null) {
      if (nativeRes.ok) {
        const parsed = parseMikrotikApiStatusPayload(nativeRes.body);
        if (parsed) return parsed;
      }
      if (nativeRes.wifiConnected && nativeRes.statusCode === 404) {
        const fallbackRes = await nativeMikrotikStatus(`${urls.baseUrl}/status?t=${Date.now()}`);
        if (fallbackRes?.ok) {
          return parseMikrotikApiStatusPayload(fallbackRes.body);
        }
      }
      return null;
    }
  }

  if (!canAttemptGatewayHttpFetch(urls.statusApiUrl)) {
    return null;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(`${urls.statusApiUrl}?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const raw = await res.text();
    return parseMikrotikApiStatusPayload(raw);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
