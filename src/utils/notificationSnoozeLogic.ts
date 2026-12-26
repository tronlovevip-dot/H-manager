import type { NotificationDeepLinkPayload } from './sessionAlertsLogic';

export const NITRO_NOTIFICATION_BRAND_TITLE_AR = 'شبكة نيترو';
export const NOTIFICATION_SNOOZE_HOURS = 12;
export const NOTIFICATION_SNOOZE_DURATION_MS = NOTIFICATION_SNOOZE_HOURS * 60 * 60 * 1000;
export const NOTIFICATION_SNOOZE_STORAGE_KEY = 'nitro_notifications_snooze_until_v1';
export const NOTIFICATION_SNOOZE_EVENT_NAME = 'nitro:notification-snooze-changed';
export const NOTIFICATION_DISABLE_GUIDE_ROUTE = 'disable_notifications_guide';

export const NOTIFICATION_ACTION_DISABLE_LABEL_AR = 'إيقاف التنبيهات';
export const NOTIFICATION_ACTION_SNOOZE_LABEL_AR = 'إيقاف مؤقت';

export const NOTIFICATION_DISABLE_WARNING_TITLE_AR =
  'تنبيه هام: لن يتم استلام أي إشعارات بعد الإيقاف';

export const NOTIFICATION_DISABLE_WARNING_BODY_AR =
  'عند إيقاف إذن الإشعارات من إعدادات الجهاز، لن تصلك تنبيهات شبكة نيترو المنسدلة بما في ذلك تنبيهات قرب انتهاء الرصيد والوقت واستهلاك التطبيقات وإشعارات الإدارة.';

export const NOTIFICATION_SNOOZE_CONFIRMATION_AR =
  'تم إيقاف جميع الإشعارات المنسدلة مؤقتاً لمدة 12 ساعة.';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function computeNotificationSnoozeUntil(
  nowMillis: number = Date.now(),
  hours: number = NOTIFICATION_SNOOZE_HOURS
): number {
  const safeNow = Number.isFinite(nowMillis) && nowMillis > 0 ? Math.floor(nowMillis) : Date.now();
  const safeHours = Number.isFinite(hours) && hours > 0 ? Math.min(Math.max(hours, 1), 168) : NOTIFICATION_SNOOZE_HOURS;
  return safeNow + Math.round(safeHours * 60 * 60 * 1000);
}

export function normalizeSnoozeUntilMillis(value: unknown): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

export function isNotificationsSnoozed(
  snoozeUntilMillis: number | null | undefined,
  nowMillis: number = Date.now()
): boolean {
  const until = normalizeSnoozeUntilMillis(snoozeUntilMillis);
  return until > nowMillis;
}

export function getNotificationSnoozeRemainingMs(
  snoozeUntilMillis: number | null | undefined,
  nowMillis: number = Date.now()
): number {
  const until = normalizeSnoozeUntilMillis(snoozeUntilMillis);
  return until > nowMillis ? until - nowMillis : 0;
}

export function shouldSuppressDropdownNotification(
  snoozeUntilMillis: number | null | undefined,
  nowMillis: number = Date.now()
): boolean {
  return isNotificationsSnoozed(snoozeUntilMillis, nowMillis);
}

export function formatSnoozeRemainingAr(
  snoozeUntilMillis: number | null | undefined,
  nowMillis: number = Date.now()
): string {
  const remainingMs = getNotificationSnoozeRemainingMs(snoozeUntilMillis, nowMillis);
  if (remainingMs <= 0) return 'الإشعارات نشطة حالياً';

  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes <= 1) return 'متبقي أقل من دقيقة';

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) {
    return `متبقي ${hours} س و${minutes} د`;
  }
  if (hours > 0) {
    return hours === 1 ? 'متبقي ساعة واحدة' : hours === 2 ? 'متبقي ساعتان' : `متبقي ${hours} ساعات`;
  }
  return `متبقي ${minutes} دقيقة`;
}

export function formatSnoozeResumeTimeAr(snoozeUntilMillis: number | null | undefined): string {
  const until = normalizeSnoozeUntilMillis(snoozeUntilMillis);
  if (until <= 0) return '';
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      numberingSystem: 'latn',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(until));
  } catch {
    const d = new Date(until);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

export function isDisableNotificationsGuideDeepLink(
  payload: NotificationDeepLinkPayload | null | undefined
): boolean {
  if (!payload) return false;
  const rawRoute = (payload.route ?? '').trim().toLowerCase();
  const rawAlertType = (payload.alertType ?? '').trim().toLowerCase();
  return (
    rawRoute === NOTIFICATION_DISABLE_GUIDE_ROUTE ||
    rawRoute === 'disable-notifications-guide' ||
    rawRoute === 'disable_notifications' ||
    rawAlertType === NOTIFICATION_DISABLE_GUIDE_ROUTE
  );
}

export function readWebNotificationSnoozeUntil(storage?: StorageLike | null): number {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return 0;
  try {
    return normalizeSnoozeUntilMillis(store.getItem(NOTIFICATION_SNOOZE_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function writeWebNotificationSnoozeUntil(
  untilMillis: number,
  storage?: StorageLike | null
): number {
  const normalized = normalizeSnoozeUntilMillis(untilMillis);
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return normalized;
  try {
    if (normalized > 0) {
      store.setItem(NOTIFICATION_SNOOZE_STORAGE_KEY, String(normalized));
    } else {
      store.removeItem(NOTIFICATION_SNOOZE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
  return normalized;
}

export function clearWebNotificationSnooze(storage?: StorageLike | null): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.removeItem(NOTIFICATION_SNOOZE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
