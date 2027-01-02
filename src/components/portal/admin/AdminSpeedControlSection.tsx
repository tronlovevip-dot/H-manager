import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Gauge,
  Info,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import { DEFAULT_HOTSPOT_CONFIG } from '../../../data/defaultConfig';
import type { HotspotConfig, SpeedOption } from '../../../types/hotspot';
import { AndroidBridge } from '../../../utils/androidBridge';
import {
  DROPDOWN_CONTENT_LIMITS,
  extractDropdownContentFromConfig,
  moveArrayItem,
  sanitizeDropdownContent,
  sanitizeSpeedOptions,
  validateDropdownContent,
  type PortalDropdownContentConfig,
} from '../../../utils/dropdownContentLogic';

interface AdminSpeedControlSectionProps {
  config: HotspotConfig;
  onSaveDropdownContent: (nextContent: PortalDropdownContentConfig) => Promise<void>;
}

export function AdminSpeedControlSection({
  config,
  onSaveDropdownContent,
}: AdminSpeedControlSectionProps) {
  const initialSpeeds = useMemo(
    () => sanitizeSpeedOptions(config.speedOptions),
    [config.speedOptions]
  );

  const [draftSpeeds, setDraftSpeeds] = useState<SpeedOption[]>(initialSpeeds);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isDirty) {
      setDraftSpeeds(initialSpeeds);
    }
  }, [initialSpeeds, isDirty]);

  const visibleCount = useMemo(
    () => draftSpeeds.filter((opt) => opt.visible).length,
    [draftSpeeds]
  );

  function updateDraft(updater: (prev: SpeedOption[]) => SpeedOption[]) {
    setIsDirty(true);
    setStatusNotice(null);
    setDraftSpeeds((prev) => updater(prev));
  }

  function handleFieldChange(
    index: number,
    field: 'name' | 'value',
    nextVal: string
  ) {
    const limit =
      field === 'name'
        ? DROPDOWN_CONTENT_LIMITS.maxSpeedNameLen
        : DROPDOWN_CONTENT_LIMITS.maxSpeedValueLen;
    updateDraft((prev) =>
      prev.map((opt, idx) =>
        idx === index ? { ...opt, [field]: nextVal.slice(0, limit) } : opt
      )
    );
  }

  function handleToggleVisible(index: number) {
    const target = draftSpeeds[index];
    if (!target) return;
    if (target.visible && visibleCount <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'يجب أن تبقى سرعة واحدة على الأقل ظاهرة للمشتركين.',
      });
      return;
    }
    AndroidBridge.haptic('light');
    updateDraft((prev) => {
      const next = prev.map((opt, idx) =>
        idx === index ? { ...opt, visible: !opt.visible } : opt
      );
      // If we hid the default option, promote the first remaining visible option
      const hasVisibleDefault = next.some((opt) => opt.default && opt.visible);
      if (!hasVisibleDefault) {
        const firstVisibleIdx = next.findIndex((opt) => opt.visible);
        if (firstVisibleIdx >= 0) {
          return next.map((opt, idx) => ({
            ...opt,
            default: idx === firstVisibleIdx,
          }));
        }
      }
      return next;
    });
  }

  function handleSetDefault(index: number) {
    AndroidBridge.haptic('light');
    updateDraft((prev) =>
      prev.map((opt, idx) => ({
        ...opt,
        visible: idx === index ? true : opt.visible,
        default: idx === index,
      }))
    );
  }

  function handleMove(index: number, direction: 'up' | 'down') {
    AndroidBridge.haptic('light');
    updateDraft((prev) => moveArrayItem(prev, index, direction));
  }

  function handleDelete(index: number) {
    const target = draftSpeeds[index];
    if (!target) return;
    if (draftSpeeds.length <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'يجب الإبقاء على سرعة واحدة على الأقل.',
      });
      return;
    }
    if (target.visible && visibleCount <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'لا يمكن حذف آخر سرعة ظاهرة للمشتركين.',
      });
      return;
    }
    AndroidBridge.haptic('light');
    updateDraft((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (!next.some((opt) => opt.default && opt.visible)) {
        const firstVisibleIdx = next.findIndex((opt) => opt.visible);
        return next.map((opt, idx) => ({
          ...opt,
          default: idx === Math.max(0, firstVisibleIdx),
        }));
      }
      return next;
    });
  }

  function handleAddSpeed() {
    if (draftSpeeds.length >= DROPDOWN_CONTENT_LIMITS.maxSpeedOptions) {
      setStatusNotice({
        type: 'error',
        text: `الحد الأقصى للسرعات هو ${DROPDOWN_CONTENT_LIMITS.maxSpeedOptions} سرعة.`,
      });
      return;
    }
    const cleanName = newName.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxSpeedNameLen);
    const cleanValue = newValue.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxSpeedValueLen);
    if (!cleanName) {
      setStatusNotice({
        type: 'error',
        text: 'يرجى إدخال اسم السرعة أولاً.',
      });
      return;
    }
    if (cleanValue.includes('|')) {
      setStatusNotice({
        type: 'error',
        text: 'قيمة السرعة لا يجب أن تحتوي على الرمز |.',
      });
      return;
    }
    if (draftSpeeds.some((opt) => opt.value.trim() === cleanValue)) {
      setStatusNotice({
        type: 'error',
        text: `قيمة السرعة "${cleanValue || 'فارغة (الإدارة)'}" مستخدمة مسبقاً.`,
      });
      return;
    }
    AndroidBridge.haptic('light');
    updateDraft((prev) => [
      ...prev,
      {
        name: cleanName,
        value: cleanValue,
        visible: true,
        default: false,
      },
    ]);
    setNewName('');
    setNewValue('');
  }

  function handleResetDefaults() {
    AndroidBridge.haptic('light');
    setConfirmResetOpen(false);
    updateDraft(() =>
      DEFAULT_HOTSPOT_CONFIG.speedOptions.map((opt) => ({ ...opt }))
    );
    setStatusNotice({
      type: 'success',
      text: 'تمت استعادة السرعات الافتراضية محلياً — اضغط «حفظ ومزامنة» لتطبيقها لجميع المشتركين.',
    });
  }

  async function handleSave() {
    setStatusNotice(null);
    const baseContent = extractDropdownContentFromConfig(config);
    const nextContent = sanitizeDropdownContent({
      ...baseContent,
      speedOptions: draftSpeeds,
    });
    // Validate against raw draft first to catch duplicate values / blank names clearly
    const rawValidation = validateDropdownContent({
      ...baseContent,
      speedOptions: draftSpeeds,
    });
    if (!rawValidation.valid) {
      setStatusNotice({
        type: 'error',
        text: rawValidation.errorAr || 'بيانات السرعات غير صالحة.',
      });
      AndroidBridge.haptic('error');
      return;
    }
    const sanitizedValidation = validateDropdownContent(nextContent);
    if (!sanitizedValidation.valid) {
      setStatusNotice({
        type: 'error',
        text: sanitizedValidation.errorAr || 'بيانات السرعات غير صالحة.',
      });
      AndroidBridge.haptic('error');
      return;
    }

    setIsSaving(true);
    try {
      await onSaveDropdownContent(nextContent);
      setDraftSpeeds(sanitizeSpeedOptions(nextContent.speedOptions));
      setIsDirty(false);
      AndroidBridge.haptic('success');
      setStatusNotice({
        type: 'success',
        text: 'تم حفظ السرعات ومزامنتها تلقائياً مع جميع المشتركين.',
      });
    } catch (err) {
      AndroidBridge.haptic('error');
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر حفظ تعديلات السرعات حالياً.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      data-testid="admin-speed-control-section"
      className="space-y-4"
    >
      {/* Header Summary */}
      <div className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-cyan" />
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
              <Gauge className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
                BANDWIDTH GOVERNANCE
              </span>
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                إدارة سرعات الشبكة
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC]">
                {visibleCount} ظاهرة من أصل {draftSpeeds.length} سرعة · تُزامَن تلقائياً لكل الأجهزة فور الحفظ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setConfirmResetOpen((v) => !v)}
              data-testid="speed-reset-defaults-btn"
              className="min-h-[38px] px-3 rounded-xl nn-btn-secondary text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>الافتراضي</span>
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSave()}
              data-testid="speed-save-sync-btn"
              className="min-h-[38px] px-3.5 rounded-xl nn-btn-primary text-[11.5px] font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'جاري الحفظ...' : 'حفظ ومزامنة'}</span>
            </button>
          </div>
        </div>

        {/* Protocol hint */}
        <div className="rounded-xl bg-purple-500/8 dark:bg-[#C084FC]/8 border border-purple-500/20 dark:border-[#C084FC]/20 px-3 py-2 flex items-start gap-2 text-[11px] text-slate-700 dark:text-[#CBD5E1]">
          <Info className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            تُرسل قيمة السرعة مباشرة للنظام ضمن حقل <span dir="ltr" className="font-mono font-bold text-purple-700 dark:text-[#C084FC]">domain</span> (مثال: <span dir="ltr" className="font-mono font-bold">1M/1M</span>، <span dir="ltr" className="font-mono font-bold">2M/4M</span>، <span dir="ltr" className="font-mono font-bold">0M/0M</span>). اترك القيمة فارغة فقط لوضع الإدارة المفتوح.
          </p>
        </div>

        {/* Reset confirmation */}
        {confirmResetOpen && (
          <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-amber-800 dark:text-amber-200 inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              استعادة السرعات الافتراضية الـ 6؟
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetDefaults}
                data-testid="speed-confirm-reset-btn"
                className="min-h-[32px] px-3 rounded-lg bg-amber-600 text-white text-[11px] font-black cursor-pointer"
              >
                تأكيد الاستعادة
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[32px] px-2.5 rounded-lg bg-white/70 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {/* Inline feedback notice */}
        {statusNotice && (
          <div
            data-testid="speed-control-notice"
            className={`rounded-xl px-3 py-2 text-[11.5px] font-bold flex items-center gap-2 border ${
              statusNotice.type === 'success'
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-500/12 border-rose-500/35 text-rose-800 dark:text-rose-200'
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

      {/* Existing Speeds List */}
      <div className="space-y-2.5" data-testid="speed-options-list">
        {draftSpeeds.map((opt, idx) => (
          <div
            key={`speed-row-${idx}`}
            data-testid={`speed-row-${idx}`}
            className={`rounded-[20px] hud-glass-panel p-3 sm:p-3.5 border transition-colors ${
              opt.default
                ? 'border-amber-500/45 dark:border-amber-400/45'
                : opt.visible
                  ? 'border-indigo-500/18 dark:border-white/[0.09]'
                  : 'border-slate-300/60 dark:border-white/[0.05] opacity-75'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              {/* Name Input */}
              <div className="flex-1 min-w-0 space-y-1">
                <label className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7] flex items-center gap-1.5">
                  <span>اسم السرعة الظاهر</span>
                  {opt.default && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9.5px] font-black">
                      افتراضية
                    </span>
                  )}
                  {!opt.visible && (
                    <span className="px-1.5 py-0.5 rounded-md bg-slate-500/15 text-slate-600 dark:text-slate-300 text-[9.5px] font-black">
                      مخفية
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={opt.name}
                  data-testid={`speed-name-input-${idx}`}
                  onChange={(e) => handleFieldChange(idx, 'name', e.target.value)}
                  placeholder="مثال: سرعة متوسطة / 2M-4M"
                  className="w-full min-h-[40px] rounded-xl bg-white dark:bg-[#0D1528] border border-indigo-500/20 dark:border-white/12 px-3 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Speed Value Input */}
              <div className="sm:w-44 space-y-1">
                <label className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  رمز السرعة بالنظام
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={opt.value}
                  data-testid={`speed-value-input-${idx}`}
                  onChange={(e) => handleFieldChange(idx, 'value', e.target.value)}
                  placeholder="(فارغ للإدارة) أو 2M/4M"
                  className="w-full min-h-[40px] rounded-xl bg-white dark:bg-[#0D1528] border border-indigo-500/20 dark:border-white/12 px-3 font-mono text-xs font-bold text-purple-700 dark:text-[#C084FC] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleSetDefault(idx)}
                  aria-pressed={opt.default}
                  title={opt.default ? 'السرعة الافتراضية الحالية' : 'تعيين كافتراضية'}
                  data-testid={`speed-default-btn-${idx}`}
                  className={`min-h-[38px] min-w-[38px] px-2 rounded-xl border inline-flex items-center justify-center gap-1 text-[10.5px] font-bold cursor-pointer transition-colors ${
                    opt.default
                      ? 'bg-amber-500/18 border-amber-500/45 text-amber-700 dark:text-amber-300'
                      : 'hud-action-tile text-slate-500 dark:text-[#94A3B8] hover:text-amber-600'
                  }`}
                >
                  <Star
                    className="w-3.5 h-3.5"
                    fill={opt.default ? 'currentColor' : 'none'}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleVisible(idx)}
                  aria-pressed={opt.visible}
                  title={opt.visible ? 'إخفاء عن المشتركين' : 'إظهار للمشتركين'}
                  data-testid={`speed-visible-btn-${idx}`}
                  className={`min-h-[38px] min-w-[38px] px-2 rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors ${
                    opt.visible
                      ? 'bg-emerald-500/14 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                      : 'hud-action-tile text-slate-500 dark:text-[#94A3B8]'
                  }`}
                >
                  {opt.visible ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMove(idx, 'up')}
                  aria-label="تحريك للأعلى"
                  className="min-h-[38px] min-w-[34px] rounded-xl hud-action-tile text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  disabled={idx === draftSpeeds.length - 1}
                  onClick={() => handleMove(idx, 'down')}
                  aria-label="تحريك للأسفل"
                  className="min-h-[38px] min-w-[34px] rounded-xl hud-action-tile text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleDelete(idx)}
                  aria-label="حذف السرعة"
                  data-testid={`speed-delete-btn-${idx}`}
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-600 dark:text-rose-300 inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add New Speed Card */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3 border border-dashed border-purple-500/35 dark:border-[#C084FC]/30">
        <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
          <span>إضافة سرعة جديدة</span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={newName}
            data-testid="speed-new-name-input"
            onChange={(e) => setNewName(e.target.value)}
            placeholder="اسم السرعة (مثال: سرعة فائقة / 12M)"
            className="flex-1 min-h-[40px] rounded-xl bg-white dark:bg-[#0D1528] border border-indigo-500/20 dark:border-white/12 px-3 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
          <input
            type="text"
            dir="ltr"
            value={newValue}
            data-testid="speed-new-value-input"
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="مثال: 6M/12M"
            className="sm:w-44 min-h-[40px] rounded-xl bg-white dark:bg-[#0D1528] border border-indigo-500/20 dark:border-white/12 px-3 font-mono text-xs font-bold text-purple-700 dark:text-[#C084FC] focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
          <button
            type="button"
            onClick={handleAddSpeed}
            data-testid="speed-add-btn"
            className="min-h-[40px] px-4 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 dark:bg-[#C084FC]/15 dark:hover:bg-[#C084FC]/25 border border-purple-500/35 dark:border-[#C084FC]/40 text-purple-800 dark:text-[#C084FC] text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
}
