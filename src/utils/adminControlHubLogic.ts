import type {
  AdminCustomerRecord,
  AdminSupportThread,
  AdminTabSection,
  GameWinnerRecord,
  PrizeVoucherRecord,
  WheelGovernanceConfig,
} from '../types/nitroFeatures';
import { getTotalUnreadSupportCount } from './adminManagementLogic';
import { isAdminAccountRecord } from './adminHubLogic';

export type AdminHubAccentTone =
  | 'cyan'
  | 'amber'
  | 'violet'
  | 'emerald'
  | 'sky'
  | 'fuchsia'
  | 'rose'
  | 'indigo';

export interface AdminControlSectionDescriptor {
  id: AdminTabSection;
  title: string;
  shortTitle: string;
  subtitle: string;
  tone: AdminHubAccentTone;
}

export const MAX_PINNED_ADMIN_SECTIONS = 3;

/**
 * Canonical ordered list of all sections moved from the bottom navigation strip
 * into the unified «لوحة التحكم» Control Center hub.
 */
export const ADMIN_CONTROL_CENTER_SECTIONS: ReadonlyArray<AdminControlSectionDescriptor> =
  [
    {
      id: 'notifications',
      title: 'التنبيهات والأحداث',
      shortTitle: 'التنبيهات',
      subtitle: 'سجل دائم لكل الأحداث والتنبيهات الجديدة بالأقسام مع زر التصفير',
      tone: 'rose',
    },
    {
      id: 'customers',
      title: 'العملاء',
      shortTitle: 'العملاء',
      subtitle: 'إدارة حسابات العملاء، التعديل، التعطيل، واستهلاك الكروت المشترك',
      tone: 'cyan',
    },
    {
      id: 'device-locations',
      title: 'أماكن الأجهزة',
      shortTitle: 'أماكن الأجهزة',
      subtitle: 'خريطة أجهزة واي فاي العملاء، الأكثر اتصالاً، والانتقال المباشر للعميل',
      tone: 'fuchsia',
    },
    {
      id: 'top-consumers',
      title: 'أفضل العملاء والفائز الأسبوعي',
      shortTitle: 'الفائز الأسبوعي',
      subtitle: 'أكثر 10 عملاء استهلاكاً خلال الأسبوع، الفائز التلقائي، وسجل الأسابيع',
      tone: 'amber',
    },
    {
      id: 'general-consumption',
      title: 'الاستهلاك العام',
      shortTitle: 'الاستهلاك العام',
      subtitle: 'ترتيب أكثر 10 تطبيقات استهلاكاً عبر بيانات العملاء',
      tone: 'violet',
    },
    {
      id: 'wheel-winners',
      title: 'الفائزون وبطائق نيترو',
      shortTitle: 'الفائزون',
      subtitle: 'متابعة الفائزين ببطائق نيترو والبيانات التاريخية وحالات تسليم الهدايا',
      tone: 'amber',
    },
    {
      id: 'wheel-control',
      title: 'إعدادات بطائق نيترو',
      shortTitle: 'بطائق نيترو',
      subtitle: 'تفعيل اللعبة، نسبة الكشط، احتمالات الفوز، ونقاط نيترو لفئات الكروت',
      tone: 'violet',
    },
    {
      id: 'prize-inventory',
      title: 'مخزون الجوائز',
      shortTitle: 'الجوائز',
      subtitle: 'إضافة كروت الجوائز المشفرة وتتبع الكروت المتاحة والمصروفة',
      tone: 'emerald',
    },
    {
      id: 'inbox',
      title: 'صندوق الدعم',
      shortTitle: 'الدعم',
      subtitle: 'مراسلة العملاء والرد المباشر على تذاكر الدعم الفني',
      tone: 'sky',
    },
    {
      id: 'ads-control',
      title: 'الإعلانات والوسائط',
      shortTitle: 'الإعلانات',
      subtitle: 'إدارة الحملات الإعلانية، السلايدر، والتطبيقات المرفوعة للنظام',
      tone: 'fuchsia',
    },
    {
      id: 'dropdown-content',
      title: 'القائمة المنسدلة',
      shortTitle: 'المنسدلة',
      subtitle: 'تعديل أسعار الكروت، العروض، أماكن البيع، وإرشادات الشبكة والتواصل',
      tone: 'rose',
    },
    {
      id: 'speed-control',
      title: 'إدارة السرعات',
      shortTitle: 'السرعات',
      subtitle: 'تعديل أسماء وقيم سرعات الشبكة وإظهارها والسرعة الافتراضية تلقائياً',
      tone: 'cyan',
    },
    {
      id: 'database-control',
      title: 'إدارة القاعدة والمزامنة',
      shortTitle: 'القاعدة',
      subtitle: 'مراقبة التخزين المحلي، المزامنة الهجينة، النسخ الاحتياطي، والتنظيف',
      tone: 'indigo',
    },
  ];

