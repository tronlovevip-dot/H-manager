import type { PortalBottomTab } from '../types/nitroFeatures';
import type { ConsumptionHubSubTab } from '../components/portal/ConsumptionHubView';
import type { RewardsSubView } from './rewardsHubConfig';
import type { ThemeMode } from './themeMode';

export type PopoverTabId = 'usage-analytics' | 'rewards' | 'more' | 'settings';

export type PopoverGeometry =
  | 'inward-arc'
  | 'bento-2x2'
  | 'dual-capsule'
  | 'vertical-stack';

export type BottomNavSubActionId =
  | 'consumption-all'
  | 'consumption-apps'
  | 'consumption-cards'
  | 'rewards-cards'
  | 'rewards-predictions'
  | 'rewards-history'
  | 'rewards-hub'
  | 'more-broadcast'
  | 'more-protection'
  | 'settings-theme'
  | 'settings-permissions'
  | 'settings-updates'
  | 'settings-all';

export type PopoverItemIconKey =
  | 'all'
  | 'apps'
  | 'cards'
  | 'nitro-cards'
  | 'predictions'
  | 'history'
  | 'rewards-hub'
  | 'broadcast'
  | 'protection'
  | 'theme-light'
  | 'theme-dark'
  | 'permissions'
  | 'updates'
  | 'settings-all';

export interface BottomNavPopoverItem {
  id: BottomNavSubActionId;
  label: string;
  subtitle?: string;
  iconKey: PopoverItemIconKey;
  accent?: 'cyan' | 'gold' | 'emerald' | 'amber' | 'violet';
  locked?: boolean;
  isActive?: boolean;
  /** Reflects the user's selected/remembered view mode even when opened from another tab */
  isSelected?: boolean;
}

export interface BottomNavPopoverContext {
  isConsumptionLocked?: boolean;
  hasLiveBroadcast?: boolean;
  isLiveBroadcastLocked?: boolean;
  themeMode?: ThemeMode;
  activeRoute?: string;
  activeConsumptionSubTab?: ConsumptionHubSubTab;
  activeRewardsSubView?: RewardsSubView;
  isCheckingForUpdates?: boolean;
}

export interface BottomNavPopoverConfig {
  tabId: PopoverTabId;
  title: string;
  /** Secondary prompt shown opposite the popover title */
  headerPrompt?: string;
  geometry: PopoverGeometry;
  tone: 'cyan' | 'gold';
  preferredWidth: number;
  items: BottomNavPopoverItem[];
}

export type ConsumptionPopoverLayoutMode = 'horizontal-3col' | 'compact-rows';

export const CONSUMPTION_SUBTAB_STORAGE_KEY = 'nitro_consumption_subtab_v1';
export const CONSUMPTION_HORIZONTAL_MIN_VIEWPORT_PX = 380;
export const UNIFIED_POPOVER_PREFERRED_WIDTH_PX = 268;
export const POPOVER_EDGE_MARGIN_PX = 12;
export const POPOVER_POINTER_SAFE_INSET_PX = 22;
export const POPOVER_STAGGER_BASE_SECONDS = 0.032;
export const POPOVER_STAGGER_STEP_SECONDS = 0.034;

export function isValidConsumptionSubTab(
  value: unknown
): value is ConsumptionHubSubTab {
  return value === 'all' || value === 'apps' || value === 'cards';
}

export function loadStoredConsumptionSubTab(
  storage?: Pick<Storage, 'getItem'> | null
): ConsumptionHubSubTab {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    const raw = target?.getItem(CONSUMPTION_SUBTAB_STORAGE_KEY);
    return isValidConsumptionSubTab(raw) ? raw : 'all';
  } catch {
    return 'all';
  }
}

export function saveStoredConsumptionSubTab(
  subTab: ConsumptionHubSubTab,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!isValidConsumptionSubTab(subTab)) return;
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    target?.setItem(CONSUMPTION_SUBTAB_STORAGE_KEY, subTab);
  } catch {
    // Ignore restricted WebView storage errors cleanly
  }
}

