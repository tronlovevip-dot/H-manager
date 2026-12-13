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
            className="fixed inset-0 bg-slate-950/75 dark:bg-[#02040C]/88 backdrop-blur-md"
          />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-[1040px] max-h-[94dvh] rounded-[26px] bg-white dark:bg-[#090D1A] border border-slate-200/90 dark:border-white/[0.10] shadow-[0_32px_90px_-18px_rgba(2,6,23,0.45)] dark:shadow-[0_36px_96px_-18px_rgba(0,0,0,0.96)] flex flex-col overflow-hidden"
          >
            {/* Top Header Bar */}
            <div className="px-3.5 sm:px-6 py-3 sm:py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0 bg-slate-50/70 dark:bg-white/[0.02]">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 sm:w-10 sm:h-10 mt-0.5 sm:mt-0 rounded-2xl bg-sky-500/12 dark:bg-sky-400/15 border border-sky-500/25 dark:border-sky-400/30 flex items-center justify-center text-sky-700 dark:text-sky-300 shrink-0">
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
                  className="min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.10] flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Chapter Switcher Strip */}
            <div className="px-3.5 sm:px-6 py-2.5 border-b border-slate-200/70 dark:border-white/[0.06] bg-white dark:bg-[#090D1A] shrink-0 overflow-x-auto">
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
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                          : isPassed
                          ? 'bg-slate-100 text-slate-800 hover:bg-slate-200/80 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.10]'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/[0.05]'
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
                  <div className="lg:col-span-7 p-3.5 sm:p-6 flex flex-col justify-between gap-3.5 bg-slate-50/70 dark:bg-[#060913] border-b lg:border-b-0 lg:border-l border-slate-200/80 dark:border-white/[0.08]">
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
                        className="rounded-2xl bg-white dark:bg-[#0E1426] border border-sky-500/30 dark:border-sky-400/30 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="w-7 h-7 rounded-lg bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 font-mono tabular-nums text-xs font-black flex items-center justify-center shrink-0">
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
                                    ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/[0.12]'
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
                        <div className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-sky-400">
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
                                  className={`w-full text-right p-2.5 rounded-xl border transition-colors cursor-pointer flex items-start gap-2.5 ${
                                    matchesHotspot
                                      ? 'bg-sky-50/90 dark:bg-sky-500/10 border-sky-300/80 dark:border-sky-400/35'
                                      : 'bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                                  }`}
                                >
                                  <span
                                    className={`w-6 h-6 mt-0.5 rounded-lg font-mono tabular-nums text-[11px] font-black flex items-center justify-center shrink-0 ${
                                      matchesHotspot
                                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950'
                                        : 'bg-slate-100 text-slate-700 dark:bg-white/[0.08] dark:text-slate-300'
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
                    <div className="rounded-xl bg-amber-50/80 dark:bg-amber-500/[0.08] border border-amber-200/90 dark:border-amber-400/25 p-3 flex items-start gap-2.5">
                      <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                      <div className="text-[11.5px] sm:text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        <span className="font-extrabold text-amber-800 dark:text-amber-200">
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
            <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#090D1A] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                disabled={isFirstSlide}
                onClick={handlePrev}
                data-testid="onboarding-prev-btn"
                className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isFirstSlide
                    ? 'border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-600 cursor-not-allowed'
                    : 'border-slate-300 dark:border-white/[0.14] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer'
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
                        ? 'w-7 bg-sky-600 dark:bg-sky-400'
                        : idx < slideIndex
                        ? 'w-2.5 bg-sky-600/45 dark:bg-sky-400/45'
                        : 'w-2 bg-slate-300 dark:bg-white/20'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={handleNext}
                data-testid="onboarding-next-btn"
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs sm:text-sm font-black inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
