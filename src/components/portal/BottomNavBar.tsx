import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  Gift,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
  MessageSquare,
  Settings,
} from 'lucide-react';
import type {
  AdminTabSection,
  PortalBottomTab,
  PortalSubRoute,
} from '../../types/nitroFeatures';
import {
  ADMIN_SECTION_META_MAP,
  MAX_PINNED_ADMIN_SECTIONS,
  sanitizePinnedSections,
} from '../../utils/adminControlHubLogic';
import {
  createEmptyUnseenCounts,
  getTotalAdminUnseenCount,
  type AdminSectionUnseenCounts,
} from '../../utils/adminSectionAlertsLogic';
import {
  buildBottomNavPopoverConfig,
  computeClampedPopoverPosition,
  getPopoverHorizontalBiasPx,
  tabHasPopover,
  type BottomNavPopoverContext,
  type BottomNavSubActionId,
  type ClampedPopoverPosition,
  type PopoverTabId,
} from '../../utils/bottomNavPopoverLogic';
import { ADMIN_CONTROL_ICON_MAP } from './admin/AdminControlHub';
import { BottomNavPopoverMenu } from './BottomNavPopoverMenu';
import { AndroidBridge } from '../../utils/androidBridge';

interface BottomNavBarProps {
  activeRoute: PortalSubRoute;
  onSelectTab: (tab: PortalBottomTab) => void;
  onSelectPopoverAction?: (actionId: BottomNavSubActionId) => void;
  popoverContext?: BottomNavPopoverContext;
  isAuthenticated?: boolean;
  isAdmin?: boolean;
  activeAdminSection?: AdminTabSection;
  adminHubViewMode?: 'hub' | 'section';
  pinnedAdminSections?: AdminTabSection[];
  sectionUnseenCounts?: AdminSectionUnseenCounts;
  onSelectAdminShortcut?: (section: AdminTabSection) => void;
  onPreloadTab?: (tab: PortalBottomTab) => void;
  onPreloadAdminHub?: () => void;
  onPreloadAdminSection?: (section: AdminTabSection) => void;
  onPreloadLogin?: () => void;
  onOpenAdminHub?: () => void;
  unreadAdminSupportCount?: number;
  unreadSupportCount?: number;
  onOpenLogin?: () => void;
  siteName?: string;
  logoDataUrl?: string | null;
  isConsumptionLocked?: boolean;
}

const SUBSCRIBER_NAV_ITEMS: Array<{
  id: PortalBottomTab;
  label: string;
  Icon: typeof Home;
}> = [
  { id: 'home', label: 'الرئيسية', Icon: Home },
  { id: 'usage-analytics', label: 'الاستهلاك', Icon: BarChart3 },
  { id: 'rewards', label: 'هدايا نيترو', Icon: Gift },
  { id: 'chat', label: 'الدعم', Icon: MessageSquare },
  { id: 'more', label: 'المزيد', Icon: LayoutGrid },
  { id: 'settings', label: 'الإعدادات', Icon: Settings },
];

