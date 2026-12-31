import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Cloud,
  CloudOff,
  Gift,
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
  validateBackupVoucherCode,
  type BackupAutomationPrefs,
  type BackupVoucherItem,
  type GiftVoucherCandidateLike,
} from '../../utils/backupVouchersLogic';
import {
  syncBackupVoucherDeleteToCloud,
  syncBackupVoucherUpsertToCloud,
} from '../../services/backupVouchersCloudService';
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
  userUid?: string | null;
  automationPrefs?: BackupAutomationPrefs;
  onChangeAutomationPrefs?: (next: BackupAutomationPrefs) => void;
  cloudSyncState?: 'idle' | 'synced' | 'queued';
  availableGifts?: GiftVoucherCandidateLike[];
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
  userUid = null,
  automationPrefs,
  onChangeAutomationPrefs,
  cloudSyncState = 'idle',
  availableGifts,
}: BackupVouchersTrayProps) {
  const [showAddForm, setShowAddForm] = useState(defaultOpenAddForm);
  const [codeInput, setCodeInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [localSyncStatus, setLocalSyncStatus] = useState<'idle' | 'synced' | 'queued'>(
    cloudSyncState
  );

  const normalizedActive = (activeVoucherCode || '').trim().toLowerCase();
  const effectiveSyncState =
    localSyncStatus !== 'idle' ? localSyncStatus : cloudSyncState;

  const readyGift = (availableGifts ?? []).find((gift) => {
    const status = String(gift.status ?? '').toUpperCase();
    if (status === 'USED' || status === 'EXPIRED' || status === 'REVOKED') return false;
    const rawCode = String(gift.prizeCode || gift.voucherCode || '').trim();
    const check = validateBackupVoucherCode(rawCode);
    return check.ok && (!normalizedActive || check.code.toLowerCase() !== normalizedActive);
  });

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
    if (userUid && res.added) {
      void syncBackupVoucherUpsertToCloud(userUid, res.added).then((status) => {
        if (status === 'synced' || status === 'queued') {
          setLocalSyncStatus(status);
        }
      });
    }
    setCodeInput('');
    setLabelInput('');
    setErrorAr(null);
    setShowAddForm(false);
  }

  function handleDelete(item: BackupVoucherItem) {
    AndroidBridge.haptic('light');
    commitItems(removeBackupVoucherFromList(items, item.id));
    if (userUid) {
      void syncBackupVoucherDeleteToCloud(userUid, item.code).then((status) => {
        if (status === 'synced' || status === 'queued') {
          setLocalSyncStatus(status);
        }
      });
    }
  }

  return (
    <div
      data-testid="backup-vouchers-tray"
      className={`relative rounded-[24px] glass-tier-1 overflow-hidden ${
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'
      }`}
    >

      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-[#D5DCE8]">
        <div className="flex items-center gap-2 min-w-0">
          <Bookmark className="w-3.5 h-3.5 text-slate-600 dark:text-[#CBD5E1] shrink-0" />
          <span className="truncate">{titleAr}</span>
          <span
            data-testid="backup-vouchers-count"
            className="text-[10.5px] font-bold text-sky-700 dark:text-[#67E8F9] shrink-0 tabular-nums"
          >
            {items.length}/{MAX_BACKUP_VOUCHERS}
          </span>
          {userUid && (
            <span
              data-testid="backup-vouchers-sync-state"
              className={`inline-flex items-center gap-1 text-[10px] font-semibold shrink-0 ${
                effectiveSyncState === 'queued'
                  ? 'text-amber-600 dark:text-amber-300'
                  : 'text-sky-700 dark:text-[#DDF7FF]'
              }`}
              title={
                effectiveSyncState === 'queued'
                  ? 'محفوظ محلياً وسيتم رفعه سحابياً فور عودة الإنترنت'
                  : 'متزامن مع حسابك السحابي'
              }
            >
              {effectiveSyncState === 'queued' ? (
                <CloudOff className="w-3 h-3" />
              ) : (
                <Cloud className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">
                {effectiveSyncState === 'queued' ? 'بانتظار المزامنة' : 'متزامن'}
              </span>
            </span>
          )}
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
            className="min-h-[34px] px-2.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.08] hover:bg-slate-300/60 dark:hover:bg-white/[0.14] border border-slate-300/70 dark:border-white/20 text-[10.5px] font-extrabold text-slate-800 dark:text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer transition-colors"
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
              className="min-h-[34px] text-sky-700 dark:text-[#00D9F5] px-2 py-1 rounded-lg hover:bg-[#00D9F5]/10 cursor-pointer transition-colors"
            >
              إغلاق
            </button>
          )}
        </div>
      </div>

      {/* Opt-in Auto-Failover & Smart Speed Saver Controls */}
      {automationPrefs && onChangeAutomationPrefs && (
        <div
          data-testid="backup-automation-controls"
          className="rounded-xl bg-black/[0.22] border-b border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold text-slate-800 dark:text-[#F6F8FC] truncate">
              التبديل التلقائي عند النفاد
            </div>
            <div className="text-[10px] text-slate-500 dark:text-[#9AA3B5] leading-snug">
              عدّ تنازلي 5 ثوانٍ للانتقال للكرت الاحتياطي الأول دون انقطاع
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={automationPrefs.autoFailoverEnabled}
            data-testid="backup-auto-failover-toggle"
            onClick={() => {
              AndroidBridge.haptic('light');
              onChangeAutomationPrefs({
                ...automationPrefs,
                autoFailoverEnabled: !automationPrefs.autoFailoverEnabled,
              });
            }}
            className="shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D9F5] rounded-full"
          >
            <div dir="ltr" aria-hidden="true">
              <span
                className={`nn-switch-track ${
                  automationPrefs.autoFailoverEnabled ? 'nn-switch-track-on' : ''
                }`}
              >
                <span className="nn-switch-thumb" />
              </span>
            </div>
          </button>
        </div>
      )}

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
              className="rounded-xl bg-black/[0.24] border border-white/[0.08] p-3 space-y-2.5"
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
                    className="w-full h-10 px-3 rounded-xl nn-input-shell font-mono text-xs text-slate-900 dark:text-[#F6F8FC] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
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
                    className="w-full h-10 px-3 rounded-xl nn-input-shell text-xs text-slate-900 dark:text-[#F6F8FC] placeholder:text-slate-400 dark:placeholder:text-[#64748B]"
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
                          ? 'bg-sky-600 text-white dark:bg-white/[0.14] dark:text-white border-sky-500/45 dark:border-white/25'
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
                className="w-full min-h-[42px] rounded-xl nn-btn-primary text-xs font-black cursor-pointer"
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
                className="flex items-center rounded-xl bg-white/[0.04] border-b border-white/[0.08] overflow-hidden"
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
                    className={`min-h-[36px] px-2.5 rounded-lg border text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${
                      isCurrent
                        ? 'bg-slate-200/70 dark:bg-white/[0.08] border-slate-300/70 dark:border-white/20 text-slate-800 dark:text-white'
                        : 'bg-[#22D3EE]/12 hover:bg-[#22D3EE]/22 border-[#67E8F9]/35 text-sky-700 dark:text-[#67E8F9]'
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
                  className="w-10 self-stretch flex items-center justify-center text-slate-400 hover:text-rose-500 border-r border-slate-200/60 dark:border-[#9CA7B8]/14 cursor-pointer shrink-0 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {readyGift && (
        <div
          data-testid="backup-gift-fallback-row"
          className="rounded-xl border border-slate-300/70 dark:border-white/15 bg-slate-200/50 dark:bg-white/[0.05] px-3 py-2 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Gift className="w-3.5 h-3.5 text-sky-700 dark:text-[#67E8F9] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10.5px] font-extrabold text-slate-800 dark:text-[#F6F8FC] truncate">
                هدية جاهزة: {readyGift.prizeTitle || readyGift.title || 'كرت هدية'}
              </div>
              <div
                dir="ltr"
                className="text-[10.5px] font-mono font-bold text-sky-700 dark:text-[#67E8F9] tabular-nums truncate text-right [unicode-bidi:isolate]"
              >
                {readyGift.prizeCode || readyGift.voucherCode}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="backup-gift-use-btn"
            onClick={() => {
              const code = String(readyGift.prizeCode || readyGift.voucherCode || '').trim();
              if (!code) return;
              AndroidBridge.haptic('medium');
              onSelectVoucher(code, {
                id: `gift-${code}`,
                code,
                label: String(readyGift.prizeTitle || readyGift.title || 'هدية صندوق الهدايا'),
                createdAtMillis: Date.now(),
              });
            }}
            className="min-h-[34px] px-2.5 rounded-lg bg-slate-200/80 hover:bg-slate-300/70 dark:bg-white/[0.10] dark:hover:bg-white/[0.16] border border-slate-300/70 dark:border-white/20 text-[10.5px] font-black text-slate-900 dark:text-white shrink-0 cursor-pointer transition-colors"
          >
            تفعيل الهدية
          </button>
        </div>
      )}
    </div>
  );
}
