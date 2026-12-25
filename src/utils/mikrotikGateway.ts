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
import {
  hasAndroidHotspotHttpBridge,
  hotspotHttpGet,
  parseRouterResponsePayload,
} from '../services/hotspotHttp';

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
  loggedIn?: boolean;
  username?: string;
  ip?: string;
  bytesIn?: number;
  bytesOut?: number;
  remainBytesTotal?: number;
  sessionTimeLeft?: string;
  uptime?: string;
  validity?: string;
  sps?: string;
  hasUnlimitedData?: boolean;
  hasUnlimitedTime?: boolean;
  hasTelemetryMetrics?: boolean;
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

function isExplicitUnlimitedValue(val: unknown): boolean {
  const cleaned = cleanRouterValue(val)?.toLowerCase();
  if (!cleaned) return false;
  return (
    cleaned === 'unlimited' ||
    cleaned === 'unmetered' ||
    cleaned === 'open' ||
    cleaned === '∞' ||
    cleaned === 'غير محدود' ||
    cleaned === 'غير محدودة' ||
    cleaned === 'مفتوح'
  );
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

  const parsed = parseRouterResponsePayload(trimmed);
  return parsed.json;
}

export function parseMikrotikByteValue(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  const cleaned = cleanRouterValue(val);
  if (cleaned === undefined) return undefined;

  const normalizedNum = cleaned.replace(/,/g, '');
  const direct = Number(normalizedNum);
  if (Number.isFinite(direct) && direct >= 0) {
    return Math.round(direct);
  }

  // RouterOS human-readable byte values (e.g. "60 B", "2.5 KiB", "698.4 MiB", "1.2 GiB", "700 MB")
  const unitMatch = normalizedNum.match(
    /^(\d+(?:\.\d+)?)\s*(b|bytes?|k|kb|kib|m|mb|mib|g|gb|gib|t|tb|tib)$/i
  );
  if (!unitMatch) return undefined;
  const amount = Number(unitMatch[1]);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  const unit = unitMatch[2].toLowerCase();
  if (unit === 'b' || unit === 'byte' || unit === 'bytes') return Math.round(amount);
  if (unit === 'k' || unit === 'kb' || unit === 'kib') return Math.round(amount * 1024);
  if (unit === 'm' || unit === 'mb' || unit === 'mib') return Math.round(amount * 1024 * 1024);
  if (unit === 'g' || unit === 'gb' || unit === 'gib') return Math.round(amount * 1024 * 1024 * 1024);
  if (unit === 't' || unit === 'tb' || unit === 'tib') {
    return Math.round(amount * 1024 * 1024 * 1024 * 1024);
  }
  return undefined;
}

function buildStatusSnapshotFromJson(
  data: Record<string, unknown>
): MikrotikStatusSnapshot | null {
  const explicitLoggedIn = parseLoggedInFlag(
    data.loggedIn ?? data.logged_in ?? data['logged-in']
  );
  if (explicitLoggedIn === false) return null;

  const rawRemain =
    data.remain_bytes_total ??
    data.remainBytesTotal ??
    data.remain_bytes_total_nice ??
    data.remainBytesTotalNice ??
    data.remain_bytes ??
    data.remainBytes ??
    data.remain_bytes_nice ??
    data.remainBytesNice ??
    data['remain-bytes-total'] ??
    data['remain-bytes-total-nice'] ??
    data['remain-bytes'] ??
    data['remain-bytes-nice'] ??
    data.bytes_remain ??
    data.bytesRemain ??
    data.traffic_left ??
    data.trafficLeft ??
    data.remaining_bytes ??
    data.remainingBytes;
  const hasUnlimitedData = isExplicitUnlimitedValue(rawRemain);
  const remainBytesTotal = hasUnlimitedData
    ? undefined
    : parseMikrotikByteValue(rawRemain);

  const rawTimeLeft =
    data.session_time_left ??
    data.sessionTimeLeft ??
    data['session-time-left'] ??
    data.time_left ??
    data.timeLeft ??
    data['time-left'] ??
    data.remaining_time ??
    data.remainingTime ??
    data.uptime_left ??
    data.uptimeLeft;
  const hasUnlimitedTime = isExplicitUnlimitedValue(rawTimeLeft);
  const sessionTimeLeft = hasUnlimitedTime
    ? undefined
    : cleanRouterValue(rawTimeLeft);

  const bytesIn = parseMikrotikByteValue(
    data.bytes_in ??
      data.bytesIn ??
      data.bytes_in_nice ??
      data.bytesInNice ??
      data['bytes-in'] ??
      data['bytes-in-nice']
  );
  const bytesOut = parseMikrotikByteValue(
    data.bytes_out ??
      data.bytesOut ??
      data.bytes_out_nice ??
      data.bytesOutNice ??
      data['bytes-out'] ??
      data['bytes-out-nice']
  );
  const uptime = cleanRouterValue(
    data.uptime ?? data.session_uptime ?? data.sessionUptime
  );
  const validity = cleanRouterValue(
    data.validity ??
      data.card_validity ??
      data.cardValidity ??
      data.valid_until ??
      data.validUntil ??
      data.expires_at ??
      data.expiresAt ??
      data.expire_date ??
      data.expireDate
  );
  const hasTelemetryMetrics = Boolean(
    bytesIn !== undefined ||
      bytesOut !== undefined ||
      remainBytesTotal !== undefined ||
      hasUnlimitedData ||
      sessionTimeLeft ||
      hasUnlimitedTime ||
      uptime ||
      validity
  );

  const sps = cleanRouterValue(data.sps ?? data.domain);
  const snapshot: MikrotikStatusSnapshot = {
    loggedIn: explicitLoggedIn,
    username: cleanRouterValue(
      data.username ??
        data.userName ??
        data.user_name ??
        data.user ??
        data.card ??
        data.voucher ??
        data['user-name']
    ),
    ip: cleanRouterValue(data.ip ?? data['client-ip']),
    bytesIn,
    bytesOut,
    remainBytesTotal,
    sessionTimeLeft,
    uptime,
    validity,
    sps,
    hasUnlimitedData,
    hasUnlimitedTime,
    hasTelemetryMetrics,
  };

  const hasAnyTelemetry = Boolean(
    explicitLoggedIn === true ||
      snapshot.username ||
      snapshot.ip ||
      snapshot.sps ||
      hasTelemetryMetrics
  );
  return hasAnyTelemetry ? snapshot : null;
}

