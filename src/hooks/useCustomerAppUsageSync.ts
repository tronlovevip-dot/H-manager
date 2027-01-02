import { useEffect, useRef } from 'react';
import type { AuthSessionState } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import {
  subscribeCustomerAppUsagePullRequest,
  syncCustomerAndroidAppUsageToInbox,
} from '../services/customerAppUsageService';

interface UseCustomerAppUsageSyncParams {
  authState: AuthSessionState;
  uid: string | null | undefined;
  isCloudAdmin: boolean;
}

/**
 * Android-native-only lightweight app usage snapshot uploader for verified customers.
 * - Zero-op on Web browsers and Admin accounts.
 * - Runs on sign-in, app open/resume, connectivity restore, Usage Access grant,
 *   and instantaneously when an Admin `pull_request` arrives via single-doc listener.
 * - Respects a 6-hour auto-upload cooldown for unprompted uploads.
 */
export function useCustomerAppUsageSync({
  authState,
  uid,
  isCloudAdmin,
}: UseCustomerAppUsageSyncParams): void {
  const inFlightRef = useRef(false);
  const rerunForcedRef = useRef(false);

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
      if (cancelled) return;
      if (inFlightRef.current) {
        if (forceBypassCooldown) {
          rerunForcedRef.current = true;
        }
        return;
      }
      inFlightRef.current = true;
      try {
        let shouldForce = forceBypassCooldown;
        do {
          rerunForcedRef.current = false;
          await syncCustomerAndroidAppUsageToInbox({
            uid: cleanUid,
            forceBypassCooldown: shouldForce,
          });
          shouldForce = true;
        } while (!cancelled && rerunForcedRef.current);
      } catch {
        // Non-fatal: silently retried on next app open / connectivity restore
      } finally {
        inFlightRef.current = false;
      }
    };

    // Initial lightweight check on sign-in / app launch
    void triggerCheck(false);

    // Real-time single-doc listener: instant upload when Admin requests refresh
    const unsubPullRequest = subscribeCustomerAppUsagePullRequest(cleanUid, () => {
      void triggerCheck(true);
    });

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerCheck(false);
      }
    };

    const onAppResume = () => {
      void triggerCheck(false);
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
    window.addEventListener('nitro:app-resume', onAppResume);
    window.addEventListener('online', onOnline);
    window.addEventListener('nitro:network-change', onNetworkChange);
    window.addEventListener('nitro:permissions-updated', onPermissionsUpdated);

    return () => {
      cancelled = true;
      unsubPullRequest();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('nitro:app-resume', onAppResume);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
      window.removeEventListener('nitro:permissions-updated', onPermissionsUpdated);
    };
  }, [authState, uid, isCloudAdmin]);
}
