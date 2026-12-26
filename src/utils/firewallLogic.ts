import type {
  AppControlStatus,
  FirewallStateSnapshot,
} from '../types/nitroFeatures';

const NON_BLOCKABLE_VPN_PACKAGES = new Set([
  'android',
  'android.tethering',
  'android.removed',
  'unknown.package',
  'com.nitro.hotspot',
  'com.nitro.hotspot.dnaoop',
]);

export function isPackageBlockableForVpn(packageName: string): boolean {
  const clean = typeof packageName === 'string' ? packageName.trim() : '';
  if (!clean || clean.includes(' ') || clean.length > 160) return false;
  if (NON_BLOCKABLE_VPN_PACKAGES.has(clean)) return false;
  if (clean.startsWith('uid.')) return false;
  return true;
}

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
      return { labelAr: 'موقوف (VPN محلي)', tone: 'blocked' };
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

export type FirewallProfileId = 'saver' | 'chat-only' | 'gaming' | 'allow-all';

export interface FirewallSmartProfile {
  id: FirewallProfileId;
  titleAr: string;
  subtitleAr: string;
  tone: 'cyan' | 'emerald' | 'amber' | 'slate';
}

export const FIREWALL_SMART_PROFILES: ReadonlyArray<FirewallSmartProfile> = [
  {
    id: 'saver',
    titleAr: 'توفير أقصى',
    subtitleAr: 'يوقف الفيديو والمتجر والسوشيال الثقيلة',
    tone: 'amber',
  },
  {
    id: 'chat-only',
    titleAr: 'دردشة فقط',
    subtitleAr: 'يُبقي واتساب وتيليجرام ويحظر البقية',
    tone: 'emerald',
  },
  {
    id: 'gaming',
    titleAr: 'وضع الألعاب',
    subtitleAr: 'يثبّت البنج بإيقاف التحديثات والفيديو',
    tone: 'cyan',
  },
  {
    id: 'allow-all',
    titleAr: 'السماح للكل',
    subtitleAr: 'يرفع الحظر ويعيد الاتصال الطبيعي',
    tone: 'slate',
  },
];

const HEAVY_MEDIA_AND_STORE_PACKAGES = new Set([
  'com.android.vending',
  'com.google.android.apps.photos',
  'com.google.android.youtube',
  'com.zhiliaoapp.musically',
  'com.ss.android.ugc.trill',
  'com.instagram.android',
  'com.facebook.katana',
  'com.facebook.lite',
  'com.snapchat.android',
  'com.twitter.android',
  'com.netflix.mediaclient',
]);

const GAMING_BACKGROUND_HOG_PACKAGES = new Set([
  'com.android.vending',
  'com.google.android.apps.photos',
  'com.google.android.youtube',
  'com.zhiliaoapp.musically',
  'com.ss.android.ugc.trill',
  'com.instagram.android',
  'com.facebook.katana',
  'com.snapchat.android',
  'com.twitter.android',
]);

const CHAT_ESSENTIAL_PACKAGES = new Set([
  'com.whatsapp',
  'com.whatsapp.w4b',
  'org.telegram.messenger',
  'org.telegram.plus',
  'com.imo.android.imoim',
  'com.viber.voip',
  'com.facebook.orca',
]);

export function computeFirewallProfilePlan(params: {
  profileId: FirewallProfileId;
  availablePackages: string[];
  currentBlockedPackages: string[];
}): {
  profileId: FirewallProfileId;
  targetBlockedPackages: string[];
  toBlock: string[];
  toUnblock: string[];
  matchedCount: number;
} {
  const blockableAvailable = normalizeBlockedPackages(
    params.availablePackages.filter((pkg) => isPackageBlockableForVpn(pkg))
  );
  const currentSet = new Set(normalizeBlockedPackages(params.currentBlockedPackages));

  let targetList: string[] = [];
  if (params.profileId === 'saver') {
    targetList = blockableAvailable.filter((pkg) => HEAVY_MEDIA_AND_STORE_PACKAGES.has(pkg));
  } else if (params.profileId === 'gaming') {
    targetList = blockableAvailable.filter((pkg) => GAMING_BACKGROUND_HOG_PACKAGES.has(pkg));
  } else if (params.profileId === 'chat-only') {
    targetList = blockableAvailable.filter((pkg) => !CHAT_ESSENTIAL_PACKAGES.has(pkg));
  } else {
    targetList = [];
  }

  const targetSet = new Set(targetList);
  const toBlock = targetList.filter((pkg) => !currentSet.has(pkg));
  const toUnblock = Array.from(currentSet).filter((pkg) => !targetSet.has(pkg));

  return {
    profileId: params.profileId,
    targetBlockedPackages: targetList,
    toBlock,
    toUnblock,
    matchedCount: targetList.length,
  };
}

