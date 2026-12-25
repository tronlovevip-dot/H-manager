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
          data-noir-scope="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-[#04060B]/84 backdrop-blur-md nitro-safe-modal p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ scale: 0.96, y: 14, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 14, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 390, damping: 32 }}
            className="relative w-full max-w-lg rounded-[26px] nn-surface-floating p-5 space-y-4 max-h-[88dvh] flex flex-col overflow-hidden"
          >
            <span
              aria-hidden="true"
              className={activeSheet === 'price' ? 'nn-hairline-top-gold' : 'nn-hairline-top-cyan'}
            />

            <div className="pb-3.5 border-b border-slate-200/80 dark:border-[#9CA7B8]/14 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                    activeSheet === 'price'
                      ? 'bg-[#D4B274]/14 border-[#D4B274]/38 text-[#9E7835] dark:text-[#E8C98F]'
                      : 'bg-[#00D9F5]/12 border-[#00D9F5]/35 text-sky-700 dark:text-[#00D9F5]'
                  }`}
                >
                  {activeSheet === 'price' ? (
                    <BadgeDollarSign className="w-5 h-5" />
                  ) : activeSheet === 'sell-point' ? (
                    <MapPin className="w-5 h-5" />
                  ) : (
                    <Info className="w-5 h-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="nn-eyebrow text-[9.5px]">
                    {activeSheet === 'price'
                      ? 'NITRO TARIFFS'
                      : activeSheet === 'sell-point'
                        ? 'DISTRIBUTION NETWORK'
                        : 'NETWORK BRIEF'}
                  </div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-[#F6F8FC] truncate">
                    {activeSheet === 'price'
                      ? 'أسعار الكروت'
                      : activeSheet === 'sell-point'
                        ? 'أماكن البيع'
                        : 'معلومات الشبكة'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9AA3B5] truncate">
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
                className="min-w-[44px] min-h-[44px] rounded-xl nn-header-chip flex items-center justify-center text-slate-700 dark:text-[#D5DCE8] cursor-pointer shrink-0"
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
                      className="rounded-2xl nn-surface-midnight p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-[#F6F8FC] truncate">
                          {pkg.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9AA3B5] mt-1">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[#B68D40] dark:text-[#D4B274]" />
                            {pkg.time}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{pkg.size}</span>
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="text-base font-black text-[#9E7835] dark:text-[#E8C98F] tabular-nums">
                          {pkg.price}
                        </div>
                        <div className="text-[11px] font-bold text-sky-700 dark:text-[#00D9F5]">
                          {pkg.speed}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {config.offers && (
                  <div className="rounded-2xl bg-[#D4B274]/10 border border-[#D4B274]/30 p-3.5 text-center space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#9E7835] dark:text-[#E8C98F]">
                      <Tag className="w-3.5 h-3.5" />
                      <span>عروض خاصة</span>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-[#D5DCE8] leading-relaxed">
                      {config.offers}
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeSheet === 'sell-point' && (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="relative shrink-0">
                  <Search className="w-4 h-4 text-slate-400 dark:text-[#7E8799] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={salesQuery}
                    onChange={(e) => setSalesQuery(e.target.value)}
                    placeholder="ابحث عن اسم البقالة أو المنطقة..."
                    className="w-full min-h-[48px] pr-10 pl-3 rounded-xl nn-input-shell text-[16px] text-slate-900 dark:text-[#F6F8FC] focus:outline-none"
                  />
                </div>

                <div className="rounded-2xl nn-surface-midnight divide-y divide-slate-200/70 dark:divide-[#9CA7B8]/10 overflow-y-auto flex-1">
                  {filteredSalesPoints.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-[#9AA3B5]">
                      لا توجد نقاط بيع مطابقة للبحث
                    </div>
                  ) : (
                    filteredSalesPoints.map((point, idx) => (
                      <button
                        key={`${point}-${idx}`}
                        type="button"
                        onClick={() => handleCopyPoint(point)}
                        className="w-full min-h-[52px] px-3.5 py-3 text-right text-sm font-semibold text-slate-800 dark:text-[#E5EBF5] hover:bg-[#00D9F5]/[0.07] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="leading-snug">{point}</span>
                        {copiedPoint === point && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-[#2FE3A7] shrink-0">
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
                <div className="rounded-2xl nn-surface-midnight p-4 space-y-3">
                  <h3 className="text-base font-extrabold text-[#9E7835] dark:text-[#E8C98F]">
                    نبذة عن {config.networkBannerTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-[#B9C2D3] leading-relaxed">
                    {config.textSlider1}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div className="rounded-xl nn-header-chip p-3 text-center">
                      <Wifi className="w-5 h-5 text-sky-600 dark:text-[#00D9F5] mx-auto mb-1" />
                      <div className="text-xs font-bold text-slate-800 dark:text-[#F6F8FC]">
                        سرعة فائقة 5G
                      </div>
                    </div>
                    <div className="rounded-xl nn-header-chip p-3 text-center">
                      <Shield className="w-5 h-5 text-[#9E7835] dark:text-[#E8C98F] mx-auto mb-1" />
                      <div className="text-xs font-bold text-slate-800 dark:text-[#F6F8FC]">
                        حماية كاملة
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl nn-surface-midnight p-4 space-y-2">
                  <h3 className="text-base font-extrabold text-sky-700 dark:text-[#00D9F5]">
                    ملاحظات مهمة
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-600 dark:text-[#B9C2D3] leading-relaxed">
                    {config.note.map((n, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-[#B68D40] dark:text-[#D4B274] font-bold">·</span>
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
