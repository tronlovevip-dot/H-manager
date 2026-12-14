import { useEffect, useRef } from 'react';
import type { AuthSessionState, NativeWifiConnectionSnapshot } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import { buildCustomerWifiNetworkKey } from '../utils/customerWifiDevicesLogic';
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
 */
export function useCustomerWifiCapture({
  authState,
  uid,
  isCloudAdmin,
}: UseCustomerWifiCaptureParams): void {
  const activeSessionWifiKeyRef = useRef<string | null>(null);
  const lastEventAtRef = useRef<number>(0);
  const requestedPermissionForUidRef = useRef<string | null>(null);

  useEffect(() => {
    const cleanUid = (uid || '').trim();
    if (
      authState !== 'verified' ||
      !cleanUid ||
      isCloudAdmin ||
      !AndroidBridge.hasWifiConnectionInfoSupport()
    ) {
      activeSessionWifiKeyRef.current = null;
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
        return;
      }

      // On Android 8.1+, request location permission once when Wi-Fi is connected and permission isn't granted
      if (
        !snap.permissionGranted &&
        requestedPermissionForUidRef.current !== cleanUid
      ) {
        requestedPermissionForUidRef.current = cleanUid;
        AndroidBridge.requestWifiLocationPermission();
        // If both identifiers are hidden while waiting for user response, skip double-write
        if (!snap.ssid && !snap.bssid) {
          return;
        }
      }

      const key = buildCustomerWifiNetworkKey(snap.ssid, snap.bssid);
      const now = Date.now();
      const isDuplicateBurst =
        activeSessionWifiKeyRef.current === key &&
        now - lastEventAtRef.current < 15_000;

      if (activeSessionWifiKeyRef.current === key || isDuplicateBurst) {
        return;
      }

      activeSessionWifiKeyRef.current = key;
      lastEventAtRef.current = now;

      await recordAndroidWifiConnectionForCustomer({
        uid: cleanUid,
        snapshot: {
          ...snap,
          timestampMillis: snap.timestampMillis || now,
        },
      });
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
      }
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
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('nitro:wifi-change', onWifiChange);
      window.removeEventListener('online', onNetworkOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authState, uid, isCloudAdmin]);
}