/**
 * Returns the unified compact vertical-stack popover width clamped safely to
 * narrow viewports (320px+) without ever clipping Arabic labels or subtitles.
 */
export function resolveUnifiedPopoverPreferredWidth(
  viewportWidth: number
): number {
  const safeW = Math.max(
    280,
    Math.round(Number.isFinite(viewportWidth) ? viewportWidth : 393)
  );
  const maxContentW = safeW - POPOVER_EDGE_MARGIN_PX * 2;
  if (safeW >= 768) {
    return Math.min(284, maxContentW);
  }
  return Math.min(UNIFIED_POPOVER_PREFERRED_WIDTH_PX, maxContentW);
}

/**
 * Retained for compatibility; all section popovers now use the unified vertical-stack layout.
 */
export function resolveConsumptionPopoverLayout(
  _viewportWidth: number
): ConsumptionPopoverLayoutMode {
  return 'compact-rows';
}

export function resolveConsumptionPopoverPreferredWidth(
  viewportWidth: number
): number {
  return resolveUnifiedPopoverPreferredWidth(viewportWidth);
}

export function isPopoverCapableTab(tab: PortalBottomTab): tab is PopoverTabId {
  return (
    tab === 'usage-analytics' ||
    tab === 'rewards' ||
    tab === 'more' ||
    tab === 'settings'
  );
}

/**
 * Returns true if the bottom navigation tab currently opens a geometric popover.
 * Direct single-screen tabs ('home', 'chat') always return false.
 * Locked 'usage-analytics' also opens the lock card directly without an unusable submenu.
 */
export function tabHasPopover(
  tab: PortalBottomTab,
  context: BottomNavPopoverContext = {}
): boolean {
  if (!isPopoverCapableTab(tab)) {
    return false;
  }
  if (tab === 'usage-analytics' && context.isConsumptionLocked) {
    return false;
  }
  return true;
}

