import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  BACKUP_VOUCHER_LABEL_PRESETS,
  MAX_BACKUP_VOUCHERS,
  addBackupVoucherToList,
  removeBackupVoucherFromList,
  saveBackupVouchers,
  type BackupVoucherItem,
} from '../../utils/backupVouchersLogic';
import { AndroidBridge } from '../../utils/androidBridge';

interface BackupVouchersTrayProps {
  items: BackupVoucherItem[];
  onItemsChange: (next: BackupVoucherItem[]) => void;
  onSelectVoucher: (code: string, item: BackupVoucherItem) => void;
  activeVoucherCode?: string | null;
  actionLabelAr?: string;
  titleAr?: string;
  onClose?: () => void;
  defaultOpenAddForm?: boolean;
  compact?: boolean;
}

export function BackupVouchersTray({
  items,
  onItemsChange,
  onSelectVoucher,
  activeVoucherCode = null,
  actionLabelAr = 'تبديل سريع',
  titleAr = 'كروتي الاحتياطية',
  onClose,
  defaultOpenAddForm = false,
  compact = false,
}: BackupVouchersTrayProps) {
  const [showAddForm, setShowAddForm] = useState(defaultOpenAddForm);
  const [codeInput, setCodeInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);

  const normalizedActive = (activeVoucherCode || '').trim().toLowerCase();

  function commitItems(next: BackupVoucherItem[]) {
    saveBackupVouchers(next);
    onItemsChange(next);
  }

  function handleAddSubmit(e?: FormEvent) {
    e?.preventDefault();
    const res = addBackupVoucherToList(items, {
      code: codeInput,
      label: labelInput,
    });
    if (!res.ok) {
      AndroidBridge.haptic('error');
      setErrorAr(res.errorAr || 'تعذر حفظ الكرت الاحتياطي.');
      return;
    }
    AndroidBridge.haptic('medium');
    commitItems(res.items);
    setCodeInput('');
    setLabelInput('');
    setErrorAr(null);
    setShowAddForm(false);
  }

  function handleDelete(item: BackupVoucherItem) {
    AndroidBridge.haptic('light');
    commitItems(removeBackupVoucherFromList(items, item.id));
  }

  return (
    <div
      data-testid="backup-vouchers-tray"
      className={`relative rounded-2xl nn-surface-floating overflow-hidden ${
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'
      }`}
    >
      <span aria-hidden="true" className="nn-hairline-top-gold" />

      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-[#D5DCE8]">
        <div className="flex items-center gap-2 min-w-0">
          <Bookmark className="w-3.5 h-3.5 text-[#D4B274] shrink-0" />
          <span className="truncate">{titleAr}</span>
          <span
            data-testid="backup-vouchers-count"
            className="px-1.5 py-0.5 rounded-md bg-[#D4B274]/14 border border-[#D4B274]/35 text-[10px] font-bold text-[#9E7835] dark:text-[#E8C98F] shrink-0 tabular-nums"
          >
            {items.length} من {MAX_BACKUP_VOUCHERS}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="backup-vouchers-add-toggle"
            onClick={() => {
              AndroidBridge.haptic('light');
              setShowAddForm((v) => !v);
              setErrorAr(null);
            }}
            className="min-h-[30px] px-2.5 rounded-lg bg-[#D4B274]/16 hover:bg-[#D4B274]/26 border border-[#D4B274]/40 text-[10.5px] font-extrabold text-[#9E7835] dark:text-[#E8C98F] inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            {showAddForm ? (
              <>
                <X className="w-3 h-3" />
                <span>إلغاء</span>
              </>
            ) : (
              <>
                <Plus className="w-3 h-3" />
                <span>إضافة كرت</span>
              </>
            )}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق كروتي الاحتياطية"
              className="text-sky-700 dark:text-[#00D9F5] px-2 py-1 rounded-lg hover:bg-[#00D9F5]/10 cursor-pointer transition-colors"
            >
              إغلاق
            </button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showAddForm && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <div
              data-testid="backup-voucher-add-form"
              className="rounded-xl nn-surface-midnight p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor="backup-voucher-code-input"
                    className="block text-[10.5px] font-bold text-slate-600 dark:text-[#9AA3B5]"
                  >
                    رقم الكرت الاحتياطي
                  </label>
                  <input
                    id="backup-voucher-code-input"
                    data-testid="backup-voucher-code-input"
                    type="text"
                    inputMode="text"
                    dir="ltr"
                    value={codeInput}
                    onChange={(e) => {
                      setCodeInput(e.target.value);
                      if (errorAr) setErrorAr(null);
                    }}
                    placeholder="مثال: 88442299"
                    className="w-full h-9 px-3 rounded-xl nn-input-shell font-mono text-xs text-slate-900 dark:text-[#F6F8FC] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="backup-voucher-label-input"
                    className="block text-[10.5px] font-bold text-slate-600 dark:text-[#9AA3B5]"
                  >
                    تسمية الكرت (اختياري)
                  </label>
                  <input
                    id="backup-voucher-label-input"
                    data-testid="backup-voucher-label-input"
                    type="text"
                    value={labelInput}
                    maxLength={28}
                    onChange={(e) => setLabelInput(e.target.value)}
                    placeholder="مثال: للطوارئ"
                    className="w-full h-9 px-3 rounded-xl nn-input-shell text-xs text-slate-900 dark:text-[#F6F8FC] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {BACKUP_VOUCHER_LABEL_PRESETS.map((preset) => {
                  const active = labelInput.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLabelInput(preset)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#D4B274]/22 border-[#D4B274]/55 text-[#8D6A2A] dark:text-[#F0D59C]'
                          : 'bg-slate-100/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9AA3B5] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              {errorAr && (
                <p
                  role="alert"
                  data-testid="backup-voucher-error"
                  className="text-[11px] font-bold text-rose-600 dark:text-rose-300"
                >
                  {errorAr}
                </p>
              )}

              <button
                type="button"
                data-testid="backup-voucher-save-btn"
                onClick={() => handleAddSubmit()}
                className="w-full min-h-[38px] rounded-xl nn-btn-primary text-xs font-black cursor-pointer"
              >
                حفظ في كروتي الاحتياطية
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {items.length === 0 ? (
        <div
          data-testid="backup-vouchers-empty"
          className="text-[11px] text-slate-500 dark:text-[#9AA3B5] text-center py-2.5 px-2 leading-relaxed"
        >
          احفظ هنا كرتك غير المفعّل مع تسمية بسيطة للتبديل الفوري عند نفاد الكرت الحالي.
        </div>
      ) : (
        <div
          data-testid="backup-vouchers-list"
          className="max-h-[240px] overflow-y-auto space-y-1.5"
        >
          {items.map((item) => {
            const isCurrent =
              Boolean(normalizedActive) &&
              item.code.toLowerCase() === normalizedActive;
            return (
              <div
                key={item.id}
                data-testid={`backup-voucher-item-${item.code}`}
                className="flex items-center rounded-xl nn-surface-midnight overflow-hidden"
              >
                <div className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-slate-900 dark:text-[#F6F8FC] truncate">
                      {item.label}
                    </div>
                    <div
                      dir="ltr"
                      className="text-[11px] font-mono font-bold text-sky-700 dark:text-[#00D9F5] tabular-nums truncate text-right [unicode-bidi:isolate]"
                    >
                      {item.code}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent}
                    data-testid={`backup-voucher-switch-${item.code}`}
                    onClick={() => {
                      AndroidBridge.haptic('medium');
                      onSelectVoucher(item.code, item);
                    }}
                    className={`min-h-[34px] px-2.5 rounded-lg border text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${
                      isCurrent
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-[#2FE3A7]'
                        : 'bg-[#00D9F5]/12 hover:bg-[#00D9F5]/22 border-[#00D9F5]/40 text-sky-700 dark:text-[#00D9F5]'
                    }`}
                  >
                    <Zap className="w-3 h-3 shrink-0" />
                    <span>{isCurrent ? 'مستخدم حالياً' : actionLabelAr}</span>
                  </button>
                </div>

                <button
                  type="button"
                  aria-label={`حذف الكرت الاحتياطي ${item.label}`}
                  data-testid={`backup-voucher-delete-${item.code}`}
                  onClick={() => handleDelete(item)}
                  className="w-9 self-stretch flex items-center justify-center text-slate-400 hover:text-rose-500 border-r border-slate-200/60 dark:border-[#9CA7B8]/14 cursor-pointer shrink-0 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
