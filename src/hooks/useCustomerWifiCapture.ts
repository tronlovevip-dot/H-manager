import { useEffect, useRef } from 'react';
import type { AuthSessionState, NativeWifiConnectionSnapshot } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import {
  buildCustomerWifiNetworkKey,
  sanitizeGeoCoordinatePair,
} from '../utils/customerWifiDevicesLogic';
import {
  flushPendingCustomerWifiSync,
  recordAndroidWifiConnectionForCustomer,
} from '../services/customerWifiDevicesService';

interface UseCustomerWifiCaptureParams {
  authState: AuthSessionState;
  uid: string | null | undefined;
  isCloudAdmin: boolean;
}

/**
 * Android-native-only customer Wi-Fi connection capture hook.
 * Zero-op on Web browsers. Triggered only on verified sign-in, app open/resume,
 * and native ConnectivityManager Wi-Fi network transitions (no polling loop).
 * If an initial capture succeeds without GPS coordinates, automatically enriches
 * the same Wi-Fi record once a live GPS fix arrives later in the session.
 */
export function useCustomerWifiCapture({
  authState,
  uid,
  isCloudAdmin,
}: UseCustomerWifiCaptureParams): void {
  const activeSessionWifiKeyRef = useRef<string | null>(null);
  const activeSessionHasCoordsRef = useRef<boolean>(false);
  const lastEventAtRef = useRef<number>(0);

  useEffect(() => {
    const cleanUid = (uid || '').trim();
    if (
      authState !== 'verified' ||
      !cleanUid ||
      isCloudAdmin ||
      !AndroidBridge.hasWifiConnectionInfoSupport()
    ) {
      activeSessionWifiKeyRef.current = null;
      activeSessionHasCoordsRef.current = false;
      return;
    }

    let cancelled = false;

    const processWifiSnapshot = async (
      snapshotOverride?: NativeWifiConnectionSnapshot | null
    ) => {
      if (cancelled) return;
      const snap = snapshotOverride ?? AndroidBridge.getConnectedWifiInfo();
      if (!snap.supported) return;

      if (!snap.wifiConnected) {
        activeSessionWifiKeyRef.current = null;
        activeSessionHasCoordsRef.current = false;
        return;
      }

      // Never auto-prompt or redirect the user to Android App Info on app startup.
      // Only capture silently in the foreground when permission is already granted
      // or identifiers are already readable.
      if (!snap.permissionGranted && !snap.ssid && !snap.bssid) {
        return;
      }

      const key = buildCustomerWifiNetworkKey(snap.ssid, snap.bssid);
      const now = Date.now();
      const incomingHasCoords = Boolean(
        sanitizeGeoCoordinatePair(snap.lat, snap.lng)
      );
      const sameKey = activeSessionWifiKeyRef.current === key;

      if (sameKey) {
        // Already captured this Wi-Fi WITH valid coordinates -> skip duplicate work
        if (activeSessionHasCoordsRef.current) {
          return;
        }
        // Missing coordinates: allow immediate upgrade if native fix just arrived,
        // otherwise throttle retries to once every 20 seconds on resume/focus.
        if (!incomingHasCoords && now - lastEventAtRef.current < 20_000) {
          return;
        }
      }

      activeSessionWifiKeyRef.current = key;
      lastEventAtRef.current = now;

      const outcome = await recordAndroidWifiConnectionForCustomer({
        uid: cleanUid,
        snapshot: {
          ...snap,
          timestampMillis: snap.timestampMillis || now,
        },
      });

      if (
        outcome.saved &&
        sanitizeGeoCoordinatePair(outcome.saved.lat, outcome.saved.lng)
      ) {
        activeSessionHasCoordsRef.current = true;
      }
    };

    // Initial check on app open / login & flush any pending offline records
    void flushPendingCustomerWifiSync(cleanUid);
    void processWifiSnapshot();

    const onWifiChange = (event: Event) => {
      const detail = (event as CustomEvent<NativeWifiConnectionSnapshot | undefined>)
        ?.detail;
      void processWifiSnapshot(
        detail && typeof detail === 'object' ? detail : undefined
      );
    };

    const onNetworkOnline = () => {
      void flushPendingCustomerWifiSync(cleanUid);
      void processWifiSnapshot();
    };

    const onNetworkChange = (event: Event) => {
      const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
      if (online !== false) {
        void flushPendingCustomerWifiSync(cleanUid);
        void processWifiSnapshot();
      }
    };

    const onAppResume = () => {
      void flushPendingCustomerWifiSync(cleanUid);
      void processWifiSnapshot();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void flushPendingCustomerWifiSync(cleanUid);
        void processWifiSnapshot();
      }
    };

    window.addEventListener('nitro:wifi-change', onWifiChange);
    window.addEventListener('online', onNetworkOnline);
    window.addEventListener('nitro:network-change', onNetworkChange);
    window.addEventListener('nitro:app-resume', onAppResume);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('nitro:wifi-change', onWifiChange);
      window.removeEventListener('online', onNetworkOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
      window.removeEventListener('nitro:app-resume', onAppResume);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authState, uid, isCloudAdmin]);
}
