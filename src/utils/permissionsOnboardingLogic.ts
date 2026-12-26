import type { NativePermissionsStatus, StorageLike } from './androidBridge';

export const FIRST_LAUNCH_PERMISSIONS_STORAGE_KEY = 'nitro_first_launch_permissions_v1';
export const POST_SIGNUP_MANDATORY_PERMISSIONS_PREFIX =
  'nitro_post_signup_mandatory_perms_v1_';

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
  status: NativePermissionsStatus,
  options?: { mandatoryPostSignup?: boolean }
): PermissionChecklistItem[] {
  const isPostSignup = Boolean(options?.mandatoryPostSignup);
  if (isPostSignup) {
    // In mandatory post-signup mode: Usage Access & Notifications are strictly required;
    // Battery optimization remains recommended inside the same dialog.
    return [
      {
        id: 'usage_access',
        titleAr: 'الوصول لبيانات استخدام التطبيقات',
        descriptionAr:
          'إلزامي لحساب استهلاك التطبيقات لرصيد الكرت بدقة ومساعدتك عند الشكوى من سرعة نفاد الرصيد.',
        actionLabelAr: 'الانتقال لتفعيل الإذن',
        granted: status.usageAccessGranted,
        required: true,
      },
      {
        id: 'notifications',
        titleAr: 'إذن الإشعارات والتنبيهات',
        descriptionAr:
          'إلزامي لاستلام تنبيهات قرب نفاد الرصيد والوقت وإشعارات الشبكة والهدايا الفورية.',
        actionLabelAr: 'الانتقال لتفعيل الإشعارات',
        granted: status.notificationsGranted,
        required: true,
      },
      {
        id: 'battery',
        titleAr: 'إلغاء وضع توفير البطارية',
        descriptionAr:
          'موصى به ليعمل التطبيق في الخلفية وتحديث الرصيد واستلام التنبيهات دون توقف.',
        actionLabelAr: 'إعدادات البطارية',
        granted: status.batteryOptimizationDisabled,
        required: false,
      },
    ];
  }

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

export function countGrantedPermissions(
  status: NativePermissionsStatus,
  options?: { mandatoryPostSignup?: boolean }
): {
  grantedCount: number;
  totalCount: number;
  criticalPendingCount: number;
} {
  const items = buildPermissionsChecklist(status, options);
  const grantedCount = items.filter((item) => item.granted).length;
  const criticalPendingCount = items.filter((item) => item.required && !item.granted).length;
  return {
    grantedCount,
    totalCount: items.length,
    criticalPendingCount,
  };
}

export function getNextPendingPermissionId(
  status: NativePermissionsStatus,
  options?: { mandatoryPostSignup?: boolean }
): PermissionItemId | null {
  const items = buildPermissionsChecklist(status, options);
  const nextRequired = items.find((item) => item.required && !item.granted);
  if (nextRequired) return nextRequired.id;
  const nextOptional = items.find((item) => !item.granted);
  return nextOptional ? nextOptional.id : null;
}

export function hasMandatoryPostSignupPermissionsGranted(
  status: NativePermissionsStatus
): boolean {
  return Boolean(status.usageAccessGranted && status.notificationsGranted);
}

export function markPostSignupPermissionsPending(
  uid: string,
  storage?: StorageLike | null
): void {
  const cleanUid = uid.trim();
  if (!cleanUid) return;
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(`${POST_SIGNUP_MANDATORY_PERMISSIONS_PREFIX}${cleanUid}`, 'pending');
  } catch {
    // Ignore storage quota errors
  }
}

export function markPostSignupPermissionsCompleted(
  uid: string,
  storage?: StorageLike | null
): void {
  const cleanUid = uid.trim();
  if (!cleanUid) return;
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(`${POST_SIGNUP_MANDATORY_PERMISSIONS_PREFIX}${cleanUid}`, 'completed');
  } catch {
    // Ignore storage quota errors
  }
}

