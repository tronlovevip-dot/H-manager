import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Layers,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Upload,
  User,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { CustomerWifiDevicesModal } from './CustomerWifiDevicesModal';
import { CustomerAppUsageModal } from './CustomerAppUsageModal';
import type {
  AdminCustomerFilter,
  AdminCustomerRecord,
  AdminLocalCustomerAppUsageRecord,
  CustomerVoucherUsageRecord,
} from '../../../types/nitroFeatures';
import { loadAllLocalCustomerAppUsageRecords } from '../../../services/customerAppUsageService';
import {
  buildCustomerVouchersSummary,
  computeMultiUseVouchers,
  filterAdminHubCustomers,
  formatSecondsToArabicDuration,
} from '../../../utils/adminHubLogic';
import { validateAdminCustomerEdit } from '../../../utils/adminManagementLogic';
import { toArabicBytes } from '../../../utils/hotspotLogic';

interface AdminCustomersSectionProps {
  customers: AdminCustomerRecord[];
  customerVoucherUsages?: CustomerVoucherUsageRecord[];
  onMessageCustomer?: (customer: AdminCustomerRecord) => Promise<void> | void;
  pendingSyncCount: number;
  onUpdateCustomer: (
    uid: string,
    updates: {
      fullName: string;
      email: string;
      phone: string;
      role: 'user' | 'admin';
      remainingAttempts: number;
    }
  ) => Promise<void> | void;
  onDisableCustomer: (uid: string) => Promise<void> | void;
  onPermanentDeleteCustomer: (uid: string) => Promise<void> | void;
  onMarkPendingSynced: () => Promise<void> | void;
  onSyncAllCustomersNow?: () => Promise<void> | void;
  isSyncingCustomers?: boolean;
  onExportSyncBundle: () => Promise<string>;
  onImportSyncBundle: (rawPacket: string) => Promise<void>;
  focusedCustomerRequest?: { uid: string; token: number } | null;
  onClearFocusedCustomer?: () => void;
}

const CUSTOMER_FILTERS: Array<{ id: AdminCustomerFilter; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'NEW', label: 'الجدد' },
  { id: 'ACTIVE', label: 'النشطون' },
  { id: 'UNSYNCED', label: 'غير المتزامنين' },
  { id: 'DISABLED', label: 'المعطّلون' },
  { id: 'MULTI_USE', label: 'استخدام متعدد' },
];

