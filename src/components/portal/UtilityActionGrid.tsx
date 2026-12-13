import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Shield,
  Smartphone,
  Tv,
} from 'lucide-react';
import type { NitroAppItem } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';
import type { PortalSliderImage } from '../../utils/portalMediaLogic';
import { CyberEngineerSignature } from './CyberEngineerSignature';

interface UtilityActionGridProps {
  developerName: string;
  sliderImages?: PortalSliderImage[];
  sliderVisible?: boolean;
  sliderHidden: boolean;
  onToggleSlider: () => void;
  cloudApps?: NitroAppItem[];
}

export function UtilityActionGrid({
  developerName,
  sliderImages = [],
  sliderVisible = true,
  sliderHidden,
  onToggleSlider,
  cloudApps = [],
}: UtilityActionGridProps) {
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  useEffect(() => {
    if (sliderImages.length === 0) {
      setActiveSlideIdx(0);
      return;
    }
    if (activeSlideIdx >= sliderImages.length) {
      setActiveSlideIdx(0);
    }
  }, [sliderImages.length, activeSlideIdx]);

  const showSliderSection = sliderVisible && sliderImages.length > 0;
  const currentSlide = showSliderSection
    ? sliderImages[activeSlideIdx] ?? sliderImages[0]
    : null;

  return (
    <div className="space-y-3 pt-1">
      {showSliderSection && currentSlide && (
        <div
          data-testid="portal-cloud-slider"
          className="rounded-2xl hud-glass-panel p-3.5 overflow-hidden relative"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px hud-top-hairline"
          />
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-[#9CA8C7]">
              مساحة إعلانية ({sliderImages.length} صور)
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                AndroidBridge.haptic('light');
                onToggleSlider();
              }}
              aria-expanded={!sliderHidden}
              className="min-h-[44px] px-3.5 py-1 rounded-xl hud-action-tile text-xs font-bold text-violet-700 dark:text-[#C4B5FD] cursor-pointer"
            >
              {sliderHidden ? 'إظهار' : 'إخفاء'}
            </motion.button>
          </div>
          {!sliderHidden && (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden bg-slate-900/10 dark:bg-white/[0.03] border border-indigo-500/15 dark:border-white/[0.07]">
                <img
                  src={currentSlide.imageUrl}
                  alt={currentSlide.title || 'صورة دعائية'}
                  className="w-full max-h-52 object-cover block"
                />
                {sliderImages.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="الصورة السابقة"
                      onClick={() =>
                        setActiveSlideIdx((prev) =>
                          prev === 0 ? sliderImages.length - 1 : prev - 1
                        )
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/65 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="الصورة التالية"
                      onClick={() =>
                        setActiveSlideIdx((prev) => (prev + 1) % sliderImages.length)
                      }
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/65 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
              {currentSlide.title && (
                <p className="text-[11px] font-bold text-center text-slate-700 dark:text-slate-200">
                  {currentSlide.title}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {cloudApps.length > 0 && (
        <section
          data-testid="portal-cloud-apps-section"
          className="rounded-2xl hud-glass-panel p-3.5 space-y-2.5 overflow-hidden"
        >
          <div className="text-xs font-black text-slate-800 dark:text-white">
            تطبيقات شبكة نيترو المتوفرة للتحميل
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {cloudApps.map((app) => {
              const Icon =
                app.icon === 'tv'
                  ? Tv
                  : app.icon === 'shield'
                  ? Shield
                  : Smartphone;
              return (
                <a
                  key={app.id}
                  href={app.apkFile}
                  target="_blank"
                  rel="noreferrer"
                  data-testid={`cloud-app-download-${app.id}`}
                  onClick={(e) => {
                    AndroidBridge.haptic('light');
                    if (AndroidBridge.hasNativeInterface()) {
                      e.preventDefault();
                      AndroidBridge.openExternalUrl(app.apkFile);
                    }
                  }}
                  className="rounded-xl hud-action-tile p-3 flex items-center justify-between gap-2.5 border border-sky-500/30 dark:border-[#00E5FF]/30"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-lg bg-sky-500/15 dark:bg-[#00E5FF]/15 border border-sky-500/35 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                        {app.name}
                      </div>
                      {app.description && (
                        <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {app.description}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 dark:bg-[#00E5FF]/15 text-[11px] font-black text-sky-700 dark:text-[#00E5FF] shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل</span>
                  </span>
                </a>
              );
            })}
          </div>
        </section>
      )}

      {/* Logo-Free Dynamic Cybernetic Engineer Signature Footer */}
      <motion.footer
        aria-label="توقيع المطور"
        data-testid="developer-signature-footer"
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        className="pt-2 editorial-divider flex items-center justify-center gap-2 sm:gap-3"
      >
        <span
          aria-hidden="true"
          className="block min-w-[12px] flex-1 max-w-[40px] h-px mt-signature-wing-left"
        />

        <CyberEngineerSignature developerName={developerName} />

        <span
          aria-hidden="true"
          className="block min-w-[12px] flex-1 max-w-[40px] h-px mt-signature-wing-right"
        />
      </motion.footer>
    </div>
  );
}
