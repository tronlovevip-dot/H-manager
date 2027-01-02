import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Gift,
  Lightbulb,
  QrCode,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ONBOARDING_SLIDES,
  type OnboardingSlide,
  type OnboardingSlideId,
} from '../../utils/onboardingLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import { OnboardingAppScreenPreview } from './OnboardingAppScreenPreview';

interface OnboardingGuideModalProps {
  open: boolean;
  onClose: () => void;
  isFirstTimeWelcome?: boolean;
  userName?: string;
}

function SlideIcon({
  id,
  className = 'w-4 h-4',
}: {
  id: OnboardingSlideId;
  className?: string;
}) {
  switch (id) {
    case 'voucher':
      return <QrCode className={className} />;
    case 'analytics':
      return <Activity className={className} />;
    case 'rewards':
      return <Gift className={className} />;
    case 'network':
      return <Radio className={className} />;
    case 'support':
      return <ShieldCheck className={className} />;
  }
}

export function OnboardingGuideModal({
  open,
  onClose,
  isFirstTimeWelcome = false,
  userName = '',
}: OnboardingGuideModalProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [activeHotspotIndex, setActiveHotspotIndex] = useState(0);
  const pointerStartXRef = useRef<number | null>(null);
  const pointerDeltaXRef = useRef<number>(0);

  const totalSlides = ONBOARDING_SLIDES.length;
  const currentSlide: OnboardingSlide =
    ONBOARDING_SLIDES[Math.min(slideIndex, totalSlides - 1)] ??
    ONBOARDING_SLIDES[0];
  const activeHotspot =
    currentSlide.hotspots[
      Math.min(activeHotspotIndex, Math.max(0, currentSlide.hotspots.length - 1))
    ] ?? currentSlide.hotspots[0];

  const isFirstSlide = slideIndex === 0;
  const isLastSlide = slideIndex === totalSlides - 1;
  const cleanUserName = userName.trim();

  useEffect(() => {
    if (!open) return;
    setSlideIndex(0);
    setActiveHotspotIndex(0);
  }, [open]);

  useEffect(() => {
    setActiveHotspotIndex(0);
  }, [slideIndex]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
      } else if (e.key === 'ArrowRight') {
        setSlideIndex((prev) => Math.max(0, prev - 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, totalSlides]);

  function handleNext() {
    AndroidBridge.haptic('light');
    if (isLastSlide) {
      onClose();
      return;
    }
    setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
  }

  function handlePrev() {
    AndroidBridge.haptic('light');
    setSlideIndex((prev) => Math.max(0, prev - 1));
  }

  function handleJumpToSlide(idx: number) {
    AndroidBridge.haptic('light');
    setSlideIndex(idx);
  }

  function handleSelectHotspot(idx: number) {
    AndroidBridge.haptic('light');
    setActiveHotspotIndex(idx);
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="دليل استخدام تطبيق NITRO 5G-NET"
          data-testid="onboarding-guide-modal"
          data-noir-scope="true"
          dir="rtl"
          className="fixed inset-0 z-[70] flex items-center justify-center nitro-safe-modal sm:p-5"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1B1E28]/35 dark:bg-[#0B0D14]/78 backdrop-blur-sm"
          />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-[1040px] max-h-[94dvh] rounded-[26px] hud-glass-panel nn-surface-floating bg-[#EBF0F6] dark:bg-[#1B1E28] border border-white/80 dark:border-white/[0.08] flex flex-col overflow-hidden"
          >
            <span aria-hidden="true" className="nn-hairline-top-cyan" />
            {/* Top Header Bar */}
            <div className="px-3.5 sm:px-6 py-3 sm:py-3.5 border-b border-slate-300/55 dark:border-white/[0.07] flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0 bg-[#EEF2F8]/95 dark:bg-[#202431]/95">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 sm:w-10 sm:h-10 mt-0.5 sm:mt-0 rounded-2xl bg-[#E4EBF4] dark:bg-[#151822] border border-white/75 dark:border-white/[0.08] shadow-[inset_2px_2px_5px_rgba(155,168,188,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_6px_rgba(9,11,16,0.75)] flex items-center justify-center text-[#7C3AED] dark:text-[#C084FC] shrink-0">
                  <BookOpen className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[13.5px] sm:text-base font-black text-slate-900 dark:text-white leading-snug">
                    {isFirstTimeWelcome ? (
                      cleanUserName ? (
                        <>
                          أهلاً بك يا {cleanUserName} في{' '}
                          <bdi dir="ltr" className="inline-block">
                            NITRO 5G-NET
                          </bdi>
                        </>
                      ) : (
                        <>
                          أهلاً بك في تطبيق{' '}
                          <bdi dir="ltr" className="inline-block">
                            NITRO 5G-NET
                          </bdi>
                        </>
                      )
                    ) : (
                      <>
                        دليل استخدام تطبيق{' '}
                        <bdi dir="ltr" className="inline-block">
                          NITRO 5G-NET
                        </bdi>
                      </>
                    )}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    <span>
                      شرح عملي ومبسّط بالأسهم من داخل شاشات التطبيق
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      dir="ltr"
                      className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                    >
                      {slideIndex + 1} / {totalSlides}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {isFirstTimeWelcome && (
                  <button
                    type="button"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onClose();
                    }}
                    data-testid="onboarding-skip-btn"
                    className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.07] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    تخطي
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onClose();
                  }}
                  aria-label="إغلاق الدليل التعليمي"
                  data-testid="onboarding-close-btn"
                  className="min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl bg-[#EEF2F8] hover:bg-[#E4EBF4] dark:bg-[#202431] dark:hover:bg-[#262B3A] border border-white/80 dark:border-white/[0.08] shadow-[3px_3px_7px_rgba(155,168,188,0.34),-3px_-3px_7px_rgba(255,255,255,0.86)] dark:shadow-[3px_3px_8px_rgba(10,12,18,0.62)] flex items-center justify-center text-[#1E2433] dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Chapter Switcher Strip */}
            <div className="px-3.5 sm:px-6 py-2.5 border-b border-slate-300/50 dark:border-white/[0.06] bg-[#E6ECF4]/75 dark:bg-[#171A24]/90 shrink-0 overflow-x-auto">
              <div
                role="tablist"
                aria-label="أقسام الشرح التعليمي"
                className="flex items-center gap-1.5 min-w-max"
              >
                {ONBOARDING_SLIDES.map((slide, idx) => {
                  const isActive = idx === slideIndex;
                  const isPassed = idx < slideIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`onboarding-tab-${slide.id}`}
                      onClick={() => handleJumpToSlide(idx)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                        isActive
                          ? 'bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] text-white border-white/30 dark:from-[#C084FC] dark:to-[#A855F7] dark:text-[#151822] dark:border-white/25 shadow-[0_6px_16px_-6px_rgba(124,58,237,0.5)]'
                          : isPassed
                          ? 'bg-[#EEF2F8] text-[#1E2433] border-white/75 hover:bg-[#E4EBF4] dark:bg-[#202431] dark:text-slate-200 dark:border-white/[0.07] dark:hover:bg-[#262B3A]'
                          : 'bg-transparent border-transparent text-[#475569] hover:text-[#1E2433] hover:bg-[#EEF2F8]/80 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#202431]/75'
                      }`}
                    >
                      <span className="font-mono tabular-nums text-[11px] opacity-80">
                        {slide.chapterNumber}
                      </span>
                      <SlideIcon id={slide.id} className="w-3.5 h-3.5 shrink-0" />
                      <span>{slide.categoryAr}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main Interactive Split Stage */}
            <div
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
                if (Math.abs(delta) > 54) {
                  if (delta > 0 && !isLastSlide) {
                    handleNext();
                  } else if (delta < 0 && !isFirstSlide) {
                    handlePrev();
                  }
                }
              }}
              onPointerCancel={() => {
                pointerStartXRef.current = null;
                pointerDeltaXRef.current = 0;
              }}
              className="flex-1 min-h-0 overflow-y-auto"
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentSlide.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-full"
                >
                  {/* Visual Stage: Authentic NITRO App Screen + Directional Arrows */}
                  <div className="lg:col-span-7 p-3.5 sm:p-6 flex flex-col justify-between gap-3.5 bg-[#E6ECF4]/65 dark:bg-[#151822]/45 border-b lg:border-b-0 lg:border-l border-slate-300/55 dark:border-white/[0.07]">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-extrabold text-slate-800 dark:text-slate-100">
                          {currentSlide.screenBadgeAr}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          اضغط على أي سهم (1–3) لرؤية الشرح
                        </span>
                      </div>

                      <OnboardingAppScreenPreview
                        slideId={currentSlide.id}
                        activeHotspotIndex={activeHotspotIndex}
                        hotspots={currentSlide.hotspots}
                        onSelectHotspot={handleSelectHotspot}
                      />
                    </div>

                    {/* Focused Explanation for Selected Arrow */}
                    {activeHotspot && (
                      <div
                        data-testid="onboarding-active-callout"
                        className="rounded-2xl nn-surface-midnight border-purple-500/30 dark:border-[#C084FC]/28 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#7C3AED] to-[#6D28D9] dark:from-[#C084FC] dark:to-[#A855F7] text-white dark:text-[#151822] font-mono tabular-nums text-xs font-black flex items-center justify-center shrink-0">
                              {activeHotspot.number}
                            </span>
                            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-snug">
                              {activeHotspot.titleAr}
                            </h4>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {currentSlide.hotspots.map((h, idx) => (
                              <button
                                key={h.id}
                                type="button"
                                onClick={() => handleSelectHotspot(idx)}
                                aria-label={`شرح السهم ${h.number}`}
                                className={`min-w-[32px] min-h-[32px] rounded-lg font-mono tabular-nums text-xs font-black transition-colors cursor-pointer ${
                                  idx === activeHotspotIndex
                                    ? 'bg-gradient-to-br from-[#7C3AED] to-[#6D28D9] text-white dark:from-[#C084FC] dark:to-[#A855F7] dark:text-[#151822]'
                                    : 'bg-[#E6ECF4] text-slate-600 hover:bg-[#DCE4F0] dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/[0.12]'
                                }`}
                              >
                                {h.number}
                              </button>
                            ))}
                          </div>
                        </div>

                        <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {activeHotspot.detailAr}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Simplified Step-by-Step Guide Pane */}
                  <div className="lg:col-span-5 p-4 sm:p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-xs font-bold text-purple-700 dark:text-[#C084FC]">
                          <span className="font-mono tabular-nums">
                            {currentSlide.chapterNumber}
                          </span>
                          <span aria-hidden="true">/</span>
                          <span>{currentSlide.categoryAr}</span>
                        </div>
                        <h3 className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-snug text-balance">
                          {currentSlide.titleAr}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {currentSlide.subtitleAr}
                        </p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          الخطوات ببساطة
                        </div>

                        <ol className="space-y-2">
                          {currentSlide.steps.map((step, idx) => {
                            const matchesHotspot = idx === activeHotspotIndex;
                            return (
                              <li key={step.number}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectHotspot(idx)}
                                  className={`w-full text-right p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                                    matchesHotspot
                                      ? 'bg-[#EEF2F8] dark:bg-[#202431] border-[#7C3AED]/45 dark:border-[#C084FC]/45 shadow-[4px_4px_10px_rgba(155,168,188,0.34),-3px_-3px_8px_rgba(255,255,255,0.88)] dark:shadow-[4px_4px_12px_rgba(10,12,18,0.65)]'
                                      : 'bg-transparent border-transparent hover:bg-[#EEF2F8]/70 dark:hover:bg-[#202431]/55'
                                  }`}
                                >
                                  <span
                                    className={`w-6 h-6 mt-0.5 rounded-lg font-mono tabular-nums text-[11px] font-black flex items-center justify-center shrink-0 ${
                                      matchesHotspot
                                        ? 'bg-gradient-to-br from-[#7C3AED] to-[#6D28D9] text-white dark:from-[#C084FC] dark:to-[#A855F7] dark:text-[#151822]'
                                        : 'bg-[#E4EBF4] text-[#475569] dark:bg-[#151822] dark:text-slate-300'
                                    }`}
                                  >
                                    {step.number}
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="text-xs sm:text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug">
                                      {step.titleAr}
                                    </div>
                                    <p className="text-[11.5px] sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                      {step.descriptionAr}
                                    </p>
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    </div>

                    {/* Pro Tip Footer Box */}
                    <div className="rounded-xl bg-[#FAF4E8] dark:bg-[#D4B274]/[0.10] border border-amber-300/65 dark:border-[#D4B274]/30 p-3 flex items-start gap-2.5 shadow-[inset_1px_1px_4px_rgba(180,140,60,0.08)]">
                      <Lightbulb className="w-4 h-4 text-amber-600 dark:text-[#E8CFA0] shrink-0 mt-0.5" />
                      <div className="text-[11.5px] sm:text-xs text-[#334155] dark:text-slate-200 leading-relaxed">
                        <span className="font-extrabold text-amber-800 dark:text-[#E8CFA0]">
                          معلومة سريعة:{' '}
                        </span>
                        {currentSlide.proTipAr}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Bottom Navigation Bar */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-slate-300/55 dark:border-white/[0.07] bg-[#EEF2F8]/95 dark:bg-[#202431]/95 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                disabled={isFirstSlide}
                onClick={handlePrev}
                data-testid="onboarding-prev-btn"
                className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isFirstSlide
                    ? 'border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-600 cursor-not-allowed'
                    : 'nn-btn-secondary text-slate-800 dark:text-slate-100 cursor-pointer'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
                <span>السابق</span>
              </button>

              <div className="flex items-center gap-1.5" aria-hidden="true">
                {ONBOARDING_SLIDES.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    tabIndex={-1}
                    onClick={() => handleJumpToSlide(idx)}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === slideIndex
                        ? 'w-7 bg-[#7C3AED] dark:bg-[#C084FC]'
                        : idx < slideIndex
                        ? 'w-2.5 bg-[#7C3AED]/45 dark:bg-[#C084FC]/45'
                        : 'w-2 bg-slate-300/90 dark:bg-white/20'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={handleNext}
                data-testid="onboarding-next-btn"
                className="min-h-[44px] px-5 rounded-xl nn-btn-primary text-xs sm:text-sm font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isLastSlide ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{isFirstTimeWelcome ? 'ابدأ الاستخدام' : 'تم الفهم'}</span>
                  </>
                ) : (
                  <>
                    <span>التالي</span>
                    <ChevronLeft className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
