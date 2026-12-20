export interface LiveBroadcastAccessPolicy {
  locked: boolean;
  badgeLabelAr: string;
  subtitleAr: string;
  alertMessageAr: string;
}

/**
 * Locks the "البث المباشر" (Live Broadcast) action for any customer who has not
 * signed in with a hotspot voucher code (`!isHotspotLoggedIn`).
 * Admin accounts remain unrestricted.
 */
export function resolveLiveBroadcastAccessPolicy(params: {
  isHotspotLoggedIn: boolean;
  isCloudAdmin: boolean;
}): LiveBroadcastAccessPolicy {
  if (params.isCloudAdmin || params.isHotspotLoggedIn) {
    return {
      locked: false,
      badgeLabelAr: '',
      subtitleAr: 'مشاهدة المباريات والقنوات مباشرة',
      alertMessageAr: '',
    };
  }

  return {
    locked: true,
    badgeLabelAr: 'مغلق',
    subtitleAr: 'يلزم تسجيل الدخول بكود الهوتسبوت أولاً',
    alertMessageAr: 'يلزم تسجيل الدخول بكود الهوتسبوت أولاً لفتح البث المباشر.',
  };
}
