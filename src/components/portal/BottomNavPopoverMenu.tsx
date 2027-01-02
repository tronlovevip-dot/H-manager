import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Check,
  ChevronLeft,
  CreditCard,
  Gift,
  History,
  Lock,
  Moon,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trophy,
  Tv,
} from 'lucide-react';
import {
  getStaggerDelaySeconds,
  type BottomNavPopoverConfig,
  type BottomNavPopoverItem,
  type BottomNavSubActionId,
  type ClampedPopoverPosition,
  type PopoverItemIconKey,
} from '../../utils/bottomNavPopoverLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';

interface BottomNavPopoverMenuProps {
  config: BottomNavPopoverConfig | null;
  position: ClampedPopoverPosition | null;
  viewportWidth?: number;
  onSelectAction: (actionId: BottomNavSubActionId) => void;
  onClose: () => void;
}

function renderPopoverIcon(
  iconKey: PopoverItemIconKey,
  className: string
) {
  switch (iconKey) {
    case 'all':
      return <BarChart3 className={className} />;
    case 'apps':
      return <Smartphone className={className} />;
    case 'cards':
      return <CreditCard className={className} />;
    case 'nitro-cards':
      return <Sparkles className={className} />;
    case 'predictions':
      return <Trophy className={className} />;
    case 'history':
      return <History className={className} />;
    case 'rewards-hub':
      return <Gift className={className} />;
    case 'broadcast':
      return <Tv className={className} />;
    case 'protection':
      return <ShieldCheck className={className} />;
    case 'theme-light':
      return <Sun className={className} />;
    case 'theme-dark':
      return <Moon className={className} />;
    case 'permissions':
      return <Shield className={className} />;
    case 'updates':
      return <RefreshCw className={className} />;
    case 'settings-all':
      return <Settings className={className} />;
  }
}

function getAccentBadgeClasses(
  accent: BottomNavPopoverItem['accent'] = 'cyan',
  allowGold = false
): string {
  if (allowGold) {
    switch (accent) {
      case 'gold':
        return 'bg-amber-500/14 dark:bg-[#E6C27A]/16 border-amber-500/35 dark:border-[#E6C27A]/38 text-amber-700 dark:text-[#F4D9A0]';
      case 'amber':
        return 'bg-amber-500/14 dark:bg-amber-400/14 border-amber-500/35 dark:border-amber-300/35 text-amber-700 dark:text-amber-300';
      case 'emerald':
        return 'bg-slate-200/70 dark:bg-white/[0.08] border-slate-300/70 dark:border-white/20 text-slate-700 dark:text-[#E2E8F0]';
      case 'cyan':
      default:
        return 'bg-violet-500/12 dark:bg-[#8B5CF6]/16 border-violet-500/32 dark:border-[#A78BFA]/35 text-violet-700 dark:text-[#C4B5FD]';
    }
  }
  switch (accent) {
    case 'cyan':
      return 'bg-violet-500/12 dark:bg-[#8B5CF6]/16 border-violet-500/32 dark:border-[#A78BFA]/35 text-violet-700 dark:text-[#C4B5FD]';
    default:
      return 'bg-slate-200/60 dark:bg-white/[0.08] border-slate-300/70 dark:border-white/20 text-slate-700 dark:text-[#E2E8F0]';
  }
}

