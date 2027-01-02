import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  BadgeDollarSign,
  BarChart3,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Info,
  Layers,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Moon,
  PhoneCall,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Tag,
  User,
  Wifi,
  X,
} from 'lucide-react';
import type { HotspotConfig } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';
import { resolveHeaderProfileButtonLabel } from '../../utils/hotspotLogic';
import { SPLASH_LOGO_SRC } from '../../utils/splashScreenLogic';
import type { ThemeMode } from '../../utils/themeMode';
import type { BottomSheetKind } from './InfoBottomSheets';
import { AccountAvatarBadge } from './AccountAvatarDisplay';
import { CyberEngineerSignature } from './CyberEngineerSignature';

interface UtilitySideDrawerTriggerProps {
  isOpen: boolean;
  onOpen: () => void;
  showDrawerTrigger?: boolean;
  showProfileButton?: boolean;
  isProfileActive?: boolean;
  onOpenProfile?: () => void;
  onPreloadProfile?: () => void;
  profileAvatarData?: string;
  unreadAdminCount?: number;
  accountMasked?: string;
  subtitleAr?: string;
  customerName?: string;
  isAdmin?: boolean;
  isVerifiedSession?: boolean;
  adminDisplayName?: string;
  isVoucherLoggedIn?: boolean;
  onVoucherLogout?: () => void;
  onStatusPillClick?: () => void;
}

