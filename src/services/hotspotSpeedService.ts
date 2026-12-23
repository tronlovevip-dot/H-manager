import {
  ACTIVE_CARD_STORAGE_KEY,
  GOOGLE_UPDATES_ACTIVE_VALUE,
  GOOGLE_UPDATES_STOPPED_VALUE,
  LAST_SPEED_STORAGE_KEY,
  SPEED_COOKIE_DAYS,
  SPEED_COOKIE_NAME,
  SPEED_OPTIONS,
  STATUS_POLL_INTERVAL_MS,
  SWITCH_RELOGIN_DELAY_MS,
  protocolValueToUpdatesBoolean,
  updatesBooleanToProtocolValue,
  type GoogleUpdatesProtocolValue,
} from '../config/hotspotConfig';
import type { SpeedOption } from '../types/hotspot';
import {
  hotspotHttpGet,
  parseRouterResponsePayload,
  recordHotspotSpsDebug,
  resolveRouterBaseUrl,
  type HotspotHttpResponse,
} from './hotspotHttp';

export interface ParsedSpsDomain {
  rawSps: string;
  speedValue: string | null;
  matchedOption: SpeedOption | null;
  updatesProtocolValue: GoogleUpdatesProtocolValue | null;
  googleUpdatesStopped: boolean | undefined;
}

export interface HotspotLoginRequestParams {
  card: string;
  speedValue: string;
  updatesValue: GoogleUpdatesProtocolValue;
  baseUrl?: string;
  timeoutMs?: number;
}

export interface HotspotLoginResult {
  ok: boolean;
  loggedIn: boolean;
  routerError?: string;
  action?: string;
  url: string;
  domainValue: string;
  response: HotspotHttpResponse;
  payload: Record<string, unknown> | null;
}

export interface SwitchSpeedOrUpdatesParams {
  card: string;
  speedValue: string;
  updatesValue: GoogleUpdatesProtocolValue;
  baseUrl?: string;
  reloginDelayMs?: number;
  timeoutMs?: number;
  onPauseChange?: (paused: boolean) => void;
}

export interface SwitchSpeedOrUpdatesResult {
  ok: boolean;
  speedValue: string;
  updatesValue: GoogleUpdatesProtocolValue;
  domainValue: string;
  logoutUrl: string;
  loginUrl: string;
  logoutResponse: HotspotHttpResponse;
  loginResponse: HotspotHttpResponse;
  loginPayload: Record<string, unknown> | null;
  routerError?: string;
}

export interface HotspotStatusQueryResult {
  ok: boolean;
  loggedIn: boolean | undefined;
  payload: Record<string, unknown> | null;
  sps: ParsedSpsDomain | null;
  response: HotspotHttpResponse;
}

export interface StartStatusQueryOptions {
  baseUrl?: string;
  intervalMs?: number;
  speedOptions?: readonly SpeedOption[];
  getSpeedOptions?: () => readonly SpeedOption[];
  isLoggedIn: () => boolean;
  isPaused?: () => boolean;
  onStatus: (result: HotspotStatusQueryResult) => void;
  onError?: (err: unknown) => void;
}

let globalStatusPollingPaused = false;

export function isStatusPollingPaused(): boolean {
  return globalStatusPollingPaused;
}

export function setStatusPollingPaused(paused: boolean): void {
  globalStatusPollingPaused = paused;
}

/**
 * Unified MikroTik `domain` builder.
 *
 * - Normal speed tiers (`1M/1M`, `1M/2M`, `2M/4M`, `4M/8M`, `0M/0M`):
 *   returns `${speedValue}|${updatesValue}` (e.g. `2M/4M|*yes**`), preserving `/`, `|`, `*`.
 * - Manager tier (`speedValue === ""`):
 *   - When Google updates are stopped (`*yes**`), returns `|*yes**` so the speed segment stays
 *     empty (no speed limit / Manager priority) while still forwarding the Google updates block flag.
 *   - When Google updates are active (`*no**`), returns `""` (default unconstrained Manager domain)
 *     matching the original MikroTik Manager login behavior consistently across login and switch.
 */