function mergeMikrotikStatusSnapshots(
  primary: MikrotikStatusSnapshot | null | undefined,
  secondary: MikrotikStatusSnapshot | null | undefined
): MikrotikStatusSnapshot | null {
  if (!primary) return secondary ?? null;
  if (!secondary) return primary;
  const remainBytesTotal = primary.hasUnlimitedData
    ? undefined
    : primary.remainBytesTotal ?? secondary.remainBytesTotal;
  const hasUnlimitedData =
    remainBytesTotal === undefined &&
    Boolean(primary.hasUnlimitedData || secondary.hasUnlimitedData);
  const sessionTimeLeft = primary.hasUnlimitedTime
    ? undefined
    : primary.sessionTimeLeft || secondary.sessionTimeLeft;
  const hasUnlimitedTime =
    !sessionTimeLeft &&
    Boolean(primary.hasUnlimitedTime || secondary.hasUnlimitedTime);
  const bytesIn = primary.bytesIn ?? secondary.bytesIn;
  const bytesOut = primary.bytesOut ?? secondary.bytesOut;
  const uptime = primary.uptime || secondary.uptime;
  const validity = primary.validity || secondary.validity;
  const hasTelemetryMetrics = Boolean(
    bytesIn !== undefined ||
      bytesOut !== undefined ||
      remainBytesTotal !== undefined ||
      hasUnlimitedData ||
      sessionTimeLeft ||
      hasUnlimitedTime ||
      uptime ||
      validity
  );
  return {
    loggedIn: primary.loggedIn ?? secondary.loggedIn,
    username: primary.username || secondary.username,
    ip: primary.ip || secondary.ip,
    bytesIn,
    bytesOut,
    remainBytesTotal,
    sessionTimeLeft,
    uptime,
    validity,
    sps: primary.sps || secondary.sps,
    hasUnlimitedData,
    hasUnlimitedTime,
    hasTelemetryMetrics,
  };
}

function isSnapshotTelemetryComplete(
  snapshot: MikrotikStatusSnapshot | null | undefined
): boolean {
  if (!snapshot) return false;
  const hasQuotaInfo =
    snapshot.remainBytesTotal !== undefined || Boolean(snapshot.hasUnlimitedData);
  const hasTimeInfo =
    Boolean(snapshot.sessionTimeLeft) || Boolean(snapshot.hasUnlimitedTime);
  return Boolean(snapshot.username && (hasQuotaInfo || hasTimeInfo));
}

