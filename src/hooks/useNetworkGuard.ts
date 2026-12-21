import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AndroidBridge } from '../utils/androidBridge';
import {
  NETWORK_GUARD_STATE_EVENT_NAME,
  resolveNitroSectionLockPolicy,
  type NetworkGuardSnapshot,
  type NitroSectionLockPolicy,
} from '../utils/networkGuardLogic';

export interface UseNetworkGuardResult {
  snapshot: NetworkGuardSnapshot;
  sectionLock: NitroSectionLockPolicy;
  isRechecking: boolean;
  recheckNow: () => void;
  openWifiSettings: () => boolean;
}

export function useNetworkGuard(isCloudAdmin: boolean): UseNetworkGuardResult {
  const [snapshot, setSnapshot] = useState<NetworkGuardSnapshot>(() =>
    AndroidBridge.getNetworkGuardState()
  );
  const [isRechecking, setIsRechecking] = useState(false);
  const recheckTimerRef = useRef<number | null>(null);

  useEffect(() => {
    AndroidBridge.setAdminNetworkBypass(isCloudAdmin);
  }, [isCloudAdmin]);

  useEffect(() => {
    setSnapshot(AndroidBridge.getNetworkGuardState());

    const handleGuardEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const raw =
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object'
            ? JSON.stringify(detail)
            : '';
      const next = raw
        ? AndroidBridge.parseNetworkGuardSnapshotJson(raw)
        : AndroidBridge.getNetworkGuardState();
      setSnapshot(next);
      if (next.status !== 'VERIFYING') {
        setIsRechecking(false);
        if (recheckTimerRef.current !== null) {
          window.clearTimeout(recheckTimerRef.current);
          recheckTimerRef.current = null;
        }
      }
    };

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const current = AndroidBridge.getNetworkGuardState();
      if (current.supported && !current.authorized && current.status !== 'VERIFYING') {
        const next = AndroidBridge.recheckNetworkGuard();
        setSnapshot(next);
        return;
      }
      setSnapshot(current);
    };

    window.addEventListener(NETWORK_GUARD_STATE_EVENT_NAME, handleGuardEvent);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      window.removeEventListener(
        NETWORK_GUARD_STATE_EVENT_NAME,
        handleGuardEvent
      );
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      if (recheckTimerRef.current !== null) {
        window.clearTimeout(recheckTimerRef.current);
        recheckTimerRef.current = null;
      }
    };
  }, []);

  const recheckNow = useCallback(() => {
    setIsRechecking(true);
    const next = AndroidBridge.recheckNetworkGuard();
    setSnapshot(next);
    if (recheckTimerRef.current !== null) {
      window.clearTimeout(recheckTimerRef.current);
    }
    recheckTimerRef.current = window.setTimeout(() => {
      setIsRechecking(false);
      setSnapshot(AndroidBridge.getNetworkGuardState());
      recheckTimerRef.current = null;
    }, 4200);
  }, []);

  const openWifiSettings = useCallback(() => {
    return AndroidBridge.openWifiSettings();
  }, []);

  const sectionLock = useMemo(
    () => resolveNitroSectionLockPolicy(snapshot, isCloudAdmin),
    [snapshot, isCloudAdmin]
  );

  return {
    snapshot,
    sectionLock,
    isRechecking: isRechecking || sectionLock.isVerifying,
    recheckNow,
    openWifiSettings,
  };
}
