import type { PortalSubRoute } from '../types/nitroFeatures';
import type { HudToastItem } from './hudThemeLogic';

export type OsNotificationDeliveryMode =
  | 'android-native'
  | 'web-notification'
  | 'in-app-only';

export type OsNotificationPermissionStatus =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported';

export interface NotificationChannelDiagnostics {
  mode: OsNotificationDeliveryMode;
  permission: OsNotificationPermissionStatus;
  canDeliverOsNotification: boolean;
  canRequestPermission: boolean;
  statusLabelAr: string;
  guidanceAr: string;
}

export interface SessionSystemNotificationPayload {
  alertType: 'quota_low' | 'quota_exhausted' | 'time_expiring' | 'time_expired' | 'system_notice';
  title: string;
  body: string;
  severity: 'warning' | 'critical' | 'info' | 'success';
  tag: string;
  requireInteraction: boolean;
  targetRoute: 'app-usage' | 'usage-analytics' | 'quick-login' | 'home';
}

export interface NotificationDeepLinkPayload {
  route?: string | null;
  packageName?: string | null;
  alertType?: string | null;
}

export interface ResolvedNotificationDeepLinkTarget {
  portalRoute: PortalSubRoute;
  consumptionSubTab?: 'all' | 'apps' | 'cards';
  highlightPackageName?: string;
  openDisableNotificationsGuide?: boolean;
  openQuickLogin?: boolean;
  openPortalLogin?: boolean;
  openConnectionStatus?: boolean;
  openMultiUseSection?: boolean;
  quickLoginReason?: 'quota_exhausted' | 'time_expired';
}

export function mapToastCategoryToAlertType(
  category: HudToastItem['category']
): SessionSystemNotificationPayload['alertType'] {
  switch (category) {
    case 'QUOTA_EXHAUSTED':
      return 'quota_exhausted';
    case 'QUOTA_LOW':
      return 'quota_low';
    case 'TIME_EXPIRED':
      return 'time_expired';
    case 'TIME_EXPIRING':
      return 'time_expiring';
    default:
      return 'system_notice';
  }
}

export function buildSessionSystemNotificationPayload(
  toast: HudToastItem
): SessionSystemNotificationPayload {
  const alertType = mapToastCategoryToAlertType(toast.category);
  const targetRoute: SessionSystemNotificationPayload['targetRoute'] =
    alertType === 'quota_exhausted' || alertType === 'time_expired'
      ? 'quick-login'
      : alertType === 'quota_low'
      ? 'app-usage'
      : alertType === 'time_expiring'
      ? 'usage-analytics'
      : 'home';
  return {
    alertType,
    title: toast.titleAr,
    body: toast.messageAr,
    severity: toast.severity,
    tag: `nitro-alert-${alertType}`,
    requireInteraction: toast.severity === 'critical',
    targetRoute,
  };
}