const VALID_ADMIN_SECTION_SET = new Set<AdminTabSection>(
  ADMIN_CONTROL_CENTER_SECTIONS.map((s) => s.id)
);

export const ADMIN_SECTION_META_MAP: Record<
  AdminTabSection,
  AdminControlSectionDescriptor
> = ADMIN_CONTROL_CENTER_SECTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AdminTabSection, AdminControlSectionDescriptor>
);

export const ADMIN_SECTION_TITLE_MAP: Record<AdminTabSection, string> = {
  notifications: 'مركز التنبيهات والأحداث',
  customers: 'إدارة العملاء',
  'device-locations': 'أماكن الأجهزة',
  'top-consumers': 'أفضل العملاء والفائز الأسبوعي',
  'general-consumption': 'الاستهلاك العام',
  'wheel-winners': 'الفائزون ببطائق نيترو',
  'wheel-control': 'إعدادات بطائق نيترو',
  'prize-inventory': 'مخزون الجوائز',
  inbox: 'صندوق الدعم',
  'ads-control': 'التحكم بالإعلانات',
  'dropdown-content': 'القائمة المنسدلة',
  'speed-control': 'إدارة السرعات',
  'database-control': 'إدارة القاعدة والمزامنة',
};

export function sanitizePinnedSections(
  raw: unknown,
  max: number = MAX_PINNED_ADMIN_SECTIONS
): AdminTabSection[] {
  if (!Array.isArray(raw)) return [];
  const cap = Math.max(0, Math.min(MAX_PINNED_ADMIN_SECTIONS, max));
  const out: AdminTabSection[] = [];
  for (const item of raw) {
    if (
      typeof item === 'string' &&
      VALID_ADMIN_SECTION_SET.has(item as AdminTabSection)
    ) {
      const typed = item as AdminTabSection;
      if (!out.includes(typed)) {
        out.push(typed);
        if (out.length >= cap) break;
      }
    }
  }
  return out;
}

export interface TogglePinnedSectionResult {
  next: AdminTabSection[];
  changed: boolean;
  action: 'pinned' | 'unpinned' | 'limit-reached';
}

export function togglePinnedSection(
  current: ReadonlyArray<AdminTabSection>,
  target: AdminTabSection,
  max: number = MAX_PINNED_ADMIN_SECTIONS
): TogglePinnedSectionResult {
  const sanitized = sanitizePinnedSections(current, max);
  if (!VALID_ADMIN_SECTION_SET.has(target)) {
    return { next: sanitized, changed: false, action: 'limit-reached' };
  }
  if (sanitized.includes(target)) {
    return {
      next: sanitized.filter((id) => id !== target),
      changed: true,
      action: 'unpinned',
    };
  }
  if (sanitized.length >= max) {
    return {
      next: sanitized,
      changed: false,
      action: 'limit-reached',
    };
  }
  return {
    next: [...sanitized, target],
    changed: true,
    action: 'pinned',
  };
}

export interface AdminControlHubSummaryMetrics {
  unreadNotificationsCount?: number;
  totalNotificationsCount?: number;
  customersCount: number;
  wifiDevicesCount?: number;
  mappedWifiDevicesCount?: number;
  topConsumersCount?: number;
  weeklyArchivesCount?: number;
  generalConsumptionAppsCount?: number;
  generalConsumptionCustomersCount?: number;
  winnersCount: number;
  activeTiersCount: number;
  availablePrizesCount: number;
  unreadThreadsCount: number;
  totalAdsCount: number;
  dropdownItemsCount: number;
  speedOptionsCount?: number;
  visibleSpeedOptionsCount?: number;
  pendingSyncCount: number;
}

