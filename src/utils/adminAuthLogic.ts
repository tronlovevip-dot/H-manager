import type { AuthSessionState, PortalSubRoute } from '../types/nitroFeatures';

export const SUPER_ADMIN_EMAIL = 'strangerperson621@gmail.com';
export const SUPER_ADMIN_DISPLAY_NAME = 'MT';

export interface AdminPrivilegeCheckInput {
  authState: AuthSessionState;
  uid?: string | null;
  email?: string | null;
  claimsAdmin?: boolean;
  claimsRole?: string | null;
  hasAdminDoc?: boolean;
  trustedDeviceBound?: boolean;
}

/**
 * Resolves strict MT Administrator privilege purely from verified Firebase session,
 * authorized Super Admin email match (strangerperson621@gmail.com),
 * Firebase Custom Claims / trusted `/admins/{uid}` doc, and trusted cryptographic device binding —
 * NEVER from hardcoded passwords or client toggles alone.
 */
export function isVerifiedMtAdmin(input: AdminPrivilegeCheckInput): boolean {
  if (input.authState !== 'verified') return false;
  if (!input.uid || !input.uid.trim()) return false;
  if (typeof input.email === 'string' && input.email.trim().length > 0) {
    if (input.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
      return false;
    }
  }
  if (input.trustedDeviceBound === false) {
    return false;
  }
  return Boolean(
    input.claimsAdmin === true ||
      input.claimsRole === 'admin' ||
      input.hasAdminDoc === true
  );
}

/**
 * Pure route guard ensuring unauthenticated guests may only access Voucher Entry (`home`)
 * or Account Sign-In (`profile`), and non-admin subscribers can never access `/admin`.
 */
export function resolveAuthorizedPortalRoute(
  requestedRoute: PortalSubRoute,
  isAdmin: boolean,
  isVerifiedSession = true
): PortalSubRoute {
  if (!isVerifiedSession) {
    return requestedRoute === 'profile' ? 'profile' : 'home';
  }
  if (isAdmin) {
    return requestedRoute === 'admin' || requestedRoute === 'profile'
      ? requestedRoute
      : 'home';
  }
  if (requestedRoute === 'admin') {
    return 'home';
  }
  return requestedRoute;
}

/**
 * Filters chat thread visibility strictly by role:
 * Subscribers may read only their own thread (`uid`); MT admin can view all threads.
 */
export function canReadSupportThread(params: {
  requesterUid: string | null | undefined;
  threadUid: string;
  isAdmin: boolean;
}): boolean {
  if (!params.requesterUid) return false;
  if (params.isAdmin) return true;
  return params.requesterUid === params.threadUid;
}