export function UtilitySideDrawerTrigger({
  isOpen,
  onOpen,
  showDrawerTrigger = true,
  showProfileButton = false,
  isProfileActive = false,
  onOpenProfile,
  onPreloadProfile,
  profileAvatarData,
  unreadAdminCount = 0,
  accountMasked = '—',
  customerName = '',
  isAdmin = false,
  isVerifiedSession,
  adminDisplayName = 'MT',
  isVoucherLoggedIn = false,
  onVoucherLogout,
  onStatusPillClick,
}: UtilitySideDrawerTriggerProps) {
  const trimmedCustomerName = customerName.trim();
  const effectiveVerifiedSession =
    isVerifiedSession ?? Boolean(trimmedCustomerName.length > 0 || isAdmin);
  const profileButtonLabel = resolveHeaderProfileButtonLabel({
    isVerifiedSession: effectiveVerifiedSession,
    customerName: trimmedCustomerName,
    isAdmin,
    adminDisplayName,
  });

  return (
    <header
      data-testid="clean-top-header"
      data-noir-scope="true"
      className="sticky nitro-safe-sticky-header z-40 mb-3 -mx-3 sm:-mx-6 px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 rounded-none"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 nn-header-deck"
      />

      <div
        data-noir-protected="true"
        data-noir-protected-domain="nitro-brand-logo"
        className="relative z-30 isolate flex items-center shrink-0"
      >
        <img
          src={SPLASH_LOGO_SRC}
          alt="NITRO"
          data-testid="header-brand-logo"
          referrerPolicy="no-referrer"
          className="h-8 sm:h-9 w-auto object-contain shrink-0 select-none pointer-events-none mix-blend-normal [filter:none]"
        />
      </div>

      <div className="relative z-20 flex items-center justify-end gap-1 min-[380px]:gap-1.5 sm:gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onStatusPillClick}
          data-testid="header-status-pill"
          title="حالة الاتصال النشط — عرض تفاصيل الكرت والرصيد"
          className="min-h-[42px] px-3 sm:px-3.5 rounded-full nn-header-chip inline-flex items-center gap-1.5 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#A78BFA]"
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {isVoucherLoggedIn || isAdmin ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75 transition-colors duration-300" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#10B981] shadow-[0_0_8px_#10b981] transition-colors duration-300" />
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400 dark:bg-[#64748B] transition-colors duration-300" />
            )}
          </span>

          <span
            dir="ltr"
            className="inline-flex items-center gap-1.5 font-sans tabular-nums leading-normal whitespace-nowrap transition-colors duration-300"
          >
            <span
              data-testid="header-account-masked"
              className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-[#F4F7FC] leading-normal max-w-[68px] min-[380px]:max-w-[84px] sm:max-w-none truncate transition-colors duration-300"
            >
              {accountMasked}
            </span>
          </span>
        </button>

        {showProfileButton && onOpenProfile && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onPointerDown={() => onPreloadProfile?.()}
            onMouseEnter={() => onPreloadProfile?.()}
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenProfile();
            }}
            aria-label={profileButtonLabel}
            aria-current={isProfileActive ? 'page' : undefined}
            title={profileButtonLabel}
            data-testid="header-profile-btn"
            className={`min-h-[42px] min-w-0 max-w-[165px] min-[380px]:max-w-[205px] sm:max-w-[280px] px-3 sm:px-3.5 rounded-full inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#A78BFA] ${
              isProfileActive
                ? isAdmin
                  ? 'bg-amber-500/14 dark:bg-[#D4B274]/16 border border-amber-500/45 dark:border-[#D4B274]/45 text-slate-900 dark:text-[#F8E7C2]'
                  : 'bg-violet-500/12 dark:bg-[#8B5CF6]/18 border border-violet-500/45 dark:border-[#A78BFA]/48 text-violet-900 dark:text-[#EDE9FE]'
                : 'nn-header-chip text-slate-800 hover:text-slate-950 dark:text-[#E2E8F0] dark:hover:text-white'
            }`}
          >
            {effectiveVerifiedSession && (profileAvatarData || trimmedCustomerName || isAdmin) ? (
              <span className="w-6 h-6 sm:w-6.5 sm:h-6.5 rounded-full overflow-hidden shrink-0 flex items-center justify-center ring-1 ring-slate-900/10 dark:ring-[#D4B274]/35">
                <AccountAvatarBadge
                  avatarData={profileAvatarData}
                  fullName={trimmedCustomerName || (isAdmin ? adminDisplayName : 'نيترو')}
                  size="sm"
                />
              </span>
            ) : (
              <User
                strokeWidth={1.75}
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  isProfileActive
                    ? 'text-violet-700 dark:text-[#C4B5FD]'
                    : 'text-[#A9833C] dark:text-[#D4AF37]'
                }`}
              />
            )}
            <span
              data-testid="header-profile-label"
              className="inline text-[11px] min-[380px]:text-xs font-extrabold leading-normal whitespace-nowrap truncate"
            >
              {profileButtonLabel}
            </span>
          </motion.button>
        )}

        {!isAdmin && isVoucherLoggedIn && onVoucherLogout && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              AndroidBridge.haptic('medium');
              onVoucherLogout();
            }}
            aria-label="خروج من الكرت"
            title="تسجيل الخروج من الكرت"
            data-testid="header-voucher-logout-btn"
            className="min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-[13px] sm:rounded-[14px] bg-rose-500/12 hover:bg-rose-500/20 dark:bg-rose-500/14 dark:hover:bg-rose-500/24 border border-rose-500/35 flex items-center justify-center text-rose-700 dark:text-rose-200 cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
          </motion.button>
        )}

        {showDrawerTrigger && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpen();
            }}
            aria-label="القائمة"
            aria-expanded={isOpen}
            aria-controls="nitro-utility-side-drawer"
            data-testid="side-drawer-trigger"
            className="relative min-w-[42px] min-h-[42px] rounded-2xl nn-header-chip flex items-center justify-center text-[#1E2433] hover:text-slate-950 dark:text-[#E2E8F0] dark:hover:text-white cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#A78BFA]"
          >
            <Menu className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
            {unreadAdminCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#D4AF37] dark:bg-[#A78BFA]"
              />
            )}
          </motion.button>
        )}
      </div>
    </header>
  );
}

export type CarouselSlideId = 'prices' | 'sales' | 'network';

interface CarouselSlideMeta {
  id: CarouselSlideId;
  titleAr: string;
  subtitleAr: string;
  badgeEn: string;
  accentFrom: string;
  accentTo: string;
  borderAccent: string;
  glowColor: string;
  metricBadge: string;
}

interface UtilitySideDrawerProps {
  open: boolean;
  onClose: () => void;
  config?: HotspotConfig;
  whatsappNumber: string;
  phoneNumber: string;
  developerName: string;
  onOpenSheet: (sheet: BottomSheetKind) => void;
  onOpenUsageRoute?: () => void;
  onOpenProfile?: () => void;
  onOpenOnboardingGuide?: () => void;
  onLogout?: () => void | Promise<void>;
  adminEmail?: string;
  isAdmin?: boolean;
  themeMode?: ThemeMode;
  onToggleThemeMode?: () => void;
}

function getCircularOffset(index: number, activeIndex: number, total: number): number {
  let diff = index - activeIndex;
  const half = Math.floor(total / 2);
  if (diff > half) diff -= total;
  if (diff < -half) diff += total;
  return diff;
}

export function UtilitySideDrawer({
  open,
  onClose,
  config,
  whatsappNumber,
  phoneNumber,
  developerName,
  onOpenSheet,
  onOpenUsageRoute,
  onOpenProfile,
  onOpenOnboardingGuide,
  onLogout,
  adminEmail = '',
  isAdmin = false,
  themeMode = 'light',
  onToggleThemeMode,
}: UtilitySideDrawerProps) {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [salesSearch, setSalesSearch] = useState('');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const pointerStartXRef = useRef<number | null>(null);
  const pointerDeltaXRef = useRef<number>(0);

  const slides: CarouselSlideMeta[] = useMemo(() => {
    return [
      {
        id: 'prices',
        titleAr: 'أسعار الكروت',
        subtitleAr: 'الباقات والأرصدة والسرعات',
        badgeEn: 'PACKAGES · 5G',
        accentFrom: '#A78BFA',
        accentTo: '#7C3AED',
        borderAccent: 'rgba(167,139,250,0.54)',
        glowColor: 'rgba(139,92,246,0.34)',
        metricBadge: `${config?.packages.length ?? 6} باقات`,
      },
      {
        id: 'sales',
        titleAr: 'أماكن البيع',
        subtitleAr: 'نقاط ومراكز التوزيع المعتمدة',
        badgeEn: 'SALES POINTS',
        accentFrom: '#D4B274',
        accentTo: '#8B5CF6',
        borderAccent: 'rgba(212,178,116,0.52)',
        glowColor: 'rgba(212,178,116,0.30)',
        metricBadge: `${config?.salesPoints.length ?? 8} نقطة`,
      },
      {
        id: 'network',
        titleAr: 'الشبكة والتواصل',
        subtitleAr: 'معلومات الشبكة وخدمة العملاء',
        badgeEn: 'NETWORK & SUPPORT',
        accentFrom: '#10B981',
        accentTo: '#7C3AED',
        borderAccent: 'rgba(52,211,153,0.52)',
        glowColor: 'rgba(16,185,129,0.32)',
        metricBadge: 'اتصال مباشر',
      },
    ];
  }, [config?.packages.length, config?.salesPoints.length]);

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const activeSlide = slides[safeActiveIndex] ?? slides[0];

  function selectSlide(nextIndex: number) {
    const wrapped = ((nextIndex % slides.length) + slides.length) % slides.length;
    AndroidBridge.haptic('light');
    setActiveIndex(wrapped);
  }

  function handleStepNext() {
    selectSlide(safeActiveIndex + 1);
  }

  function handleStepPrev() {
    selectSlide(safeActiveIndex - 1);
  }

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') selectSlide(safeActiveIndex + 1);
      if (e.key === 'ArrowRight') selectSlide(safeActiveIndex - 1);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, safeActiveIndex]);

  async function handleCopyText(text: string) {
    AndroidBridge.haptic('light');
    setCopiedText(text);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Ignore restricted clipboard
    }
    window.setTimeout(() => {
      setCopiedText((prev) => (prev === text ? null : prev));
    }, 1800);
  }

  const packages = config?.packages ?? [];
  const salesPoints = config?.salesPoints ?? [];
  const notes = config?.note ?? [];

  const filteredSalesPoints = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    if (!q) return salesPoints;
    return salesPoints.filter((p) => p.toLowerCase().includes(q));
  }, [salesPoints, salesSearch]);

  function renderSlideIcon(id: CarouselSlideId, className = 'w-6 h-6') {
    switch (id) {
      case 'prices':
        return <BadgeDollarSign className={className} />;
      case 'sales':
        return <MapPin className={className} />;
      case 'network':
        return <Info className={className} />;
    }
  }

  // Dedicated streamlined MT Admin dropdown modal (replaces subscriber 3D gallery for Admin)
  if (isAdmin) {
    return (
      <AnimatePresence>
        {open && (
          <div
            id="nitro-utility-side-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="قائمة الإدارة العليا MT"
            className="fixed inset-0 z-50 flex items-start justify-end px-3 sm:px-5 pt-[calc(var(--nitro-safe-top)+4rem)] sm:pt-[calc(var(--nitro-safe-top)+5rem)] pb-[calc(var(--nitro-safe-bottom)+1rem)]"
            data-testid="admin-quick-dropdown"
            data-noir-scope="true"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={onClose}
              className="fixed inset-0 bg-slate-900/40 dark:bg-[#10131C]/78 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              className="relative z-10 w-full max-w-[360px] rounded-[24px] hud-glass-panel nn-admin-canopy overflow-hidden"
            >
              <span aria-hidden="true" className="nn-specular-ridge nn-specular-ridge-gold" />
              <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 bg-gradient-to-l from-[#D4B274]/14 to-transparent">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#D4B274]/16 border border-[#D4B274]/45 flex items-center justify-center text-[#A9833C] dark:text-[#EBD29D] shrink-0">
                    <ShieldCheck className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                      الإدارة العليا MT
                    </div>
                    {adminEmail && (
                      <div dir="ltr" className="text-[10px] font-mono text-slate-500 dark:text-[#9CA8C7] truncate text-right">
                        {adminEmail}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق قائمة الإدارة"
                  data-testid="close-admin-dropdown-btn"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onClose();
                  }}
                  className="w-8 h-8 rounded-xl bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.12] flex items-center justify-center text-slate-600 dark:text-[#D4B274] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 space-y-2.5 max-h-[72dvh] overflow-y-auto">
                {onOpenProfile && (
                  <button
                    type="button"
                    data-testid="admin-dropdown-profile-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                      onOpenProfile();
                    }}
                    className="w-full min-h-[60px] px-3.5 py-2.5 rounded-2xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/16 dark:hover:bg-[#8B5CF6]/24 border border-violet-500/35 dark:border-[#A78BFA]/42 flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/22 border border-violet-500/40 dark:border-[#A78BFA]/50 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                        <User className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white truncate">حسابي (MT)</div>
                        <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">بيانات حساب المدير وتغيير كلمة السر</div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-violet-700 dark:text-[#C4B5FD] shrink-0" />
                  </button>
                )}

                {onToggleThemeMode && (
                  <button
                    type="button"
                    data-testid="admin-dropdown-theme-toggle-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onToggleThemeMode();
                    }}
                    className="w-full min-h-[60px] px-3.5 py-2.5 rounded-2xl bg-slate-100/85 hover:bg-slate-200/75 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] border border-slate-200/90 dark:border-white/[0.1] flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-amber-500/14 dark:bg-amber-400/16 border border-amber-500/35 dark:border-amber-400/40 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
                        {themeMode === 'light' ? (
                          <Moon className="w-4 h-4" />
                        ) : (
                          <Sun className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                          {themeMode === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                        </div>
                        <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {themeMode === 'light'
                            ? 'تفعيل المظهر الداكن المريح للعين'
                            : 'التبديل إلى المظهر النهاري الفاتح'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10.5px] font-extrabold text-violet-700 dark:text-[#C4B5FD] shrink-0">
                      {themeMode === 'dark' ? 'ليلي' : 'نهاري'}
                    </span>
                  </button>
                )}

                {onLogout && (
                  <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08]">
                    <button
                      type="button"
                      data-testid="admin-dropdown-logout-btn"
                      onClick={() => {
                        AndroidBridge.haptic('medium');
                        onClose();
                        void onLogout();
                      }}
                      className="w-full min-h-[48px] px-3.5 rounded-2xl hud-cta-danger text-rose-700 dark:text-rose-200 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>تسجيل الخروج</span>
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          id="nitro-utility-side-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="معرض القائمة والخدمات ثلاثي الأبعاد"
          className="fixed inset-0 z-50 flex items-center justify-center nitro-safe-modal sm:p-5"
          data-testid="utility-side-drawer"
          data-noir-scope="true"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/38 dark:bg-[#030510]/76 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 18, rotateX: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, scale: 0.93, y: 16 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            style={{ WebkitPerspective: '1200px', perspective: '1200px' }}
            className="relative z-10 w-full max-w-[650px] h-[min(90dvh,780px)] rounded-[28px] hud-glass-panel nn-surface-floating border-slate-300/70 dark:border-[#9CA7B8]/25 flex flex-col overflow-hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 inset-x-0 h-56 bg-[radial-gradient(ellipse_75%_65%_at_50%_0%,rgba(124,58,237,0.10)_0%,rgba(196,158,92,0.06)_50%,transparent_80%)] dark:bg-[radial-gradient(ellipse_75%_65%_at_50%_0%,rgba(139,92,246,0.16)_0%,rgba(212,178,116,0.08)_50%,transparent_80%)]"
            />
            <span aria-hidden="true" className="nn-hairline-top-gold" />

            <div className="relative z-20 px-4 pt-3.5 pb-3 border-b border-slate-200/80 dark:border-[#9CA7B8]/14 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#D4B274]/20 to-[#8B5CF6]/16 border border-[#D4B274]/40 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shrink-0 shadow-[0_0_16px_-6px_rgba(212,178,116,0.45)]">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[13px] sm:text-sm font-black text-slate-900 dark:text-[#F6F8FC] leading-tight truncate tracking-tight">
                      معرض الخدمات
                    </h2>
                    <p className="text-[10.5px] font-semibold text-slate-500 dark:text-[#9AA3B5] leading-snug truncate">
                      مرّر أو اضغط لعرض المحتوى
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="إغلاق القائمة"
                  data-testid="close-3d-drawer-btn"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onClose();
                  }}
                  className="w-9 h-9 rounded-xl nn-header-chip hover:border-rose-400/55 flex items-center justify-center text-slate-600 dark:text-[#9AA3B5] hover:text-rose-600 dark:hover:text-white cursor-pointer transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-start gap-2">
                {onOpenOnboardingGuide && (
                  <button
                    type="button"
                    data-testid="drawer-open-guide-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                      onOpenOnboardingGuide();
                    }}
                    className="h-8 px-3 rounded-xl nn-header-chip text-[11px] font-extrabold flex items-center gap-1.5 text-violet-800 dark:text-[#C4B5FD] cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-violet-700 dark:text-[#C4B5FD]" />
                    <span>تعليمات</span>
                  </button>
                )}

                <span
                  data-testid="drawer-tab-services"
                  className="flex h-8 px-3 rounded-xl text-[10.5px] font-extrabold border items-center gap-1 bg-[#D4B274]/12 border-[#D4B274]/35 text-[#8D6A2A] dark:text-[#E8C98F] whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3 h-3 text-[#B68D40] dark:text-[#D4B274]" />
                  <span>الخدمات</span>
                </span>
              </div>
            </div>

            <div
              data-testid="carousel-3d-stage"
              onPointerDown={(e) => {
                pointerStartXRef.current = e.clientX;
                pointerDeltaXRef.current = 0;
              }}
              onPointerMove={(e) => {
                if (pointerStartXRef.current === null) return;
                pointerDeltaXRef.current = e.clientX - pointerStartXRef.current;
              }}
              onPointerUp={() => {
                if (pointerStartXRef.current === null) return;
                const delta = pointerDeltaXRef.current;
                pointerStartXRef.current = null;
                pointerDeltaXRef.current = 0;
                if (Math.abs(delta) > 36) {
                  if (delta < 0) {
                    handleStepNext();
                  } else {
                    handleStepPrev();
                  }
                }
              }}
              onPointerCancel={() => {
                pointerStartXRef.current = null;
                pointerDeltaXRef.current = 0;
              }}
              style={{ touchAction: 'pan-y' }}
              className="relative z-20 pt-3 pb-2 px-3.5 select-none shrink-0"
            >
              <div className="grid grid-cols-3 gap-2 sm:gap-2.5 auto-rows-fr">
                {slides.map((slide, idx) => {
                  const isActive = idx === safeActiveIndex;
                  return (
                    <motion.button
                      key={slide.id}
                      type="button"
                      dir="rtl"
                      whileTap={{ scale: 0.97 }}
                      onClick={() => selectSlide(idx)}
                      aria-pressed={isActive}
                      data-testid={`carousel-tab-${slide.id}`}
                      data-active={isActive}
                      style={{
                        borderColor: isActive ? slide.borderAccent : undefined,
                      }}
                      className={`relative w-full h-full min-h-[106px] sm:min-h-[114px] rounded-[20px] border p-2.5 sm:p-3 flex flex-col justify-between text-right cursor-pointer overflow-hidden transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                        isActive
                          ? 'bg-gradient-to-b from-white via-[#F7F5FF] to-[#EFEBFF] dark:from-[#171230]/96 dark:via-[#0E0B20]/96 dark:to-[#070612]/98 shadow-[0_12px_26px_-12px_rgba(109,40,217,0.24)] dark:shadow-[0_14px_30px_-10px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.14)]'
                          : 'bg-white/75 hover:bg-white/95 dark:bg-white/[0.03] dark:hover:bg-white/[0.06] border-slate-200/90 dark:border-white/[0.1] opacity-85 hover:opacity-100'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${slide.accentFrom}, ${slide.accentTo}, transparent)`,
                        }}
                        className={`pointer-events-none absolute inset-x-3 top-0 h-[2px] transition-opacity ${
                          isActive ? 'opacity-100' : 'opacity-25'
                        }`}
                      />

                      <span
                        aria-hidden="true"
                        style={{
                          background: `radial-gradient(circle at 85% 15%, ${slide.glowColor}, transparent 70%)`,
                        }}
                        className={`pointer-events-none absolute inset-0 transition-opacity ${
                          isActive ? 'opacity-25 dark:opacity-45' : 'opacity-10 dark:opacity-18'
                        }`}
                      />

                      <div className="relative z-10 flex items-center justify-between gap-1.5 w-full">
                        <span
                          style={{
                            background: `linear-gradient(135deg, ${slide.accentFrom}24, ${slide.accentTo}18)`,
                            borderColor: isActive ? slide.borderAccent : undefined,
                          }}
                          className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl border border-slate-200/90 dark:border-white/[0.14] flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0"
                        >
                          {renderSlideIcon(slide.id, 'w-4 h-4')}
                        </span>

                        <span className="px-1.5 py-0.5 rounded-full bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.12] text-[9px] font-extrabold text-violet-700 dark:text-[#C4B5FD] whitespace-nowrap truncate max-w-[64px]">
                          {slide.metricBadge}
                        </span>
                      </div>

                      <div className="relative z-10 space-y-0.5 w-full mt-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] sm:text-xs font-black text-slate-900 dark:text-white truncate">
                            {slide.titleAr}
                          </span>
                          {isActive && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_8px_#10b981] shrink-0" />
                          )}
                        </div>
                        <p className="text-[9.5px] sm:text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {slide.subtitleAr}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              <div className="mt-2 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleStepPrev}
                  aria-label="التبويب السابق"
                  data-testid="carousel-prev-btn"
                  className="w-7 h-7 rounded-xl hud-action-tile border-violet-300/80 dark:border-[#A78BFA]/38 text-violet-700 dark:text-[#C4B5FD] flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-1.5">
                  {slides.map((s, idx) => {
                    const active = idx === safeActiveIndex;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => selectSlide(idx)}
                        aria-label={`الانتقال إلى ${s.titleAr}`}
                        data-testid={`carousel-dot-${s.id}`}
                        className={`h-1.5 rounded-full transition-opacity duration-200 cursor-pointer ${
                          active
                            ? 'w-7 bg-gradient-to-r from-[#6D28D9] to-[#8B5CF6] dark:from-[#C4B5FD] dark:to-[#8B5CF6]'
                            : 'w-2 bg-slate-300 hover:bg-slate-400 dark:bg-white/25 dark:hover:bg-white/45'
                        }`}
                      />
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleStepNext}
                  aria-label="التبويب التالي"
                  data-testid="carousel-next-btn"
                  className="w-7 h-7 rounded-xl hud-action-tile border-violet-300/80 dark:border-[#A78BFA]/38 text-violet-700 dark:text-[#C4B5FD] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div
              data-testid="carousel-active-content"
              data-active-slide={activeSlide.id}
              className="relative z-20 flex-1 min-h-0 px-3.5 pb-3 pt-1 flex flex-col overflow-hidden"
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeSlide.id}
                  initial={{ opacity: 0, y: 14, rotateX: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  className="flex-1 min-h-0 rounded-[22px] hud-subpanel p-3.5 flex flex-col overflow-hidden"
                >
                  <div className="pb-2.5 mb-2.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-violet-500/12 dark:bg-[#8B5CF6]/18 border border-violet-400/40 dark:border-[#A78BFA]/38 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                        {renderSlideIcon(activeSlide.id, 'w-4 h-4')}
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {activeSlide.titleAr}
                        </h3>
                        <p className="text-[10px] text-slate-500 dark:text-[#9CA8C7] truncate">
                          {activeSlide.subtitleAr}
                        </p>
                      </div>
                    </div>

                    {(activeSlide.id === 'prices' ||
                      activeSlide.id === 'sales' ||
                      activeSlide.id === 'network') && (
                      <button
                        type="button"
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          onClose();
                          onOpenSheet(
                            activeSlide.id === 'prices'
                              ? 'price'
                              : activeSlide.id === 'sales'
                              ? 'sell-point'
                              : 'info'
                          );
                        }}
                        data-testid={
                          activeSlide.id === 'prices'
                            ? 'open-price-sheet-btn'
                            : activeSlide.id === 'sales'
                            ? 'open-sales-sheet-btn'
                            : 'open-info-sheet-btn'
                        }
                        className="h-7 px-2.5 rounded-xl bg-violet-500/10 dark:bg-[#8B5CF6]/16 border border-violet-400/40 dark:border-[#A78BFA]/38 text-[10px] font-extrabold text-violet-700 dark:text-[#C4B5FD] hover:bg-violet-500/18 dark:hover:bg-[#8B5CF6]/24 inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                      >
                        <span>نافذة مستقلة</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {activeSlide.id === 'prices' && (
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 auto-rows-fr">
                        {packages.map((pkg, idx) => (
                          <motion.div
                            key={`${pkg.title}-${idx}`}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.03 }}
                            className="relative h-full min-h-[72px] rounded-2xl hud-subpanel hover:border-violet-400 dark:hover:border-[#A78BFA]/45 px-3.5 py-3 flex items-center justify-between gap-2.5 transition-all"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                {pkg.title}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
                                <span className="inline-flex items-center gap-1 text-violet-700 dark:text-[#C4B5FD]">
                                  <Clock className="w-3 h-3" />
                                  {pkg.time}
                                </span>
                                <span>·</span>
                                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                  {pkg.size}
                                </span>
                              </div>
                            </div>

                            <div className="text-left shrink-0">
                              <div className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-[#D4B274]/20 to-violet-500/12 dark:from-[#D4B274]/22 dark:to-[#8B5CF6]/16 border border-[#D4B274]/45 dark:border-[#D4B274]/40 text-xs font-black text-[#8D6A2A] dark:text-[#F6E3B8] tabular-nums">
                                {pkg.price}
                              </div>
                              <div className="mt-0.5 text-[9.5px] font-mono font-bold text-violet-700 dark:text-[#C4B5FD] text-center">
                                {pkg.speed}
                              </div>
                            </div>
                          </motion.div>
                        ))}
                      </div>

                      {config?.offers && (
                        <div className="rounded-2xl bg-gradient-to-r from-[#D4B274]/12 via-violet-500/8 to-transparent dark:from-[#D4B274]/14 dark:via-[#8B5CF6]/12 dark:to-transparent border border-[#D4B274]/40 dark:border-[#D4B274]/35 p-3.5 text-center space-y-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#8D6A2A] dark:text-[#E8C98F]">
                            <Tag className="w-3.5 h-3.5 text-[#A9833C] dark:text-[#D4B274]" />
                            <span>عرض خاص لمشتركي الشبكة</span>
                          </div>
                          <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                            {config.offers}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeSlide.id === 'sales' && (
                    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                      <div className="relative shrink-0">
                        <Search className="w-3.5 h-3.5 text-slate-500 dark:text-[#9CA8C7] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={salesSearch}
                          onChange={(e) => setSalesSearch(e.target.value)}
                          placeholder="ابحث عن اسم البقالة أو نقطة البيع..."
                          className="w-full h-10 pr-9 pl-3 rounded-2xl bg-white dark:bg-black/35 border border-slate-200 dark:border-white/[0.12] focus:border-violet-500 dark:focus:border-[#A78BFA] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none"
                        />
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                        {filteredSalesPoints.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-500 dark:text-[#9CA8C7]">
                            لا توجد نقاط بيع مطابقة للبحث
                          </div>
                        ) : (
                          filteredSalesPoints.map((point, idx) => {
                            const isCopied = copiedText === point;
                            return (
                              <button
                                key={`${point}-${idx}`}
                                type="button"
                                onClick={() => void handleCopyText(point)}
                                className="w-full min-h-[52px] px-3 py-2.5 rounded-2xl bg-white dark:bg-white/[0.04] hover:bg-violet-50 dark:hover:bg-[#8B5CF6]/15 border border-slate-200 dark:border-white/[0.08] hover:border-violet-400 dark:hover:border-[#A78BFA]/45 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-7 h-7 rounded-lg bg-violet-500/12 dark:bg-[#8B5CF6]/20 border border-violet-400/40 dark:border-[#A78BFA]/40 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] text-[10px] font-mono font-black shrink-0">
                                    {idx + 1}
                                  </span>
                                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {point}
                                  </span>
                                </div>

                                <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] text-[10px] font-bold text-violet-700 dark:text-[#C4B5FD]">
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                      <span className="text-emerald-700 dark:text-emerald-300">تم النسخ</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>نسخ</span>
                                    </>
                                  )}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {activeSlide.id === 'network' && (
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
                      <div className="grid grid-cols-2 gap-2.5 auto-rows-fr">
                        <a
                          href={`https://wa.me/${whatsappNumber}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => {
                            AndroidBridge.haptic('light');
                            if (AndroidBridge.hasNativeInterface()) {
                              e.preventDefault();
                              AndroidBridge.openExternalUrl(
                                `https://wa.me/${whatsappNumber}`
                              );
                            }
                            onClose();
                          }}
                          className="h-full min-h-[68px] p-3 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/18 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-500/35 dark:border-emerald-400/45 flex items-center gap-2.5 text-right transition-all"
                        >
                          <span className="w-9 h-9 rounded-xl bg-emerald-500/15 dark:bg-emerald-500/25 border border-emerald-500/40 dark:border-emerald-400/50 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
                            <MessageCircle className="w-4.5 h-4.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                              محادثة واتساب
                            </div>
                            <div className="text-[10px] text-emerald-700 dark:text-emerald-300 truncate">
                              دعم فني فوري
                            </div>
                          </div>
                        </a>

                        <a
                          href={`tel:${phoneNumber}`}
                          onClick={(e) => {
                            AndroidBridge.haptic('light');
                            if (AndroidBridge.hasNativeInterface()) {
                              e.preventDefault();
                              AndroidBridge.openExternalUrl(`tel:${phoneNumber}`);
                            }
                            onClose();
                          }}
                          className="h-full min-h-[68px] p-3 rounded-2xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/12 dark:hover:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#A78BFA]/35 flex items-center gap-2.5 text-right transition-all"
                        >
                          <span className="w-9 h-9 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/18 border border-violet-500/40 dark:border-[#A78BFA]/40 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                            <PhoneCall className="w-4.5 h-4.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                              اتصال مباشر
                            </div>
                            <div
                              dir="ltr"
                              className="text-[10px] font-mono text-violet-700 dark:text-[#C4B5FD] truncate text-right"
                            >
                              {phoneNumber}
                            </div>
                          </div>
                        </a>
                      </div>

                      {onOpenUsageRoute && (
                        <button
                          type="button"
                          onClick={() => {
                            AndroidBridge.haptic('light');
                            onClose();
                            onOpenUsageRoute();
                          }}
                          data-testid="drawer-open-usage-analytics"
                          className="w-full min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/12 dark:hover:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#A78BFA]/35 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                        >
                          <span className="inline-flex items-center gap-2.5 text-xs font-extrabold text-slate-900 dark:text-white min-w-0 truncate">
                            <BarChart3 className="w-4 h-4 text-violet-700 dark:text-[#C4B5FD] shrink-0" />
                            <span className="truncate">تحليلات الاستهلاك وكروتي المستخدمة</span>
                          </span>
                          <ChevronLeft className="w-4 h-4 text-violet-700 dark:text-[#C4B5FD] shrink-0" />
                        </button>
                      )}

                      {onOpenOnboardingGuide && (
                        <button
                          type="button"
                          onClick={() => {
                            AndroidBridge.haptic('light');
                            onClose();
                            onOpenOnboardingGuide();
                          }}
                          data-testid="drawer-network-guide-btn"
                          className="w-full min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-[#D4B274]/10 hover:bg-[#D4B274]/18 dark:bg-[#D4B274]/12 dark:hover:bg-[#D4B274]/20 border border-[#D4B274]/35 dark:border-[#D4B274]/35 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                        >
                          <span className="inline-flex items-center gap-2.5 text-xs font-extrabold text-slate-900 dark:text-white min-w-0 truncate">
                            <BookOpen className="w-4 h-4 text-[#9E7835] dark:text-[#D4B274] shrink-0" />
                            <span className="truncate">تعليمات وشرح ميزات التطبيق بالصور</span>
                          </span>
                          <ChevronLeft className="w-4 h-4 text-[#9E7835] dark:text-[#D4B274] shrink-0" />
                        </button>
                      )}

                      <div className="min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-violet-500/8 dark:bg-[#8B5CF6]/[0.08] border border-violet-500/25 dark:border-[#A78BFA]/25 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          النظام المتصل
                        </span>
                        <span className="text-xs font-black text-violet-700 dark:text-[#C4B5FD]">
                          نظام شبكة نيترو المحمي
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 auto-rows-fr">
                        <div className="h-full min-h-[54px] px-3 py-2.5 rounded-2xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
                          <Wifi className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                          <span className="text-[11px] font-bold text-slate-800 dark:text-white leading-snug">
                            تغطية 5G فائقة السرعة
                          </span>
                        </div>
                        <div className="h-full min-h-[54px] px-3 py-2.5 rounded-2xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
                          <Shield className="w-4 h-4 text-[#A9833C] dark:text-[#D4B274] shrink-0" />
                          <span className="text-[11px] font-bold text-slate-800 dark:text-white leading-snug">
                            حماية واستقرار الجلسة
                          </span>
                        </div>
                      </div>

                      <div className="rounded-2xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-1.5">
                        <div className="text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD]">
                          إرشادات وملاحظات الشبكة
                        </div>
                        <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {notes.map((n, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="text-violet-600 dark:text-[#A78BFA] font-black">•</span>
                              <span>{n}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="relative z-20 px-4 py-1.5 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 dark:text-[#7E8BB0] shrink-0">
              <span className="truncate">3D GALLERY HUD</span>
              <CyberEngineerSignature developerName={developerName} compact />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
