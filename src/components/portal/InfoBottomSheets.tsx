import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeDollarSign,
  Check,
  Clock,
  Info,
  MapPin,
  Search,
  Shield,
  Tag,
  Wifi,
  X,
} from 'lucide-react';
import type { HotspotConfig } from '../../types/hotspot';
import { AndroidBridge } from '../../utils/androidBridge';

export type BottomSheetKind = 'price' | 'sell-point' | 'info' | null;

interface InfoBottomSheetsProps {
  activeSheet: BottomSheetKind;
  config: HotspotConfig;
  onClose: () => void;
}

export function InfoBottomSheets({
  activeSheet,
  config,
  onClose,
}: InfoBottomSheetsProps) {
  const [salesQuery, setSalesQuery] = useState('');
  const [copiedPoint, setCopiedPoint] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSheet) return;
    setSalesQuery('');
    setCopiedPoint(null);

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSheet, onClose]);

  const filteredSalesPoints = config.salesPoints.filter((point) =>
    salesQuery.trim()
      ? point.toLowerCase().includes(salesQuery.trim().toLowerCase())
      : true
  );

  async function handleCopyPoint(point: string) {
    AndroidBridge.haptic('light');
    setCopiedPoint(point);
    try {
      await navigator.clipboard?.writeText(point);
    } catch {
      // Clipboard may be unavailable inside restricted WebViews
    }
    window.setTimeout(() => {
      setCopiedPoint((curr) => (curr === point ? null : curr));
    }, 1800);
  }

  return (
    <AnimatePresence>
      {activeSheet && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={
            activeSheet === 'price'
              ? 'أسعار الكروت'
              : activeSheet === 'sell-point'
                ? 'أماكن البيع'
                : 'معلومات الشبكة'
          }
          data-testid={`bottom-sheet-${activeSheet}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-[#050712]/84 backdrop-blur-md p-0 sm:p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.5 }}
            transition={{ type: 'spring', stiffness: 390, damping: 32 }}
            className="w-full sm:max-w-lg rounded-t-[26px] sm:rounded-[26px] hud-glass-panel p-5 space-y-4 safe-area-bottom max-h-[88dvh] flex flex-col overflow-hidden"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px hud-top-hairline"
            />
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto shrink-0 sm:hidden" />

            <div className="pb-3 border-b border-indigo-500/15 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-violet-500/16 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center justify-center shrink-0">
                  {activeSheet === 'price' ? (
                    <BadgeDollarSign className="w-5 h-5 text-violet-600 dark:text-[#E9D5FF]" />
                  ) : activeSheet === 'sell-point' ? (
                    <MapPin className="w-5 h-5 text-blue-600 dark:text-[#93C5FD]" />
                  ) : (
                    <Info className="w-5 h-5 text-violet-600 dark:text-[#E9D5FF]" />
                  )}
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-black text-slate-900 dark:text-white truncate">
                    {activeSheet === 'price'
                      ? 'أسعار الكروت'
                      : activeSheet === 'sell-point'
                        ? 'أماكن البيع'
                        : 'معلومات الشبكة'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9CA8C7] truncate">
                    {activeSheet === 'price'
                      ? 'اختر الباقة المناسبة لاستخدامك'
                      : activeSheet === 'sell-point'
                        ? `${config.salesPoints.length} نقطة بيع متاحة`
                        : config.networkBannerTitle}
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                aria-label="إغلاق النافذة"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onClose();
                }}
                className="min-w-[44px] min-h-[44px] rounded-xl hud-action-tile flex items-center justify-center text-violet-600 dark:text-[#E9D5FF] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>

            {activeSheet === 'price' && (
              <div className="space-y-3 overflow-y-auto pr-0.5 flex-1">
                <div className="space-y-2.5">
                  {config.packages.map((pkg, idx) => (
                    <div
                      key={`${pkg.title}-${idx}`}
                      className="rounded-2xl hud-subpanel p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {pkg.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9CA8C7] mt-1">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-violet-600 dark:text-[#C4B5FD]" />
                            {pkg.time}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{pkg.size}</span>
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="text-base font-black text-violet-700 dark:text-[#E9D5FF] tabular-nums">
                          {pkg.price}
                        </div>
                        <div className="text-[11px] font-semibold text-blue-600 dark:text-[#93C5FD]">
                          {pkg.speed}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {config.offers && (
                  <div className="rounded-2xl bg-violet-500/12 border border-violet-500/35 p-3.5 text-center space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-violet-700 dark:text-[#E9D5FF]">
                      <Tag className="w-3.5 h-3.5" />
                      <span>عروض خاصة</span>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                      {config.offers}
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeSheet === 'sell-point' && (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="relative shrink-0">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={salesQuery}
                    onChange={(e) => setSalesQuery(e.target.value)}
                    placeholder="ابحث عن اسم البقالة أو المنطقة..."
                    className="w-full min-h-[48px] pr-10 pl-3 rounded-xl hud-input-chassis text-[16px] text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>

                <div className="rounded-2xl hud-subpanel divide-y divide-slate-200/70 dark:divide-white/[0.07] overflow-y-auto flex-1">
                  {filteredSalesPoints.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-[#9CA8C7]">
                      لا توجد نقاط بيع مطابقة للبحث
                    </div>
                  ) : (
                    filteredSalesPoints.map((point, idx) => (
                      <button
                        key={`${point}-${idx}`}
                        type="button"
                        onClick={() => handleCopyPoint(point)}
                        className="w-full min-h-[52px] px-3.5 py-3 text-right text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-violet-500/[0.10] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="leading-snug">{point}</span>
                        {copiedPoint === point && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-[#E9D5FF] shrink-0">
                            <Check className="w-3.5 h-3.5" />
                            <span>تم النسخ</span>
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeSheet === 'info' && (
              <div className="space-y-3 overflow-y-auto pr-0.5 flex-1">
                <div className="rounded-2xl hud-subpanel p-4 space-y-3">
                  <h3 className="text-base font-extrabold text-violet-700 dark:text-[#E9D5FF]">
                    نبذة عن {config.networkBannerTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {config.textSlider1}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div className="rounded-xl hud-action-tile hud-action-tile-blue p-3 text-center">
                      <Wifi className="w-5 h-5 text-blue-600 dark:text-[#93C5FD] mx-auto mb-1" />
                      <div className="text-xs font-bold text-slate-800 dark:text-white">
                        سرعة فائقة 5G
                      </div>
                    </div>
                    <div className="rounded-xl hud-action-tile p-3 text-center">
                      <Shield className="w-5 h-5 text-violet-600 dark:text-[#E9D5FF] mx-auto mb-1" />
                      <div className="text-xs font-bold text-slate-800 dark:text-white">
                        حماية كاملة
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl hud-subpanel p-4 space-y-2">
                  <h3 className="text-base font-extrabold text-blue-600 dark:text-[#93C5FD]">
                    ملاحظات مهمة
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {config.note.map((n, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-violet-600 dark:text-[#C084FC] font-bold">·</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
