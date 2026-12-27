import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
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
  accent: BottomNavPopoverItem['accent'] = 'cyan'
): string {
  switch (accent) {
    case 'gold':
      return 'bg-amber-500/14 dark:bg-[#D4B274]/18 border-amber-500/35 dark:border-[#D4B274]/40 text-amber-700 dark:text-[#F4D9A0]';
    case 'emerald':
      return 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/35 dark:border-emerald-400/38 text-emerald-700 dark:text-emerald-300';
    case 'amber':
      return 'bg-amber-500/14 dark:bg-amber-400/16 border-amber-500/35 dark:border-amber-300/38 text-amber-700 dark:text-amber-300';
    case 'violet':
      return 'bg-violet-500/14 dark:bg-violet-500/18 border-violet-500/35 dark:border-violet-400/38 text-violet-700 dark:text-violet-300';
    case 'cyan':
    default:
      return 'bg-sky-500/14 dark:bg-[#00D9F5]/16 border-sky-500/35 dark:border-[#00D9F5]/40 text-sky-700 dark:text-[#00E5FF]';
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
    ? { duration: 0.12 }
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
          {/* Subtle dim & blur scrim behind the floating geometric menu */}
          <motion.div
            key="bottom-nav-popover-backdrop"
            data-testid="bottom-nav-popover-backdrop"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.18 }}
            onClick={onClose}
            className="pointer-events-auto fixed inset-0 bg-slate-950/32 dark:bg-[#02040A]/58 backdrop-blur-[3px]"
          />

          {/* Anchored Cyber-Glass Geometric Frame */}
          <motion.div
            key={`popover-shell-${config.tabId}`}
            role="menu"
            dir="rtl"
            aria-label={config.title}
            data-testid={`bottom-nav-popover-${config.tabId}`}
            data-geometry={config.geometry}
            initial={
              prefersReducedMotion
                ? { opacity: 0, y: 8 }
                : { opacity: 0, scale: 0.78, y: 20 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0, y: 6 }
                : { opacity: 0, scale: 0.78, y: 18 }
            }
            transition={shellTransition}
            style={{
              left: `${position.left}px`,
              width: `${position.width}px`,
              bottom: `${position.bottom}px`,
              transformOrigin: `${position.originXPercent}% 100%`,
            }}
            className={`pointer-events-auto fixed rounded-[24px] p-3 nn-nav-popover-shell ${
              config.tone === 'gold' ? 'nn-nav-popover-shell-gold' : ''
            }`}
          >
            {/* Top specular luminous ridge */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-0 inset-x-6 h-[2px] rounded-full bg-gradient-to-r from-transparent ${
                config.tone === 'gold'
                  ? 'via-[#A9833C] dark:via-[#EBD29D]'
                  : 'via-sky-500 dark:via-[#00D9F5]'
              } to-transparent opacity-90`}
            />

            {/* Compact header title */}
            <div className="flex items-center justify-between gap-2 px-1 pb-1.5 mb-2 border-b border-slate-200/75 dark:border-white/[0.08]">
              <span
                className={`text-[11px] font-black tracking-tight ${
                  config.tone === 'gold'
                    ? 'text-amber-800 dark:text-[#F3D79B]'
                    : 'text-sky-800 dark:text-[#7CEEFF]'
                }`}
              >
                {config.title}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-[#8E9DBB]">
                اختر وجهة
              </span>
            </div>

            {/* Geometry 1: Asymmetric Inward Arc (3 modules, center elevated) */}
            {config.geometry === 'inward-arc' && (
              <div className="grid grid-cols-3 gap-2 pt-1.5 pb-0.5 items-end">
                {config.items.map((item, idx) => {
                  const isCenterArcNode = idx === 1;
                  const activeCls = item.isActive
                    ? 'nn-nav-popover-item-active'
                    : '';
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`bottom-nav-popover-item-${item.id}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.74, y: 14 }
                      }
                      animate={{
                        opacity: 1,
                        scale: 1,
                        y: isCenterArcNode ? -6 : 2,
                      }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.8, y: 10 }
                      }
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
                      transition={getItemTransition(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`group relative min-h-[82px] rounded-[18px] px-2 py-2.5 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00D9F5] nn-nav-popover-item ${activeCls}`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${getAccentBadgeClasses(
                          item.accent
                        )}`}
                      >
                        {renderPopoverIcon(item.iconKey, 'w-4 h-4')}
                      </span>
                      <span className="text-[11px] font-black text-slate-900 dark:text-[#F4F7FC] leading-tight whitespace-nowrap truncate max-w-full">
                        {item.label}
                      </span>
                      {item.subtitle && (
                        <span className="text-[9.5px] font-semibold text-slate-500 dark:text-[#8E9DBB] leading-none whitespace-nowrap truncate max-w-full">
                          {item.subtitle}
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Geometry 2: 2x2 Glass Bento Grid (Rewards Hub) */}
            {config.geometry === 'bento-2x2' && (
              <div className="grid grid-cols-2 gap-2">
                {config.items.map((item, idx) => {
                  const activeCls = item.isActive
                    ? 'nn-nav-popover-item-gold-active'
                    : '';
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`bottom-nav-popover-item-${item.id}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.82, y: 12 }
                      }
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.84, y: 8 }
                      }
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                      transition={getItemTransition(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`group relative min-h-[64px] rounded-[18px] px-2.5 py-2 text-right flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B274] nn-nav-popover-item ${activeCls}`}
                    >
                      <span
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${getAccentBadgeClasses(
                          item.accent
                        )}`}
                      >
                        {renderPopoverIcon(item.iconKey, 'w-4 h-4')}
                      </span>
                      <span className="min-w-0 flex flex-col gap-0.5">
                        <span className="text-[11px] font-black text-slate-900 dark:text-[#F4F7FC] leading-tight whitespace-nowrap truncate">
                          {item.label}
                        </span>
                        {item.subtitle && (
                          <span className="text-[9.5px] font-semibold text-slate-500 dark:text-[#8E9DBB] leading-tight whitespace-nowrap truncate">
                            {item.subtitle}
                          </span>
                        )}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Geometry 3: Dual Floating Capsule Row (More services) */}
            {config.geometry === 'dual-capsule' && (
              <div
                className={`grid gap-2 ${
                  config.items.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {config.items.map((item, idx) => {
                  const activeCls = item.isActive
                    ? 'nn-nav-popover-item-active'
                    : '';
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      aria-disabled={item.locked ? 'true' : undefined}
                      data-locked={item.locked ? 'true' : undefined}
                      data-testid={`bottom-nav-popover-item-${item.id}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.82, y: 12 }
                      }
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.84, y: 8 }
                      }
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                      transition={getItemTransition(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`group relative min-h-[68px] rounded-[18px] px-2.5 py-2 text-right flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00D9F5] nn-nav-popover-item ${activeCls} ${
                        item.locked ? 'opacity-85' : ''
                      }`}
                    >
                      <span
                        className={`relative w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${getAccentBadgeClasses(
                          item.accent
                        )}`}
                      >
                        {item.locked ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          renderPopoverIcon(item.iconKey, 'w-4 h-4')
                        )}
                      </span>
                      <span className="min-w-0 flex flex-col gap-0.5">
                        <span className="text-[11px] font-black text-slate-900 dark:text-[#F4F7FC] leading-tight whitespace-nowrap truncate">
                          {item.label}
                        </span>
                        {item.subtitle && (
                          <span className="text-[9.5px] font-semibold text-slate-500 dark:text-[#8E9DBB] leading-tight whitespace-nowrap truncate">
                            {item.subtitle}
                          </span>
                        )}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Geometry 4: Edge-Anchored Compact Vertical Stack (Settings) */}
            {config.geometry === 'vertical-stack' && (
              <div className="flex flex-col gap-1.5">
                {config.items.map((item, idx) => {
                  const activeCls = item.isActive
                    ? 'nn-nav-popover-item-active'
                    : '';
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`bottom-nav-popover-item-${item.id}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, x: -8, y: 10, scale: 0.92 }
                      }
                      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: 8, scale: 0.92 }
                      }
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.015 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                      transition={getItemTransition(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`group relative min-h-[48px] rounded-[16px] px-2.5 py-2 text-right flex items-center justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00D9F5] nn-nav-popover-item ${activeCls}`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${getAccentBadgeClasses(
                            item.accent
                          )}`}
                        >
                          {renderPopoverIcon(item.iconKey, 'w-4 h-4')}
                        </span>
                        <span className="min-w-0 flex flex-col gap-0.5">
                          <span className="text-[11.5px] font-black text-slate-900 dark:text-[#F4F7FC] leading-tight truncate">
                            {item.label}
                          </span>
                          {item.subtitle && (
                            <span className="text-[9.5px] font-semibold text-slate-500 dark:text-[#8E9DBB] leading-tight truncate">
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      <ChevronLeft className="w-3.5 h-3.5 text-slate-400 dark:text-[#6B7E9E] group-hover:text-sky-600 dark:group-hover:text-[#00D9F5] shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5" />
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Geometric glowing downward anchor caret pointing directly to the clicked tab */}
            <span
              aria-hidden="true"
              style={{ left: `${position.pointerOffsetPx}px` }}
              className={`pointer-events-none absolute -bottom-[7px] -translate-x-1/2 w-3.5 h-3.5 rotate-45 rounded-[3px] border-r border-b ${
                config.tone === 'gold'
                  ? 'bg-[#F8F5EE] dark:bg-[#090C16] border-[#A9833C]/45 dark:border-[#D4B274]/50'
                  : 'bg-[#F3F6FD] dark:bg-[#070B14] border-sky-500/40 dark:border-[#00D9F5]/45'
              }`}
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