export function computeAdminControlHubMetrics(params: {
  unreadNotificationsCount?: number;
  totalNotificationsCount?: number;
  customers: AdminCustomerRecord[];
  wifiDevicesCount?: number;
  mappedWifiDevicesCount?: number;
  topConsumersCount?: number;
  weeklyArchivesCount?: number;
  generalConsumptionAppsCount?: number;
  generalConsumptionCustomersCount?: number;
  winners: GameWinnerRecord[];
  wheelGovernance: WheelGovernanceConfig;
  prizes: PrizeVoucherRecord[];
  threads: AdminSupportThread[];
  adsCount: number;
  dropdownItemsCount?: number;
  speedOptionsCount?: number;
  visibleSpeedOptionsCount?: number;
  pendingSyncCount: number;
}): AdminControlHubSummaryMetrics {
  return {
    unreadNotificationsCount: Math.max(0, params.unreadNotificationsCount ?? 0),
    totalNotificationsCount: Math.max(0, params.totalNotificationsCount ?? 0),
    customersCount: params.customers.filter(
      (c) => !c.isDeleted && !isAdminAccountRecord(c)
    ).length,
    wifiDevicesCount: Math.max(0, params.wifiDevicesCount ?? 0),
    mappedWifiDevicesCount: Math.max(0, params.mappedWifiDevicesCount ?? 0),
    topConsumersCount: Math.max(0, params.topConsumersCount ?? 0),
    weeklyArchivesCount: Math.max(0, params.weeklyArchivesCount ?? 0),
    generalConsumptionAppsCount: Math.max(0, params.generalConsumptionAppsCount ?? 0),
    generalConsumptionCustomersCount: Math.max(0, params.generalConsumptionCustomersCount ?? 0),
    winnersCount: params.winners.length,
    activeTiersCount: params.wheelGovernance.cardTierRules.filter((t) => t.enabled)
      .length,
    availablePrizesCount: params.prizes.filter((p) => p.status === 'AVAILABLE')
      .length,
    unreadThreadsCount: getTotalUnreadSupportCount(params.threads),
    totalAdsCount: params.adsCount,
    dropdownItemsCount: Math.max(0, params.dropdownItemsCount ?? 0),
    speedOptionsCount: Math.max(0, params.speedOptionsCount ?? 0),
    visibleSpeedOptionsCount: Math.max(0, params.visibleSpeedOptionsCount ?? 0),
    pendingSyncCount: Math.max(0, params.pendingSyncCount),
  };
}

export function getControlSectionMetricLabel(
  sectionId: AdminTabSection,
  metrics: AdminControlHubSummaryMetrics
): string {
  switch (sectionId) {
    case 'notifications': {
      const unread = Math.max(0, metrics.unreadNotificationsCount ?? 0);
      const total = Math.max(0, metrics.totalNotificationsCount ?? 0);
      if (unread > 0) return `${unread} تنبيه جديد`;
      if (total > 0) return `${total} سجل محفوظ`;
      return 'لا توجد تنبيهات';
    }
    case 'customers':
      return `${metrics.customersCount} عميل`;
    case 'device-locations': {
      const total = Math.max(0, metrics.wifiDevicesCount ?? 0);
      const mapped = Math.max(0, metrics.mappedWifiDevicesCount ?? 0);
      if (total > 0) {
        return mapped > 0 ? `${total} جهاز · ${mapped} على الخريطة` : `${total} جهاز`;
      }
      return 'خريطة المواقع';
    }
    case 'top-consumers': {
      const activeTop = Math.max(0, metrics.topConsumersCount ?? 0);
      const archives = Math.max(0, metrics.weeklyArchivesCount ?? 0);
      if (activeTop > 0) return `${activeTop} متصدر · ${archives} أسبوع`;
      return archives > 0 ? `${archives} أسبوع معتمد` : 'ترتيب الأسبوع';
    }
    case 'general-consumption': {
      const apps = Math.max(0, metrics.generalConsumptionAppsCount ?? 0);
      const custs = Math.max(0, metrics.generalConsumptionCustomersCount ?? 0);
      if (apps > 0 && custs > 0) return `${apps} تطبيق · ${custs} عميل`;
      if (apps > 0) return `${apps} تطبيق`;
      return 'أعلى 10 تطبيقات';
    }
    case 'wheel-winners':
      return `${metrics.winnersCount} فائز`;
    case 'wheel-control':
      return `${metrics.activeTiersCount} شرائح مفعّلة`;
    case 'prize-inventory':
      return `${metrics.availablePrizesCount} كرت متاح`;
    case 'inbox':
      return metrics.unreadThreadsCount > 0
        ? `${metrics.unreadThreadsCount} غير مقروءة`
        : 'محدّث';
    case 'ads-control':
      return `${metrics.totalAdsCount} حملة`;
    case 'dropdown-content':
      return `${metrics.dropdownItemsCount} عنصر`;
    case 'speed-control': {
      const total = Math.max(0, metrics.speedOptionsCount ?? 0);
      const visible = Math.max(0, metrics.visibleSpeedOptionsCount ?? 0);
      if (total > 0) {
        return visible < total ? `${visible} ظاهرة · ${total} سرعات` : `${total} سرعات`;
      }
      return 'تعديل السرعات';
    }
    case 'database-control':
      return metrics.pendingSyncCount > 0
        ? `${metrics.pendingSyncCount} معلق`
        : 'متصل ومتزامن';
  }
}

export function resolveAdminBackStep(params: {
  hubViewMode: 'hub' | 'section';
  hasSelectedChatThread?: boolean;
}): 'clear-thread' | 'return-to-hub' | 'exit-to-home' {
  if (params.hasSelectedChatThread) {
    return 'clear-thread';
  }
  if (params.hubViewMode === 'section') {
    return 'return-to-hub';
  }
  return 'exit-to-home';
}
