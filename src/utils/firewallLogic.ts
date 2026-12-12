import type {
  AppControlStatus,
  FirewallStateSnapshot,
} from '../types/nitroFeatures';

export function normalizeBlockedPackages(packages: string[]): string[] {
  const unique = new Set<string>();
  for (const pkg of packages) {
    const clean = pkg.trim();
    if (clean && !clean.includes(' ') && clean.length <= 160) {
      unique.add(clean);
    }
  }
  return Array.from(unique).sort();
}

export function resolveAppControlStatus(params: {
  packageName: string;
  blockedPackages: string[];
  isBackgroundRestrictedSystem: boolean;
}): AppControlStatus {
  if (params.blockedPackages.includes(params.packageName)) {
    return 'vpn-blocked';
  }
  if (params.isBackgroundRestrictedSystem) {
    return 'background-restricted-system';
  }
  return 'allowed';
}

export function getAppControlBadgeAr(status: AppControlStatus): {
  labelAr: string;
  tone: 'allowed' | 'blocked' | 'restricted';
} {
  switch (status) {
    case 'vpn-blocked':
      return { labelAr: 'محظور (VPN محلي)', tone: 'blocked' };
    case 'background-restricted-system':
      return { labelAr: 'بيانات الخلفية مقيدة', tone: 'restricted' };
    case 'allowed':
    default:
      return { labelAr: 'مسموح', tone: 'allowed' };
  }
}

export function shouldAutoStopVpn(snapshot: FirewallStateSnapshot): boolean {
  return snapshot.vpnActive && snapshot.blockedPackages.length === 0;
}

export function computeVpnTogglePlan(params: {
  snapshot: FirewallStateSnapshot;
  packageName: string;
  block: boolean;
}): {
  nextBlockedPackages: string[];
  requiresVpnConsent: boolean;
  requiresReplaceWarning: boolean;
  willStopVpnWhenEmpty: boolean;
} {
  const currentSet = new Set(normalizeBlockedPackages(params.snapshot.blockedPackages));
  if (params.block) {
    currentSet.add(params.packageName);
  } else {
    currentSet.delete(params.packageName);
  }
  const nextBlockedPackages = Array.from(currentSet).sort();

  const activatingVpn = params.block && nextBlockedPackages.length > 0;
  return {
    nextBlockedPackages,
    requiresVpnConsent: activatingVpn && !params.snapshot.vpnPermissionGranted,
    requiresReplaceWarning: activatingVpn && params.snapshot.anotherVpnActive,
    willStopVpnWhenEmpty:
      !params.block &&
      nextBlockedPackages.length === 0 &&
      params.snapshot.vpnActive,
  };
}