const LOGOUT_INDICATOR_RE =
  /(?:\blink-logout\b|(?:href|action)\s*=\s*(?:["'][^"']*(?:\/|\b)logout(?:\b|\?)|[^\s"'>]*(?:\/|\b)logout(?:\b|\?))|name\s*=\s*["']?logout\b|on(?:click|submit)\s*=\s*["']?[^"'>]*\bopenLogout\s*\()/i;

/**
 * Fallback parser for standard RouterOS HTML /status pages (when custom JSON is absent).
 * Only extracts telemetry if the page is not a login form, redirect stub, or error page.
 */
export function parseMikrotikHtmlStatusSnapshot(
  rawText: string
): MikrotikStatusSnapshot | null {
  const body = (rawText || '').trim();
  if (!body) return null;
  if (hasMikrotikLoginForm(body) || isNitroTemplateRedirectStub(body)) return null;
  if (extractMikrotikRouterError(body)) return null;

  const hasLogoutIndicator = LOGOUT_INDICATOR_RE.test(body);
  if (!hasLogoutIndicator) return null;

  const tableRowPairs: Array<{ label: string; value: string }> = [];
  const trRegex =
    /<tr[^>]*>\s*<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>\s*<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(body)) !== null) {
    const labelText = trMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const valText = trMatch[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (labelText && valText) {
      tableRowPairs.push({ label: labelText, value: valText });
    }
  }

  const extractCellAfterLabel = (labelPattern: string): string | undefined => {
    const labelRe = new RegExp(`(?:${labelPattern})`, 'i');
    for (const pair of tableRowPairs) {
      if (labelRe.test(pair.label)) {
        const cleaned = cleanRouterValue(pair.value);
        if (cleaned) return cleaned;
      }
    }
    const regex = new RegExp(
      `<(?:td|th|div|span|dt|li|label)[^>]*>(?:(?!</(?:td|th|div|span|dt|li|label)>)[\\s\\S]){0,120}?(?:${labelPattern})(?:(?!</(?:td|th|div|span|dt|li|label)>)[\\s\\S]){0,80}?</(?:td|th|div|span|dt|li|label)>\\s*<(?:td|div|span|dd|strong|b)[^>]*>([\\s\\S]*?)</(?:td|div|span|dd|strong|b)>`,
      'i'
    );
    const match = body.match(regex);
    if (!match?.[1]) return undefined;
    const stripped = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return cleanRouterValue(stripped);
  };

  const extractByIdOrAttr = (idPattern: string): string | undefined => {
    const regex = new RegExp(
      `(?:id|data-field|data-mikrotik)\\s*=\\s*["'](?:${idPattern})["'][^>]*>([\\s\\S]*?)<\\/`,
      'i'
    );
    const match = body.match(regex);
    if (!match?.[1]) return undefined;
    const stripped = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return cleanRouterValue(stripped);
  };

  const extractJsVar = (varPattern: string): string | undefined => {
    const quotedRegex = new RegExp(
      `(?:(?:var|let|const)\\s+)?(?:${varPattern})\\s*(?:=|:)\\s*["']([^"']+)["']`,
      'i'
    );
    const quoted = cleanRouterValue(body.match(quotedRegex)?.[1]);
    if (quoted) return quoted;
    const numericRegex = new RegExp(
      `(?:(?:var|let|const)\\s+)?\\b(?:${varPattern})\\b\\s*(?:=|:)\\s*(\\d+(?:\\.\\d+)?)\\b`,
      'i'
    );
    return cleanRouterValue(body.match(numericRegex)?.[1]);
  };

  if (parseLoggedInFlag(extractJsVar('logged_in|loggedIn')) === false) {
    return null;
  }

  const extractWelcomeUsername = (): string | undefined => {
    const textOnly = body
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    const enMatch = textOnly.match(
      /\bWelcome(?:\s+back)?\s+(?!trial\b|user\b|to\b)([A-Za-z0-9._@-]{2,64})\s*[!,.]?/i
    );
    if (enMatch?.[1]) return cleanRouterValue(enMatch[1]);
    const arMatch = textOnly.match(
      /(?:مرحبا|مرحباً|أهلا|أهلاً)\s+(?:بك\s+)?([A-Za-z0-9._@-]{2,64})\s*[!،,.]?/
    );
    if (arMatch?.[1]) return cleanRouterValue(arMatch[1]);
    return undefined;
  };

  const username =
    extractByIdOrAttr('username|user|card[-_]code|voucher') ||
    extractJsVar('username|user') ||
    extractCellAfterLabel('username|user|اسم المستخدم|رقم الكرت') ||
    extractWelcomeUsername();

  const ipRaw =
    extractByIdOrAttr('ip|ip-address') ||
    extractJsVar('ip|clientIp') ||
    extractCellAfterLabel('ip\\s*address|عنوان\\s*ip|\\bip\\b');
  const ip = ipRaw && /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(ipRaw)
    ? ipRaw.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0]
    : undefined;

  let bytesIn = parseMikrotikByteValue(
    extractByIdOrAttr('bytes[-_]in|upload[-_]bytes') ||
      extractJsVar('bytes_in|bytesIn')
  );
  let bytesOut = parseMikrotikByteValue(
    extractByIdOrAttr('bytes[-_]out|download[-_]bytes') ||
      extractJsVar('bytes_out|bytesOut')
  );

  // Standard RouterOS table row: "bytes up/down:" -> "2.0 KiB / 14.5 MiB"
  const upDownCell = extractCellAfterLabel(
    'bytes\\s*up\\s*\\/\\s*down|up\\s*\\/\\s*down|الرفع\\s*\\/\\s*التحميل'
  );
  if (upDownCell && upDownCell.includes('/')) {
    const [upPart, downPart] = upDownCell.split('/').map((s) => s.trim());
    if (bytesIn === undefined) bytesIn = parseMikrotikByteValue(upPart);
    if (bytesOut === undefined) bytesOut = parseMikrotikByteValue(downPart);
  }
  if (bytesIn === undefined) {
    bytesIn = parseMikrotikByteValue(
      extractCellAfterLabel('bytes\\s*in|upload|الرفع')
    );
  }
  if (bytesOut === undefined) {
    bytesOut = parseMikrotikByteValue(
      extractCellAfterLabel('bytes\\s*out|download|التحميل')
    );
  }

  const rawRemainCell =
    extractByIdOrAttr('remain[-_]bytes[-_]total|remain[-_]bytes|remaining[-_]bytes') ||
    extractJsVar('remain_bytes_total|remainBytesTotal|remain_bytes|remainBytes') ||
    extractCellAfterLabel(
      'bytes\\s*left|remain(?:ing)?\\s*bytes|traffic\\s*left|data\\s*left|remaining\\s*quota|الرصيد\\s*المتبقي|الرصيد\\s*المتاح|رصيد\\s*الكرت|البيانات\\s*المتبقية|المتبقي'
    );
  const hasUnlimitedData = isExplicitUnlimitedValue(rawRemainCell);
  const remainBytesTotal = hasUnlimitedData
    ? undefined
    : parseMikrotikByteValue(rawRemainCell);

  const uptimeCell =
    extractByIdOrAttr('uptime|connected[-_]time') ||
    extractJsVar('uptime') ||
    extractCellAfterLabel('connected\\s*\\/\\s*left|uptime|connected|مدة\\s*الاتصال');

  let uptime = uptimeCell;
  const rawTimeLeftCell =
    extractByIdOrAttr('session[-_]time[-_]left|time[-_]left') ||
    extractJsVar('session_time_left|sessionTimeLeft|time_left|timeLeft') ||
    extractCellAfterLabel(
      'session\\s*time\\s*left|time\\s*left|remaining\\s*time|الوقت\\s*المتبقي|الوقت\\s*المتاح|مدة\\s*الكرت'
    );
  let hasUnlimitedTime = isExplicitUnlimitedValue(rawTimeLeftCell);
  let sessionTimeLeft = hasUnlimitedTime ? undefined : rawTimeLeftCell;

  // Standard RouterOS row: "connected / left:" -> "12m30s / 1d23h47m"
  if (uptimeCell && uptimeCell.includes('/')) {
    const [upPart, leftPart] = uptimeCell.split('/').map((s) => s.trim());
    uptime = cleanRouterValue(upPart);
    if (!sessionTimeLeft && !hasUnlimitedTime) {
      if (isExplicitUnlimitedValue(leftPart)) {
        hasUnlimitedTime = true;
      } else {
        sessionTimeLeft = cleanRouterValue(leftPart);
      }
    }
  }

  const validity =
    extractByIdOrAttr('validity|card[-_]validity|valid[-_]until|expires[-_]at') ||
    extractJsVar('validity|card_validity|valid_until') ||
    extractCellAfterLabel(
      'validity|valid\\s*until|expire(?:s|d)?\\s*(?:at|date)?|صلاحية\\s*الكرت|صلاحية\\s*البطاقة|تاريخ\\s*الانتهاء|انتهاء\\s*الصلاحية|الصلاحية'
    );

  const hasTelemetryMetrics = Boolean(
    bytesIn !== undefined ||
      bytesOut !== undefined ||
      remainBytesTotal !== undefined ||
      hasUnlimitedData ||
      sessionTimeLeft ||
      hasUnlimitedTime ||
      uptime ||
      validity
  );

  const snapshot: MikrotikStatusSnapshot = {
    loggedIn: true,
    username,
    ip,
    bytesIn,
    bytesOut,
    remainBytesTotal,
    sessionTimeLeft,
    uptime,
    validity,
    hasUnlimitedData,
    hasUnlimitedTime,
    hasTelemetryMetrics,
  };

  const hasLiveNumbers = Boolean(
    hasTelemetryMetrics ||
      (snapshot.username && snapshot.ip) ||
      hasLogoutIndicator
  );
  return hasLiveNumbers ? snapshot : null;
}