export function buildDomain(
  speedValue: string,
  updatesValue: GoogleUpdatesProtocolValue
): string {
  const cleanSpeed = (speedValue ?? '').trim();
  const cleanUpdates: GoogleUpdatesProtocolValue =
    updatesValue === GOOGLE_UPDATES_STOPPED_VALUE
      ? GOOGLE_UPDATES_STOPPED_VALUE
      : GOOGLE_UPDATES_ACTIVE_VALUE;

  if (!cleanSpeed) {
    return cleanUpdates === GOOGLE_UPDATES_STOPPED_VALUE
      ? `|${cleanUpdates}`
      : '';
  }

  return `${cleanSpeed}|${cleanUpdates}`;
}

/**
 * Builds the exact first-login MikroTik GET URL preserving `/`, `|`, `*` in `domain`.
 */
export function buildHotspotLoginUrl(params: {
  baseUrl?: string;
  card: string;
  speedValue: string;
  updatesValue: GoogleUpdatesProtocolValue;
  reloginOrder?: boolean;
}): { url: string; domainValue: string } {
  const origin = resolveRouterBaseUrl(params.baseUrl);
  const encodedCard = encodeURIComponent(params.card.trim());
  const domainValue = buildDomain(params.speedValue, params.updatesValue);

  if (params.reloginOrder) {
    // Matches switchSpeedOrUpdates sequence while preserving consistent Manager domain rules
    return {
      url: `${origin}/login?username=${encodedCard}&password=${encodedCard}&var=callBack&domain=${domainValue}`,
      domainValue,
    };
  }

  return {
    url: `${origin}/login?username=${encodedCard}&password=${encodedCard}&domain=${domainValue}&var=callBack`,
    domainValue,
  };
}

export function buildHotspotLogoutUrl(baseUrl?: string): string {
  const origin = resolveRouterBaseUrl(baseUrl);
  return `${origin}/logout?var=callBack`;
}

export function buildHotspotStatusUrl(baseUrl?: string): string {
  const origin = resolveRouterBaseUrl(baseUrl);
  return `${origin}/status?var=callBack`;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Parses MikroTik's `sps` (`$(domain)`) field from `/status?var=callBack`:
 * - Splits on `|`
 * - Decodes segment 0 with `decodeURIComponent` and matches directly against `SPEED_OPTIONS.value`
 *   (never relies on DOM `innerText`)
 * - Maps segment 1 (`*yes**` / `*no**`) to Google updates stopped boolean
 */
export function parseSpsDomain(
  rawSps: unknown,
  speedOptions: readonly SpeedOption[] = SPEED_OPTIONS
): ParsedSpsDomain | null {
  if (typeof rawSps !== 'string') return null;
  const trimmed = rawSps.trim();
  if (!trimmed || /^\$\([^)]+\)$/.test(trimmed)) return null;

  const parts = trimmed.split('|');
  const decodedSpeed = safeDecodeURIComponent((parts[0] ?? '').trim()).trim();
  const rawUpdates = (parts[1] ?? '').trim();

  const matchedOption =
    speedOptions.find((opt) => opt.value === decodedSpeed) ?? null;

  const googleUpdatesStopped = protocolValueToUpdatesBoolean(rawUpdates);
  const updatesProtocolValue: GoogleUpdatesProtocolValue | null =
    googleUpdatesStopped === true
      ? GOOGLE_UPDATES_STOPPED_VALUE
      : googleUpdatesStopped === false
        ? GOOGLE_UPDATES_ACTIVE_VALUE
        : null;

  return {
    rawSps: trimmed,
    speedValue: matchedOption ? matchedOption.value : null,
    matchedOption,
    updatesProtocolValue,
    googleUpdatesStopped,
  };
}

/**
 * Persists `${speedValue}|${updatesValue}` in the `speed` cookie for 30 days
 * (matching the original MikroTik hotspot portal cookie contract).
 */