export function buildBottomNavPopoverConfig(
  tab: PopoverTabId,
  context: BottomNavPopoverContext = {}
): BottomNavPopoverConfig {
  const activeRoute = context.activeRoute ?? '';

  if (tab === 'usage-analytics') {
    const onConsumption =
      activeRoute === 'usage-analytics' || activeRoute === 'app-usage';
    const currentSub = context.activeConsumptionSubTab ?? 'all';
    return {
      tabId: 'usage-analytics',
      title: 'أقسام الاستهلاك',
      headerPrompt: 'اختر طريقة العرض',
      geometry: 'vertical-stack',
      tone: 'cyan',
      preferredWidth: UNIFIED_POPOVER_PREFERRED_WIDTH_PX,
      items: [
        {
          id: 'consumption-all',
          label: 'الكل معاً',
          subtitle: 'نظرة شاملة',
          iconKey: 'all',
          accent: 'cyan',
          isActive: onConsumption && currentSub === 'all',
          isSelected: currentSub === 'all',
        },
        {
          id: 'consumption-apps',
          label: 'التطبيقات',
          subtitle: 'التطبيقات والجدار الناري',
          iconKey: 'apps',
          accent: 'cyan',
          isActive: onConsumption && currentSub === 'apps',
          isSelected: currentSub === 'apps',
        },
        {
          id: 'consumption-cards',
          label: 'الكروت',
          subtitle: 'سجل الاستهلاك',
          iconKey: 'cards',
          accent: 'cyan',
          isActive: onConsumption && currentSub === 'cards',
          isSelected: currentSub === 'cards',
        },
      ],
    };
  }

  if (tab === 'rewards') {
    const onRewards = activeRoute === 'rewards' || activeRoute === 'games';
    const currentSub =
      activeRoute === 'games'
        ? 'nitro-cards'
        : context.activeRewardsSubView ?? 'hub';
    return {
      tabId: 'rewards',
      title: 'هدايا نيترو وربح النقاط',
      headerPrompt: 'اختر وجهة',
      geometry: 'vertical-stack',
      tone: 'gold',
      preferredWidth: UNIFIED_POPOVER_PREFERRED_WIDTH_PX,
      items: [
        {
          id: 'rewards-cards',
          label: 'بطائق نيترو',
          subtitle: 'جوائز كروت فورية',
          iconKey: 'nitro-cards',
          accent: 'cyan',
          isActive: onRewards && currentSub === 'nitro-cards',
        },
        {
          id: 'rewards-predictions',
          label: 'توقعات المباريات',
          subtitle: 'تخمين ونقاط فوز',
          iconKey: 'predictions',
          accent: 'emerald',
          isActive: onRewards && currentSub === 'match-predictions',
        },
        {
          id: 'rewards-history',
          label: 'سجل النقاط',
          subtitle: 'المتصدرون والسجل',
          iconKey: 'history',
          accent: 'gold',
          isActive: onRewards && currentSub === 'points-history',
        },
        {
          id: 'rewards-hub',
          label: 'ملخص الهدايا',
          subtitle: 'الرصيد والإعلانات',
          iconKey: 'rewards-hub',
          accent: 'amber',
          isActive: onRewards && currentSub === 'hub',
        },
      ],
    };
  }

  if (tab === 'more') {
    const items: BottomNavPopoverItem[] = [];
    if (context.hasLiveBroadcast !== false) {
      items.push({
        id: 'more-broadcast',
        label: 'البث المباشر',
        subtitle: context.isLiveBroadcastLocked
          ? 'مغلق خارج الجلسة'
          : 'قنوات محلية',
        iconKey: 'broadcast',
        accent: 'cyan',
        locked: Boolean(context.isLiveBroadcastLocked),
      });
    }
    items.push({
      id: 'more-protection',
      label: 'حماية الكروت',
      subtitle: 'قسم خاص ومستقل',
      iconKey: 'protection',
      accent: 'cyan',
      isActive: activeRoute === 'voucher-protection',
    });

    return {
      tabId: 'more',
      title: 'خدمات إضافية',
      headerPrompt: 'اختر خدمة',
      geometry: 'vertical-stack',
      tone: 'cyan',
      preferredWidth: UNIFIED_POPOVER_PREFERRED_WIDTH_PX,
      items,
    };
  }

  const isDark = (context.themeMode ?? 'dark') === 'dark';
  return {
    tabId: 'settings',
    title: 'إعدادات سريعة',
    headerPrompt: 'اختر إعداداً',
    geometry: 'vertical-stack',
    tone: 'cyan',
    preferredWidth: UNIFIED_POPOVER_PREFERRED_WIDTH_PX,
    items: [
      {
        id: 'settings-theme',
        label: isDark ? 'الوضع النهاري' : 'الوضع الليلي',
        subtitle: isDark ? 'تبديل فوري للمظهر الفاتح' : 'تبديل فوري للمظهر الداكن',
        iconKey: isDark ? 'theme-light' : 'theme-dark',
        accent: 'cyan',
      },
      {
        id: 'settings-permissions',
        label: 'الأذونات والبطارية',
        subtitle: 'تشغيل سلس بالخلفية',
        iconKey: 'permissions',
        accent: 'cyan',
      },
      {
        id: 'settings-updates',
        label: context.isCheckingForUpdates ? 'جاري الفحص...' : 'فحص التحديثات',
        subtitle: 'إصدار واجهة نيترو',
        iconKey: 'updates',
        accent: 'cyan',
      },
      {
        id: 'settings-all',
        label: 'كل الإعدادات',
        subtitle: 'التنبيهات والإشعار الذكي',
        iconKey: 'settings-all',
        accent: 'cyan',
        isActive: activeRoute === 'settings',
      },
    ],
  };
}