export function parseMikrotikApiStatusPayload(rawText: string): MikrotikStatusSnapshot | null {
  const data = extractNitroStatusJsonObject(rawText);
  if (data) {
    const explicitLoggedIn = parseLoggedInFlag(data.loggedIn ?? data.logged_in);
    if (explicitLoggedIn === false) return null;

    const jsonErr =
      cleanRouterValue(data.error) ||
      cleanRouterValue(data.error_orig) ||
      cleanRouterValue(data.errorOrig);
    if (jsonErr) return null;

    return buildStatusSnapshotFromJson(data);
  }

  return parseMikrotikHtmlStatusSnapshot(rawText);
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
  return /(?:name\s*=\s*["']?(?:username|password|login)\b|action\s*=\s*["']?[^"'\s>]*(?:\/|\b)login\b)/i.test(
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
    explicitLoggedIn !== false && !routerError
      ? (json ? buildStatusSnapshotFromJson(json) : parseMikrotikHtmlStatusSnapshot(body))
      : null;

  const hasLogoutIndicator = LOGOUT_INDICATOR_RE.test(body);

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

export function canProbeMikrotikGateway(loginEndpoint?: string): boolean {
  if (hasAndroidHotspotHttpBridge() || hasNativeMikrotikBridge()) return true;
  const urls = resolveHotspotGatewayUrls(loginEndpoint);
  if (!canAttemptGatewayHttpFetch(urls.statusApiUrl)) return false;
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
  ) {
    try {
      const targetOrigin = new URL(urls.statusApiUrl).origin;
      const currentHostname = (window.location.hostname || '').toLowerCase();
      if (
        (currentHostname === 'localhost' || currentHostname === '127.0.0.1') &&
        targetOrigin !== window.location.origin
      ) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

const DEFAULT_ROUTER_REJECTED_MSG =
  'رفض النظام إتمام تسجيل الدخول. تأكد من صلاحية الكرت وعدم انتهاء رصيده.';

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
      timeoutMs: params.timeoutMs ?? 4200,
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
            'تعذر الوصول إلى النظام عبر الواي فاي. تأكد من اتصالك بشبكة نيترو.',
        };
      }

      // Mandatory confirmatory /status verification (either already returned by native plugin or queried directly)
      let statusBody = nativeRes.statusBody;
      let statusCode = nativeRes.statusCode;

      if (statusBody === undefined) {
        const statusRes = await nativeMikrotikStatus(directStatusUrl, 2800);
        if (!statusRes || !statusRes.wifiConnected || statusRes.statusCode === 0) {
          return {
            ok: false,
            liveRouterConnected: false,
            rejectedByRouter: false,
            errorMessage:
              statusRes?.errorMessage ||
              'تعذر تأكيد حالة الكرت من النظام حالياً.',
          };
        }
        statusBody = statusRes.body;
        statusCode = statusRes.statusCode;
      }

      let statusEval = evaluateMikrotikStatusBody(statusBody, statusCode);
      let winningStatusPath: MikrotikStatusEndpointPath = '/status';
      let mergedSnapshot = statusEval.snapshot;

      // Only run secondary probe when login isn't confirmed yet (e.g. redirect stub or RouterOS
      // session table propagation delay). Once verifiedLoggedIn is true, enter status immediately
      // and let the live poller fill any optional fields without delaying login.
      const needsSecondaryProbe =
        !statusEval.verifiedLoggedIn && !statusEval.routerError;

      if (needsSecondaryProbe) {
        if (!statusEval.isRedirectStub) {
          await new Promise((r) => setTimeout(r, 220));
        }
        const varRes = await nativeMikrotikStatus(`${directStatusUrl}?var=callBack`, 2600);
        if (varRes?.wifiConnected && varRes.statusCode >= 200 && varRes.statusCode < 400) {
          const varEval = evaluateMikrotikStatusBody(varRes.body, varRes.statusCode);
          if (varEval.routerError && !statusEval.verifiedLoggedIn) {
            statusEval = varEval;
          } else if (varEval.verifiedLoggedIn || varEval.snapshot) {
            mergedSnapshot = mergeMikrotikStatusSnapshots(varEval.snapshot, mergedSnapshot);
            if (!statusEval.verifiedLoggedIn) {
              statusEval = { ...varEval, snapshot: mergedSnapshot };
            }
            if (varEval.snapshot?.hasTelemetryMetrics) {
              winningStatusPath = '/status?var=callBack';
            }
          }
        }
        if (
          !statusEval.routerError &&
          !statusEval.verifiedLoggedIn &&
          !statusEval.hasLoginForm
        ) {
          const apiRes = await nativeMikrotikStatus(urls.statusApiUrl, 2400);
          if (apiRes?.wifiConnected && apiRes.statusCode >= 200 && apiRes.statusCode < 400) {
            const apiEval = evaluateMikrotikStatusBody(apiRes.body, apiRes.statusCode);
            if (apiEval.routerError && !statusEval.verifiedLoggedIn) {
              statusEval = apiEval;
            } else if (apiEval.verifiedLoggedIn || apiEval.snapshot) {
              mergedSnapshot = mergeMikrotikStatusSnapshots(mergedSnapshot, apiEval.snapshot);
              if (!statusEval.verifiedLoggedIn && apiEval.verifiedLoggedIn) {
                statusEval = { ...apiEval, snapshot: mergedSnapshot };
                winningStatusPath = '/api_status.html';
              }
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
        (nativeRes.loggedIn === undefined ||
          nativeRes.loggedIn === true ||
          needsSecondaryProbe)
      ) {
        if (mergedSnapshot?.hasTelemetryMetrics) {
          workingStatusEndpointByBaseUrl.set(urls.baseUrl, winningStatusPath);
        }
        return {
          ok: true,
          liveRouterConnected: true,
          statusSnapshot: mergedSnapshot ?? undefined,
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
        'تعذر الاتصال بالنظام. تأكد من اتصالك بشبكة نيترو عبر Wi-Fi وأن الكرت صالح.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 3500);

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
    let mergedSnapshot = statusEval.snapshot;

    const needsSecondaryWebProbe =
      !statusEval.verifiedLoggedIn && !statusEval.routerError;

    if (needsSecondaryWebProbe) {
      if (!statusEval.isRedirectStub) {
        await new Promise((r) => setTimeout(r, 220));
      }
      try {
        const varStatusRes = await fetch(`${directStatusUrl}?var=callBack`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (varStatusRes.ok) {
          const varEval = evaluateMikrotikStatusBody(
            await varStatusRes.text(),
            varStatusRes.status
          );
          if (varEval.routerError && !statusEval.verifiedLoggedIn) {
            statusEval = varEval;
          } else if (varEval.verifiedLoggedIn || varEval.snapshot) {
            mergedSnapshot = mergeMikrotikStatusSnapshots(varEval.snapshot, mergedSnapshot);
            if (!statusEval.verifiedLoggedIn) {
              statusEval = { ...varEval, snapshot: mergedSnapshot };
            }
          }
        }
      } catch {
        // Ignore secondary telemetry probe error if primary already verified
      }
      if (
        !statusEval.routerError &&
        !statusEval.verifiedLoggedIn &&
        !statusEval.hasLoginForm
      ) {
        try {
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
            if (apiEval.routerError && !statusEval.verifiedLoggedIn) {
              statusEval = apiEval;
            } else if (apiEval.verifiedLoggedIn || apiEval.snapshot) {
              mergedSnapshot = mergeMikrotikStatusSnapshots(mergedSnapshot, apiEval.snapshot);
              if (!statusEval.verifiedLoggedIn && apiEval.verifiedLoggedIn) {
                statusEval = { ...apiEval, snapshot: mergedSnapshot };
              }
            }
          }
        } catch {
          // Ignore secondary telemetry probe error if primary already verified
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
        statusSnapshot: mergedSnapshot ?? undefined,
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
        'تعذر الوصول إلى النظام. تأكد من اتصالك بشبكة نيترو — لا يُسمح بالدخول بكروت وهمية.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function logoutFromMikrotikGateway(loginEndpoint?: string): Promise<boolean> {
  const urls = resolveHotspotGatewayUrls(loginEndpoint);
  const logoutWithEraseCookie = urls.logoutUrl.includes('?')
    ? `${urls.logoutUrl}&erase-cookie=on`
    : `${urls.logoutUrl}?erase-cookie=on`;

  if (hasNativeMikrotikBridge()) {
    const nativeRes = await nativeMikrotikLogout(logoutWithEraseCookie);
    if (nativeRes !== null) {
      return Boolean(nativeRes.ok);
    }
  }

  if (!canAttemptGatewayHttpFetch(logoutWithEraseCookie)) {
    return false;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(logoutWithEraseCookie, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'include',
      signal: controller.signal,
    });
    if (res.ok) return true;
  } catch {
    // Fall through to no-cors logout beacon so RouterOS still processes /logout?erase-cookie=on
  } finally {
    window.clearTimeout(timer);
  }

  try {
    await fetch(logoutWithEraseCookie, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'include',
    });
    return true;
  } catch {
    return false;
  }
}

type MikrotikStatusEndpointPath =
  | '/status?var=callBack'
  | '/api_status.html'
  | '/status';

const DEFAULT_STATUS_ENDPOINT_ORDER: readonly MikrotikStatusEndpointPath[] = [
  '/status?var=callBack',
  '/api_status.html',
  '/status',
];

const workingStatusEndpointByBaseUrl = new Map<string, MikrotikStatusEndpointPath>();

export function resetMikrotikStatusEndpointCache(): void {
  workingStatusEndpointByBaseUrl.clear();
}

function buildStatusPollCandidates(baseUrl: string): MikrotikStatusEndpointPath[] {
  const cached = workingStatusEndpointByBaseUrl.get(baseUrl);
  if (!cached) {
    return [...DEFAULT_STATUS_ENDPOINT_ORDER];
  }
  return [
    cached,
    ...DEFAULT_STATUS_ENDPOINT_ORDER.filter((path) => path !== cached),
  ];
}

function appendCacheBuster(url: string, nonce: number): string {
  return `${url}${url.includes('?') ? '&' : '?'}t=${nonce}`;
}

export interface MikrotikGatewayProbeResult {
  snapshot: MikrotikStatusSnapshot | null;
  explicitlyLoggedOut: boolean;
  expirationErrorHint: 'quota' | 'time' | null;
  wifiConnected: boolean;
  bridgeResponded: boolean;
}

function detectExpirationHintFromBody(rawBody: string): 'quota' | 'time' | null {
  const lower = (rawBody || '').toLowerCase();
  if (
    lower.includes('uptime limit') ||
    lower.includes('no more online time') ||
    lower.includes('انتهى الوقت')
  ) {
    return 'time';
  }
  if (
    lower.includes('traffic limit') ||
    lower.includes('transfer limit') ||
    lower.includes('انتهى رصيد')
  ) {
    return 'quota';
  }
  const translated = extractMikrotikRouterError(rawBody);
  if (translated) {
    if (translated.includes('انتهى الوقت')) return 'time';
    if (translated.includes('انتهى رصيد')) return 'quota';
  }
  return null;
}

export function inspectPolledStatusBody(rawBody: string): {
  snapshot: MikrotikStatusSnapshot | null;
  explicitlyLoggedOut: boolean;
  expirationErrorHint: 'quota' | 'time' | null;
} {
  const expirationErrorHint = detectExpirationHintFromBody(rawBody);
  const json = extractNitroStatusJsonObject(rawBody);
  if (json) {
    const explicitLoggedIn = parseLoggedInFlag(json.loggedIn ?? json.logged_in);
    if (explicitLoggedIn === false) {
      return {
        snapshot: null,
        explicitlyLoggedOut: true,
        expirationErrorHint,
      };
    }
    const jsonErr =
      cleanRouterValue(json.error) ||
      cleanRouterValue(json.error_orig) ||
      cleanRouterValue(json.errorOrig);
    if (jsonErr) {
      return {
        snapshot: null,
        explicitlyLoggedOut: Boolean(expirationErrorHint),
        expirationErrorHint,
      };
    }
    return {
      snapshot: buildStatusSnapshotFromJson(json),
      explicitlyLoggedOut: false,
      expirationErrorHint: null,
    };
  }

  const htmlSnapshot = parseMikrotikHtmlStatusSnapshot(rawBody);
  if (htmlSnapshot) {
    return {
      snapshot: htmlSnapshot,
      explicitlyLoggedOut: false,
      expirationErrorHint: null,
    };
  }

  const isLoginOrExpiredHtml =
    hasMikrotikLoginForm(rawBody) || Boolean(expirationErrorHint);
  return {
    snapshot: null,
    explicitlyLoggedOut: isLoginOrExpiredHtml,
    expirationErrorHint,
  };
}

export async function probeMikrotikGatewayStatusDetailed(
  loginEndpoint?: string
): Promise<MikrotikGatewayProbeResult> {
  const urls = resolveHotspotGatewayUrls(loginEndpoint);
  const candidates = buildStatusPollCandidates(urls.baseUrl);
  const nonce = Date.now();

  let sawExplicitLogout = false;
  let detectedHint: 'quota' | 'time' | null = null;

  if (hasAndroidHotspotHttpBridge()) {
    const directUrl = `${urls.baseUrl}/status?var=callBack`;
    const androidGetRes = await hotspotHttpGet(directUrl, { timeoutMs: 3200 });
    if (androidGetRes.ok && androidGetRes.body) {
      const inspected = inspectPolledStatusBody(androidGetRes.body);
      if (inspected.snapshot) {
        workingStatusEndpointByBaseUrl.set(urls.baseUrl, '/status?var=callBack');
        return {
          snapshot: inspected.snapshot,
          explicitlyLoggedOut: false,
          expirationErrorHint: null,
          wifiConnected: true,
          bridgeResponded: true,
        };
      }
      if (inspected.explicitlyLoggedOut) {
        return {
          snapshot: null,
          explicitlyLoggedOut: true,
          expirationErrorHint: inspected.expirationErrorHint,
          wifiConnected: true,
          bridgeResponded: true,
        };
      }
    }
  }

  if (hasNativeMikrotikBridge()) {
    let bridgeResponded = false;
    let bestSnapshot: MikrotikStatusSnapshot | null = null;
    for (const path of candidates) {
      const targetUrl = appendCacheBuster(`${urls.baseUrl}${path}`, nonce);
      const nativeRes = await nativeMikrotikStatus(targetUrl, 3200);
      if (nativeRes === null) {
        break;
      }
      bridgeResponded = true;
      if (!nativeRes.wifiConnected || nativeRes.errorCode === 'NO_WIFI') {
        return {
          snapshot: null,
          explicitlyLoggedOut: false,
          expirationErrorHint: null,
          wifiConnected: false,
          bridgeResponded: true,
        };
      }
      if (nativeRes.ok && nativeRes.body) {
        const inspected = inspectPolledStatusBody(nativeRes.body);
        if (inspected.snapshot) {
          bestSnapshot = mergeMikrotikStatusSnapshots(bestSnapshot, inspected.snapshot);
          if (inspected.snapshot.hasTelemetryMetrics || isSnapshotTelemetryComplete(bestSnapshot)) {
            workingStatusEndpointByBaseUrl.set(urls.baseUrl, path);
            return {
              snapshot: bestSnapshot,
              explicitlyLoggedOut: false,
              expirationErrorHint: null,
              wifiConnected: true,
              bridgeResponded: true,
            };
          }
        }
        if (inspected.explicitlyLoggedOut) {
          sawExplicitLogout = true;
          if (!detectedHint && inspected.expirationErrorHint) {
            detectedHint = inspected.expirationErrorHint;
          }
        }
      }
    }
    if (bestSnapshot) {
      return {
        snapshot: bestSnapshot,
        explicitlyLoggedOut: false,
        expirationErrorHint: null,
        wifiConnected: true,
        bridgeResponded: true,
      };
    }
    if (bridgeResponded) {
      return {
        snapshot: null,
        explicitlyLoggedOut: sawExplicitLogout,
        expirationErrorHint: detectedHint,
        wifiConnected: true,
        bridgeResponded: true,
      };
    }
  }

  if (!canAttemptGatewayHttpFetch(urls.statusApiUrl)) {
    return {
      snapshot: null,
      explicitlyLoggedOut: false,
      expirationErrorHint: null,
      wifiConnected: false,
      bridgeResponded: false,
    };
  }

  let bestWebSnapshot: MikrotikStatusSnapshot | null = null;
  for (const path of candidates) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2200);
    try {
      const targetUrl = appendCacheBuster(`${urls.baseUrl}${path}`, nonce);
      const res = await fetch(targetUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const raw = await res.text();
      const inspected = inspectPolledStatusBody(raw);
      if (inspected.snapshot) {
        bestWebSnapshot = mergeMikrotikStatusSnapshots(bestWebSnapshot, inspected.snapshot);
        if (inspected.snapshot.hasTelemetryMetrics || isSnapshotTelemetryComplete(bestWebSnapshot)) {
          workingStatusEndpointByBaseUrl.set(urls.baseUrl, path);
          return {
            snapshot: bestWebSnapshot,
            explicitlyLoggedOut: false,
            expirationErrorHint: null,
            wifiConnected: true,
            bridgeResponded: true,
          };
        }
      }
      if (inspected.explicitlyLoggedOut) {
        sawExplicitLogout = true;
        if (!detectedHint && inspected.expirationErrorHint) {
          detectedHint = inspected.expirationErrorHint;
        }
      }
    } catch {
      // Try next candidate endpoint
    } finally {
      window.clearTimeout(timer);
    }
  }

  if (bestWebSnapshot) {
    return {
      snapshot: bestWebSnapshot,
      explicitlyLoggedOut: false,
      expirationErrorHint: null,
      wifiConnected: true,
      bridgeResponded: true,
    };
  }

  return {
    snapshot: null,
    explicitlyLoggedOut: sawExplicitLogout,
    expirationErrorHint: detectedHint,
    wifiConnected: true,
    bridgeResponded: false,
  };
}

export async function pollMikrotikGatewayStatus(
  loginEndpoint?: string
): Promise<MikrotikStatusSnapshot | null> {
  const probe = await probeMikrotikGatewayStatusDetailed(loginEndpoint);
  return probe.snapshot;
}
