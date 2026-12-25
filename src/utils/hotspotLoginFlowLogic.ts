import type { HotspotLoginResult } from '../services/hotspotSpeedService';
import {
  evaluateMikrotikStatusBody,
  type MikrotikStatusSnapshot,
} from './mikrotikGateway';

/**
 * Maximum time pre-login cloud Multi-Use block check may wait before falling back
 * to instant local + native SharedPreferences blocks. Keeps captive-portal login snappy
 * even when WAN/internet is blocked prior to MikroTik authentication.
 */
export const PRE_LOGIN_CLOUD_BLOCK_TIMEOUT_MS = 650;

/**
 * Maximum time rejected-voucher cloud analysis may wait on Firestore before showing
 * the local/router rejection feedback immediately.
 */
export const REJECTED_VOUCHER_CLOUD_ANALYSIS_TIMEOUT_MS = 1200;

/**
 * Short grace delay before one confirmatory `/status` retry when RouterOS accepts
 * `/login` but has not yet populated its active session table on the immediate probe.
 */
export const POST_LOGIN_STATUS_SETTLE_DELAY_MS = 220;

/**
 * Snappy per-request timeout for direct `GET /login` via Android bridge so fallback
 * never stalls the user for 7+ seconds on unreachable hosts.
 */
export const FAST_DIRECT_LOGIN_TIMEOUT_MS = 3200;

/**
 * Races a promise against a strict timeout and always cleans up the timer.
 */
export function withFastTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallbackValue: T
): Promise<T> {
  const safeMs = Math.max(0, Math.floor(timeoutMs));
  if (safeMs === 0) {
    return Promise.resolve(fallbackValue);
  }
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallbackValue);
    }, safeMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallbackValue);
      }
    );
  });
}

export type DirectGetLoginOutcome =
  | {
      decision: 'logged-in';
      snapshot?: MikrotikStatusSnapshot;
    }
  | {
      decision: 'router-rejected';
      errorMessage: string;
    }
  | {
      decision: 'fallback-auth';
    };

/**
 * Evaluates a direct `GET /login?username=...&var=callBack` result using BOTH the
 * JSON callback payload and standard MikroTik HTML/status evaluation.
 *
 * Prevents a second redundant `POST /login` (which causes delays and 2nd/3rd tap
 * simultaneous-session failures) whenever RouterOS already accepted the login
 * with either JSON or a status/redirect HTML page.
 */
export function interpretDirectGetLoginOutcome(
  result: HotspotLoginResult
): DirectGetLoginOutcome {
  if (result.routerError) {
    return {
      decision: 'router-rejected',
      errorMessage: result.routerError,
    };
  }

  const rawBody = result.response?.body || '';
  const statusCode = result.response?.statusCode ?? 0;
  const evalRes =
    rawBody.trim().length > 0
      ? evaluateMikrotikStatusBody(rawBody, statusCode || 200)
      : null;

  if (evalRes?.routerError) {
    return {
      decision: 'router-rejected',
      errorMessage: evalRes.routerError,
    };
  }

  if (result.ok && result.loggedIn) {
    return {
      decision: 'logged-in',
      snapshot: evalRes?.snapshot ?? undefined,
    };
  }

  if (result.ok && evalRes?.verifiedLoggedIn) {
    return {
      decision: 'logged-in',
      snapshot: evalRes.snapshot ?? undefined,
    };
  }

  return { decision: 'fallback-auth' };
}

/**
 * Returns true when an immediate post-login `/status` check failed without an
 * explicit router error, indicating RouterOS may still be committing the session
 * and deserves a single quick retry after `POST_LOGIN_STATUS_SETTLE_DELAY_MS`.
 */
export function shouldRetryPostLoginStatusConfirmation(params: {
  verifiedLoggedIn: boolean;
  routerError?: string | null;
}): boolean {
  if (params.verifiedLoggedIn) return false;
  if (params.routerError && params.routerError.trim().length > 0) return false;
  return true;
}