export interface ClampedPopoverPositionInput {
  anchorCenterX: number;
  dockTopY: number;
  viewportWidth: number;
  viewportHeight: number;
  preferredWidth: number;
  edgeMargin?: number;
  gapAboveDock?: number;
  /** Optional subtle horizontal bias (negative = shift left, positive = shift right) */
  horizontalBiasPx?: number;
}

export interface ClampedPopoverPosition {
  left: number;
  width: number;
  bottom: number;
  /** Transform-origin X percentage (0..100) relative to the popover frame, pinned to anchor button */
  originXPercent: number;
  /** Horizontal offset in px from the popover's left edge for the downward anchor caret */
  pointerOffsetPx: number;
}

/**
 * Computes a viewport-safe floating position anchored directly above a bottom-bar button.
 * Guarantees the popover never clips past left/right edges even on 320px–360px phones,
 * while keeping transformOrigin and anchor pointer aligned to the clicked button center.
 */
export function computeClampedPopoverPosition({
  anchorCenterX,
  dockTopY,
  viewportWidth,
  viewportHeight,
  preferredWidth,
  edgeMargin = POPOVER_EDGE_MARGIN_PX,
  gapAboveDock = 10,
  horizontalBiasPx = 0,
}: ClampedPopoverPositionInput): ClampedPopoverPosition {
  const safeViewportW = Math.max(280, Math.round(viewportWidth));
  const safeViewportH = Math.max(400, Math.round(viewportHeight));
  const maxAllowedWidth = Math.max(200, safeViewportW - edgeMargin * 2);
  const width = Math.min(Math.round(preferredWidth), maxAllowedWidth);

  const rawLeft = anchorCenterX - width / 2 + horizontalBiasPx;
  const minLeft = edgeMargin;
  const maxLeft = safeViewportW - edgeMargin - width;
  const left = Math.round(Math.max(minLeft, Math.min(maxLeft, rawLeft)));

  const rawPointerX = anchorCenterX - left;
  const safeInset = Math.min(POPOVER_POINTER_SAFE_INSET_PX, width / 4);
  const pointerOffsetPx = Math.round(
    Math.max(safeInset, Math.min(width - safeInset, rawPointerX))
  );

  const originXPercent = Number(
    Math.max(8, Math.min(92, (pointerOffsetPx / width) * 100)).toFixed(1)
  );

  const computedBottom = Math.round(safeViewportH - dockTopY + gapAboveDock);
  const bottom = Math.max(76, Math.min(safeViewportH - 120, computedBottom));

  return {
    left,
    width,
    bottom,
    originXPercent,
    pointerOffsetPx,
  };
}

export function getPopoverHorizontalBiasForTab(tabId: PopoverTabId): number {
  switch (tabId) {
    case 'usage-analytics':
      // Near right edge in RTL: gentle leftward offset keeps panel comfortably balanced
      return -12;
    case 'rewards':
      return 0;
    case 'more':
      // Near left edge in RTL: gentle rightward offset keeps panel comfortably balanced
      return 14;
    case 'settings':
      // Far left edge in RTL: align cleanly above left edge without overflowing
      return 26;
  }
}

export function getPopoverHorizontalBiasPx(geometry: PopoverGeometry): number {
  switch (geometry) {
    case 'inward-arc':
      return -12;
    case 'dual-capsule':
      return 14;
    case 'vertical-stack':
      return 26;
    case 'bento-2x2':
    default:
      return 0;
  }
}

export function getStaggerDelaySeconds(
  index: number,
  baseDelay: number = POPOVER_STAGGER_BASE_SECONDS,
  step: number = POPOVER_STAGGER_STEP_SECONDS
): number {
  const safeIdx = Math.max(0, Math.floor(index));
  return Number((baseDelay + safeIdx * step).toFixed(3));
}
