import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  BadgeDollarSign,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Layers,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { DEFAULT_HOTSPOT_CONFIG } from '../../../data/defaultConfig';
import type { HotspotConfig, PackageItem } from '../../../types/hotspot';
import { AndroidBridge } from '../../../utils/androidBridge';
import {
  DROPDOWN_CONTENT_LIMITS,
  extractDropdownContentFromConfig,
  moveArrayItem,
  sanitizeDropdownContent,
  validateDropdownContent,
  type PortalDropdownContentConfig,
} from '../../../utils/dropdownContentLogic';

type DropdownEditorSubTab = 'prices' | 'sales' | 'network';

interface AdminDropdownContentSectionProps {
  config: HotspotConfig;
  onSaveDropdownContent: (nextContent: PortalDropdownContentConfig) => Promise<void>;
}

export function AdminDropdownContentSection({
  config,
  onSaveDropdownContent,
}: AdminDropdownContentSectionProps) {
  const initialExtracted = useMemo(
    () => extractDropdownContentFromConfig(config),
    [config]
  );

  const [subTab, setSubTab] = useState<DropdownEditorSubTab>('prices');
  const [draft, setDraft] = useState<PortalDropdownContentConfig>(initialExtracted);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [salesFilter, setSalesFilter] = useState('');
  const [newSalesPoint, setNewSalesPoint] = useState('');
  const [newNote, setNewNote] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isDirty) {
      setDraft(initialExtracted);
    }
  }, [initialExtracted, isDirty]);

  function updateDraft(
    updater: (prev: PortalDropdownContentConfig) => PortalDropdownContentConfig
  ) {
    setIsDirty(true);
    setStatusNotice(null);
    setDraft((prev) => updater(prev));
  }

  function updatePackageField(
    index: number,
    field: keyof PackageItem,
    value: string
  ) {
    updateDraft((prev) => ({
      ...prev,
      packages: prev.packages.map((pkg, idx) =>
        idx === index ? { ...pkg, [field]: value } : pkg
      ),
    }));
  }

  function handleAddPackage() {
    if (draft.packages.length >= DROPDOWN_CONTENT_LIMITS.maxPackages) {
      setStatusNotice({
        type: 'error',
        text: `الحد الأقصى للباقات هو ${DROPDOWN_CONTENT_LIMITS.maxPackages} باقة.`,
      });
      return;
    }
    AndroidBridge.haptic('light');
    updateDraft((prev) => ({
      ...prev,
      packages: [
        ...prev.packages,
        {
          title: `باقة جديدة ${prev.packages.length + 1}`,
          time: '24 ساعة',
          size: '1 جيجا',
          speed: 'اختيارية',
          price: '500 ريال',
        },
      ],
    }));
  }

  function handleDeletePackage(index: number) {
    if (draft.packages.length <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'يجب الإبقاء على باقة واحدة على الأقل داخل أسعار الكروت.',
      });
      return;
    }
    AndroidBridge.haptic('light');
    updateDraft((prev) => ({
      ...prev,
      packages: prev.packages.filter((_, idx) => idx !== index),
    }));
  }

  function handleAddSalesPoint() {
    const cleaned = newSalesPoint.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxSalesPointLen);
    if (!cleaned) return;
    if (draft.salesPoints.length >= DROPDOWN_CONTENT_LIMITS.maxSalesPoints) {
      setStatusNotice({
        type: 'error',
        text: `الحد الأقصى لنقاط البيع هو ${DROPDOWN_CONTENT_LIMITS.maxSalesPoints} نقطة.`,
      });
      return;
    }
    AndroidBridge.haptic('light');
    setNewSalesPoint('');
    updateDraft((prev) => ({
      ...prev,
      salesPoints: [...prev.salesPoints, cleaned],
    }));
  }

  function handleAddNote() {
    const cleaned = newNote.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxNoteLen);
    if (!cleaned) return;
    if (draft.note.length >= DROPDOWN_CONTENT_LIMITS.maxNotes) {
      setStatusNotice({
        type: 'error',
        text: `الحد الأقصى للملاحظات هو ${DROPDOWN_CONTENT_LIMITS.maxNotes} ملاحظة.`,
      });
      return;
    }
    AndroidBridge.haptic('light');
    setNewNote('');
    updateDraft((prev) => ({
      ...prev,
      note: [...prev.note, cleaned],
    }));
  }

  async function handleSave() {
    if (isSaving) return;
    const sanitized = sanitizeDropdownContent(draft, initialExtracted);
    const validation = validateDropdownContent(sanitized);
    if (!validation.valid) {
      AndroidBridge.haptic('error');
      setStatusNotice({
        type: 'error',
        text: validation.errorAr || 'يرجى مراجعة الحقول قبل الحفظ.',
      });
      return;
    }
    setIsSaving(true);
    setStatusNotice(null);
    try {
      await onSaveDropdownContent(sanitized);
      setDraft(sanitized);
      setIsDirty(false);
      AndroidBridge.haptic('success');
      setStatusNotice({
        type: 'success',
        text: 'تم حفظ تعديلات القائمة المنسدلة وتطبيقها على البوابة والسحابة.',
      });
    } catch (err) {
      AndroidBridge.haptic('error');
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'تعذر حفظ التعديلات على السحابة.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleConfirmResetDefaults() {
    setConfirmResetOpen(false);
    const defaults = extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
    setIsSaving(true);
    setStatusNotice(null);
    try {
      await onSaveDropdownContent(defaults);
      setDraft(defaults);
      setIsDirty(false);
      AndroidBridge.haptic('success');
      setStatusNotice({
        type: 'success',
        text: 'تمت استعادة البيانات الافتراضية للقائمة المنسدلة ومزامنتها.',
      });
    } catch (err) {
      AndroidBridge.haptic('error');
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'تعذر استعادة الإعدادات الافتراضية.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  const filteredSalesEntries = useMemo(() => {
    const q = salesFilter.trim().toLowerCase();
    return draft.salesPoints
      .map((point, index) => ({ point, index }))
      .filter(({ point }) => (!q ? true : point.toLowerCase().includes(q)));
  }, [draft.salesPoints, salesFilter]);

  return (
    <div className="space-y-4" data-testid="admin-dropdown-content-section">
      {/* Section Header & Actions */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-rose-500/12 dark:bg-rose-500/18 border border-rose-500/35 dark:border-rose-400/40 flex items-center justify-center text-rose-700 dark:text-rose-300 shrink-0">
              <Layers className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                تحرير نوافذ القائمة المنسدلة
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                عدّل أسعار الكروت، العروض، أماكن البيع، وبيانات الشبكة والتواصل للكتابة فوق البيانات الحالية فوراً.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              data-testid="dropdown-reset-defaults-btn"
              disabled={isSaving}
              onClick={() => {
                AndroidBridge.haptic('light');
                setConfirmResetOpen(true);
              }}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-slate-300/80 dark:border-white/[0.12] text-xs font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة الافتراضي</span>
            </button>

            <button
              type="button"
              data-testid="dropdown-save-btn"
              disabled={isSaving}
              onClick={() => void handleSave()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-l from-sky-600 to-violet-600 hover:from-sky-500 hover:to-violet-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-[0_8px_20px_-6px_rgba(37,99,235,0.5)] disabled:opacity-60 transition-all"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'جارٍ الحفظ...' : isDirty ? 'حفظ التعديلات *' : 'حفظ التعديلات'}</span>
            </button>
          </div>
        </div>

        {/* Unboxed Tabular Summary */}
        <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-600 dark:text-[#9CA8C7]">
          <span>
            الباقات: <strong className="font-mono font-black text-slate-900 dark:text-white tabular-nums">{draft.packages.length}</strong>
          </span>
          <span>
            أماكن البيع: <strong className="font-mono font-black text-slate-900 dark:text-white tabular-nums">{draft.salesPoints.length}</strong>
          </span>
          <span>
            الملاحظات: <strong className="font-mono font-black text-slate-900 dark:text-white tabular-nums">{draft.note.length}</strong>
          </span>
          {isDirty && (
            <span className="font-extrabold text-amber-700 dark:text-amber-300">
              توجد تعديلات غير محفوظة
            </span>
          )}
        </div>

        {statusNotice && (
          <div
            role="status"
            data-testid="dropdown-editor-status"
            className={`rounded-xl px-3 py-2.5 text-xs font-bold flex items-center gap-2 ${
              statusNotice.type === 'success'
                ? 'bg-emerald-500/12 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-500/12 border border-rose-500/35 text-rose-800 dark:text-rose-200'
            }`}
          >
            {statusNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusNotice.text}</span>
          </div>
        )}
      </div>

      {/* 3 Sub-Tabs Matching the 3 Dropdown Windows */}
      <div
        role="tablist"
        aria-label="نوافذ القائمة المنسدلة"
        className="grid grid-cols-3 gap-1.5 sm:gap-2"
      >
        {(
          [
            {
              id: 'prices' as const,
              label: 'أسعار الكروت',
              count: draft.packages.length,
              Icon: BadgeDollarSign,
            },
            {
              id: 'sales' as const,
              label: 'أماكن البيع',
              count: draft.salesPoints.length,
              Icon: MapPin,
            },
            {
              id: 'network' as const,
              label: 'الشبكة والتواصل',
              count: draft.note.length,
              Icon: Info,
            },
          ] as const
        ).map(({ id, label, count, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`dropdown-subtab-${id}`}
              onClick={() => {
                AndroidBridge.haptic('light');
                setSubTab(id);
              }}
              className={`min-h-[54px] sm:min-h-[48px] px-1.5 sm:px-2.5 py-2 rounded-2xl border text-[10.5px] sm:text-xs font-black flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer transition-all ${
                active
                  ? 'bg-gradient-to-l from-sky-500/18 to-violet-500/18 dark:from-[#00E5FF]/18 dark:to-[#8B5CF6]/22 border-sky-500/50 dark:border-[#00E5FF]/55 text-slate-900 dark:text-white shadow-sm'
                  : 'hud-subpanel text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-1 shrink-0">
                <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="sm:hidden font-mono text-[10px] opacity-85 tabular-nums">({count})</span>
              </span>
              <span className="whitespace-nowrap leading-tight">{label}</span>
              <span className="hidden sm:inline font-mono text-[10px] opacity-80 tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab 1: Card Packages & Offers */}
      {subTab === 'prices' && (
        <motion.div
          key="prices"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3"
          data-testid="dropdown-panel-prices"
        >
          <div className="rounded-[20px] hud-glass-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  قائمة الكروت والباقات
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#9CA8C7]">
                  تُحدّث تلقائياً في نافذة أسعار الكروت وجدول شرائح بطائق نيترو
                </p>
              </div>
              <button
                type="button"
                data-testid="dropdown-add-package-btn"
                onClick={handleAddPackage}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/14 hover:bg-emerald-500/22 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة باقة</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {draft.packages.map((pkg, idx) => (
                <div
                  key={idx}
                  data-testid={`dropdown-package-row-${idx}`}
                  className="rounded-2xl hud-subpanel p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black font-mono text-sky-700 dark:text-[#00E5FF] tabular-nums">
                      باقة #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="تحريك لأعلى"
                        disabled={idx === 0}
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            packages: moveArrayItem(prev.packages, idx, 'up'),
                          }))
                        }
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="تحريك لأسفل"
                        disabled={idx === draft.packages.length - 1}
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            packages: moveArrayItem(prev.packages, idx, 'down'),
                          }))
                        }
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="حذف الباقة"
                        data-testid={`dropdown-delete-package-${idx}`}
                        onClick={() => handleDeletePackage(idx)}
                        className="w-8 h-8 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="space-y-1 block">
                      <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                        اسم الباقة
                      </span>
                      <input
                        type="text"
                        data-testid={`dropdown-pkg-title-${idx}`}
                        value={pkg.title}
                        onChange={(e) => updatePackageField(idx, 'title', e.target.value)}
                        placeholder="مثال: باقة ( 2 ) أيام"
                        className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-bold text-slate-900 dark:text-white focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                        السعر
                      </span>
                      <input
                        type="text"
                        data-testid={`dropdown-pkg-price-${idx}`}
                        value={pkg.price}
                        onChange={(e) => updatePackageField(idx, 'price', e.target.value)}
                        placeholder="مثال: 200 ريال"
                        className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-black text-violet-700 dark:text-[#E9D5FF] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                        الرصيد / الحجم
                      </span>
                      <input
                        type="text"
                        data-testid={`dropdown-pkg-size-${idx}`}
                        value={pkg.size}
                        onChange={(e) => updatePackageField(idx, 'size', e.target.value)}
                        placeholder="مثال: 700 ميجا"
                        className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          الوقت / الصلاحية
                        </span>
                        <input
                          type="text"
                          data-testid={`dropdown-pkg-time-${idx}`}
                          value={pkg.time}
                          onChange={(e) => updatePackageField(idx, 'time', e.target.value)}
                          placeholder="7 ساعات"
                          className="w-full min-h-[42px] px-2.5 rounded-xl hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          السرعة
                        </span>
                        <input
                          type="text"
                          data-testid={`dropdown-pkg-speed-${idx}`}
                          value={pkg.speed}
                          onChange={(e) => updatePackageField(idx, 'speed', e.target.value)}
                          placeholder="اختيارية"
                          className="w-full min-h-[42px] px-2.5 rounded-xl hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[20px] hud-glass-panel p-4 space-y-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-black text-slate-900 dark:text-white block">
                نص العرض الخاص (أسفل أسعار الكروت)
              </span>
              <textarea
                rows={3}
                data-testid="dropdown-offers-input"
                value={draft.offers}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, offers: e.target.value }))
                }
                placeholder="اتركه فارغاً لإخفاء صندوق العروض الخاصة..."
                className="w-full p-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white leading-relaxed focus:outline-none"
              />
            </label>
          </div>
        </motion.div>
      )}

      {/* Sub-Tab 2: Sales Points */}
      {subTab === 'sales' && (
        <motion.div
          key="sales"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[20px] hud-glass-panel p-4 space-y-3"
          data-testid="dropdown-panel-sales"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              data-testid="dropdown-new-salespoint-input"
              value={newSalesPoint}
              onChange={(e) => setNewSalesPoint(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddSalesPoint();
                }
              }}
              placeholder="اكتب اسم نقطة البيع الجديدة (مثال: بقالة الوفاء - الشارع العام)..."
              className="flex-1 min-h-[44px] px-3 rounded-xl hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="button"
              data-testid="dropdown-add-salespoint-btn"
              onClick={handleAddSalesPoint}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-500/14 hover:bg-emerald-500/22 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة نقطة</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={salesFilter}
              onChange={(e) => setSalesFilter(e.target.value)}
              placeholder="تصفية نقاط البيع الحالية لتعديلها بسرعة..."
              className="w-full min-h-[42px] pr-9 pl-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white focus:outline-none"
            />
          </div>

          <div className="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
            {filteredSalesEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-[#9CA8C7]">
                لا توجد نقاط بيع مطابقة
              </div>
            ) : (
              filteredSalesEntries.map(({ point, index }) => (
                <div
                  key={index}
                  className="rounded-xl hud-subpanel p-2.5 flex items-center gap-2"
                >
                  <span className="w-7 h-7 rounded-lg bg-blue-500/12 text-blue-700 dark:text-[#93C5FD] text-[10.5px] font-mono font-black flex items-center justify-center shrink-0 tabular-nums">
                    {index + 1}
                  </span>
                  <input
                    type="text"
                    data-testid={`dropdown-salespoint-input-${index}`}
                    value={point}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateDraft((prev) => ({
                        ...prev,
                        salesPoints: prev.salesPoints.map((item, idx) =>
                          idx === index ? val : item
                        ),
                      }));
                    }}
                    className="flex-1 min-h-[38px] px-2.5 rounded-lg hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="تحريك نقطة البيع لأعلى"
                    disabled={index === 0}
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        salesPoints: moveArrayItem(prev.salesPoints, index, 'up'),
                      }))
                    }
                    className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer shrink-0"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="تحريك نقطة البيع لأسفل"
                    disabled={index === draft.salesPoints.length - 1}
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        salesPoints: moveArrayItem(prev.salesPoints, index, 'down'),
                      }))
                    }
                    className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer shrink-0"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="حذف نقطة البيع"
                    data-testid={`dropdown-delete-salespoint-${index}`}
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        salesPoints: prev.salesPoints.filter((_, idx) => idx !== index),
                      }))
                    }
                    className="w-8 h-8 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </motion.div>
      )}

      {/* Sub-Tab 3: Network Info, Contact & Notes */}
      {subTab === 'network' && (
        <motion.div
          key="network"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3"
          data-testid="dropdown-panel-network"
        >
          <div className="rounded-[20px] hud-glass-panel p-4 space-y-3">
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              هوية الشبكة وروابط التواصل
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  عنوان الشبكة في نافذة المعلومات
                </span>
                <input
                  type="text"
                  data-testid="dropdown-banner-title-input"
                  value={draft.networkBannerTitle}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      networkBannerTitle: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-bold text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  بوابة الهوتسبوت (Login Endpoint)
                </span>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="dropdown-login-endpoint-input"
                  value={draft.loginEndpoint}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      loginEndpoint: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-mono text-left text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  رقم واتساب الدعم (بدون +)
                </span>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="dropdown-whatsapp-input"
                  value={draft.whatsappNumber}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      whatsappNumber: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-mono text-left text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  رقم الاتصال المباشر
                </span>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="dropdown-phone-input"
                  value={draft.phoneNumber}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      phoneNumber: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-mono text-left text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block sm:col-span-2">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  رقم رسائل SMS / الأعطال
                </span>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.smsErrorNumber}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      smsErrorNumber: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl hud-input-chassis text-xs font-mono text-left text-slate-900 dark:text-white focus:outline-none"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                نبذة تعريفية عن الشبكة
              </span>
              <textarea
                rows={3}
                data-testid="dropdown-network-summary-input"
                value={draft.textSlider1}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    textSlider1: e.target.value,
                  }))
                }
                className="w-full p-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white leading-relaxed focus:outline-none"
              />
            </label>
          </div>

          <div className="rounded-[20px] hud-glass-panel p-4 space-y-3">
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              إرشادات وملاحظات الشبكة
            </h4>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                data-testid="dropdown-new-note-input"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddNote();
                  }
                }}
                placeholder="أضف ملاحظة أو تنبيهاً جديداً للمشتركين..."
                className="flex-1 min-h-[44px] px-3 rounded-xl hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                data-testid="dropdown-add-note-btn"
                onClick={handleAddNote}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-500/14 hover:bg-emerald-500/22 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة ملاحظة</span>
              </button>
            </div>

            <div className="space-y-2">
              {draft.note.map((noteItem, idx) => (
                <div
                  key={idx}
                  className="rounded-xl hud-subpanel p-2.5 flex items-center gap-2"
                >
                  <span className="w-6 h-6 rounded-lg bg-violet-500/12 text-violet-700 dark:text-[#C4B5FD] text-[10px] font-mono font-black flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    data-testid={`dropdown-note-input-${idx}`}
                    value={noteItem}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateDraft((prev) => ({
                        ...prev,
                        note: prev.note.map((item, nIdx) =>
                          nIdx === idx ? val : item
                        ),
                      }));
                    }}
                    className="flex-1 min-h-[38px] px-2.5 rounded-lg hud-input-chassis text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="حذف الملاحظة"
                    data-testid={`dropdown-delete-note-${idx}`}
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        note: prev.note.filter((_, nIdx) => nIdx !== idx),
                      }))
                    }
                    className="w-8 h-8 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* Confirmation Dialog for Resetting Defaults */}
      {confirmResetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد استعادة البيانات الافتراضية"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-[#030510]/80 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmResetOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-[24px] hud-glass-panel p-5 space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-amber-500/14 border border-amber-500/35 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                <RotateCcw className="w-5 h-5" />
              </span>
              <div className="space-y-1">
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  استعادة البيانات الافتراضية للقائمة المنسدلة؟
                </h4>
                <p className="text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                  سيتم استبدال الأسعار وأماكن البيع ومعلومات الشبكة الحالية بالقيم الافتراضية على المحلي والسحابة.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[42px] px-4 rounded-xl hud-subpanel text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="dropdown-confirm-reset-btn"
                onClick={() => void handleConfirmResetDefaults()}
                className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
              >
                تأكيد الاستعادة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