export function BottomNavBar({
  activeRoute,
  onSelectTab,
  onSelectPopoverAction,
  popoverContext,
  isAuthenticated = true,
  isAdmin = false,
  activeAdminSection = 'customers',
  adminHubViewMode = 'hub',
  pinnedAdminSections = [],
  sectionUnseenCounts,
  onSelectAdminShortcut,
  onPreloadTab,
  onPreloadAdminHub,
  onPreloadAdminSection,
  onPreloadLogin,
  onOpenAdminHub,
  unreadAdminSupportCount = 0,
  unreadSupportCount = 0,
  onOpenLogin,
  isConsumptionLocked = false,
}: BottomNavBarProps) {
  const [openPopoverTab, setOpenPopoverTab] = useState<PopoverTabId | null>(null);
  const [popoverPosition, setPopoverPosition] =
    useState<ClampedPopoverPosition | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Partial<Record<PortalBottomTab, HTMLButtonElement | null>>>({});

  const mergedPopoverContext: BottomNavPopoverContext = {
    ...popoverContext,
    isConsumptionLocked,
    activeRoute,
  };

  const activePopoverConfig = openPopoverTab
    ? buildBottomNavPopoverConfig(openPopoverTab, mergedPopoverContext)
    : null;

  const recalculatePopoverPosition = useCallback(
    (tabId: PopoverTabId) => {
      if (typeof window === 'undefined') return;
      const btnEl = tabButtonRefs.current[tabId];
      const dockEl = dockRef.current;
      const cfg = buildBottomNavPopoverConfig(tabId, {
        ...popoverContext,
        isConsumptionLocked,
        activeRoute,
      });
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const btnRect = btnEl?.getBoundingClientRect();
      const dockRect = dockEl?.getBoundingClientRect();

      const anchorCenterX = btnRect
        ? btnRect.left + btnRect.width / 2
        : viewportWidth / 2;
      const dockTopY = dockRect
        ? dockRect.top
        : btnRect
        ? btnRect.top
        : viewportHeight - 74;

      setPopoverPosition(
        computeClampedPopoverPosition({
          anchorCenterX,
          dockTopY,
          viewportWidth,
          viewportHeight,
          preferredWidth: cfg.preferredWidth,
          horizontalBiasPx: getPopoverHorizontalBiasPx(cfg.geometry),
        })
      );
    },
    [activeRoute, isConsumptionLocked, popoverContext]
  );

  useEffect(() => {
    if (!isAuthenticated || isAdmin) {
      setOpenPopoverTab(null);
      setPopoverPosition(null);
    }
  }, [isAuthenticated, isAdmin]);

  useEffect(() => {
    if (!openPopoverTab) return;
    if (!tabHasPopover(openPopoverTab, { isConsumptionLocked })) {
      setOpenPopoverTab(null);
      setPopoverPosition(null);
      return;
    }
    recalculatePopoverPosition(openPopoverTab);
    const handleResize = () => recalculatePopoverPosition(openPopoverTab);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [openPopoverTab, isConsumptionLocked, recalculatePopoverPosition]);

  const closePopover = useCallback(() => {
    setOpenPopoverTab(null);
  }, []);

  if (!isAuthenticated) {
    if (activeRoute === 'profile') {
      return null;
    }
    return (
      <nav
        aria-label="تسجيل الدخول للوصول الكامل"
        className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none nitro-safe-bottom-nav pt-2 sm:px-6"
        data-testid="bottom-nav-bar"
        data-noir-scope="true"
      >
        <div className="pointer-events-auto relative w-full max-w-[720px] mx-auto rounded-[24px] nn-bottom-dock p-1.5 overflow-hidden">
          <span aria-hidden="true" className="nn-specular-ridge" />
          <button
            type="button"
            data-testid="bottom-nav-guest-login-btn"
            onPointerDown={() => onPreloadLogin?.()}
            onMouseEnter={() => onPreloadLogin?.()}
            onClick={() => {
              AndroidBridge.haptic('light');
              if (onOpenLogin) {
                onOpenLogin();
              } else {
                onSelectTab('profile');
              }
            }}
            className="nn-btn nn-btn-primary relative z-10 w-full min-h-[50px] rounded-[18px] text-xs sm:text-sm font-black"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">قم بتسجيل الدخول</span>
          </button>
        </div>
      </nav>
    );
  }

  // Verified MT Admin bottom bar: الرئيسية + لوحة التحكم + 0..3 pinned favorite shortcuts
  if (isAdmin) {
    const cleanPinned = sanitizePinnedSections(
      pinnedAdminSections,
      MAX_PINNED_ADMIN_SECTIONS
    );
    const hasPinnedShortcuts = cleanPinned.length > 0;
    const effectiveCounts: AdminSectionUnseenCounts =
      sectionUnseenCounts ?? createEmptyUnseenCounts();
    const totalUnseenBadge = Math.max(
      unreadAdminSupportCount,
      getTotalAdminUnseenCount(effectiveCounts)
    );

    const isHomeActive = activeRoute === 'home';
    const isPinnedSectionFocused =
      activeRoute === 'admin' &&
      adminHubViewMode === 'section' &&
      cleanPinned.includes(activeAdminSection);
    const isAdminHubActive =
      activeRoute === 'admin' && !isPinnedSectionFocused;

    const totalTabs = 2 + cleanPinned.length;
    const gridColsClass =
      totalTabs === 5
        ? 'grid-cols-5'
        : totalTabs === 4
        ? 'grid-cols-4'
        : totalTabs === 3
        ? 'grid-cols-3'
        : 'grid-cols-2';

    return (
      <nav
        aria-label="التنقل الرئيسي للإدارة"
        className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none nitro-safe-bottom-nav pt-2 sm:px-6"
        data-testid="bottom-nav-bar"
        data-admin-nav="true"
        data-pinned-count={cleanPinned.length}
        data-noir-scope="true"
      >
        <div className="pointer-events-auto relative w-full max-w-[740px] mx-auto rounded-[24px] nn-bottom-dock nn-bottom-dock-admin px-1.5 py-1.5 overflow-hidden">
          <span aria-hidden="true" className="nn-specular-ridge nn-specular-ridge-gold" />
          <div className={`relative z-10 grid ${gridColsClass} items-center gap-1`}>
            <button
              type="button"
              aria-current={isHomeActive ? 'page' : undefined}
              data-testid="bottom-nav-tab-home"
              onClick={() => {
                AndroidBridge.haptic('light');
                onSelectTab('home');
              }}
              className={`group relative min-h-[50px] rounded-[16px] px-1.5 py-1.5 flex ${
                hasPinnedShortcuts
                  ? 'flex-col gap-1'
                  : 'flex-row gap-2 px-3'
              } items-center justify-center transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nn-cyan)] ${
                isHomeActive
                  ? 'nn-dock-tab-active text-slate-900 dark:text-[#F4F7FC]'
                  : 'border border-transparent text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.04] dark:text-[#94A3B8] dark:hover:text-[#F4F7FC] dark:hover:bg-white/[0.04]'
              }`}
            >
              {isHomeActive && (
                <motion.span
                  layoutId="bottom-nav-active-beam"
                  aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="pointer-events-none absolute top-0 inset-x-4 h-[2px] rounded-full bg-gradient-to-r from-transparent via-sky-500 dark:via-[#00D9F5] to-transparent"
                />
              )}
              <Home
                className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                  isHomeActive
                    ? 'text-sky-700 dark:text-[#00D9F5] scale-105'
                    : 'text-slate-500 group-hover:text-slate-800 dark:text-[#8A99B8] dark:group-hover:text-white'
                }`}
                strokeWidth={isHomeActive ? 2.3 : 1.85}
              />
              <span
                className={`${
                  totalTabs >= 5
                    ? 'text-[9.5px] sm:text-[11px]'
                    : hasPinnedShortcuts
                    ? 'text-[10px] sm:text-[11px]'
                    : 'text-xs'
                } font-extrabold leading-none whitespace-nowrap truncate max-w-full`}
              >
                الرئيسية
              </span>
            </button>

            <button
              type="button"
              aria-current={isAdminHubActive ? 'page' : undefined}
              data-testid="bottom-nav-tab-admin-hub"
              onPointerDown={() => onPreloadAdminHub?.()}
              onMouseEnter={() => onPreloadAdminHub?.()}
              onClick={() => {
                AndroidBridge.haptic('light');
                onOpenAdminHub?.();
              }}
              className={`group relative min-h-[50px] rounded-[16px] px-1.5 py-1.5 flex ${
                hasPinnedShortcuts
                  ? 'flex-col gap-1'
                  : 'flex-row gap-2 px-3'
              } items-center justify-center transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B274] ${
                isAdminHubActive
                  ? 'nn-dock-tab-gold text-slate-900 dark:text-[#F8E7C2]'
                  : 'border border-transparent text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.04] dark:text-[#94A3B8] dark:hover:text-[#F4F7FC] dark:hover:bg-white/[0.04]'
              }`}
            >
              {isAdminHubActive && (
                <motion.span
                  layoutId="bottom-nav-active-beam"
                  aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="pointer-events-none absolute top-0 inset-x-4 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#A9833C] dark:via-[#EBD29D] to-transparent"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <LayoutDashboard
                  className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                    isAdminHubActive
                      ? 'text-[#A9833C] dark:text-[#EBD29D] scale-105'
                      : 'text-slate-500 group-hover:text-slate-800 dark:text-[#8A99B8] dark:group-hover:text-white'
                  }`}
                  strokeWidth={isAdminHubActive ? 2.3 : 1.85}
                />
                {hasPinnedShortcuts && totalUnseenBadge > 0 && (
                  <span
                    data-testid="bottom-nav-admin-inbox-dot"
                    aria-label={`${totalUnseenBadge} تحديثات جديدة`}
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9px] font-black font-mono flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-[#06070B]"
                  >
                    {totalUnseenBadge > 99 ? '99+' : totalUnseenBadge}
                  </span>
                )}
              </span>

              <span
                className={`${
                  totalTabs >= 5
                    ? 'text-[9.5px] sm:text-[11px]'
                    : hasPinnedShortcuts
                    ? 'text-[10px] sm:text-[11px]'
                    : 'text-xs'
                } font-extrabold leading-none whitespace-nowrap truncate max-w-full`}
              >
                لوحة التحكم
              </span>

              {!hasPinnedShortcuts && totalUnseenBadge > 0 && (
                <span
                  data-testid="bottom-nav-admin-inbox-dot"
                  aria-label={`${totalUnseenBadge} تحديثات جديدة`}
                  className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9.5px] font-black font-mono flex items-center justify-center tabular-nums shrink-0"
                >
                  {totalUnseenBadge > 99 ? '99+' : totalUnseenBadge}
                </span>
              )}
            </button>

            {cleanPinned.map((sectionId) => {
              const meta = ADMIN_SECTION_META_MAP[sectionId];
              const ShortcutIcon = ADMIN_CONTROL_ICON_MAP[sectionId];
              const isShortcutActive =
                activeRoute === 'admin' &&
                adminHubViewMode === 'section' &&
                activeAdminSection === sectionId;
              const badgeCount =
                sectionId === 'inbox'
                  ? Math.max(0, unreadAdminSupportCount)
                  : Math.max(0, effectiveCounts[sectionId] || 0);

              return (
                <button
                  key={sectionId}
                  type="button"
                  aria-current={isShortcutActive ? 'page' : undefined}
                  data-testid={`bottom-nav-pinned-${sectionId}`}
                  onPointerDown={() => onPreloadAdminSection?.(sectionId)}
                  onMouseEnter={() => onPreloadAdminSection?.(sectionId)}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onSelectAdminShortcut?.(sectionId);
                  }}
                  className={`group relative min-h-[50px] rounded-[16px] px-1.5 py-1.5 flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B274] ${
                    isShortcutActive
                      ? 'nn-dock-tab-gold text-slate-900 dark:text-[#F8E7C2]'
                      : 'border border-transparent text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.04] dark:text-[#94A3B8] dark:hover:text-[#F4F7FC] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  {isShortcutActive && (
                    <motion.span
                      layoutId="bottom-nav-active-beam"
                      aria-hidden="true"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="pointer-events-none absolute top-0 inset-x-3 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#A9833C] dark:via-[#EBD29D] to-transparent"
                    />
                  )}
                  <span className="relative inline-flex items-center justify-center">
                    <ShortcutIcon
                      className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                        isShortcutActive
                          ? 'text-[#A9833C] dark:text-[#EBD29D] scale-105'
                          : 'text-slate-500 group-hover:text-slate-800 dark:text-[#8A99B8] dark:group-hover:text-white'
                      }`}
                      strokeWidth={isShortcutActive ? 2.3 : 1.85}
                    />
                    {badgeCount > 0 && (
                      <span
                        data-testid={`bottom-nav-pinned-badge-${sectionId}`}
                        className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9px] font-black font-mono flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-[#06070B]"
                      >
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </span>

                  <span
                    className={`${
                      totalTabs >= 5 ? 'text-[9.5px] sm:text-[11px]' : 'text-[10px] sm:text-[11px]'
                    } font-extrabold leading-none whitespace-nowrap truncate max-w-full`}
                  >
                    {meta?.shortTitle ?? sectionId}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    );
  }

  const effectiveTab: PortalBottomTab | null =
    activeRoute === 'usage-analytics' || activeRoute === 'app-usage'
      ? 'usage-analytics'
      : activeRoute === 'games'
      ? 'rewards'
      : activeRoute === 'voucher-vault' || activeRoute === 'admin'
      ? 'home'
      : activeRoute === 'profile'
      ? null
      : activeRoute;

  const renderTabButton = (tab: {
    id: PortalBottomTab;
    label: string;
    Icon: typeof Home;
  }) => {
    const isActive = effectiveTab === tab.id;
    const isLockedTab = tab.id === 'usage-analytics' && isConsumptionLocked;
    const isRewardsTab = tab.id === 'rewards';
    const hasPopoverMenu =
      Boolean(onSelectPopoverAction) &&
      tabHasPopover(tab.id, mergedPopoverContext);
    const isPopoverOpen = hasPopoverMenu && openPopoverTab === tab.id;
    const isVisuallyHighlighted = isActive || isPopoverOpen;
    const Icon = tab.Icon;

    return (
      <button
        key={tab.id}
        ref={(el) => {
          tabButtonRefs.current[tab.id] = el;
        }}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        aria-haspopup={hasPopoverMenu ? 'menu' : undefined}
        aria-expanded={hasPopoverMenu ? isPopoverOpen : undefined}
        data-testid={`bottom-nav-tab-${tab.id}`}
        data-locked={isLockedTab ? 'true' : undefined}
        data-has-popover={hasPopoverMenu ? 'true' : undefined}
        data-popover-open={isPopoverOpen ? 'true' : undefined}
        onPointerDown={() => onPreloadTab?.(tab.id)}
        onMouseEnter={() => onPreloadTab?.(tab.id)}
        onClick={() => {
          AndroidBridge.haptic('light');
          if (hasPopoverMenu) {
            const targetPopoverTab = tab.id as PopoverTabId;
            if (openPopoverTab === targetPopoverTab) {
              setOpenPopoverTab(null);
            } else {
              recalculatePopoverPosition(targetPopoverTab);
              setOpenPopoverTab(targetPopoverTab);
            }
            return;
          }
          setOpenPopoverTab(null);
          onSelectTab(tab.id);
        }}
        className={`group relative min-w-0 min-h-[54px] rounded-[17px] px-0.5 sm:px-2 ${
          hasPopoverMenu ? 'pt-2.5 pb-1.5' : 'py-1.5'
        } flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00D9F5] ${
          isVisuallyHighlighted
            ? isRewardsTab
              ? 'nn-dock-tab-gold text-slate-900 dark:text-[#F8E7C2]'
              : 'nn-dock-tab-active text-slate-900 dark:text-[#F4F7FC]'
            : 'border border-transparent text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.04] dark:text-[#8E9DBB] dark:hover:text-[#F4F7FC] dark:hover:bg-white/[0.04]'
        } ${isLockedTab ? 'opacity-75' : ''}`}
      >
        {isActive && (
          <motion.span
            layoutId="bottom-nav-active-beam"
            aria-hidden="true"
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className={`pointer-events-none absolute top-0 inset-x-3 h-[2px] rounded-full bg-gradient-to-r from-transparent ${
              isRewardsTab
                ? 'via-[#A9833C] dark:via-[#EBD29D]'
                : 'via-sky-500 dark:via-[#00D9F5]'
            } to-transparent`}
          />
        )}

        {/* Subtle geometric chevron indicator exclusively on tabs with floating sub-menus */}
        {hasPopoverMenu && (
          <span
            aria-hidden="true"
            data-testid={`bottom-nav-popover-indicator-${tab.id}`}
            className={`pointer-events-none absolute top-[5px] inset-x-0 flex justify-center transition-all duration-200 ${
              isPopoverOpen
                ? isRewardsTab
                  ? 'text-[#A9833C] dark:text-[#F4D9A0] opacity-100 rotate-180'
                  : 'text-sky-600 dark:text-[#00E5FF] opacity-100 rotate-180'
                : isRewardsTab
                ? 'text-[#A9833C]/65 dark:text-[#EBD29D]/65 group-hover:opacity-100'
                : 'text-sky-600/60 dark:text-[#00D9F5]/60 group-hover:opacity-100'
            }`}
          >
            <svg
              viewBox="0 0 10 5"
              fill="none"
              className="w-[8.5px] h-[4.5px]"
            >
              <path
                d="M1 4L5 1L9 4"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        )}

        <span className="relative flex items-center justify-center">
          <Icon
            className={`w-[18px] h-[18px] transition-transform duration-200 ${
              isVisuallyHighlighted
                ? isRewardsTab
                  ? 'text-[#A9833C] dark:text-[#EBD29D] scale-105'
                  : 'text-sky-700 dark:text-[#00D9F5] scale-105'
                : 'text-slate-500 group-hover:text-slate-900 dark:text-[#8E9DBB] dark:group-hover:text-white'
            }`}
            strokeWidth={isVisuallyHighlighted ? 2.3 : 1.8}
          />
          {isLockedTab && (
            <span
              data-testid="bottom-nav-consumption-lock-badge"
              aria-label="مغلق خارج شبكة نيترو"
              className="absolute -top-1.5 -right-2 w-4 h-4 rounded-full bg-[#D4B274] text-[#06070B] flex items-center justify-center ring-1 ring-white dark:ring-[#06070B]"
            >
              <Lock className="w-2.5 h-2.5" strokeWidth={2.75} />
            </span>
          )}
          {tab.id === 'chat' && unreadSupportCount > 0 && (
            <span
              data-testid="bottom-nav-support-unread-badge"
              aria-label={`${unreadSupportCount} رسائل دعم غير مقروءة`}
              className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9px] font-black font-mono flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-[#06070B]"
            >
              {unreadSupportCount > 99 ? '99+' : unreadSupportCount}
            </span>
          )}
        </span>

        <span
          className={`text-[8px] min-[390px]:text-[8.5px] sm:text-[10.5px] leading-none whitespace-nowrap truncate max-w-full tracking-tight ${
            isVisuallyHighlighted
              ? isRewardsTab
                ? 'font-extrabold text-slate-900 dark:text-[#F8E7C2]'
                : 'font-extrabold text-slate-900 dark:text-[#F4F7FC]'
              : 'font-semibold text-slate-600 group-hover:text-slate-950 dark:text-[#8E9DBB] dark:group-hover:text-white'
          }`}
        >
          {tab.label}
        </span>
      </button>
    );
  };

  return (
    <>
      {onSelectPopoverAction && (
        <BottomNavPopoverMenu
          config={activePopoverConfig}
          position={popoverPosition}
          onSelectAction={(actionId) => {
            onSelectPopoverAction(actionId);
          }}
          onClose={closePopover}
        />
      )}
      <nav
        aria-label="التنقل الرئيسي للتطبيق"
        className={`fixed bottom-0 left-0 right-0 ${
          openPopoverTab ? 'z-50' : 'z-40'
        } pointer-events-none nitro-safe-bottom-nav pt-2 sm:px-6`}
        data-testid="bottom-nav-bar"
        data-noir-scope="true"
      >
        <div
          ref={dockRef}
          className="pointer-events-auto relative w-full max-w-[760px] mx-auto rounded-[24px] nn-bottom-dock px-1 sm:px-1.5 py-1.5 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-specular-ridge" />
          <div dir="rtl" className="relative z-10 grid grid-cols-6 items-center gap-0.5 sm:gap-1">
            {SUBSCRIBER_NAV_ITEMS.map(renderTabButton)}
          </div>
        </div>
      </nav>
    </>
  );
}
