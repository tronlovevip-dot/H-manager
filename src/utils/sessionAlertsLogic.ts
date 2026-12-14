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
  return {
    alertType,
    title: toast.titleAr,
    body: toast.messageAr,
    severity: toast.severity,
    tag: `nitro-alert-${alertType}`,
    requireInteraction: toast.severity === 'critical',
  };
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
