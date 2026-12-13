import { toArabicError } from './hotspotLogic';
import {
  buildMikrotikDomainParam,
  computeMikrotikChapResponse,
  extractMikrotikChapChallenge,
} from './mikrotikChap';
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
  statusSnapshot?: MikrotikStatusSnapshot;
}

export interface MikrotikStatusEvaluation {
  verifiedLoggedIn: boolean;
  explicitLoggedIn?: boolean;
  routerError: string | null;
  hasLoginForm: boolean;
  hasLogoutIndicator: boolean;
  isRedirectStub: boolean;
  snapshot: MikrotikStatusSnapshot | null;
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

const ROUTER_PLACEHOLDER_RE = /^\$\([^)]+\)$/;

function cleanRouterValue(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || ROUTER_PLACEHOLDER_RE.test(trimmed)) return undefined;
  return trimmed;
}

function parseLoggedInFlag(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') {
    if (val === 1) return true;
    if (val === 0) return false;
    return undefined;
  }
  const cleaned = cleanRouterValue(val)?.toLowerCase();
  if (!cleaned) return undefined;
  if (cleaned === 'true' || cleaned === 'yes' || cleaned === '1' || cleaned === 'on' || cleaned === 'active') {
    return true;
  }
  if (cleaned === 'false' || cleaned === 'no' || cleaned === '0' || cleaned === 'off') {
    return false;
  }
  return undefined;
}

function extractNitroStatusJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  const tagMatch = trimmed.match(
    /<(?:script|div|span|pre)[^>]*id=["']?nitro-status-json["']?[^>]*>([\s\S]*?)<\/(?:script|div|span|pre)>/i
  );
  if (tagMatch?.[1]) {
    const inner = tagMatch[1].trim();
    const first = inner.indexOf('{');
    const last = inner.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        const parsed = JSON.parse(inner.slice(first, last + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Fall through
      }
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function buildStatusSnapshotFromJson(
  data: Record<string, unknown>
): MikrotikStatusSnapshot | null {
  const toNum = (val: unknown): number | undefined => {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
    const cleaned = cleanRouterValue(val);
    if (cleaned !== undefined) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return undefined;
  };

  const snapshot: MikrotikStatusSnapshot = {
    username: cleanRouterValue(data.username ?? data.user),
    ip: cleanRouterValue(data.ip),
    bytesIn: toNum(data.bytes_in ?? data.bytesIn),
    bytesOut: toNum(data.bytes_out ?? data.bytesOut),
    remainBytesTotal: toNum(data.remain_bytes_total ?? data.remainBytesTotal),
    sessionTimeLeft: cleanRouterValue(data.session_time_left ?? data.sessionTimeLeft),
    uptime: cleanRouterValue(data.uptime),
  };

  const hasAnyTelemetry = Boolean(
    snapshot.username ||
      snapshot.ip ||
      snapshot.bytesIn !== undefined ||
      snapshot.bytesOut !== undefined ||
      snapshot.remainBytesTotal !== undefined ||
      snapshot.sessionTimeLeft ||
      snapshot.uptime
  );
  return hasAnyTelemetry ? snapshot : null;
}

export function parseMikrotikApiStatusPayload(rawText: string): MikrotikStatusSnapshot | null {
  const data = extractNitroStatusJsonObject(rawText);
  if (!data) return null;

  const explicitLoggedIn = parseLoggedInFlag(data.loggedIn ?? data.logged_in);
  if (explicitLoggedIn === false) return null;

  const jsonErr =
    cleanRouterValue(data.error) ||
    cleanRouterValue(data.error_orig) ||
    cleanRouterValue(data.errorOrig);
  if (jsonErr) return null;

  return buildStatusSnapshotFromJson(data);
}

export function extractMikrotikRouterError(htmlBody: string): string | null {
  const body = (htmlBody || '').trim();
  if (!body) return null;

  // 1) JSON / #nitro-status-json error fields
  const json = extractNitroStatusJsonObject(body);
  if (json) {
    const errVal =
      cleanRouterValue(json.error) ||
      cleanRouterValue(json.error_orig) ||
      cleanRouterValue(json.errorOrig);
    if (errVal) {
      return toArabicError(errVal);
    }
    if (
      typeof json.action === 'string' &&
      json.action.trim().toLowerCase() === 'onloginerror'
    ) {
      const fallbackMsg = cleanRouterValue(json.message) || 'invalid username or password';
      return toArabicError(fallbackMsg);
    }
  }

  // 2) HTML error containers
  const htmlPatterns = [
    /<[^>]*class=["'][^"']*\b(?:err|error|error-msg|alert-danger)\b[^"']*["'][^>]*>([\s\S]*?)<\//i,
    /<[^>]*class=(?:err|error|error-msg)\b[^>]*>([\s\S]*?)<\//i,
    /<[^>]*id=["']?(?:err|error|error-msg|errorMessage)\b["']?[^>]*>([\s\S]*?)<\//i,
  ];
  for (const regex of htmlPatterns) {
    const match = body.match(regex);
    if (match?.[1]) {
      const stripped = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const cleaned = cleanRouterValue(stripped);
      if (cleaned) {
        return toArabicError(cleaned);
      }
    }
  }

  // 3) Inline JS error or direct RouterOS failure messages (excluding static error-dictionary scripts)
  const isStaticDictionary =
    body.includes('simultaneous session limit reached|no more sessions') ||
    body.includes('ERROR_PATTERNS');

  if (!isStaticDictionary) {
    const jsErrMatch = body.match(
      /var\s+(?:error|errMsg|loginError)\s*=\s*["']([^"']+)["']/i
    );
    const jsErr = cleanRouterValue(jsErrMatch?.[1]);
    if (jsErr) {
      return toArabicError(jsErr);
    }

    const lower = body.toLowerCase();
    const directPhrases = [
      'invalid username or password',
      'simultaneous session limit reached',
      'no more sessions are allowed',
      'uptime limit reached',
      'no more online time',
      'traffic limit reached',
      'transfer limit reached',
      'no valid profile found',
      'invalid calling-station-id',
      'invalid password',
      'radius server is not responding',
      'web browser did not send challenge response',
    ];
    for (const phrase of directPhrases) {
      if (lower.includes(phrase)) {
        return toArabicError(phrase);
      }
    }

    const userNotFound = body.match(/user\s+[^\s<"']+\s+not\s+found/i);
    if (userNotFound?.[0]) {
      return toArabicError(userNotFound[0]);
    }
  }

  return null;
}

export function hasMikrotikLoginForm(rawBody: string): boolean {
  const body = rawBody || '';
  if (!body.trim()) return false;
  if (!/<form\b/i.test(body)) return false;
  return /(?:name\s*=\s*["']?(?:username|password|login)\b|action\s*=\s*["']?[^"'\s>]*\/login\b)/i.test(
    body
  );
}

export function isNitroTemplateRedirectStub(rawBody: string): boolean {
  const body = (rawBody || '').trim();
  if (!body) return false;
  if (extractNitroStatusJsonObject(body)) return false;
  if (hasMikrotikLoginForm(body)) return false;
  return /window\.location\.href/i.test(body) && /index\.html/i.test(body);
}

export function evaluateMikrotikStatusBody(
  rawBody: string,
  httpCode = 200
): MikrotikStatusEvaluation {
  const body = rawBody || '';
  const routerError = extractMikrotikRouterError(body);
  const hasLoginForm = hasMikrotikLoginForm(body);
  const isRedirectStub = isNitroTemplateRedirectStub(body);

  const json = extractNitroStatusJsonObject(body);
  const explicitLoggedIn = json
    ? parseLoggedInFlag(json.loggedIn ?? json.logged_in)
    : undefined;
  const snapshot =
    json && explicitLoggedIn !== false && !routerError
      ? buildStatusSnapshotFromJson(json)
      : null;

  const hasLogoutIndicator =
    /(?:\blink-logout\b|href\s*=\s*["'][^"']*\/logout\b|action\s*=\s*["'][^"']*\/logout\b|name\s*=\s*["']?logout\b)/i.test(
      body
    );

  const httpOk = httpCode >= 200 && httpCode < 400;
  const verifiedLoggedIn = Boolean(
    httpOk &&
      !routerError &&
      explicitLoggedIn !== false &&
      !isRedirectStub &&
      (explicitLoggedIn === true ||
        (!hasLoginForm && (hasLogoutIndicator || snapshot !== null)))
  );

  return {
    verifiedLoggedIn,
    explicitLoggedIn,
    routerError,
    hasLoginForm,
    hasLogoutIndicator,
    isRedirectStub,
    snapshot,
  };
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

const DEFAULT_ROUTER_REJECTED_MSG =
  'رفضت بوابة الهوتسبوت (10.0.0.1) إتمام تسجيل الدخول. تأكد من صلاحية الكرت وعدم انتهاء رصيده.';

export async function authenticateWithMikrotikGateway(params: {
  username: string;
  password: string;
  speedValue: string;
  blockGoogleUpdates?: boolean;
  loginEndpoint?: string;
  timeoutMs?: number;
}): Promise<GatewayAuthResult> {
  const urls = resolveHotspotGatewayUrls(params.loginEndpoint);
  const directStatusUrl = `${urls.baseUrl}/status`;
  const formattedDomain = buildMikrotikDomainParam(
    params.speedValue,
    params.blockGoogleUpdates
  );

  if (hasNativeMikrotikBridge()) {
    const nativeRes = await nativeMikrotikLogin({
      loginUrl: urls.loginUrl,
      username: params.username,
      password: params.password,
      domain: formattedDomain,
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

      const loginError =
        cleanRouterValue(nativeRes.routerError) ||
        extractMikrotikRouterError(nativeRes.body);
      if (loginError) {
        return {
          ok: false,
          liveRouterConnected: true,
          rejectedByRouter: true,
          errorMessage: loginError,
        };
      }

      if (nativeRes.statusCode >= 400 && !nativeRes.redirectedExternal) {
        return {
          ok: false,
          liveRouterConnected: true,
          rejectedByRouter: true,
          errorMessage: DEFAULT_ROUTER_REJECTED_MSG,
        };
      }

      if (nativeRes.statusCode === 0 && !nativeRes.redirectedExternal) {
        return {
          ok: false,
          liveRouterConnected: false,
          rejectedByRouter: false,
          errorMessage:
            nativeRes.errorMessage ||
            `تعذر الوصول إلى بوابة الشبكة (${urls.host}) عبر الواي فاي. تأكد من اتصالك بشبكة نيترو.`,
        };
      }

      // Mandatory confirmatory /status verification (either already returned by native plugin or queried directly)
      let statusBody = nativeRes.statusBody;
      let statusCode = nativeRes.statusCode;

      if (statusBody === undefined) {
        const statusRes = await nativeMikrotikStatus(directStatusUrl, 4000);
        if (!statusRes || !statusRes.wifiConnected || statusRes.statusCode === 0) {
          return {
            ok: false,
            liveRouterConnected: false,
            rejectedByRouter: false,
            errorMessage:
              statusRes?.errorMessage ||
              `تعذر تأكيد حالة الكرت من بوابة الشبكة (${urls.host}/status).`,
          };
        }
        statusBody = statusRes.body;
        statusCode = statusRes.statusCode;
      }

      let statusEval = evaluateMikrotikStatusBody(statusBody, statusCode);

      if (statusEval.isRedirectStub && !statusEval.routerError) {
        const varRes = await nativeMikrotikStatus(`${directStatusUrl}?var=callBack`, 3500);
        if (varRes?.wifiConnected && varRes.statusCode >= 200 && varRes.statusCode < 400) {
          statusBody = varRes.body;
          statusCode = varRes.statusCode;
          statusEval = evaluateMikrotikStatusBody(statusBody, statusCode);
        }
        if (
          !statusEval.verifiedLoggedIn &&
          !statusEval.routerError &&
          !statusEval.hasLoginForm
        ) {
          const apiRes = await nativeMikrotikStatus(urls.statusApiUrl, 3500);
          if (apiRes?.wifiConnected && apiRes.statusCode >= 200 && apiRes.statusCode < 400) {
            const apiEval = evaluateMikrotikStatusBody(apiRes.body, apiRes.statusCode);
            if (apiEval.verifiedLoggedIn || apiEval.routerError) {
              statusEval = apiEval;
            }
          }
        }
      }

      const finalError = statusEval.routerError || cleanRouterValue(nativeRes.routerError);
      if (finalError) {
        return {
          ok: false,
          liveRouterConnected: true,
          rejectedByRouter: true,
          errorMessage: finalError,
        };
      }

      if (
        statusEval.verifiedLoggedIn &&
        (nativeRes.loggedIn === undefined || nativeRes.loggedIn === true)
      ) {
        return {
          ok: true,
          liveRouterConnected: true,
          statusSnapshot: statusEval.snapshot ?? undefined,
        };
      }

      return {
        ok: false,
        liveRouterConnected: true,
        rejectedByRouter: true,
        errorMessage: nativeRes.errorMessage || DEFAULT_ROUTER_REJECTED_MSG,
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
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 3000);

  try {
    const buildPostBody = (pwd: string) =>
      new URLSearchParams({
        username: params.username,
        password: pwd,
        domain: formattedDomain,
        dst: '',
        popup: 'true',
        var: 'callBack',
      }).toString();

    let response = await fetch(urls.loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: buildPostBody(params.password),
      cache: 'no-store',
      signal: controller.signal,
    });

    let html = await response.text();
    const chapChallenge = extractMikrotikChapChallenge(html);
    if (chapChallenge) {
      const chapPassword = computeMikrotikChapResponse(
        chapChallenge.chapId,
        params.password,
        chapChallenge.chapChallenge
      );
      response = await fetch(chapChallenge.loginActionUrl ?? urls.loginUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: buildPostBody(chapPassword),
        cache: 'no-store',
        signal: controller.signal,
      });
      html = await response.text();
    }

    const routerErr = extractMikrotikRouterError(html);
    if (routerErr) {
      return {
        ok: false,
        liveRouterConnected: true,
        rejectedByRouter: true,
        errorMessage: routerErr,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        liveRouterConnected: true,
        rejectedByRouter: true,
        errorMessage: DEFAULT_ROUTER_REJECTED_MSG,
      };
    }

    // Mandatory confirmatory GET to http://10.0.0.1/status
    const statusRes = await fetch(directStatusUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const statusBody = await statusRes.text();
    let statusEval = evaluateMikrotikStatusBody(statusBody, statusRes.status);

    if (statusEval.isRedirectStub && !statusEval.routerError) {
      const varStatusRes = await fetch(`${directStatusUrl}?var=callBack`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (varStatusRes.ok) {
        statusEval = evaluateMikrotikStatusBody(
          await varStatusRes.text(),
          varStatusRes.status
        );
      }
      if (
        !statusEval.verifiedLoggedIn &&
        !statusEval.routerError &&
        !statusEval.hasLoginForm
      ) {
        const apiStatusRes = await fetch(urls.statusApiUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (apiStatusRes.ok) {
          const apiEval = evaluateMikrotikStatusBody(
            await apiStatusRes.text(),
            apiStatusRes.status
          );
          if (apiEval.verifiedLoggedIn || apiEval.routerError) {
            statusEval = apiEval;
          }
        }
      }
    }

    if (statusEval.routerError) {
      return {
        ok: false,
        liveRouterConnected: true,
        rejectedByRouter: true,
        errorMessage: statusEval.routerError,
      };
    }

    if (statusEval.verifiedLoggedIn) {
      return {
        ok: true,
        liveRouterConnected: true,
        statusSnapshot: statusEval.snapshot ?? undefined,
      };
    }

    return {
      ok: false,
      liveRouterConnected: true,
      rejectedByRouter: true,
      errorMessage: DEFAULT_ROUTER_REJECTED_MSG,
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