export function persistSpeedCookie(
  speedValue: string,
  updatesValue: GoogleUpdatesProtocolValue,
  days = SPEED_COOKIE_DAYS
): void {
  if (typeof document === 'undefined') return;
  try {
    const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toUTCString();
    const rawCookieVal = `${(speedValue ?? '').trim()}|${updatesValue}`;
    document.cookie = `${SPEED_COOKIE_NAME}=${encodeURIComponent(rawCookieVal)}; expires=${expires}; path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

/**
 * Saves active card and last selected speed in localStorage and `speed` cookie.
 */
export function persistActiveCardAndSpeed(
  card: string,
  speedValue: string,
  updatesValue: GoogleUpdatesProtocolValue
): void {
  persistSpeedCookie(speedValue, updatesValue);
  if (typeof window === 'undefined') return;
  try {
    const cleanCard = card.trim();
    if (cleanCard) {
      window.localStorage.setItem(ACTIVE_CARD_STORAGE_KEY, cleanCard);
    }
    window.localStorage.setItem(LAST_SPEED_STORAGE_KEY, (speedValue ?? '').trim());
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function extractRouterErrorFromPayload(
  payload: Record<string, unknown> | null
): string | undefined {
  if (!payload) return undefined;
  const err = payload.error;
  if (typeof err === 'string' && err.trim() && !/^\$\([^)]+\)$/.test(err.trim())) {
    return err.trim();
  }
  return undefined;
}

function extractLoggedInFromPayload(
  payload: Record<string, unknown> | null
): boolean | undefined {
  if (!payload) return undefined;
  const action = typeof payload.action === 'string' ? payload.action : '';
  if (action === 'onLoggedIn') return true;
  if (action === 'onLoginError' || action === 'onLoggedOut') return false;

  const flag = payload.logged_in ?? payload.loggedIn ?? payload['logged-in'];
  if (typeof flag === 'boolean') return flag;
  if (typeof flag === 'number') return flag === 1 ? true : flag === 0 ? false : undefined;
  if (typeof flag === 'string') {
    const lower = flag.trim().toLowerCase();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return undefined;
}

/**
 * Performs real first-login HTTP GET against MikroTik hotspot router:
 * `GET ${baseUrl}/login?username=${card}&password=${card}&domain=${domainValue}&var=callBack`
 */
export async function userLogin(
  params: HotspotLoginRequestParams
): Promise<HotspotLoginResult> {
  const cleanCard = params.card.trim();
  const { url, domainValue } = buildHotspotLoginUrl({
    baseUrl: params.baseUrl,
    card: cleanCard,
    speedValue: params.speedValue,
    updatesValue: params.updatesValue,
    reloginOrder: false,
  });

  const response = await hotspotHttpGet(url, { timeoutMs: params.timeoutMs });
  const parsed = parseRouterResponsePayload(response.body);
  const routerError = extractRouterErrorFromPayload(parsed.json);
  const action =
    typeof parsed.json?.action === 'string' ? parsed.json.action : undefined;
  const loggedInFlag = extractLoggedInFromPayload(parsed.json);

  const ok =
    response.ok &&
    !routerError &&
    action !== 'onLoginError' &&
    loggedInFlag !== false;

  if (ok) {
    persistActiveCardAndSpeed(cleanCard, params.speedValue, params.updatesValue);
  }

  return {
    ok,
    loggedIn: ok && (loggedInFlag === true || action === 'onLoggedIn'),
    routerError,
    action,
    url,
    domainValue,
    response,
    payload: parsed.json,
  };
}

function delayMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Changes package speed or Google Updates state while connected to MikroTik:
 * 1. Pauses `/status` polling (`statusPollingPaused = true`)
 * 2. Sends `GET ${baseUrl}/logout?var=callBack`
 * 3. Persists `${speedValue}|${updatesValue}` in `speed` cookie (30 days)
 * 4. Waits 500ms
 * 5. Sends `GET ${baseUrl}/login?username=...&password=...&var=callBack&domain=${speedValue}|${updatesValue}`
 * 6. Always restores `/status` polling inside `finally`
 */
export async function switchSpeedOrUpdates(
  params: SwitchSpeedOrUpdatesParams
): Promise<SwitchSpeedOrUpdatesResult> {
  const cleanCard = params.card.trim();
  const logoutUrl = buildHotspotLogoutUrl(params.baseUrl);
  const { url: loginUrl, domainValue } = buildHotspotLoginUrl({
    baseUrl: params.baseUrl,
    card: cleanCard,
    speedValue: params.speedValue,
    updatesValue: params.updatesValue,
    reloginOrder: true,
  });

  setStatusPollingPaused(true);
  params.onPauseChange?.(true);

  try {
    const logoutResponse = await hotspotHttpGet(logoutUrl, {
      timeoutMs: params.timeoutMs,
    });

    persistActiveCardAndSpeed(cleanCard, params.speedValue, params.updatesValue);

    await delayMs(params.reloginDelayMs ?? SWITCH_RELOGIN_DELAY_MS);

    const loginResponse = await hotspotHttpGet(loginUrl, {
      timeoutMs: params.timeoutMs,
    });
    const parsedLogin = parseRouterResponsePayload(loginResponse.body);
    const routerError = extractRouterErrorFromPayload(parsedLogin.json);
    const action =
      typeof parsedLogin.json?.action === 'string'
        ? parsedLogin.json.action
        : undefined;
    const loggedInFlag = extractLoggedInFromPayload(parsedLogin.json);

    const ok =
      loginResponse.ok &&
      !routerError &&
      action !== 'onLoginError' &&
      loggedInFlag !== false;

    return {
      ok,
      speedValue: (params.speedValue ?? '').trim(),
      updatesValue: params.updatesValue,
      domainValue,
      logoutUrl,
      loginUrl,
      logoutResponse,
      loginResponse,
      loginPayload: parsedLogin.json,
      routerError:
        routerError ??
        (!loginResponse.ok ? loginResponse.errorMessage : undefined),
    };
  } finally {
    setStatusPollingPaused(false);
    params.onPauseChange?.(false);
  }
}

/**
 * Fetches `/status?var=callBack` once and extracts `sps` (`$(domain)`) speed + Google updates state.
 */
export async function fetchHotspotStatus(
  baseUrl?: string,
  speedOptions: readonly SpeedOption[] = SPEED_OPTIONS,
  timeoutMs?: number
): Promise<HotspotStatusQueryResult> {
  const url = buildHotspotStatusUrl(baseUrl);
  const response = await hotspotHttpGet(url, { timeoutMs });
  const parsed = parseRouterResponsePayload(response.body);
  const loggedIn = extractLoggedInFromPayload(parsed.json);
  const spsRaw = parsed.json?.sps ?? parsed.json?.domain;
  const sps = parseSpsDomain(spsRaw, speedOptions);
  if (sps) {
    recordHotspotSpsDebug(sps.rawSps, {
      speedValue: sps.speedValue,
      googleUpdatesStopped: sps.googleUpdatesStopped,
    });
  }

  return {
    ok: response.ok && parsed.json !== null,
    loggedIn,
    payload: parsed.json,
    sps,
    response,
  };
}

/**
 * Starts 1000ms `/status?var=callBack` polling ONLY while `isLoggedIn() === true`
 * and `!isPaused() && !isStatusPollingPaused()`. Returns a cleanup/stop function.
 */
export function startStatusQuery(
  options: StartStatusQueryOptions
): () => void {
  const intervalMs = options.intervalMs ?? STATUS_POLL_INTERVAL_MS;
  let stopped = false;
  let inFlight = false;

  const tick = async () => {
    if (stopped || inFlight) return;
    if (!options.isLoggedIn()) return;
    if (isStatusPollingPaused() || options.isPaused?.()) return;

    inFlight = true;
    try {
      const activeSpeedOptions =
        options.getSpeedOptions?.() ?? options.speedOptions ?? SPEED_OPTIONS;
      const result = await fetchHotspotStatus(options.baseUrl, activeSpeedOptions);
      if (!stopped && !isStatusPollingPaused() && !options.isPaused?.()) {
        options.onStatus(result);
      }
    } catch (err) {
      if (!stopped) {
        options.onError?.(err);
      }
    } finally {
      inFlight = false;
    }
  };

  void tick();
  const timer = setInterval(() => {
    void tick();
  }, intervalMs);

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export {
  GOOGLE_UPDATES_ACTIVE_VALUE,
  GOOGLE_UPDATES_STOPPED_VALUE,
  updatesBooleanToProtocolValue,
};