function formatDateTimeAr(millis?: number | null): string {
  if (!millis) return '—';
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function syncBadgeMeta(cust: AdminCustomerRecord): {
  label: string;
  className: string;
} {
  if (cust.syncStatus === 'SYNCED') {
    return {
      label: 'مُزامَن',
      className:
        'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 dark:border-emerald-400/45 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (cust.syncStatus === 'PENDING_SYNC') {
    return {
      label: 'مزامنة مؤجلة',
      className:
        'bg-amber-500/14 dark:bg-amber-500/18 border-amber-500/40 dark:border-amber-400/45 text-amber-700 dark:text-amber-200',
    };
  }
  return {
    label: 'محلي فقط',
    className:
      'bg-blue-500/12 dark:bg-[#3B82F6]/18 border-blue-500/35 dark:border-[#60A5FA]/40 text-blue-700 dark:text-[#93C5FD]',
  };
}

export function AdminCustomersSection({
  customers,
  customerVoucherUsages = [],
  onMessageCustomer,
  pendingSyncCount,
  onUpdateCustomer,
  onDisableCustomer,
  onPermanentDeleteCustomer,
  onMarkPendingSynced,
  onSyncAllCustomersNow,
  isSyncingCustomers = false,
  onExportSyncBundle,
  onImportSyncBundle,
  focusedCustomerRequest = null,
  onClearFocusedCustomer,
}: AdminCustomersSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<AdminCustomerFilter>('ALL');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [highlightedUid, setHighlightedUid] = useState<string | null>(null);
  const [missingCustomerNotice, setMissingCustomerNotice] = useState<string | null>(
    null
  );
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [vouchersModalCustomer, setVouchersModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [devicesModalCustomer, setDevicesModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [appUsageModalCustomer, setAppUsageModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [localUsageMap, setLocalUsageMap] = useState<
    Record<string, AdminLocalCustomerAppUsageRecord>
  >({});
  const [confirmAction, setConfirmAction] = useState<{
    uid: string;
    mode: 'disable' | 'permanent';
  } | null>(null);

  useEffect(() => {
    if (!focusedCustomerRequest?.uid) return;
    const targetUid = focusedCustomerRequest.uid.trim();
    if (!targetUid) return;

    // Reset active search & filter so the customer is never hidden
    setSearchQuery('');
    setFilter('ALL');

    const matched = customers.find((c) => c.uid === targetUid && !c.isDeleted);
    if (!matched) {
      setMissingCustomerNotice(
        'تعذّر العثور على حساب هذا العميل، ربما تم حذفه أو تغييره'
      );
      setHighlightedUid(null);
      onClearFocusedCustomer?.();
      return;
    }

    setMissingCustomerNotice(null);
    setExpandedUid(targetUid);
    setHighlightedUid(targetUid);

    const scrollTimer = window.setTimeout(() => {
      const cardEl = document.querySelector<HTMLElement>(
        `[data-testid="admin-customer-card-${targetUid}"]`
      );
      cardEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);

    const clearGlowTimer = window.setTimeout(() => {
      setHighlightedUid((prev) => (prev === targetUid ? null : prev));
      onClearFocusedCustomer?.();
    }, 2400);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearGlowTimer);
    };
  }, [focusedCustomerRequest, customers, onClearFocusedCustomer]);

  useEffect(() => {
    let cancelled = false;
    void loadAllLocalCustomerAppUsageRecords()
      .then((records) => {
        if (!cancelled) setLocalUsageMap(records);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLocalUsageChanged = useCallback(
    (uid: string, record: AdminLocalCustomerAppUsageRecord | null) => {
      setLocalUsageMap((prev) => {
        const next = { ...prev };
        if (record) {
          next[uid] = record;
        } else {
          delete next[uid];
        }
        return next;
      });
    },
    []
  );

  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'user' | 'admin'>('user');
  const [editAttempts, setEditAttempts] = useState('3');
  const [formError, setFormError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Offline NITRO-SYNC-V1 Panel
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [exportedBundle, setExportedBundle] = useState('');
  const [importPacket, setImportPacket] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  const visibleCustomers = useMemo(
    () =>
      filter === 'MULTI_USE'
        ? []
        : filterAdminHubCustomers({
            customers,
            searchQuery,
            filter,
          }),
    [customers, searchQuery, filter]
  );

  const allMultiUseCount = useMemo(
    () =>
      computeMultiUseVouchers({
        customers,
        customerVouchers: customerVoucherUsages,
      }).length,
    [customers, customerVoucherUsages]
  );

  const visibleMultiUseGroups = useMemo(
    () =>
      filter === 'MULTI_USE'
        ? computeMultiUseVouchers({
            customers,
            customerVouchers: customerVoucherUsages,
            searchQuery,
          })
        : [],
    [filter, customers, customerVoucherUsages, searchQuery]
  );

  const modalCustomerVouchers = useMemo(() => {
    if (!vouchersModalCustomer) return [];
    return buildCustomerVouchersSummary({
      customer: vouchersModalCustomer,
      customerVouchers: customerVoucherUsages,
    });
  }, [vouchersModalCustomer, customerVoucherUsages]);

  function startEdit(customer: AdminCustomerRecord) {
    setConfirmAction(null);
    setFormError(null);
    setEditingUid(customer.uid);
    setEditFullName(customer.fullName);
    setEditEmail(customer.email);
    setEditPhone(customer.phone);
    setEditRole(customer.role);
    setEditAttempts(String(customer.remainingAttempts));
  }

  async function handleSaveEdit(e: FormEvent, uid: string) {
    e.preventDefault();
    const check = validateAdminCustomerEdit({
      fullName: editFullName,
      email: editEmail,
      phone: editPhone,
      role: editRole,
      remainingAttempts: Number(editAttempts),
    });
    if (!check.valid) {
      setFormError(check.error ?? 'بيانات غير صالحة');
      return;
    }
    setFormError(null);
    setBusyUid(uid);
    try {
      await onUpdateCustomer(uid, check.normalized);
      setEditingUid(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ تعديلات الحساب'
      );
    } finally {
      setBusyUid(null);
    }
  }

  async function handleExecuteAction() {
    if (!confirmAction) return;
    setBusyUid(confirmAction.uid);
    try {
      if (confirmAction.mode === 'disable') {
        await onDisableCustomer(confirmAction.uid);
      } else {
        await onPermanentDeleteCustomer(confirmAction.uid);
        handleLocalUsageChanged(confirmAction.uid, null);
      }
      setConfirmAction(null);
      if (editingUid === confirmAction.uid) setEditingUid(null);
      if (expandedUid === confirmAction.uid) setExpandedUid(null);
    } finally {
      setBusyUid(null);
    }
  }

  async function handleExportBundle() {
    setSyncBusy(true);
    setSyncFeedback(null);
    try {
      const packet = await onExportSyncBundle();
      setExportedBundle(packet);
      try {
        await navigator.clipboard?.writeText(packet);
        setSyncFeedback({
          type: 'ok',
          text: 'تم إنشاء ونسخ حزمة المزامنة المحلية (NITRO-SYNC-V1) بنجاح.',
        });
      } catch {
        setSyncFeedback({
          type: 'ok',
          text: 'تم إنشاء حزمة المزامنة المحلية — انسخها من الصندوق أدناه.',
        });
      }
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير الحزمة',
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleImportBundle() {
    if (!importPacket.trim()) return;
    setSyncBusy(true);
    setSyncFeedback(null);
    try {
      await onImportSyncBundle(importPacket.trim());
      setImportPacket('');
      setSyncFeedback({
        type: 'ok',
        text: 'تم استيراد ودمج حزمة المزامنة مع تطبيق سجلات الحذف (Tombstones).',
      });
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'صيغة حزمة المزامنة غير صالحة',
      });
    } finally {
      setSyncBusy(false);
    }
  }

  return (
    <div className="space-y-3.5" data-testid="admin-customers-section">
      {/* Header, Offline Sync Hub & Filters */}
      <div className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tabular-nums">
              {filter === 'MULTI_USE'
                ? `كروت الاستخدام متعدد المشتركين (${visibleMultiUseGroups.length})`
                : `إدارة العملاء المحلية (${visibleCustomers.length})`}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onSyncAllCustomersNow && (
              <button
                type="button"
                disabled={isSyncingCustomers}
                onClick={() => void onSyncAllCustomersNow()}
                data-testid="sync-all-customers-now-btn"
                className="h-8 px-2.5 rounded-xl hud-cta-primary text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isSyncingCustomers ? 'animate-spin' : ''}`}
                />
                <span>
                  {isSyncingCustomers ? 'جاري المزامنة...' : 'مزامنة العملاء الآن'}
                </span>
              </button>
            )}
            {pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkPendingSynced()}
                data-testid="flush-sync-queue-btn"
                className="h-8 px-2.5 rounded-xl bg-amber-500/16 dark:bg-amber-500/20 border border-amber-500/45 dark:border-amber-400/50 text-[10.5px] font-black text-amber-800 dark:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>تأكيد مزامنة ({pendingSyncCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSyncPanelOpen((v) => !v)}
              data-testid="toggle-local-sync-panel-btn"
              className="h-8 px-2.5 rounded-xl hud-action-tile text-[10.5px] font-extrabold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>مزامنة محلية (بدون إنترنت)</span>
            </button>
          </div>
        </div>

        {/* Deferred Local Sync Panel */}
        {syncPanelOpen && (
          <div
            data-testid="local-sync-bundle-panel"
            className="rounded-2xl hud-subpanel border-sky-500/35 dark:border-[#00E5FF]/35 p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-black text-sky-700 dark:text-[#00E5FF]">
                تبادل حزم المزامنة المحلية · NITRO-SYNC-V1
              </div>
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleExportBundle()}
                data-testid="export-sync-bundle-btn"
                className="h-8 px-3 rounded-xl hud-cta-primary text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>تصدير حزمة</span>
              </button>
            </div>

            {exportedBundle && (
              <textarea
                readOnly
                dir="ltr"
                value={exportedBundle}
                aria-label="حزمة المزامنة المصدرة"
                className="w-full h-16 rounded-xl bg-slate-900 dark:bg-black/40 border border-slate-700 dark:border-white/[0.12] p-2 text-[10px] font-mono text-emerald-300 focus:outline-none"
              />
            )}

            <div className="space-y-1.5">
              <textarea
                dir="ltr"
                value={importPacket}
                onChange={(e) => setImportPacket(e.target.value)}
                placeholder="الصق حزمة NITRO-SYNC-V1 الواردة من جهاز العميل..."
                aria-label="استيراد حزمة المزامنة"
                className="w-full h-16 rounded-xl hud-input-chassis p-2.5 text-[11px] font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none"
              />
              <button
                type="button"
                disabled={!importPacket.trim() || syncBusy}
                onClick={() => void handleImportBundle()}
                data-testid="import-sync-bundle-btn"
                className="min-h-[38px] px-3.5 rounded-xl hud-action-tile text-xs font-black text-slate-900 dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-sky-600 dark:text-[#00E5FF]" />
                <span>استيراد ودمج البيانات</span>
              </button>
            </div>

            {syncFeedback && (
              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-bold border ${
                  syncFeedback.type === 'ok'
                    ? 'bg-emerald-500/14 dark:bg-emerald-500/15 border-emerald-500/40 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/14 dark:bg-rose-500/15 border-rose-500/40 dark:border-rose-400/40 text-rose-700 dark:text-rose-300'
                }`}
              >
                {syncFeedback.text}
              </div>
            )}
          </div>
        )}

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {CUSTOMER_FILTERS.map((f) => {
            const active = filter === f.id;
            const label =
              f.id === 'MULTI_USE' && allMultiUseCount > 0
                ? `${f.label} (${allMultiUseCount})`
                : f.label;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`customer-filter-${f.id}`}
                onClick={() => setFilter(f.id)}
                className={`h-8 px-3 rounded-xl text-[11px] font-extrabold whitespace-nowrap cursor-pointer border transition-all tabular-nums ${
                  active
                    ? 'hud-tab-active border-sky-500/50 dark:border-[#00E5FF]/50'
                    : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="rounded-xl hud-input-chassis flex items-center px-3">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#9CA8C7] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              filter === 'MULTI_USE'
                ? 'ابحث برقم الكرت المشترك، اسم العميل، أو رقم الهاتف...'
                : 'ابحث بالاسم، البريد، رقم الهاتف 77، UID، أو الكرت...'
            }
            aria-label="البحث في حسابات العملاء"
            className="w-full min-h-[42px] bg-transparent px-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8BB0] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="text-slate-500 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {missingCustomerNotice && (
        <div
          data-testid="admin-customer-not-found-notice"
          role="alert"
          className="rounded-2xl bg-amber-500/12 dark:bg-amber-400/14 border border-amber-500/40 dark:border-amber-400/45 px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold text-amber-800 dark:text-amber-200"
        >
          <span>{missingCustomerNotice}</span>
          <button
            type="button"
            onClick={() => setMissingCustomerNotice(null)}
            aria-label="إغلاق التنبيه"
            className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-amber-500/20 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Multi-Use Shared Vouchers View */}
      {filter === 'MULTI_USE' ? (
        visibleMultiUseGroups.length === 0 ? (
          <div
            data-testid="multi-use-empty-state"
            className="rounded-[22px] hud-glass-panel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7] space-y-1"
          >
            <Layers className="w-6 h-6 mx-auto text-sky-600 dark:text-[#00E5FF] opacity-80" />
            <p className="font-bold text-slate-800 dark:text-white">
              لا توجد كروت مستخدمة من أكثر من عميل حتى الآن.
            </p>
            <p className="text-[11px]">
              عند تسجيل دخول عميلين أو أكثر بنفس رقم الكرت، سيظهر هنا توزيع النسبة المئوية للميجا والوقت لكل طرف.
            </p>
          </div>
        ) : (
          <div className="space-y-3" data-testid="multi-use-vouchers-list">
            {visibleMultiUseGroups.map((group) => (
              <div
                key={group.voucherCode}
                data-testid={`multi-use-card-${group.voucherCode}`}
                className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-sky-500/14 dark:bg-[#00E5FF]/16 border border-sky-500/35 dark:border-[#00E5FF]/40 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                      <Layers className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          dir="ltr"
                          className="font-mono text-sm font-black text-slate-900 dark:text-white"
                        >
                          {group.voucherCode}
                        </span>
                        <span className="text-[10.5px] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                          {group.participantsCount} عملاء مشتركين
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] truncate">
                        {group.packageName}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono text-slate-700 dark:text-[#CBD5E1] tabular-nums flex items-center gap-2">
                    <span>{toArabicBytes(group.totalBytesUsed)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatSecondsToArabicDuration(group.totalSecondsUsed)}</span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {group.participants.map((p) => {
                    const matchedCust = customers.find((c) => c.uid === p.uid);
                    return (
                      <div
                        key={p.uid}
                        data-testid={`multi-use-participant-${group.voucherCode}-${p.uid}`}
                        className="rounded-xl hud-subpanel p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                              {p.customerName}
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-600 dark:text-[#9CA8C7] flex items-center gap-2">
                              <span dir="ltr">{p.phone || p.uid.slice(0, 10)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{p.sessionsCount} جلسة</span>
                            </div>
                          </div>

                          {onMessageCustomer && matchedCust && (
                            <button
                              type="button"
                              onClick={() => void onMessageCustomer(matchedCust)}
                              aria-label={`مراسلة ${p.customerName}`}
                              className="h-8 px-2.5 rounded-lg hud-action-tile text-[10.5px] font-extrabold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>مراسلة</span>
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px] font-bold">
                              <span className="text-slate-600 dark:text-[#9CA8C7]">
                                نسبة الميجا ({toArabicBytes(p.bytesUsed)})
                              </span>
                              <span className="font-mono font-black text-sky-700 dark:text-[#00E5FF] tabular-nums">
                                {p.bytesPercent}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 dark:from-[#00E5FF] dark:to-[#38BDF8]"
                                style={{
                                  width: `${Math.min(100, Math.max(0, p.bytesPercent))}%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px] font-bold">
                              <span className="text-slate-600 dark:text-[#9CA8C7]">
                                نسبة الوقت ({formatSecondsToArabicDuration(p.secondsUsed)})
                              </span>
                              <span className="font-mono font-black text-violet-700 dark:text-[#C084FC] tabular-nums">
                                {p.secondsPercent}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-500 dark:from-[#8B5CF6] dark:to-[#C084FC]"
                                style={{
                                  width: `${Math.min(100, Math.max(0, p.secondsPercent))}%`,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : visibleCustomers.length === 0 ? (
        <div className="rounded-[22px] hud-glass-panel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
          لا توجد سجلات عملاء محفوظة محلياً تطابق التصفية الحالية.
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleCustomers.map((cust) => {
            const isEditing = editingUid === cust.uid;
            const isExpanded = expandedUid === cust.uid;
            const isHighlighted = highlightedUid === cust.uid;
            const activeConfirm =
              confirmAction?.uid === cust.uid ? confirmAction : null;
            const syncMeta = syncBadgeMeta(cust);

            return (
              <div
                key={cust.uid}
                data-testid={`admin-customer-card-${cust.uid}`}
                className={`rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden transition-all duration-300 ${
                  isHighlighted
                    ? 'ring-2 ring-sky-500 dark:ring-[#00E5FF] shadow-[0_0_28px_-4px_rgba(0,229,255,0.65)]'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
                      <User className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {cust.fullName || 'مشترك نيترو'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border ${syncMeta.className}`}
                        >
                          {syncMeta.label}
                        </span>
                        {cust.isDisabled && (
                          <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border bg-rose-500/14 dark:bg-rose-500/20 border-rose-500/45 dark:border-rose-400/50 text-rose-700 dark:text-rose-200">
                            معطّل
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                        <span dir="ltr" className="inline-flex items-center gap-1 font-mono">
                          <Mail className="w-3 h-3 text-blue-600 dark:text-[#93C5FD]" />
                          <span className="truncate max-w-[175px]">{cust.email}</span>
                        </span>
                        <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-emerald-700 dark:text-emerald-300">
                          <Phone className="w-3 h-3" />
                          <span>{cust.phone || '—'}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-slate-600 dark:text-[#9CA8C7]">
                        <span>الكروت: {cust.usedVouchersCount ?? (cust.activeVoucher && cust.activeVoucher !== '—' ? 1 : 0)}</span>
                        <span aria-hidden="true">·</span>
                        <span>نقاط نيترو: {cust.remainingAttempts}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-700 dark:text-[#00E5FF]">
                          الاستهلاك: {toArabicBytes(cust.bytesUsedTotal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    {onMessageCustomer && (
                      <button
                        type="button"
                        onClick={() => void onMessageCustomer(cust)}
                        aria-label={`مراسلة ${cust.fullName}`}
                        data-testid={`message-customer-${cust.uid}`}
                        className="min-h-[36px] px-2.5 rounded-xl hud-action-tile text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>مراسلة</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setVouchersModalCustomer(cust)}
                      aria-label={`رؤية كروت ${cust.fullName}`}
                      data-testid={`view-vouchers-customer-${cust.uid}`}
                      className="min-h-[36px] px-2.5 rounded-xl hud-action-tile text-sky-700 dark:text-[#00E5FF] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>الكروت</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDevicesModalCustomer(cust)}
                      aria-label={`الأجهزة وشبكات Wi-Fi للعميل ${cust.fullName}`}
                      data-testid={`view-devices-customer-${cust.uid}`}
                      className="min-h-[36px] px-2.5 rounded-xl hud-action-tile text-indigo-700 dark:text-[#C4B5FD] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      <span>الأجهزة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedUid(isExpanded ? null : cust.uid)
                      }
                      aria-label={`عرض تفاصيل ${cust.fullName}`}
                      data-testid={`expand-customer-${cust.uid}`}
                      className="min-w-[36px] min-h-[36px] px-2 rounded-xl hud-action-tile text-sky-700 dark:text-[#00E5FF] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>التفاصيل</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isEditing ? setEditingUid(null) : startEdit(cust)
                      }
                      aria-label={`تعديل حساب ${cust.fullName}`}
                      data-testid={`edit-customer-${cust.uid}`}
                      className="min-w-[36px] min-h-[36px] px-2 rounded-xl hud-action-tile text-violet-700 dark:text-[#E9D5FF] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingUid(null);
                        setConfirmAction(
                          activeConfirm?.mode === 'disable'
                            ? null
                            : { uid: cust.uid, mode: 'disable' }
                        );
                      }}
                      title="تعطيل / أرشفة الحساب"
                      aria-label={`تعطيل حساب ${cust.fullName}`}
                      data-testid={`disable-customer-${cust.uid}`}
                      className="min-w-[36px] min-h-[36px] px-2 rounded-xl hud-action-tile text-amber-600 dark:text-amber-300 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingUid(null);
                        setConfirmAction(
                          activeConfirm?.mode === 'permanent'
                            ? null
                            : { uid: cust.uid, mode: 'permanent' }
                        );
                      }}
                      title="حذف نهائي مع سجل المنع"
                      aria-label={`حذف نهائي لحساب ${cust.fullName}`}
                      data-testid={`delete-customer-${cust.uid}`}
                      className="min-w-[36px] min-h-[36px] px-2 rounded-xl hud-action-tile hud-action-tile-danger text-rose-600 dark:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Expanded Customer Details Drawer */}
                {isExpanded && (
                  <div
                    data-testid={`customer-details-${cust.uid}`}
                    className="rounded-2xl hud-subpanel p-3.5 space-y-2.5 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-white/[0.08]">
                      <span className="font-black text-sky-700 dark:text-[#00E5FF]">
                        ملف العميل الشامل
                      </span>
                      <span dir="ltr" className="font-mono text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                        UID: {cust.uid}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">تاريخ التسجيل</div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDateTimeAr(cust.createdAtMillis)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">آخر اتصال بالنظام</div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDateTimeAr(cust.lastConnectedAtMillis)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">آخر مزامنة</div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-300">
                          {formatDateTimeAr(cust.lastSyncedAtMillis)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">عدد الجلسات</div>
                        <div className="font-mono font-black text-slate-900 dark:text-white">
                          {cust.sessionsCount ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">مرات الفوز بالعجلة</div>
                        <div className="font-mono font-black text-violet-700 dark:text-[#E9D5FF]">
                          {cust.wheelWinsCount ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 p-2">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">رسائل الدعم</div>
                        <div className="font-mono font-black text-blue-700 dark:text-[#93C5FD]">
                          {cust.supportMessagesCount ?? 0}
                        </div>
                      </div>
                    </div>

                    {/* Customer Wi-Fi App Usage Inspector (Fetch-Once + Cloud Purge) */}
                    {(() => {
                      const savedUsage = localUsageMap[cust.uid] ?? null;
                      return (
                        <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-sky-500/14 dark:bg-[#00E5FF]/15 border border-sky-500/35 dark:border-[#00E5FF]/35 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0 mt-0.5">
                              <BarChart3 className="w-4 h-4" />
                            </span>
                            <div className="min-w-0 space-y-0.5">
                              <div className="text-xs font-black text-slate-900 dark:text-white">
                                استهلاك التطبيقات عبر Wi-Fi
                              </div>
                              <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                                {savedUsage ? (
                                  <>
                                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                                      محفوظ بهاتفك
                                    </span>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono tabular-nums">
                                      اليوم: {toArabicBytes(savedUsage.today.totalBytes)}
                                    </span>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono tabular-nums">
                                      آخر جلب: {formatDateTimeAr(savedUsage.fetchedAtMillis)}
                                    </span>
                                  </>
                                ) : (
                                  'جلب لقطة استهلاك اليوم وآخر 7 أيام ثم حذفها من السحابة تلقائياً'
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setAppUsageModalCustomer(cust)}
                            data-testid={`view-app-usage-customer-${cust.uid}`}
                            className="min-h-[44px] px-3.5 rounded-xl hud-cta-primary text-[11.5px] font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <BarChart3 className="w-4 h-4" />
                            <span>
                              {savedUsage
                                ? 'عرض تقرير التطبيقات'
                                : 'جلب استهلاك التطبيقات'}
                            </span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Confirm Disable or Permanent Delete + Tombstone */}
                {activeConfirm && (
                  <div
                    className={`rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 border ${
                      activeConfirm.mode === 'permanent'
                        ? 'bg-rose-500/12 dark:bg-rose-500/14 border-rose-500/45 dark:border-rose-500/50'
                        : 'bg-amber-500/12 dark:bg-amber-500/14 border-amber-500/45 dark:border-amber-400/45'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {activeConfirm.mode === 'permanent'
                        ? `تأكيد الحذف النهائي لحساب (${cust.fullName})؟ سيتم مسح الحساب وفك ارتباط معرف الجهاز لتمكينه من التسجيل لاحقاً بحساب جديد دون حظر أو تصنيف متعدد.`
                        : `تأكيد تعطيل وأرشفة حساب (${cust.fullName})؟`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyUid === cust.uid}
                        onClick={() => void handleExecuteAction()}
                        data-testid={`confirm-customer-action-${cust.uid}`}
                        className={`min-h-[36px] px-3 rounded-xl text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer ${
                          activeConfirm.mode === 'permanent'
                            ? 'bg-rose-600 hover:bg-rose-500'
                            : 'bg-amber-600 hover:bg-amber-500'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {activeConfirm.mode === 'permanent'
                            ? 'حذف نهائي وتحرير الجهاز'
                            : 'تأكيد التعطيل'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        className="min-h-[36px] px-3 rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Edit Form */}
                {isEditing && (
                  <form
                    onSubmit={(e) => void handleSaveEdit(e, cust.uid)}
                    className="rounded-2xl hud-subpanel border-violet-500/35 dark:border-[#A855F7]/40 p-3.5 space-y-3"
                    noValidate
                  >
                    <div className="text-xs font-black text-violet-700 dark:text-[#E9D5FF]">
                      تعديل بيانات العميل محلياً
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          الاسم الكامل
                        </span>
                        <input
                          type="text"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                          aria-label="تعديل الاسم الكامل"
                          className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          رقم يمن موبايل (77)
                        </span>
                        <input
                          type="tel"
                          dir="ltr"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          aria-label="تعديل رقم الهاتف"
                          className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          البريد الإلكتروني
                        </span>
                        <input
                          type="email"
                          dir="ltr"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          aria-label="تعديل البريد الإلكتروني"
                          className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1 block">
                          <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                            الصلاحية
                          </span>
                          <div className="relative flex items-center rounded-xl hud-input-chassis px-2">
                            <Shield className="w-3.5 h-3.5 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                            <select
                              value={editRole}
                              onChange={(e) =>
                                setEditRole(
                                  e.target.value === 'admin' ? 'admin' : 'user'
                                )
                              }
                              aria-label="تعديل الصلاحية"
                              className="w-full min-h-[40px] bg-transparent px-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                            >
                              <option value="user" className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white">
                                مشترك
                              </option>
                              <option value="admin" className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white">
                                مدير
                              </option>
                            </select>
                          </div>
                        </label>

                        <label className="space-y-1 block">
                          <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                            نقاط نيترو
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={1000000}
                            dir="ltr"
                            value={editAttempts}
                            onChange={(e) => setEditAttempts(e.target.value)}
                            aria-label="تعديل رصيد نقاط نيترو"
                            className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>

                    {formError && (
                      <p className="text-xs font-bold text-rose-600 dark:text-rose-300">
                        {formError}
                      </p>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={busyUid === cust.uid}
                        data-testid={`save-customer-${cust.uid}`}
                        className="min-h-[40px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {busyUid === cust.uid ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUid(null)}
                        className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-bold text-slate-600 dark:text-[#9CA8C7] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Customer Entered Vouchers Popup Modal */}
      {vouchersModalCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-vouchers-modal-title"
          data-testid="customer-vouchers-modal"
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
        >
          <div className="w-full max-w-lg rounded-[24px] hud-glass-panel p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 pb-2 border-b border-slate-200/80 dark:border-white/[0.08]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-sky-500/14 dark:bg-[#00E5FF]/16 border border-sky-500/40 dark:border-[#00E5FF]/45 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                  <CreditCard className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h4
                    id="customer-vouchers-modal-title"
                    className="text-sm font-black text-slate-900 dark:text-white truncate"
                  >
                    كروت الشبكة · {vouchersModalCustomer.fullName}
                  </h4>
                  <p className="text-[11px] font-mono text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                    {modalCustomerVouchers.length} كرت مسجل · {vouchersModalCustomer.phone || '—'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVouchersModalCustomer(null)}
                aria-label="إغلاق نافذة الكروت"
                data-testid="close-customer-vouchers-modal-btn"
                className="w-8 h-8 rounded-lg hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-2 pe-1 flex-1">
              {modalCustomerVouchers.length === 0 ? (
                <div className="rounded-2xl hud-subpanel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
                  لم يُدخل هذا العميل أي كروت شبكة حتى الآن.
                </div>
              ) : (
                modalCustomerVouchers.map((v) => (
                  <div
                    key={v.id}
                    data-testid={`customer-voucher-item-${v.voucherCode}`}
                    className="rounded-xl hud-subpanel p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="font-mono text-sm font-black text-slate-900 dark:text-white"
                      >
                        {v.voucherCode}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${
                          v.status === 'ACTIVE'
                            ? 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : v.status === 'EXHAUSTED'
                              ? 'bg-rose-500/14 dark:bg-rose-500/18 border-rose-500/40 text-rose-700 dark:text-rose-200'
                              : 'bg-slate-500/12 border-slate-300 dark:border-white/20 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {v.status === 'ACTIVE'
                          ? 'نشط'
                          : v.status === 'EXHAUSTED'
                            ? 'منتهي الرصيد'
                            : 'مكتمل'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                      <span>{v.packageName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-sky-700 dark:text-[#00E5FF]">
                        {toArabicBytes(v.bytesUsed)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono text-violet-700 dark:text-[#E9D5FF]">
                        <Clock className="w-3 h-3" />
                        <span>{formatSecondsToArabicDuration(v.secondsUsed)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{v.sessionsCount} جلسة</span>
                    </div>

                    <div className="text-[10px] text-slate-500 dark:text-[#7E8BB0]">
                      آخر استخدام: {formatDateTimeAr(v.lastUsedAtMillis)}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setVouchersModalCustomer(null)}
                className="min-h-[38px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      <CustomerWifiDevicesModal
        customer={devicesModalCustomer}
        onClose={() => setDevicesModalCustomer(null)}
      />

      <CustomerAppUsageModal
        customer={appUsageModalCustomer}
        onClose={() => setAppUsageModalCustomer(null)}
        onLocalRecordChanged={handleLocalUsageChanged}
      />
    </div>
  );
}