export function resolveNotificationDeepLinkTarget(
  payload: NotificationDeepLinkPayload | null | undefined
): ResolvedNotificationDeepLinkTarget | null {
  if (!payload) return null;
  const rawRoute = (payload.route ?? '').trim().toLowerCase();
  const rawAlertType = (payload.alertType ?? '').trim().toLowerCase();
  const rawPkg = (payload.packageName ?? '').trim();
  const cleanPkg =
    rawPkg.length > 0 && !rawPkg.startsWith('__nitro_') ? rawPkg : undefined;

  if (
    rawRoute === 'disable_notifications_guide' ||
    rawRoute === 'disable-notifications-guide' ||
    rawRoute === 'disable_notifications' ||
    rawAlertType === 'disable_notifications_guide'
  ) {
    return {
      portalRoute: 'settings',
      openDisableNotificationsGuide: true,
    };
  }

  if (
    rawRoute === 'connection_status' ||
    rawRoute === 'connection-status' ||
    rawRoute === 'live_connection' ||
    rawAlertType === 'live_connection'
  ) {
    return {
      portalRoute: 'home',
      openConnectionStatus: true,
    };
  }

  if (
    rawRoute === 'portal_login' ||
    rawRoute === 'portal-login' ||
    rawRoute === 'captive_portal' ||
    rawRoute === 'captive-portal' ||
    rawAlertType === 'captive_portal'
  ) {
    return {
      portalRoute: 'home',
      openPortalLogin: true,
    };
  }

  if (
    rawRoute === 'quick_login' ||
    rawRoute === 'quick-login' ||
    rawRoute === 'card_expired' ||
    rawAlertType === 'quota_exhausted' ||
    rawAlertType === 'time_expired' ||
    rawPkg === '__nitro_quota_exhausted__' ||
    rawPkg === '__nitro_time_expired__'
  ) {
    return {
      portalRoute: 'home',
      openQuickLogin: true,
      quickLoginReason:
        rawAlertType === 'time_expired' || rawPkg === '__nitro_time_expired__'
          ? 'time_expired'
          : 'quota_exhausted',
    };
  }

  if (
    rawRoute === 'app_data_usage' ||
    rawRoute === 'app-usage' ||
    rawRoute === 'app_usage' ||
    rawRoute === 'apps' ||
    rawRoute === 'high_app_usage' ||
    rawAlertType === 'app_usage' ||
    rawAlertType === 'high_usage' ||
    rawAlertType === 'quota_low' ||
    Boolean(cleanPkg)
  ) {
    return {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'apps',
      highlightPackageName: cleanPkg,
    };
  }

  if (
    rawRoute === 'usage_analytics' ||
    rawRoute === 'usage-analytics' ||
    rawRoute === 'consumption' ||
    rawAlertType === 'time_expiring'
  ) {
    return {
      portalRoute: 'usage-analytics',
      consumptionSubTab: 'all',
    };
  }

  if (
    rawRoute === 'multi_use' ||
    rawRoute === 'multi-use' ||
    rawAlertType === 'multi_use_alert' ||
    rawAlertType === 'multi_use'
  ) {
    return {
      portalRoute: 'voucher-protection',
      openMultiUseSection: true,
    };
  }

  if (
    rawRoute === 'support_chat' ||
    rawRoute === 'chat' ||
    rawRoute === 'support' ||
    rawAlertType === 'support_message' ||
    rawAlertType === 'nitro_support'
  ) {
    return { portalRoute: 'chat' };
  }

  if (rawRoute === 'luck_games' || rawRoute === 'games') {
    return { portalRoute: 'games' };
  }
  if (rawRoute === 'settings') {
    return { portalRoute: 'settings' };
  }
  if (rawRoute === 'more') {
    return { portalRoute: 'more' };
  }
  if (rawRoute === 'profile') {
    return { portalRoute: 'profile' };
  }
  if (rawRoute === 'home') {
    return { portalRoute: 'home' };
  }

  return null;
}

export function resolveNotificationChannelDiagnostics(params: {
  hasNativeAndroidBridge: boolean;
  androidNotificationsGranted?: boolean;
  hasBrowserNotificationApi: boolean;
  browserPermission?: 'granted' | 'denied' | 'default';
}): NotificationChannelDiagnostics {
  if (params.hasNativeAndroidBridge) {
    const granted = Boolean(params.androidNotificationsGranted);
    return {
      mode: 'android-native',
      permission: granted ? 'granted' : 'denied',
      canDeliverOsNotification: granted,
      canRequestPermission: !granted,
      statusLabelAr: granted
        ? 'إشعارات النظام مفعّلة'
        : 'إذن الإشعارات مطلوب على الهاتف',
      guidanceAr: granted
        ? 'تصلك تنبيهات الرصيد والوقت في شريط إشعارات الأندرويد حتى في الخلفية.'
        : 'فعّل إذن الإشعارات ليصلك تنبيه الرصيد والوقت في شريط النظام فوراً.',
    };
  }

  if (params.hasBrowserNotificationApi) {
    const perm = params.browserPermission ?? 'default';
    if (perm === 'granted') {
      return {
        mode: 'web-notification',
        permission: 'granted',
        canDeliverOsNotification: true,
        canRequestPermission: false,
        statusLabelAr: 'إشعارات المتصفح مفعّلة',
        guidanceAr:
          'تصلك إشعارات المتصفح الفورية وتنبيهات الواجهة عند الاقتراب من الحد المحدد.',
      };
    }
    if (perm === 'denied') {
      return {
        mode: 'web-notification',
        permission: 'denied',
        canDeliverOsNotification: false,
        canRequestPermission: false,
        statusLabelAr: 'إشعارات المتصفح محظورة',
        guidanceAr:
          'فعّل إذن الإشعارات من إعدادات الموقع في المتصفح؛ ستستمر التنبيهات داخل التطبيق.',
      };
    }
    return {
      mode: 'web-notification',
      permission: 'prompt',
      canDeliverOsNotification: false,
      canRequestPermission: true,
      statusLabelAr: 'بانتظار تفعيل إشعارات المتصفح',
      guidanceAr:
        'اسمح بالإشعارات لتصل تنبيهات اقتراب انتهاء الرصيد والوقت خارج الصفحة أيضاً.',
    };
  }

  return {
    mode: 'in-app-only',
    permission: 'unsupported',
    canDeliverOsNotification: false,
    canRequestPermission: false,
    statusLabelAr: 'تنبيهات داخل التطبيق نشطة',
    guidanceAr:
      'يعرض هذا المتصفح التنبيهات الصوتية والمرئية مباشرة داخل واجهة نيترو.',
  };
}
