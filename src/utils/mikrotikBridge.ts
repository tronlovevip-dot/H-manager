import type { NativeMikrotikBridge, NativeMikrotikResponse } from './androidBridge';

export const MSG_CONNECT_WIFI_FIRST =
  'يرجى الاتصال بشبكة الواي فاي الخاصة بالشبكة أولاً قبل إدخال الكرت';

const MIKROTIK_BRIDGE_RESULT_EVENT = 'nitro:mikrotik-bridge-result';

function getNativeMikrotikBridge(): NativeMikrotikBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.MikrotikBridge) return window.MikrotikBridge;
  if (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.MikrotikBridge) {
    return window.Capacitor.Plugins.MikrotikBridge;
  }
  return null;
}

export function hasNativeMikrotikBridge(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.MikrotikBridge ||
      (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.MikrotikBridge)
  );
}

function parseBridgeResponse(raw: unknown): NativeMikrotikResponse {
  const fallback: NativeMikrotikResponse = {
    ok: false,
    wifiConnected: true,
    statusCode: 0,
    body: '',
    errorCode: 'INVALID_RESPONSE',
    errorMessage: 'تعذر قراءة استجابة جسر الميكروتيك.',
  };
  if (raw && typeof raw === 'object') {
    const obj = raw as Partial<NativeMikrotikResponse>;
    return {
      ok: Boolean(obj.ok),
      wifiConnected: obj.wifiConnected !== false,
      statusCode: Number(obj.statusCode ?? 0),
      body: typeof obj.body === 'string' ? obj.body : '',
      finalUrl: typeof obj.finalUrl === 'string' ? obj.finalUrl : '',
      redirectedExternal: Boolean(obj.redirectedExternal),
      errorCode: typeof obj.errorCode === 'string' ? obj.errorCode : undefined,
      errorMessage: typeof obj.errorMessage === 'string' ? obj.errorMessage : undefined,
      requestId: typeof obj.requestId === 'string' ? obj.requestId : undefined,
      loggedIn: typeof obj.loggedIn === 'boolean' ? obj.loggedIn : undefined,
      rejectedByRouter:
        typeof obj.rejectedByRouter === 'boolean' ? obj.rejectedByRouter : undefined,
      routerError: typeof obj.routerError === 'string' ? obj.routerError : undefined,
      statusBody: typeof obj.statusBody === 'string' ? obj.statusBody : undefined,
      loginStatusCode:
        typeof obj.loginStatusCode === 'number' ? obj.loginStatusCode : undefined,
      authMode: typeof obj.authMode === 'string' ? obj.authMode : undefined,
      gatewayIp: typeof obj.gatewayIp === 'string' ? obj.gatewayIp : undefined,
    };
  }
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return parseBridgeResponse(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

export function getNativeWifiGatewayIp(): string | null {
  const bridge = getNativeMikrotikBridge();
  if (!bridge || typeof bridge.getWifiGatewayIp !== 'function') return null;
  try {
    const ip = bridge.getWifiGatewayIp()?.trim() ?? '';
    return ip || null;
  } catch {
    return null;
  }
}

function executeAsyncOverBridge(
  bridge: NativeMikrotikBridge,
  action: 'login' | 'status' | 'logout',
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<NativeMikrotikResponse> | null {
  if (typeof window === 'undefined' || typeof bridge.executeAsync !== 'function') {
    return null;
  }

  const requestId = `mt_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (response: NativeMikrotikResponse) => {
      if (settled) return;
      settled = true;
      window.removeEventListener(MIKROTIK_BRIDGE_RESULT_EVENT, onResult);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      resolve(response);
    };

    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<Partial<NativeMikrotikResponse>>)?.detail;
      if (!detail || detail.requestId !== requestId) return;
      finish(parseBridgeResponse(detail));
    };

    window.addEventListener(MIKROTIK_BRIDGE_RESULT_EVENT, onResult);
    timer = setTimeout(() => {
      finish({
        ok: false,
        wifiConnected: bridge.isWifiConnected ? Boolean(bridge.isWifiConnected()) : true,
        statusCode: 0,
        body: '',
        errorCode: 'TIMEOUT',
        errorMessage: 'انتهت مهلة الاتصال ببوابة الشبكة (10.0.0.1) عبر الواي فاي.',
      });
    }, Math.max(timeoutMs + 2500, 6000));

    try {
      bridge.executeAsync?.(requestId, action, JSON.stringify(payload));
    } catch {
      finish({
        ok: false,
        wifiConnected: true,
        statusCode: 0,
        body: '',
        errorCode: 'BRIDGE_CALL_FAILED',
        errorMessage: 'تعذر استدعاء جسر الميكروتيك الأصلي.',
      });
    }
  });
}

export async function nativeMikrotikLogin(params: {
  loginUrl: string;
  username: string;
  password: string;
  domain: string;
  timeoutMs?: number;
}): Promise<NativeMikrotikResponse | null> {
  const bridge = getNativeMikrotikBridge();
  if (!bridge) return null;

  if (typeof bridge.isWifiConnected === 'function' && !bridge.isWifiConnected()) {
    return {
      ok: false,
      wifiConnected: false,
      statusCode: 0,
      body: '',
      errorCode: 'NO_WIFI',
      errorMessage: MSG_CONNECT_WIFI_FIRST,
    };
  }

  const timeoutMs = params.timeoutMs ?? 6000;
  const asyncPromise = executeAsyncOverBridge(
    bridge,
    'login',
    {
      url: params.loginUrl,
      username: params.username,
      password: params.password,
      domain: params.domain,
      timeoutMs,
    },
    timeoutMs
  );
  if (asyncPromise) {
    return asyncPromise;
  }

  if (typeof bridge.login === 'function') {
    const raw = bridge.login(
      params.loginUrl,
      params.username,
      params.password,
      params.domain,
      timeoutMs
    );
    return parseBridgeResponse(raw);
  }
  return null;
}

export async function nativeMikrotikStatus(
  statusUrl: string,
  timeoutMs = 4000
): Promise<NativeMikrotikResponse | null> {
  const bridge = getNativeMikrotikBridge();
  if (!bridge) return null;

  if (typeof bridge.isWifiConnected === 'function' && !bridge.isWifiConnected()) {
    return {
      ok: false,
      wifiConnected: false,
      statusCode: 0,
      body: '',
      errorCode: 'NO_WIFI',
      errorMessage: MSG_CONNECT_WIFI_FIRST,
    };
  }

  const asyncPromise = executeAsyncOverBridge(
    bridge,
    'status',
    { url: statusUrl, timeoutMs },
    timeoutMs
  );
  if (asyncPromise) {
    return asyncPromise;
  }

  if (typeof bridge.status === 'function') {
    return parseBridgeResponse(bridge.status(statusUrl, timeoutMs));
  }
  return null;
}

export async function nativeMikrotikLogout(
  logoutUrl: string,
  timeoutMs = 3500
): Promise<NativeMikrotikResponse | null> {
  const bridge = getNativeMikrotikBridge();
  if (!bridge) return null;

  const asyncPromise = executeAsyncOverBridge(
    bridge,
    'logout',
    { url: logoutUrl, timeoutMs },
    timeoutMs
  );
  if (asyncPromise) {
    return asyncPromise;
  }

  if (typeof bridge.logout === 'function') {
    return parseBridgeResponse(bridge.logout(logoutUrl, timeoutMs));
  }
  return null;
}