export function isPostSignupPermissionsPending(
  uid: string | null | undefined,
  storage?: StorageLike | null
): boolean {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return false;
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return false;
  try {
    return (
      target.getItem(`${POST_SIGNUP_MANDATORY_PERMISSIONS_PREFIX}${cleanUid}`) ===
      'pending'
    );
  } catch {
    return false;
  }
}

/**
 * Evaluates whether the customer MUST complete the mandatory Android permissions gate
 * before continuing into the app.
 * - Never blocks Web browsers (`!hasNativeInterface` or `!status.supported`).
 * - Never blocks Admin accounts (`isCloudAdmin === true`).
 * - Blocks newly registered Android customers until BOTH `usageAccessGranted`
 *   AND `notificationsGranted` are true.
 */
export function shouldEnforceMandatoryPostSignupPermissions(params: {
  uid: string | null | undefined;
  isCloudAdmin: boolean;
  hasNativeAndroidBridge: boolean;
  status: NativePermissionsStatus;
  storage?: StorageLike | null;
}): boolean {
  const cleanUid = (params.uid || '').trim();
  if (!cleanUid || params.isCloudAdmin) return false;
  if (!params.hasNativeAndroidBridge || !params.status.supported) return false;
  if (!isPostSignupPermissionsPending(cleanUid, params.storage)) return false;
  return !hasMandatoryPostSignupPermissionsGranted(params.status);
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

export type PermissionOemId = 'transsion' | 'xiaomi' | 'samsung' | 'android13';

export interface PermissionOemGuide {
  id: PermissionOemId;
  labelAr: string;
  stepsAr: ReadonlyArray<string>;
}

export const PERMISSION_OEM_GUIDES: ReadonlyArray<PermissionOemGuide> = [
  {
    id: 'transsion',
    labelAr: 'إنفنكس / تكنو / itel',
    stepsAr: [
      'افتح إعدادات التطبيق ثم فعّل «السماح بالبدء التلقائي» (Auto-start).',
      'من «الوصول لبيانات الاستخدام» اختر NITRO ثم اسمح به.',
      'من «تحسين البطارية» اختر «عدم التقييد» حتى لا تتوقف التنبيهات.',
    ],
  },
  {
    id: 'xiaomi',
    labelAr: 'شاومي / ريدمي / بوكو',
    stepsAr: [
      'فعّل خيار «التشغيل التلقائي» (Autostart) من إعدادات التطبيق.',
      'في موفّر البطارية اختر «بلا قيود» (No restrictions).',
      'إذا ظهر تنبيه أمان عند منح إذن الاستخدام، انتظر العد التنازلي ثم اضغط موافق.',
    ],
  },
  {
    id: 'samsung',
    labelAr: 'سامسونج',
    stepsAr: [
      'افتح «معلومات التطبيق» ← «البطارية» واختر «غير مقيّد» (Unrestricted).',
      'تأكد أن NITRO ليس ضمن «التطبيقات في وضع السكون العميق».',
      'في «الوصول لبيانات الاستخدام» ابحث عن NITRO وفعّل المفتاح.',
    ],
  },
  {
    id: 'android13',
    labelAr: 'أندرويد 13+ (إعداد مقيد)',
    stepsAr: [
      'إذا كان زر «بيانات الاستخدام» معطلاً أو رمادياً، اضغط «إعدادات التطبيق» بالأسفل.',
      'اضغط على النقاط الثلاث (⋮) أعلى الشاشة ثم اختر «السماح بالإعدادات المقيدة».',
      'ارجع للخلف وفعّل إذن الاستخدام والإشعارات بشكل طبيعي.',
    ],
  },
];

export function detectRecommendedOemGuide(userAgent?: string, sdkInt?: number): PermissionOemId {
  const ua = (userAgent || '').toLowerCase();
  if (/xiaomi|redmi|poco|miui/.test(ua)) return 'xiaomi';
  if (/infinix|tecno|itel/.test(ua)) return 'transsion';
  if (/samsung|sm-/.test(ua)) return 'samsung';
  if (typeof sdkInt === 'number' && sdkInt >= 33) return 'android13';
  return 'transsion';
}
