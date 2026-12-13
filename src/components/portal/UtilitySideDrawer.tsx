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
  profileAvatarData?: string;
  unreadAdminCount?: number;
  accountMasked?: string;
  subtitleAr?: string;
  customerName?: string;
  isAdmin?: boolean;
  isVoucherLoggedIn?: boolean;
  onVoucherLogout?: () => void;
  onStatusPillClick?: () => void;
  themeMode?: ThemeMode;
  onToggleThemeMode?: () => void;
}

export function UtilitySideDrawerTrigger({
  isOpen,
  onOpen,
  showDrawerTrigger = true,
  showProfileButton = false,
  isProfileActive = false,
  onOpenProfile,
  profileAvatarData,
  unreadAdminCount = 0,
  accountMasked = '—',
  subtitleAr = 'شبكة نيترو • خدمة المشترك',
  customerName = '',
  isAdmin = false,
  isVoucherLoggedIn = false,
  onVoucherLogout,
  onStatusPillClick,
  themeMode = 'dark',
  onToggleThemeMode,
}: UtilitySideDrawerTriggerProps) {
  const isLight = themeMode === 'light';
  const trimmedCustomerName = customerName.trim();
  const displaySubtitle =
    !isAdmin && trimmedCustomerName
      ? `مرحباً، ${trimmedCustomerName}`
      : subtitleAr;

  return (
    <header
      data-testid="clean-top-header"
      className="sticky nitro-safe-sticky-header z-40 mb-3.5 overflow-hidden rounded-[22px] bg-white/90 dark:bg-[#0B0F1C]/88 backdrop-blur-xl border border-indigo-500/18 dark:border-white/[0.09] px-2 min-[380px]:px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-2 shadow-[0_14px_32px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_14px_34px_-16px_rgba(0,0,0,0.82)] transition-colors"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline opacity-75"
      />
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        <div
          aria-hidden="true"
          className="flex w-7 h-7 min-[380px]:w-8 min-[380px]:h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[13px] bg-gradient-to-br from-sky-500/15 to-violet-500/18 dark:from-[#00E5FF]/16 dark:to-[#8B5CF6]/20 border border-indigo-500/20 dark:border-white/[0.08] items-center justify-center shrink-0"
        >
          <Wifi className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-600 dark:text-[#00E5FF]" />
        </div>
        <div className="min-w-0 flex-1">
          <div
            dir="ltr"
            data-testid="header-brand-title"
            className="text-right text-[11px] min-[380px]:text-[12.5px] sm:text-sm font-black tracking-tight text-slate-900 dark:text-white leading-none whitespace-nowrap"
          >
            NITRO{' '}
            <span className="text-sky-600 dark:text-[#00E5FF]">5G-NET</span>
          </div>
          <div
            data-testid="header-brand-subtitle"
            className={`block text-[9.5px] min-[380px]:text-[10.5px] sm:text-[11px] mt-1 leading-none truncate max-w-full ${
              !isAdmin && trimmedCustomerName
                ? 'font-extrabold text-violet-700 dark:text-[#E9D5FF]'
                : 'font-medium text-slate-600 dark:text-[#94A3B8]'
            }`}
          >
            {displaySubtitle}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 min-[380px]:gap-1.5 sm:gap-2 shrink-0">
        {onToggleThemeMode && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              AndroidBridge.haptic('light');
              onToggleThemeMode();
            }}
            aria-label={
              isLight
                ? 'التبديل إلى الوضع الليلي'
                : 'التبديل إلى الوضع النهاري'
            }
            title={isLight ? 'الوضع الليلي' : 'الوضع النهاري'}
            data-testid="theme-mode-toggle-btn"
            className={`min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-[13px] sm:rounded-[14px] border flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] ${
              isLight
                ? 'bg-indigo-50/90 hover:bg-indigo-100 border-indigo-500/25 text-indigo-700'
                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.09] text-amber-300'
            }`}
          >
            {isLight ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4" />
            )}
          </motion.button>
        )}

        <button
          type="button"
          onClick={onStatusPillClick}
          data-testid="header-status-pill"
          title="حالة الاتصال النشط — اضغط للتبديل بين لوحة الرصيد وإدخال الكرت"
          className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 rounded-[12px] sm:rounded-[14px] bg-slate-100/90 hover:bg-slate-200/80 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-indigo-500/18 dark:border-white/[0.09] inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {isVoucherLoggedIn || isAdmin ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 dark:bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400 dark:bg-slate-500" />
            )}
          </span>

          <span
            dir="ltr"
            className="inline-flex items-center gap-1.5 font-mono tabular-nums leading-none whitespace-nowrap"
          >
            <span
              data-testid="header-account-masked"
              className="text-[10px] min-[380px]:text-[10.5px] sm:text-xs font-bold text-slate-900 dark:text-white max-w-[46px] min-[380px]:max-w-[68px] sm:max-w-none truncate"
            >
              {accountMasked}
            </span>
          </span>
        </button>

        {showProfileButton && onOpenProfile && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenProfile();
            }}
            aria-label="حسابي"
            aria-current={isProfileActive ? 'page' : undefined}
            title="حسابي"
            data-testid="header-profile-btn"
            className={`min-h-[36px] sm:min-h-[40px] px-1.5 min-[380px]:px-2 sm:px-2.5 rounded-[12px] sm:rounded-[14px] border inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] ${
              isProfileActive
                ? 'bg-gradient-to-l from-sky-500/18 to-violet-500/18 dark:from-[#00E5FF]/20 dark:to-[#8B5CF6]/20 border-sky-500/50 dark:border-[#00E5FF]/55 text-slate-900 dark:text-white shadow-[0_4px_14px_-6px_rgba(2,132,199,0.35)] dark:shadow-[0_0_16px_-6px_rgba(0,229,255,0.5)]'
                : 'bg-slate-100/90 hover:bg-slate-200/80 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border-indigo-500/18 dark:border-white/[0.09] text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            {profileAvatarData || trimmedCustomerName ? (
              <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg overflow-hidden shrink-0 flex items-center justify-center">
                <AccountAvatarBadge
                  avatarData={profileAvatarData}
                  fullName={trimmedCustomerName || (isAdmin ? 'MT' : 'نيترو')}
                  size="sm"
                />
              </span>
            ) : (
              <User
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  isProfileActive
                    ? 'text-sky-700 dark:text-[#00E5FF]'
                    : 'text-violet-700 dark:text-[#C4B5FD]'
                }`}
              />
            )}
            <span className="inline text-[10px] min-[380px]:text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap">
              حسابي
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
            title="تسجيل الخروج من كرت MikroTik"
            data-testid="header-voucher-logout-btn"
            className="min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-[13px] sm:rounded-[14px] bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 flex items-center justify-center text-rose-700 dark:text-rose-300 cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <LogOut className="w-4 h-4" />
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
            className="relative min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-[13px] sm:rounded-[14px] bg-slate-100/90 hover:bg-slate-200/80 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-indigo-500/18 dark:border-white/[0.09] flex items-center justify-center text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-white cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
          >
            <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
            {unreadAdminCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-sky-500 dark:bg-[#00E5FF] shadow-[0_0_6px_#00E5FF]"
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
        accentFrom: '#8B5CF6',
        accentTo: '#EC4899',
        borderAccent: 'rgba(232, 121, 249, 0.72)',
        glowColor: 'rgba(168, 85, 247, 0.55)',
        metricBadge: `${config?.packages.length ?? 6} باقات`,
      },
      {
        id: 'sales',
        titleAr: 'أماكن البيع',
        subtitleAr: 'نقاط ومراكز التوزيع المعتمدة',
        badgeEn: 'SALES POINTS',
        accentFrom: '#3B82F6',
        accentTo: '#8B5CF6',
        borderAccent: 'rgba(96, 165, 250, 0.75)',
        glowColor: 'rgba(59, 130, 246, 0.52)',
        metricBadge: `${config?.salesPoints.length ?? 8} نقطة`,
      },
      {
        id: 'network',
        titleAr: 'الشبكة والتواصل',
        subtitleAr: 'معلومات الشبكة وخدمة العملاء',
        badgeEn: 'NETWORK & SUPPORT',
        accentFrom: '#10B981',
        accentTo: '#3B82F6',
        borderAccent: 'rgba(52, 211, 153, 0.72)',
        glowColor: 'rgba(16, 185, 129, 0.48)',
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
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={onClose}
              className="fixed inset-0 bg-slate-900/35 dark:bg-[#030510]/70 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              className="relative z-10 w-full max-w-[360px] rounded-[24px] bg-white/95 dark:bg-[#070A1A]/96 backdrop-blur-2xl border border-violet-300/80 dark:border-[#C084FC]/45 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.22),0_0_32px_-12px_rgba(124,58,237,0.18)] dark:shadow-[0_24px_60px_-14px_rgba(0,0,0,0.95),0_0_40px_-12px_rgba(168,85,247,0.45)] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200/90 dark:border-white/[0.08] flex items-center justify-between gap-2 bg-gradient-to-l from-violet-500/12 dark:from-[#7C3AED]/20 to-transparent">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/25 border border-violet-400/50 dark:border-[#C084FC]/60 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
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
                  className="w-8 h-8 rounded-xl bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.12] flex items-center justify-center text-slate-600 dark:text-[#C4B5FD] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 space-y-2 max-h-[72dvh] overflow-y-auto">
                {onOpenProfile && (
                  <button
                    type="button"
                    data-testid="admin-dropdown-profile-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                      onOpenProfile();
                    }}
                    className="w-full p-2.5 rounded-2xl bg-sky-500/10 hover:bg-sky-500/18 dark:bg-[#00E5FF]/12 dark:hover:bg-[#00E5FF]/20 border border-sky-500/35 dark:border-[#00E5FF]/40 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-sky-500/15 dark:bg-[#00E5FF]/20 border border-sky-500/40 dark:border-[#00E5FF]/50 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                        <User className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white">حسابي (MT)</div>
                        <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">بيانات حساب المدير وتغيير كلمة السر</div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-sky-700 dark:text-[#00E5FF] shrink-0" />
                  </button>
                )}

                {onOpenOnboardingGuide && (
                  <button
                    type="button"
                    data-testid="admin-dropdown-guide-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                      onOpenOnboardingGuide();
                    }}
                    className="w-full p-2.5 rounded-2xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/14 dark:hover:bg-[#8B5CF6]/24 border border-violet-400/40 dark:border-[#C084FC]/40 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/25 border border-violet-400/45 dark:border-[#C084FC]/50 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
                        <BookOpen className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white">تعليمات</div>
                        <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">مشاهدة الدليل التفاعلي وشرح الميزات</div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-violet-700 dark:text-[#E9D5FF] shrink-0" />
                  </button>
                )}

                {onLogout && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
                    <button
                      type="button"
                      data-testid="admin-dropdown-logout-btn"
                      onClick={() => {
                        AndroidBridge.haptic('medium');
                        onClose();
                        void onLogout();
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl hud-cta-danger text-rose-700 dark:text-rose-200 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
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
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/40 dark:bg-[#030510]/86 backdrop-blur-xl"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 18, rotateX: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, scale: 0.93, y: 16 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            style={{ WebkitPerspective: '1200px', perspective: '1200px' }}
            className="relative z-10 w-full max-w-[650px] h-[min(90dvh,780px)] rounded-[28px] bg-white/95 dark:bg-[#070A1A]/94 backdrop-blur-2xl border border-violet-300/80 dark:border-[#A855F7]/35 shadow-[0_28px_80px_-16px_rgba(15,23,42,0.22),0_0_40px_-14px_rgba(124,58,237,0.16)] dark:shadow-[0_28px_80px_-16px_rgba(0,0,0,0.95),0_0_50px_-14px_rgba(168,85,247,0.45),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col overflow-hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 inset-x-0 h-56 bg-[radial-gradient(ellipse_75%_65%_at_50%_0%,rgba(124,58,237,0.12)_0%,rgba(59,130,246,0.06)_50%,transparent_80%)] dark:bg-[radial-gradient(ellipse_75%_65%_at_50%_0%,rgba(168,85,247,0.28)_0%,rgba(59,130,246,0.12)_50%,transparent_80%)]"
            />

            <div className="relative z-20 px-3.5 pt-3 pb-2.5 border-b border-slate-200/85 dark:border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500/20 to-blue-500/15 dark:from-[#7C3AED]/35 dark:to-[#3B82F6]/30 border border-violet-400/50 dark:border-[#C084FC]/55 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0 shadow-[0_0_14px_-4px_rgba(124,58,237,0.28)] dark:shadow-[0_0_18px_-4px_rgba(168,85,247,0.65)]">
                  <Layers className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-tight whitespace-nowrap">
                    معرض القائمة
                  </h2>
                  <p className="text-[9.5px] text-slate-500 dark:text-[#9CA8C7] whitespace-nowrap">
                    مرّر أو اضغط لعرض المحتوى
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenOnboardingGuide && (
                  <button
                    type="button"
                    data-testid="drawer-open-guide-btn"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                      onOpenOnboardingGuide();
                    }}
                    className="h-8 px-2.5 rounded-xl text-[10.5px] font-extrabold border flex items-center gap-1.5 bg-sky-500/12 hover:bg-sky-500/22 dark:bg-[#00E5FF]/15 dark:hover:bg-[#00E5FF]/26 border-sky-500/45 dark:border-[#00E5FF]/55 text-sky-800 dark:text-[#E0F2FE] cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-sky-700 dark:text-[#00E5FF]" />
                    <span>تعليمات</span>
                  </button>
                )}

                <span
                  data-testid="drawer-tab-services"
                  className="flex h-8 px-2 sm:px-2.5 rounded-xl text-[10px] sm:text-[10.5px] font-extrabold border items-center gap-1 bg-violet-500/12 dark:bg-[#8B5CF6]/25 border-violet-400/50 dark:border-[#C084FC]/65 text-violet-800 dark:text-white shadow-[0_0_10px_-4px_rgba(124,58,237,0.25)] dark:shadow-[0_0_14px_-4px_rgba(168,85,247,0.65)] whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3 h-3 text-violet-600 dark:text-[#C084FC]" />
                  <span>الخدمات</span>
                </span>

                <button
                  type="button"
                  aria-label="إغلاق القائمة"
                  data-testid="close-3d-drawer-btn"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onClose();
                  }}
                  className="w-8 h-8 rounded-xl bg-slate-900/5 dark:bg-white/[0.05] border border-slate-900/10 dark:border-white/[0.12] hover:border-rose-400/60 flex items-center justify-center text-slate-600 dark:text-[#C4B5FD] hover:text-rose-600 dark:hover:text-white cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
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
              style={{
                WebkitPerspective: '1100px',
                perspective: '1100px',
                touchAction: 'pan-y',
              }}
              className="relative z-20 pt-3 pb-2 px-3 select-none shrink-0"
            >
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={handleStepPrev}
                aria-label="التبويب السابق"
                data-testid="carousel-prev-btn"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#0B0F26]/90 backdrop-blur-xl border border-violet-300 dark:border-[#C084FC]/55 hover:border-violet-500 dark:hover:border-[#F0ABFC] text-violet-700 dark:text-[#E9D5FF] hover:text-violet-900 dark:hover:text-white shadow-[0_6px_18px_-4px_rgba(124,58,237,0.28)] dark:shadow-[0_0_22px_-4px_rgba(168,85,247,0.75)] flex items-center justify-center cursor-pointer transition-all"
              >
                <ChevronRight className="w-5 h-5" />
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={handleStepNext}
                aria-label="التبويب التالي"
                data-testid="carousel-next-btn"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#0B0F26]/90 backdrop-blur-xl border border-violet-300 dark:border-[#C084FC]/55 hover:border-violet-500 dark:hover:border-[#F0ABFC] text-violet-700 dark:text-[#E9D5FF] hover:text-violet-900 dark:hover:text-white shadow-[0_6px_18px_-4px_rgba(124,58,237,0.28)] dark:shadow-[0_0_22px_-4px_rgba(168,85,247,0.75)] flex items-center justify-center cursor-pointer transition-all"
              >
                <ChevronLeft className="w-5 h-5" />
              </motion.button>

              <div
                dir="ltr"
                style={{
                  WebkitTransformStyle: 'preserve-3d',
                  transformStyle: 'preserve-3d',
                }}
                className="relative h-[138px] sm:h-[148px] w-full flex items-center justify-center overflow-x-clip overflow-y-visible"
              >
                {slides.map((slide, idx) => {
                  const offset = getCircularOffset(idx, safeActiveIndex, slides.length);
                  const isActive = offset === 0;
                  const absOffset = Math.abs(offset);

                  const translateX =
                    offset === 0
                      ? 0
                      : offset === 1
                      ? 126
                      : offset === -1
                      ? -126
                      : offset > 1
                      ? 214
                      : -214;
                  const translateZ = isActive ? 36 : absOffset === 1 ? -55 : -130;
                  const rotateY =
                    offset === 0
                      ? 0
                      : offset === 1
                      ? -36
                      : offset === -1
                      ? 36
                      : offset > 1
                      ? -52
                      : 52;
                  const scale = isActive ? 1 : absOffset === 1 ? 0.82 : 0.66;
                  const opacity = isActive ? 1 : absOffset === 1 ? 0.72 : 0.3;
                  const zIndex = 20 - absOffset * 5;

                  return (
                    <motion.button
                      key={slide.id}
                      type="button"
                      dir="rtl"
                      onClick={() => selectSlide(idx)}
                      aria-pressed={isActive}
                      data-testid={`carousel-tab-${slide.id}`}
                      data-active={isActive}
                      animate={{
                        x: translateX,
                        z: translateZ,
                        rotateY,
                        scale,
                        opacity,
                      }}
                      transition={{
                        type: 'spring',
                        stiffness: 340,
                        damping: 28,
                        mass: 0.9,
                      }}
                      style={{
                        zIndex,
                        WebkitTransformStyle: 'preserve-3d',
                        transformStyle: 'preserve-3d',
                        borderColor: isActive ? slide.borderAccent : undefined,
                      }}
                      className={`absolute w-[184px] sm:w-[208px] h-[126px] sm:h-[134px] rounded-[24px] border bg-gradient-to-b from-white via-[#F6F8FF] to-[#EEF2FF] dark:from-[#131838]/95 dark:via-[#0B0F26]/95 dark:to-[#070A19]/98 p-3 flex flex-col justify-between text-right cursor-pointer overflow-hidden focus-visible:outline-none ${
                        isActive
                          ? 'shadow-[0_14px_32px_-10px_rgba(124,58,237,0.28)] dark:shadow-[0_18px_42px_-10px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.28)]'
                          : 'border-slate-200 dark:border-white/[0.12] shadow-[0_8px_20px_-8px_rgba(15,23,42,0.14)] dark:shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${slide.accentFrom}, ${slide.accentTo}, transparent)`,
                        }}
                        className={`pointer-events-none absolute inset-x-4 top-0 h-[1.5px] transition-opacity ${
                          isActive ? 'opacity-100' : 'opacity-30'
                        }`}
                      />

                      <span
                        aria-hidden="true"
                        style={{
                          background: `radial-gradient(circle at 85% 15%, ${slide.glowColor}, transparent 68%)`,
                        }}
                        className="pointer-events-none absolute inset-0 opacity-20 dark:opacity-45"
                      />

                      <div className="relative z-10 flex items-center justify-between gap-2 w-full">
                        <span
                          style={{
                            background: `linear-gradient(135deg, ${slide.accentFrom}28, ${slide.accentTo}20)`,
                            borderColor: isActive ? slide.borderAccent : undefined,
                          }}
                          className="w-10 h-10 rounded-2xl border border-slate-200 dark:border-white/[0.14] flex items-center justify-center text-violet-700 dark:text-white shrink-0 shadow-[0_4px_12px_-4px_rgba(124,58,237,0.24)] dark:shadow-[0_0_18px_-4px_rgba(168,85,247,0.55)]"
                        >
                          {renderSlideIcon(slide.id, 'w-5 h-5')}
                        </span>

                        <span className="px-2 py-0.5 rounded-full bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.12] text-[9.5px] font-extrabold text-violet-700 dark:text-[#E9D5FF] whitespace-nowrap">
                          {slide.metricBadge}
                        </span>
                      </div>

                      <div className="relative z-10 space-y-0.5 w-full">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white truncate">
                            {slide.titleAr}
                          </span>
                          {isActive && (
                            <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_8px_#10b981] shrink-0" />
                          )}
                        </div>
                        <p className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {slide.subtitleAr}
                        </p>
                        <div
                          dir="ltr"
                          className="text-[8px] font-mono font-bold tracking-[0.14em] text-violet-600/80 dark:text-[#C4B5FD]/80 truncate text-right"
                        >
                          {slide.badgeEn}
                        </div>
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              <div className="mt-1.5 flex items-center justify-center gap-1.5">
                {slides.map((s, idx) => {
                  const active = idx === safeActiveIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => selectSlide(idx)}
                      aria-label={`الانتقال إلى ${s.titleAr}`}
                      data-testid={`carousel-dot-${s.id}`}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        active
                          ? 'w-7 bg-gradient-to-r from-[#7C3AED] to-[#2563EB] dark:from-[#C084FC] dark:to-[#60A5FA] shadow-[0_0_8px_rgba(124,58,237,0.45)]'
                          : 'w-2 bg-slate-300 hover:bg-slate-400 dark:bg-white/20 dark:hover:bg-white/40'
                      }`}
                    />
                  );
                })}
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
                  className="flex-1 min-h-0 rounded-[22px] bg-[#F8FAFF]/90 dark:bg-[#0B0F26]/75 border border-slate-200/90 dark:border-white/[0.10] p-3.5 flex flex-col overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                >
                  <div className="pb-2.5 mb-2.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-violet-500/12 dark:bg-[#8B5CF6]/20 border border-violet-400/45 dark:border-[#C084FC]/45 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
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
                        className="h-7 px-2.5 rounded-xl bg-violet-500/12 dark:bg-[#8B5CF6]/18 border border-violet-400/45 dark:border-[#C084FC]/40 text-[10px] font-extrabold text-violet-700 dark:text-[#E9D5FF] hover:bg-violet-500/22 dark:hover:bg-[#8B5CF6]/30 inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                      >
                        <span>نافذة مستقلة</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {activeSlide.id === 'prices' && (
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {packages.map((pkg, idx) => (
                          <motion.div
                            key={`${pkg.title}-${idx}`}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.03 }}
                            className="relative rounded-2xl bg-white dark:bg-white/[0.04] hover:bg-slate-50 dark:hover:bg-white/[0.07] border border-slate-200 dark:border-white/[0.09] hover:border-violet-400 dark:hover:border-[#C084FC]/50 p-3 flex items-center justify-between gap-2.5 transition-all"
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
                              <div className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-violet-600/15 to-pink-500/15 dark:from-[#7C3AED]/30 dark:to-[#EC4899]/25 border border-violet-400/45 dark:border-[#E879F9]/45 text-xs font-black text-violet-800 dark:text-white tabular-nums">
                                {pkg.price}
                              </div>
                              <div className="mt-0.5 text-[9.5px] font-mono font-bold text-blue-700 dark:text-[#93C5FD] text-center">
                                {pkg.speed}
                              </div>
                            </div>
                          </motion.div>
                        ))}
                      </div>

                      {config?.offers && (
                        <div className="rounded-2xl bg-gradient-to-r from-violet-500/10 via-purple-500/10 to-blue-500/10 dark:from-[#7C3AED]/18 dark:via-[#9333EA]/15 dark:to-[#3B82F6]/18 border border-violet-400/40 dark:border-[#C084FC]/40 p-3 text-center space-y-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-violet-700 dark:text-[#E9D5FF]">
                            <Tag className="w-3.5 h-3.5 text-fuchsia-600 dark:text-[#F0ABFC]" />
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
                          className="w-full h-9 pr-9 pl-3 rounded-xl bg-white dark:bg-black/35 border border-slate-200 dark:border-white/[0.12] focus:border-blue-500 dark:focus:border-[#60A5FA] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none"
                        />
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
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
                                className="w-full p-2.5 rounded-xl bg-white dark:bg-white/[0.04] hover:bg-blue-50 dark:hover:bg-[#3B82F6]/15 border border-slate-200 dark:border-white/[0.08] hover:border-blue-400 dark:hover:border-[#60A5FA]/45 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-7 h-7 rounded-lg bg-blue-500/12 dark:bg-[#3B82F6]/20 border border-blue-400/40 dark:border-[#60A5FA]/40 flex items-center justify-center text-blue-700 dark:text-[#93C5FD] text-[10px] font-mono font-black shrink-0">
                                    {idx + 1}
                                  </span>
                                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {point}
                                  </span>
                                </div>

                                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] text-[10px] font-bold text-blue-700 dark:text-[#93C5FD]">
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
                      <div className="grid grid-cols-2 gap-2">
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
                          className="p-3 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/18 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-500/35 dark:border-emerald-400/45 flex items-center gap-2.5 text-right transition-all"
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
                          className="p-3 rounded-2xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/18 dark:hover:bg-[#8B5CF6]/28 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center gap-2.5 text-right transition-all"
                        >
                          <span className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/25 border border-violet-500/40 dark:border-[#C084FC]/50 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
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
                          className="w-full p-2.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 dark:bg-[#00E5FF]/12 dark:hover:bg-[#00E5FF]/20 border border-sky-500/35 dark:border-[#00E5FF]/35 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                        >
                          <span className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
                            <BarChart3 className="w-4 h-4 text-sky-700 dark:text-[#00E5FF]" />
                            <span>تحليلات الاستهلاك وكروتي المستخدمة</span>
                          </span>
                          <ChevronLeft className="w-4 h-4 text-sky-700 dark:text-[#00E5FF]" />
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
                          className="w-full p-2.5 rounded-xl bg-violet-500/10 hover:bg-violet-500/18 dark:bg-[#8B5CF6]/14 dark:hover:bg-[#8B5CF6]/24 border border-violet-400/35 dark:border-[#C084FC]/35 flex items-center justify-between gap-2 text-right cursor-pointer transition-all"
                        >
                          <span className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
                            <BookOpen className="w-4 h-4 text-violet-700 dark:text-[#C4B5FD]" />
                            <span>تعليمات وشرح ميزات التطبيق بالصور</span>
                          </span>
                          <ChevronLeft className="w-4 h-4 text-violet-700 dark:text-[#C4B5FD]" />
                        </button>
                      )}

                      <div className="p-2.5 rounded-xl bg-sky-500/8 dark:bg-[#00E5FF]/[0.07] border border-sky-500/25 dark:border-[#00E5FF]/25 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          بوابة الهوتسبوت المتصلة
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-xs font-black text-sky-700 dark:text-[#00E5FF] tabular-nums"
                        >
                          {config?.loginEndpoint || 'http://10.0.0.1/login'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
                          <Wifi className="w-4 h-4 text-blue-600 dark:text-[#60A5FA] shrink-0" />
                          <span className="text-[11px] font-bold text-slate-800 dark:text-white">
                            تغطية 5G فائقة السرعة
                          </span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
                          <Shield className="w-4 h-4 text-violet-600 dark:text-[#C084FC] shrink-0" />
                          <span className="text-[11px] font-bold text-slate-800 dark:text-white">
                            حماية واستقرار الجلسة
                          </span>
                        </div>
                      </div>

                      <div className="rounded-2xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] p-3 space-y-1.5">
                        <div className="text-xs font-extrabold text-blue-700 dark:text-[#93C5FD]">
                          إرشادات وملاحظات الشبكة
                        </div>
                        <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {notes.map((n, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="text-violet-600 dark:text-[#C084FC] font-black">•</span>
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
