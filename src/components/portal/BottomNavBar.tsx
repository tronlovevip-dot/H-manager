import { motion } from 'motion/react';
import {
  BarChart3,
  Gift,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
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
import { ADMIN_CONTROL_ICON_MAP } from './admin/AdminControlHub';
import { AndroidBridge } from '../../utils/androidBridge';

interface BottomNavBarProps {
  activeRoute: PortalSubRoute;
  onSelectTab: (tab: PortalBottomTab) => void;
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
  { id: 'more', label: 'المزيد', Icon: LayoutGrid },
  { id: 'settings', label: 'الإعدادات', Icon: Settings },
];

export function BottomNavBar({
  activeRoute,
  onSelectTab,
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
  onOpenLogin,
  isConsumptionLocked = false,
}: BottomNavBarProps) {
  if (!isAuthenticated) {
    if (activeRoute === 'profile') {
      return null;
    }
    return (
      <nav
        aria-label="تسجيل الدخول للوصول الكامل"
        className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none nitro-safe-bottom-nav pt-2 sm:px-6"
        data-testid="bottom-nav-bar"
      >
        <div className="pointer-events-auto relative w-full max-w-[720px] mx-auto rounded-[24px] hud-glass-bar hud-glass-bar-bottom p-1.5 overflow-hidden">
          <span aria-hidden="true" className="hud-glass-bar-sheen" />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline opacity-95"
          />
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
            className="relative z-10 w-full min-h-[50px] rounded-[18px] bg-gradient-to-l from-sky-500/22 via-indigo-500/14 to-violet-500/22 hover:from-sky-500/30 hover:to-violet-500/30 dark:from-[#00E5FF]/22 dark:via-[#00E5FF]/12 dark:to-[#8B5CF6]/24 dark:hover:from-[#00E5FF]/32 dark:hover:to-[#8B5CF6]/32 border border-sky-500/40 dark:border-[#00E5FF]/42 text-slate-900 dark:text-white flex items-center justify-center gap-2.5 text-xs sm:text-sm font-black transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_6px_18px_-8px_rgba(2,132,199,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.20),0_0_24px_-8px_rgba(0,229,255,0.42)]"
          >
            <LogIn className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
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
      >
        <div className="pointer-events-auto relative w-full max-w-[740px] mx-auto rounded-[24px] hud-glass-bar hud-glass-bar-bottom hud-glass-bar-admin px-1.5 py-1.5 overflow-hidden">
          <span aria-hidden="true" className="hud-glass-bar-sheen" />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline opacity-95"
          />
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
              } items-center justify-center transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] ${
                isHomeActive
                  ? 'bg-gradient-to-b from-sky-500/22 to-violet-500/22 dark:from-[#00E5FF]/[0.20] dark:to-[#8B5CF6]/[0.20] border border-sky-500/50 dark:border-[#00E5FF]/48 text-slate-900 dark:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_6px_16px_-6px_rgba(2,132,199,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_20px_-6px_rgba(0,229,255,0.45)]'
                  : 'hud-glass-chip text-slate-700 hover:text-slate-950 dark:text-[#B4C0DC] dark:hover:text-white'
              }`}
            >
              {isHomeActive && (
                <motion.span
                  layoutId="bottom-nav-active-beam"
                  aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="pointer-events-none absolute top-0 inset-x-4 h-[2px] rounded-full bg-gradient-to-r from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent"
                />
              )}
              <Home
                className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                  isHomeActive
                    ? 'text-sky-700 dark:text-[#00E5FF] scale-105'
                    : 'text-slate-500 group-hover:text-slate-800 dark:text-[#94A3B8] dark:group-hover:text-white'
                }`}
                strokeWidth={isHomeActive ? 2.4 : 1.9}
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
              } items-center justify-center transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC] ${
                isAdminHubActive
                  ? 'bg-gradient-to-b from-violet-500/24 to-sky-500/18 dark:from-[#8B5CF6]/[0.28] dark:to-[#00E5FF]/[0.18] border border-violet-500/52 dark:border-[#C084FC]/58 text-slate-900 dark:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_6px_16px_-6px_rgba(109,40,217,0.30)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.20),0_0_20px_-6px_rgba(168,85,247,0.52)]'
                  : 'hud-glass-chip text-slate-700 hover:text-slate-950 dark:text-[#B4C0DC] dark:hover:text-white'
              }`}
            >
              {isAdminHubActive && (
                <motion.span
                  layoutId="bottom-nav-active-beam"
                  aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="pointer-events-none absolute top-0 inset-x-4 h-[2px] rounded-full bg-gradient-to-r from-transparent via-violet-500 dark:via-[#C084FC] to-transparent"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <LayoutDashboard
                  className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                    isAdminHubActive
                      ? 'text-violet-700 dark:text-[#00E5FF] scale-105'
                      : 'text-slate-500 group-hover:text-slate-800 dark:text-[#94A3B8] dark:group-hover:text-white'
                  }`}
                  strokeWidth={isAdminHubActive ? 2.4 : 1.9}
                />
                {hasPinnedShortcuts && totalUnseenBadge > 0 && (
                  <span
                    data-testid="bottom-nav-admin-inbox-dot"
                    aria-label={`${totalUnseenBadge} تحديثات جديدة`}
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9px] font-black font-mono flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-[#0B101D]"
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
                  ? Math.max(
                      unreadAdminSupportCount,
                      effectiveCounts.inbox || 0
                    )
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
                  className={`group relative min-h-[50px] rounded-[16px] px-1.5 py-1.5 flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-amber-400 ${
                    isShortcutActive
                      ? 'bg-gradient-to-b from-amber-500/22 to-sky-500/16 dark:from-amber-400/[0.24] dark:to-[#00E5FF]/[0.16] border border-amber-500/52 dark:border-amber-400/58 text-slate-900 dark:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_6px_16px_-6px_rgba(217,119,6,0.30)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_18px_-6px_rgba(251,191,36,0.42)]'
                      : 'hud-glass-chip text-slate-700 hover:text-slate-950 dark:text-[#B4C0DC] dark:hover:text-white'
                  }`}
                >
                  {isShortcutActive && (
                    <motion.span
                      layoutId="bottom-nav-active-beam"
                      aria-hidden="true"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="pointer-events-none absolute top-0 inset-x-3 h-[2px] rounded-full bg-gradient-to-r from-transparent via-amber-500 dark:via-amber-300 to-transparent"
                    />
                  )}
                  <span className="relative inline-flex items-center justify-center">
                    <ShortcutIcon
                      className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 ${
                        isShortcutActive
                          ? 'text-amber-700 dark:text-amber-300 scale-105'
                          : 'text-slate-500 group-hover:text-slate-800 dark:text-[#94A3B8] dark:group-hover:text-white'
                      }`}
                      strokeWidth={isShortcutActive ? 2.4 : 1.9}
                    />
                    {badgeCount > 0 && (
                      <span
                        data-testid={`bottom-nav-pinned-badge-${sectionId}`}
                        className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[9px] font-black font-mono flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-[#0B101D]"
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
      : activeRoute === 'profile' || activeRoute === 'chat'
      ? null
      : activeRoute;

  const renderTabButton = (tab: {
    id: PortalBottomTab;
    label: string;
    Icon: typeof Home;
  }) => {
    const isActive = effectiveTab === tab.id;
    const isLockedTab = tab.id === 'usage-analytics' && isConsumptionLocked;
    const Icon = tab.Icon;

    return (
      <button
        key={tab.id}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        data-testid={`bottom-nav-tab-${tab.id}`}
        data-locked={isLockedTab ? 'true' : undefined}
        onPointerDown={() => onPreloadTab?.(tab.id)}
        onMouseEnter={() => onPreloadTab?.(tab.id)}
        onClick={() => {
          AndroidBridge.haptic('light');
          onSelectTab(tab.id);
        }}
        className={`group relative min-w-0 min-h-[52px] rounded-[16px] px-0.5 sm:px-2 py-1.5 flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] ${
          isActive
            ? 'bg-gradient-to-b from-sky-500/22 to-violet-500/22 dark:from-[#00E5FF]/[0.18] dark:to-[#8B5CF6]/[0.20] border border-sky-500/48 dark:border-[#00E5FF]/44 text-slate-900 dark:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.78),0_6px_16px_-6px_rgba(2,132,199,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.20),0_0_20px_-6px_rgba(0,229,255,0.48)]'
            : 'border border-transparent text-slate-700 hover:text-slate-950 hover:bg-white/55 hover:border-white/65 dark:text-[#94A3B8] dark:hover:text-white dark:hover:bg-white/[0.07] dark:hover:border-white/[0.10]'
        } ${isLockedTab ? 'opacity-75' : ''}`}
      >
        {isActive && (
          <motion.span
            layoutId="bottom-nav-active-beam"
            aria-hidden="true"
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="pointer-events-none absolute top-0 inset-x-3 h-[2px] rounded-full bg-gradient-to-r from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent"
          />
        )}
        <span className="relative flex items-center justify-center">
          <Icon
            className={`w-[18px] h-[18px] transition-transform duration-200 ${
              isActive
                ? 'text-sky-700 dark:text-[#00E5FF] scale-105'
                : 'text-slate-600 group-hover:text-slate-900 dark:text-[#94A3B8] dark:group-hover:text-white'
            }`}
            strokeWidth={isActive ? 2.4 : 1.85}
            fill={isActive ? 'rgba(2, 132, 199, 0.14)' : 'none'}
          />
          {isLockedTab && (
            <span
              data-testid="bottom-nav-consumption-lock-badge"
              aria-label="مغلق خارج شبكة نيترو"
              className="absolute -top-1.5 -right-2 w-4 h-4 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center ring-1 ring-white dark:ring-[#0B101D]"
            >
              <Lock className="w-2.5 h-2.5" strokeWidth={2.75} />
            </span>
          )}
        </span>

        <span
          className={`text-[8.5px] sm:text-[10.5px] leading-none whitespace-nowrap truncate max-w-full tracking-tight ${
            isActive
              ? 'font-extrabold text-slate-900 dark:text-white'
              : 'font-semibold text-slate-700 group-hover:text-slate-950 dark:text-[#94A3B8] dark:group-hover:text-white'
          }`}
        >
          {tab.label}
        </span>
      </button>
    );
  };

  return (
    <nav
      aria-label="التنقل الرئيسي للتطبيق"
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none nitro-safe-bottom-nav pt-2 sm:px-6"
      data-testid="bottom-nav-bar"
    >
      <div className="pointer-events-auto relative w-full max-w-[760px] mx-auto rounded-[24px] hud-glass-bar hud-glass-bar-bottom px-1 sm:px-1.5 py-1.5 overflow-hidden">
        <span aria-hidden="true" className="hud-glass-bar-sheen" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline opacity-95"
        />
        <div dir="rtl" className="relative z-10 grid grid-cols-5 items-center gap-0.5 sm:gap-1">
          {SUBSCRIBER_NAV_ITEMS.map(renderTabButton)}
        </div>
      </div>
    </nav>
  );
}