export function BottomNavPopoverMenu({
  config,
  position,
  onSelectAction,
  onClose,
}: BottomNavPopoverMenuProps) {
  const prefersReducedMotion = useReducedMotion();
  const isOpen = Boolean(config && position);
  const isConsumptionPopover = config?.tabId === 'usage-analytics';
  const isRewardsPopover = config?.tabId === 'rewards';

  useHardwareBackHandler(
    isOpen,
    () => {
      onClose();
      return true;
    },
    BACK_PRIORITY_MODAL
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const shellTransition = prefersReducedMotion
    ? { duration: 0.09 }
    : { type: 'spring' as const, stiffness: 520, damping: 32, mass: 0.82 };

  const getItemTransition = (idx: number) =>
    prefersReducedMotion
      ? { duration: 0.08 }
      : {
          type: 'spring' as const,
          stiffness: 500,
          damping: 29,
          delay: getStaggerDelaySeconds(idx),
        };

  const handleSelectItem = (item: BottomNavPopoverItem) => {
    AndroidBridge.haptic(item.locked ? 'error' : 'light');
    onSelectAction(item.id);
    onClose();
  };

  return (
    <AnimatePresence>
      {config && position && (
        <div
          key="bottom-nav-popover-layer"
          data-noir-scope="true"
          className="fixed inset-0 z-[45] pointer-events-none"
        >
          {/* Measured soft scrim without expensive full-screen backdrop-blur */}
          <motion.div
            key="bottom-nav-popover-backdrop"
            data-testid="bottom-nav-popover-backdrop"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.14 }}
            onClick={onClose}
            className="pointer-events-auto fixed inset-0 bg-[#1B1E28]/24 dark:bg-[#0D0F16]/[0.58] backdrop-blur-[6px]"
          />

          {/* Unified Luxury Gold Shell (Rewards finish) + Vertical Stack Structure (Settings layout) */}
          <motion.div
            key={`popover-shell-${config.tabId}`}
            role="menu"
            dir="rtl"
            aria-label={config.title}
            data-testid={`bottom-nav-popover-${config.tabId}`}
            data-geometry="vertical-stack"
            data-unified-theme={isRewardsPopover ? 'rewards-gold' : 'obsidian-cyan'}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, y: 14 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.90, y: 12 }
            }
            transition={shellTransition}
            style={{
              left: `${position.left}px`,
              width: `${position.width}px`,
              bottom: `${position.bottom}px`,
              transformOrigin: `${position.originXPercent}% 100%`,
            }}
            className={`pointer-events-auto fixed rounded-[28px] p-3 nn-nav-popover-shell ${
              isRewardsPopover ? 'nn-nav-popover-shell-gold' : ''
            }`}
          >
            {/* Top Specular Ridge — Gold strictly for Rewards/VIP, Pearl-White/Cyan elsewhere */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-0 inset-x-7 h-[2px] opacity-90 rounded-full bg-gradient-to-r from-transparent to-transparent ${
                isRewardsPopover
                  ? 'via-[#A9833C] dark:via-[#E6C27A]'
                  : 'via-violet-500/70 dark:via-[#A78BFA]/68'
              }`}
            />

            {/* Header Row */}
            <div
              className={`flex items-center justify-between gap-2 px-1 pb-2 mb-2 border-b ${
                isRewardsPopover
                  ? 'border-amber-900/10 dark:border-[#E6C27A]/16'
                  : 'border-slate-900/10 dark:border-white/10'
              }`}
            >
              <span
                className={`text-[11.5px] font-black tracking-tight ${
                  isRewardsPopover
                    ? 'text-amber-800 dark:text-[#F3D79B]'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {config.title}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-[#94A3B8] shrink-0">
                {config.headerPrompt ?? 'اختر وجهة'}
              </span>
            </div>

            {/* Unified Vertical Stack Rows (Settings structure + Rewards luxury finish) */}
            <div className="flex flex-col gap-1.5">
              {config.items.map((item, idx) => {
                const isSelected = Boolean(item.isActive || item.isSelected);
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    role={isConsumptionPopover ? 'menuitemradio' : 'menuitem'}
                    aria-checked={isConsumptionPopover ? isSelected : undefined}
                    aria-disabled={item.locked ? 'true' : undefined}
                    data-locked={item.locked ? 'true' : undefined}
                    data-selected={isSelected ? 'true' : 'false'}
                    data-testid={`bottom-nav-popover-item-${item.id}`}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 8, scale: 0.96 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 6, scale: 0.96 }
                    }
                    whileHover={prefersReducedMotion ? undefined : { scale: 1.012 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.975 }}
                    transition={getItemTransition(idx)}
                    onClick={() => handleSelectItem(item)}
                    className={`group relative w-full min-h-[50px] rounded-[16px] px-2.5 py-2 text-right flex items-center justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${
                      isRewardsPopover
                        ? 'focus-visible:ring-[#E6C27A]'
                        : 'focus-visible:ring-[#A78BFA]'
                    } nn-nav-popover-item ${
                      isSelected
                        ? isRewardsPopover
                          ? 'nn-nav-popover-item-gold-active'
                          : 'nn-nav-popover-item-active'
                        : ''
                    } ${item.locked ? 'opacity-85' : ''}`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${getAccentBadgeClasses(
                          item.accent,
                          isRewardsPopover
                        )}`}
                      >
                        {item.locked ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          renderPopoverIcon(item.iconKey, 'w-4 h-4')
                        )}
                      </span>
                      <span className="min-w-0 flex flex-col gap-0.5">
                        <span
                          className={`text-[12px] font-black leading-tight ${
                            isSelected
                              ? isRewardsPopover
                                ? 'text-amber-950 dark:text-[#FDF3DC]'
                                : 'text-slate-950 dark:text-white'
                              : 'text-slate-900 dark:text-[#F4F7FC]'
                          }`}
                        >
                          {item.label}
                        </span>
                        {item.subtitle && (
                          <span
                            className={`text-[10px] font-semibold leading-snug ${
                              isSelected
                                ? isRewardsPopover
                                  ? 'text-amber-900/75 dark:text-[#E5D3AD]'
                                  : 'text-violet-800/80 dark:text-[#CBD5E1]'
                                : 'text-slate-500 dark:text-[#94A3B8]'
                            }`}
                          >
                            {item.subtitle}
                          </span>
                        )}
                      </span>
                    </span>

                    {isSelected ? (
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isRewardsPopover
                            ? 'bg-[#A9833C]/16 dark:bg-[#E6C27A]/18 text-[#A9833C] dark:text-[#F3D79B] border-[#A9833C]/30 dark:border-[#E6C27A]/35'
                            : 'bg-violet-500/16 dark:bg-[#8B5CF6]/18 text-violet-700 dark:text-[#C4B5FD] border-violet-500/32 dark:border-[#A78BFA]/38'
                        }`}
                      >
                        <Check className="w-3 h-3" strokeWidth={2.75} />
                      </span>
                    ) : (
                      <ChevronLeft
                        className={`w-3.5 h-3.5 text-slate-400 dark:text-[#7889A8] shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5 ${
                          isRewardsPopover
                            ? 'group-hover:text-[#A9833C] dark:group-hover:text-[#F3D79B]'
                            : 'group-hover:text-violet-600 dark:group-hover:text-[#C4B5FD]'
                        }`}
                      />
                    )}
                  </motion.button>
                );
              })}
            </div>

            {/* Subtle translucent champagne-gold anchor caret (no opaque black triangle) */}
            <svg
              aria-hidden="true"
              width="14"
              height="7"
              viewBox="0 0 14 7"
              fill="none"
              style={{ left: `${position.pointerOffsetPx}px` }}
              className="pointer-events-none absolute -bottom-[6px] -translate-x-1/2 overflow-visible"
            >
              <path
                d="M1 0.5L7 6L13 0.5"
                className={
                  isRewardsPopover
                    ? 'stroke-[#A9833C]/45 dark:stroke-[#E6C27A]/55'
                    : 'stroke-slate-400/50 dark:stroke-white/30'
                }
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
