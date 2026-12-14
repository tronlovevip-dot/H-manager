import type { NativePermissionsStatus, StorageLike } from './androidBridge';

export const FIRST_LAUNCH_PERMISSIONS_STORAGE_KEY = 'nitro_first_launch_permissions_v1';

export type PermissionItemId =
  | 'battery'
  | 'notifications'
  | 'usage_access';

export interface PermissionChecklistItem {
  id: PermissionItemId;
  titleAr: string;
  descriptionAr: string;
  actionLabelAr: string;
  granted: boolean;
  required: boolean;
}

export function buildPermissionsChecklist(
  status: NativePermissionsStatus
): PermissionChecklistItem[] {
  return [
    {
      id: 'battery',
      titleAr: 'إلغاء وضع توفير البطارية',
      descriptionAr:
        'يسمح للتطبيق بالعمل في الخلفية وتحديث الرصيد واستلام التنبيهات الجماعية دون توقف.',
      actionLabelAr: 'إعدادات البطارية',
      granted: status.batteryOptimizationDisabled,
      required: true,
    },
    {
      id: 'notifications',
      titleAr: 'إذن الإشعارات والتنبيهات',
      descriptionAr:
        'لاستلام التنبيهات الجماعية وإشعارات قرب نفاد الرصيد والهدايا الفورية على هاتفك.',
      actionLabelAr: 'تفعيل الإشعارات',
      granted: status.notificationsGranted,
      required: true,
    },
    {
      id: 'usage_access',
      titleAr: 'الوصول لبيانات استخدام التطبيقات',
      descriptionAr:
        'لعرض التطبيقات الأكثر سحباً لرصيد الكرت وتنبيهك فوراً عند ارتفاع الاستهلاك.',
      actionLabelAr: 'إذن الوصول للاستخدام',
      granted: status.usageAccessGranted,
      required: true,
    },
  ];
}

export function countGrantedPermissions(status: NativePermissionsStatus): {
  grantedCount: number;
  totalCount: number;
  criticalPendingCount: number;
} {
  const items = buildPermissionsChecklist(status);
  const grantedCount = items.filter((item) => item.granted).length;
  const criticalPendingCount = items.filter((item) => item.required && !item.granted).length;
  return {
    grantedCount,
    totalCount: items.length,
    criticalPendingCount,
  };
}

export function getNextPendingPermissionId(
  status: NativePermissionsStatus
): PermissionItemId | null {
  const items = buildPermissionsChecklist(status);
  const nextRequired = items.find((item) => item.required && !item.granted);
  if (nextRequired) return nextRequired.id;
  const nextOptional = items.find((item) => !item.granted);
  return nextOptional ? nextOptional.id : null;
}

export function hasSeenFirstLaunchPermissions(storage?: StorageLike | null): boolean {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return false;
  try {
    return target.getItem(FIRST_LAUNCH_PERMISSIONS_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markFirstLaunchPermissionsSeen(storage?: StorageLike | null): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(FIRST_LAUNCH_PERMISSIONS_STORAGE_KEY, 'done');
  } catch {
    // Ignore storage quota errors
  }
}

export function shouldAutoShowFirstLaunchPermissions(params: {
  storage?: StorageLike | null;
  status: NativePermissionsStatus;
  isNativeAndroid: boolean;
  forcePreview?: boolean;
}): boolean {
  if (params.forcePreview) return true;
  if (hasSeenFirstLaunchPermissions(params.storage)) return false;
  const { criticalPendingCount } = countGrantedPermissions(params.status);
  if (params.status.supported && criticalPendingCount === 0) {
    return false;
  }
  return params.isNativeAndroid || !params.status.supported;
}
