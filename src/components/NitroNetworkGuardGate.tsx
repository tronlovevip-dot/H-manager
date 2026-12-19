import type { ReactNode } from 'react';
import type { ThemeMode } from '../utils/themeMode';

interface NitroNetworkGuardGateProps {
  children: ReactNode;
  themeMode: ThemeMode;
}

/**
 * Wi-Fi SSID network verification gate has been disabled per user requirement.
 * Kept as a clean passthrough wrapper to preserve component contract compatibility.
 */
export function NitroNetworkGuardGate({
  children,
}: NitroNetworkGuardGateProps) {
  return <>{children}</>;
}
