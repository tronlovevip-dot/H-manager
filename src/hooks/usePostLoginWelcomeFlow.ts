import { useEffect, useMemo, useState } from 'react';
import type { PackageItem, SavedCard, SimulatedSession } from '../types/hotspot';
import type { UsedVoucherRecord } from '../types/nitroFeatures';
import {
  computeAuthUiState,
  getBrowserSessionStorage,
  markWelcomeDismissed,
  readWelcomeRecord,
} from '../utils/authTransitionState';
import { loadBackupVouchers } from '../utils/backupVouchersLogic';
import {
  resolvePackageInfo,
  type HotspotStatusPackageFields,
  type ResolvedPackageTitleResult,
} from '../utils/resolvePackageTitle';

export type WelcomeUiPhase = 'hidden' | 'visible' | 'sinking' | 'collapsed';

export interface UsePostLoginWelcomeFlowParams {
  session: SimulatedSession;
  freshLoginWelcome: { voucherCode: string; welcomedAt: number } | null;
  statusInfo: HotspotStatusPackageFields | null;
  configPackages: ReadonlyArray<PackageItem>;
  usedVouchers: ReadonlyArray<UsedVoucherRecord>;
  savedCards: ReadonlyArray<SavedCard>;
}

export interface UsePostLoginWelcomeFlowResult {
  welcomeUiPhase: WelcomeUiPhase;
  welcomeWasFreshEntrance: boolean;
  resolvedWelcomePackage: ResolvedPackageTitleResult;
}

/**
 * Manages the 3-state post-login ceramic welcome lifecycle:
 * - State A (logged_out): hidden
 * - State B (just_connected_welcome): visible for exact remaining 30s window persisted in sessionStorage
 * - State C (connected_steady): sinks (300ms) -> collapses grid row (450ms) -> marks dismissed -> unmounts
 */
export function usePostLoginWelcomeFlow({
  session,
  freshLoginWelcome,
  statusInfo,
  configPackages,
  usedVouchers,
  savedCards,
}: UsePostLoginWelcomeFlowParams): UsePostLoginWelcomeFlowResult {
  const [welcomeUiPhase, setWelcomeUiPhase] = useState<WelcomeUiPhase>('hidden');
  const [welcomeWasFreshEntrance, setWelcomeWasFreshEntrance] = useState(false);

  useEffect(() => {
    if (!session.loggedIn) {
      setWelcomeUiPhase('hidden');
      setWelcomeWasFreshEntrance(false);
      return;
    }

    const storage = getBrowserSessionStorage();
    const record = readWelcomeRecord(storage, session.username);
    const evaluated = computeAuthUiState({
      isConnected: true,
      voucherCode: session.username,
      record,
      nowMillis: Date.now(),
    });

    if (evaluated.state !== 'just_connected_welcome' || evaluated.remainingMs <= 0) {
      setWelcomeUiPhase('hidden');
      setWelcomeWasFreshEntrance(false);
      return;
    }

    const isFresh =
      Boolean(freshLoginWelcome) &&
      (!record || Math.abs(freshLoginWelcome!.welcomedAt - record.welcomedAt) < 1000);
    setWelcomeWasFreshEntrance(isFresh);
    setWelcomeUiPhase('visible');

    let collapseTimer: number | null = null;
    let unmountTimer: number | null = null;
    const voucherForDismiss = session.username;

    const mainTimer = window.setTimeout(() => {
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReducedMotion) {
        markWelcomeDismissed(getBrowserSessionStorage(), voucherForDismiss);
        setWelcomeUiPhase('hidden');
        setWelcomeWasFreshEntrance(false);
        return;
      }

      // Phase 4a: Subtle inner sink-in (300ms)
      setWelcomeUiPhase('sinking');
      collapseTimer = window.setTimeout(() => {
        // Phase 4b: Smooth grid-row collapse 1fr -> 0fr (450ms)
        setWelcomeUiPhase('collapsed');
        unmountTimer = window.setTimeout(() => {
          markWelcomeDismissed(getBrowserSessionStorage(), voucherForDismiss);
          setWelcomeUiPhase('hidden');
          setWelcomeWasFreshEntrance(false);
        }, 450);
      }, 300);
    }, evaluated.remainingMs);

    return () => {
      window.clearTimeout(mainTimer);
      if (collapseTimer !== null) window.clearTimeout(collapseTimer);
      if (unmountTimer !== null) window.clearTimeout(unmountTimer);
    };
  }, [session.loggedIn, session.username, freshLoginWelcome]);

  const resolvedWelcomePackage = useMemo(
    () =>
      resolvePackageInfo({
        voucherCode: session.username,
        statusInfo,
        session,
        configPackages,
        usedVouchers,
        savedCards,
        backupVouchers: loadBackupVouchers(),
      }),
    [session, statusInfo, configPackages, usedVouchers, savedCards]
  );

  return {
    welcomeUiPhase,
    welcomeWasFreshEntrance,
    resolvedWelcomePackage,
  };
}
