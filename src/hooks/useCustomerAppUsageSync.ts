import { useEffect, useRef } from 'react';
import type { AuthSessionState } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import { syncCustomerAndroidAppUsageToInbox } from '../services/customerAppUsageService';

interface UseCustomerAppUsageSyncParams {
  authState: AuthSessionState;
  uid: string | null | undefined;
  isCloudAdmin: boolean;
}

/**
 * Android-native-only lightweight app usage snapshot uploader for verified customers.
 * - Zero-op on Web browsers and Admin accounts.
 * - No continuous background polling loop; runs only on sign-in, app open/resume,
 *   connectivity restore, or when Usage Access permission is freshly granted.
 * - Respects a 6-hour auto-upload cooldown unless an Admin `pull_request` exists.
 */
export function useCustomerAppUsageSync({
  authState,
  uid,
  isCloudAdmin,
}: UseCustomerAppUsageSyncParams): void {
  const inFlightRef = useRef(false);

  useEffect(() => {
    const cleanUid = (uid || '').trim();
    if (
      authState !== 'verified' ||
      !cleanUid ||
      isCloudAdmin ||
      !AndroidBridge.hasAppIntelligenceSupport()
    ) {
      return;
    }

    let cancelled = false;

    const triggerCheck = async (forceBypassCooldown = false) => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        await syncCustomerAndroidAppUsageToInbox({
          uid: cleanUid,
          forceBypassCooldown,
        });
      } catch {
        // Non-fatal: silently retried on next app open / connectivity restore
      } finally {
        inFlightRef.current = false;
      }
    };

    // Initial lightweight check on sign-in / app launch
    void triggerCheck(false);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerCheck(false);
      }
    };

    const onOnline = () => {
      void triggerCheck(false);
    };

    const onNetworkChange = (event: Event) => {
      const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
      if (online !== false) {
        void triggerCheck(false);
      }
    };

    const onPermissionsUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ usageAccessGranted?: boolean } | undefined>
      )?.detail;
      if (detail?.usageAccessGranted) {
        void triggerCheck(true);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('nitro:network-change', onNetworkChange);
    window.addEventListener('nitro:permissions-updated', onPermissionsUpdated);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
      window.removeEventListener('nitro:permissions-updated', onPermissionsUpdated);
    };
  }, [authState, uid, isCloudAdmin]);
}
