import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  Clock,
  CreditCard,
  Edit3,
  Info,
  Layers,
  Mail,
  MessageSquare,
  Phone,
  Search,
  Shield,
  Trash2,
  User,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { CustomerWifiDevicesModal } from './CustomerWifiDevicesModal';
import { CustomerAppUsageModal } from './CustomerAppUsageModal';
import { NitroPointIcon } from '../PointIcons';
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
  isAdminAccountRecord,
  isCustomerConnected,
} from '../../../utils/adminHubLogic';
import { validateAdminCustomerEdit } from '../../../utils/adminManagementLogic';
import { toArabicBytes } from '../../../utils/hotspotLogic';

interface AdminCustomersSectionProps {
  customers: AdminCustomerRecord[];
  customerVoucherUsages?: CustomerVoucherUsageRecord[];
  onMessageCustomer?: (customer: AdminCustomerRecord) => Promise<void> | void;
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
  focusedCustomerRequest?: { uid: string; token: number } | null;
  onClearFocusedCustomer?: () => void;
  onOpenNotificationsForSegment?: (segmentLabel: string, count: number) => void;
}

const CUSTOMER_FILTERS: Array<{ id: AdminCustomerFilter; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'ONLINE', label: 'متصلون' },
  { id: 'OFFLINE', label: 'غير متصلين' },
  { id: 'NEW', label: 'الجدد' },
  { id: 'ACTIVE', label: 'النشطون' },
  { id: 'INACTIVE_7D', label: 'خاملون +7 أيام' },
  { id: 'TOP_CONSUMERS', label: 'أعلى استهلاكاً' },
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
  onUpdateCustomer,
  onDisableCustomer,
  onPermanentDeleteCustomer,
  focusedCustomerRequest = null,
  onClearFocusedCustomer,
  onOpenNotificationsForSegment,
}: AdminCustomersSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<AdminCustomerFilter>('ALL');
  const [actionMenuUid, setActionMenuUid] = useState<string | null>(null);
  const [modalView, setModalView] = useState<
    'actions' | 'info' | 'edit' | 'confirm-disable' | 'confirm-permanent'
  >('actions');
  const [highlightedUid, setHighlightedUid] = useState<string | null>(null);
  const [missingCustomerNotice, setMissingCustomerNotice] = useState<string | null>(
    null
  );
  const [vouchersModalCustomer, setVouchersModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [devicesModalCustomer, setDevicesModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [appUsageModalCustomer, setAppUsageModalCustomer] =
    useState<AdminCustomerRecord | null>(null);
  const [localUsageMap, setLocalUsageMap] = useState<
    Record<string, AdminLocalCustomerAppUsageRecord>
  >({});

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
    setActionMenuUid(targetUid);
    setModalView('actions');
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
    if (!actionMenuUid) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActionMenuUid(null);
        setModalView('actions');
        setFormError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionMenuUid]);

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

  const connectionCounts = useMemo(() => {
    const nowMs = Date.now();
    let online = 0;
    let offline = 0;
    for (const c of customers) {
      if (c.isDeleted || c.isDisabled || isAdminAccountRecord(c)) continue;
      if (isCustomerConnected(c, nowMs)) {
        online += 1;
      } else {
        offline += 1;
      }
    }
    return { online, offline };
  }, [customers]);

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

  const actionMenuCustomer = useMemo(
    () =>
      actionMenuUid
        ? customers.find((c) => c.uid === actionMenuUid && !c.isDeleted) ?? null
        : null,
    [customers, actionMenuUid]
  );

  function closeActionMenu() {
    setActionMenuUid(null);
    setModalView('actions');
    setFormError(null);
  }

  function startEdit(customer: AdminCustomerRecord) {
    setFormError(null);
    setEditFullName(customer.fullName);
    setEditEmail(customer.email);
    setEditPhone(customer.phone);
    setEditRole(customer.role);
    setEditAttempts(String(customer.remainingAttempts));
    setModalView('edit');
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
      setModalView('info');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ تعديلات الحساب'
      );
    } finally {
      setBusyUid(null);
    }
  }

  async function handleExecuteAction(
    uid: string,
    mode: 'disable' | 'permanent'
  ) {
    setBusyUid(uid);
    try {
      if (mode === 'disable') {
        await onDisableCustomer(uid);
        setModalView('actions');
      } else {
        await onPermanentDeleteCustomer(uid);
        handleLocalUsageChanged(uid, null);
        closeActionMenu();
      }
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <div className="space-y-3.5" data-testid="admin-customers-section">
      {/* Header & Filters */}
      <div className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
              SUBSCRIBER CRM LEDGER
            </span>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] tabular-nums">
                {filter === 'MULTI_USE'
                  ? `كروت الاستخدام متعدد المشتركين (${visibleMultiUseGroups.length})`
                  : `إدارة العملاء المحلية (${visibleCustomers.length})`}
              </h3>
            </div>
          </div>

          {onOpenNotificationsForSegment &&
            filter !== 'MULTI_USE' &&
            visibleCustomers.length > 0 && (
              <button
                type="button"
                data-testid="customer-segment-notify-btn"
                onClick={() => {
                  const activeFilterObj = CUSTOMER_FILTERS.find((f) => f.id === filter);
                  onOpenNotificationsForSegment(
                    activeFilterObj?.label ?? 'العملاء',
                    visibleCustomers.length
                  );
                }}
                className="min-h-[34px] px-2.5 rounded-xl bg-[#C084FC]/12 hover:bg-[#C084FC]/20 border border-[#C084FC]/35 text-[11px] font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span>إشعار الشريحة</span>
              </button>
            )}
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {CUSTOMER_FILTERS.map((f) => {
            const active = filter === f.id;
            const label =
              f.id === 'MULTI_USE' && allMultiUseCount > 0
                ? `${f.label} (${allMultiUseCount})`
                : f.id === 'ONLINE'
                  ? `${f.label} (${connectionCounts.online})`
                  : f.id === 'OFFLINE'
                    ? `${f.label} (${connectionCounts.offline})`
                    : f.label;
            const activeClass =
              f.id === 'ONLINE'
                ? 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/45 dark:border-emerald-400/45 text-emerald-700 dark:text-emerald-300'
                : f.id === 'OFFLINE'
                  ? 'bg-slate-500/14 dark:bg-slate-400/16 border-slate-400/50 dark:border-white/20 text-slate-800 dark:text-slate-200'
                  : 'bg-purple-500/14 dark:bg-[#C084FC]/14 border-purple-500/45 dark:border-[#C084FC]/45 text-purple-800 dark:text-[#C084FC]';
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`customer-filter-${f.id}`}
                onClick={() => setFilter(f.id)}
                className={`h-8 px-3 rounded-xl text-[11px] font-extrabold whitespace-nowrap cursor-pointer border transition-all tabular-nums inline-flex items-center gap-1.5 ${
                  active
                    ? activeClass
                    : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9AA5BC] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.id === 'ONLINE' && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0"
                  />
                )}
                {f.id === 'OFFLINE' && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0"
                  />
                )}
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="rounded-xl nn-input-shell flex items-center px-3">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#9AA5BC] shrink-0" />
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
            className="w-full min-h-[42px] bg-transparent px-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="text-slate-500 dark:text-[#9AA5BC] hover:text-slate-900 dark:hover:text-white cursor-pointer"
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
            className="rounded-[22px] hud-glass-panel nn-surface-smoked p-6 text-center text-xs text-slate-600 dark:text-[#9AA5BC] space-y-1"
          >
            <Layers className="w-6 h-6 mx-auto text-purple-600 dark:text-[#C084FC] opacity-80" />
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
                className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden"
              >
                <span aria-hidden="true" className="nn-hairline-top-cyan" />
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
                      <Layers className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          dir="ltr"
                          className="font-mono text-sm font-black text-slate-900 dark:text-[#F4F6FA]"
                        >
                          {group.voucherCode}
                        </span>
                        <span className="text-[10.5px] font-extrabold text-amber-700 dark:text-[#E8CFA0] tabular-nums">
                          {group.participantsCount} عملاء مشتركين
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-600 dark:text-[#9AA5BC] truncate">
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
                        className="rounded-xl nn-surface-midnight p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                              {p.customerName}
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-600 dark:text-[#9AA5BC] flex items-center gap-2">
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
                              className="h-8 px-2.5 rounded-lg nn-header-chip text-[10.5px] font-extrabold text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>مراسلة</span>
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px] font-bold">
                              <span className="text-slate-600 dark:text-[#9AA5BC]">
                                نسبة الميجا ({toArabicBytes(p.bytesUsed)})
                              </span>
                              <span className="font-mono font-black text-purple-700 dark:text-[#C084FC] tabular-nums">
                                {p.bytesPercent}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full nn-meter-track overflow-hidden">
                              <div
                                className="h-full rounded-full nn-meter-fill-cyan"
                                style={{
                                  width: `${Math.min(100, Math.max(0, p.bytesPercent))}%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px] font-bold">
                              <span className="text-slate-600 dark:text-[#9AA5BC]">
                                نسبة الوقت ({formatSecondsToArabicDuration(p.secondsUsed)})
                              </span>
                              <span className="font-mono font-black text-amber-700 dark:text-[#E8CFA0] tabular-nums">
                                {p.secondsPercent}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full nn-meter-track overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-600 to-amber-400 dark:from-[#C29C58] dark:to-[#E8CFA0]"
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
        <div className="rounded-[22px] hud-glass-panel nn-surface-smoked p-6 text-center text-xs text-slate-600 dark:text-[#9AA5BC]">
          لا توجد سجلات عملاء محفوظة محلياً تطابق التصفية الحالية.
        </div>
      ) : (
        <div className="space-y-2" data-testid="admin-customers-list">
          {visibleCustomers.map((cust) => {
            const isHighlighted = highlightedUid === cust.uid;
            const connected = isCustomerConnected(cust);
            return (
              <button
                key={cust.uid}
                type="button"
                data-testid={`admin-customer-card-${cust.uid}`}
                onClick={() => {
                  setFormError(null);
                  setActionMenuUid(cust.uid);
                  setModalView('actions');
                }}
                aria-label={`فتح خيارات العميل ${cust.fullName || 'مشترك نيترو'}`}
                className={`w-full rounded-[18px] hud-glass-panel nn-surface-midnight px-4 py-3.5 flex items-center justify-between gap-3 text-right cursor-pointer transition-all duration-200 hover:border-purple-500/40 dark:hover:border-[#C084FC]/40 active:scale-[0.99] ${
                  isHighlighted
                    ? 'ring-2 ring-purple-500 dark:ring-[#C084FC] shadow-[0_0_24px_-6px_rgba(192,132,252,0.55)]'
                    : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-[#D4B274]/12 border border-amber-500/30 dark:border-[#D4B274]/35 flex items-center justify-center text-amber-700 dark:text-[#E8CFA0] shrink-0">
                    <User className="w-4.5 h-4.5" />
                    <span
                      aria-hidden="true"
                      className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#EEF2F8] dark:ring-[#202431] ${
                        connected
                          ? 'bg-emerald-500 dark:bg-emerald-400'
                          : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 text-right">
                    <span className="block text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                      {cust.fullName || 'مشترك نيترو'}
                    </span>
                    <span
                      data-testid={`customer-connection-status-${cust.uid}`}
                      className={`text-[10.5px] font-bold ${
                        connected
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-500 dark:text-[#9AA5BC]'
                      }`}
                    >
                      {connected ? 'متصل الآن' : 'غير متصل'}
                    </span>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-slate-400 dark:text-[#9AA5BC] shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* Customer Actions / Info / Edit Popup Modal */}
      {actionMenuCustomer && (() => {
        const cust = actionMenuCustomer;
        const syncMeta = syncBadgeMeta(cust);
        const savedUsage = localUsageMap[cust.uid] ?? null;
        const vouchersCount =
          cust.usedVouchersCount ??
          (cust.activeVoucher && cust.activeVoucher !== '—' ? 1 : 0);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-actions-modal-title"
            data-testid="customer-actions-modal"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeActionMenu();
            }}
            className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
          >
            <div className="w-full max-w-md rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-4 max-h-[88vh] flex flex-col overflow-hidden">
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {modalView !== 'actions' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setModalView('actions');
                      }}
                      aria-label="رجوع إلى قائمة خيارات العميل"
                      data-testid="customer-modal-back-btn"
                      className="w-9 h-9 rounded-xl hud-action-tile text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-purple-700 dark:text-[#D8B4FE] shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h4
                      id="customer-actions-modal-title"
                      className="text-sm font-black text-slate-900 dark:text-white truncate"
                    >
                      {cust.fullName || 'مشترك نيترو'}
                    </h4>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7] truncate">
                      {modalView === 'info'
                        ? 'معلومات العميل الكاملة'
                        : modalView === 'edit'
                          ? 'تعديل بيانات العميل'
                          : modalView === 'confirm-disable'
                            ? 'تأكيد تعطيل الحساب'
                            : modalView === 'confirm-permanent'
                              ? 'تأكيد الحذف النهائي'
                              : 'خيارات إدارة العميل'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeActionMenu}
                  aria-label="إغلاق نافذة العميل"
                  data-testid="close-customer-actions-modal-btn"
                  className="w-9 h-9 rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="overflow-y-auto pe-0.5 flex-1 space-y-3">
                {modalView === 'actions' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setModalView('info')}
                        data-testid={`info-customer-${cust.uid}`}
                        className="min-h-[52px] px-3 rounded-2xl hud-action-tile text-purple-700 dark:text-[#C084FC] text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Info className="w-4 h-4 shrink-0" />
                        <span>معلومات</span>
                      </button>

                      {onMessageCustomer && (
                        <button
                          type="button"
                          onClick={() => {
                            closeActionMenu();
                            void onMessageCustomer(cust);
                          }}
                          data-testid={`message-customer-${cust.uid}`}
                          className="min-h-[52px] px-3 rounded-2xl hud-action-tile text-emerald-700 dark:text-emerald-300 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>مراسلة</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          closeActionMenu();
                          setVouchersModalCustomer(cust);
                        }}
                        data-testid={`view-vouchers-customer-${cust.uid}`}
                        className="min-h-[52px] px-3 rounded-2xl hud-action-tile text-purple-700 dark:text-[#C084FC] text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CreditCard className="w-4 h-4 shrink-0" />
                        <span>الكروت</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          closeActionMenu();
                          setDevicesModalCustomer(cust);
                        }}
                        data-testid={`view-devices-customer-${cust.uid}`}
                        className="min-h-[52px] px-3 rounded-2xl hud-action-tile text-purple-700 dark:text-[#D8B4FE] text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Wifi className="w-4 h-4 shrink-0" />
                        <span>الأجهزة</span>
                      </button>
                    </div>

                    {/* Moved from old Details drawer: Fetch App Usage button */}
                    <button
                      type="button"
                      onClick={() => {
                        closeActionMenu();
                        setAppUsageModalCustomer(cust);
                      }}
                      data-testid={`view-app-usage-customer-${cust.uid}`}
                      className="w-full min-h-[54px] px-4 rounded-2xl hud-cta-primary text-xs font-black flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <BarChart3 className="w-4.5 h-4.5 shrink-0" />
                        <span className="truncate">
                          {savedUsage
                            ? 'عرض تقرير استهلاك التطبيقات'
                            : 'جلب استهلاك التطبيقات'}
                        </span>
                      </span>
                      {savedUsage && (
                        <span className="text-[10px] font-mono opacity-90 shrink-0 tabular-nums">
                          {toArabicBytes(savedUsage.today.totalBytes)}
                        </span>
                      )}
                    </button>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => startEdit(cust)}
                        data-testid={`edit-customer-${cust.uid}`}
                        className="min-h-[48px] px-2 rounded-2xl hud-action-tile text-purple-700 dark:text-[#D8B4FE] text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                        <span>تعديل</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalView('confirm-disable')}
                        data-testid={`disable-customer-${cust.uid}`}
                        className="min-h-[48px] px-2 rounded-2xl hud-action-tile text-amber-700 dark:text-amber-300 text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer"
                      >
                        <Archive className="w-4 h-4" />
                        <span>تعطيل</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalView('confirm-permanent')}
                        data-testid={`delete-customer-${cust.uid}`}
                        className="min-h-[48px] px-2 rounded-2xl hud-action-tile hud-action-tile-danger text-rose-600 dark:text-rose-300 text-[11px] font-extrabold flex flex-col items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>حذف نهائي</span>
                      </button>
                    </div>
                  </div>
                )}

                {modalView === 'info' && (
                  <div
                    data-testid={`customer-details-${cust.uid}`}
                    className="space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${syncMeta.className}`}
                      >
                        {syncMeta.label}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border bg-[#A9833C]/14 border-[#A9833C]/40 dark:border-[#D4B274]/45 text-[#7A591F] dark:text-[#E8C98F]">
                        {cust.role === 'admin' ? 'مدير' : 'مشترك'}
                      </span>
                      {cust.isDisabled && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border bg-rose-500/14 dark:bg-rose-500/20 border-rose-500/45 dark:border-rose-400/50 text-rose-700 dark:text-rose-200">
                          معطّل
                        </span>
                      )}
                    </div>

                    <div className="rounded-2xl hud-subpanel p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9CA8C7] shrink-0">
                          <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-[#93C5FD]" />
                          <span>البريد</span>
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] font-bold text-slate-900 dark:text-white break-all text-left"
                        >
                          {cust.email || '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9CA8C7] shrink-0">
                          <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
                          <span>الهاتف</span>
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                        >
                          {cust.phone || '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
                        <span className="text-[11px] text-slate-600 dark:text-[#9CA8C7] shrink-0">
                          UID
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[10px] text-slate-700 dark:text-[#CBD5E1] break-all text-left"
                        >
                          {cust.uid}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">الكروت</div>
                        <div className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
                          {vouchersCount}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="inline-flex items-center gap-1 text-slate-600 dark:text-[#9CA8C7]">
                          <NitroPointIcon size="xs" alt="" />
                          <span>نقاط نيترو</span>
                        </div>
                        <div className="font-mono font-bold text-purple-700 dark:text-[#C084FC] tabular-nums mt-0.5">
                          {cust.remainingAttempts}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">الاستهلاك</div>
                        <div className="font-mono font-black text-purple-700 dark:text-[#C084FC] tabular-nums">
                          {toArabicBytes(cust.bytesUsedTotal)}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">عدد الجلسات</div>
                        <div className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
                          {cust.sessionsCount ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">مرات الفوز</div>
                        <div className="font-mono font-black text-[#9E7835] dark:text-[#E8C98F] tabular-nums">
                          {cust.wheelWinsCount ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">رسائل الدعم</div>
                        <div className="font-mono font-black text-blue-700 dark:text-[#93C5FD] tabular-nums">
                          {cust.supportMessagesCount ?? 0}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">تاريخ التسجيل</div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDateTimeAr(cust.createdAtMillis)}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">آخر اتصال</div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDateTimeAr(cust.lastConnectedAtMillis)}
                        </div>
                      </div>
                      <div className="rounded-xl hud-subpanel p-2.5">
                        <div className="text-slate-600 dark:text-[#9CA8C7]">آخر مزامنة</div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-300">
                          {formatDateTimeAr(cust.lastSyncedAtMillis)}
                        </div>
                      </div>
                    </div>

                    {savedUsage && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-2.5 text-[11px] text-emerald-800 dark:text-emerald-200 font-bold">
                        لقطة استهلاك التطبيقات محفوظة بهاتفك · اليوم: {toArabicBytes(savedUsage.today.totalBytes)} · آخر جلب: {formatDateTimeAr(savedUsage.fetchedAtMillis)}
                      </div>
                    )}
                  </div>
                )}

                {(modalView === 'confirm-disable' ||
                  modalView === 'confirm-permanent') && (
                  <div
                    className={`rounded-2xl p-4 space-y-3 border ${
                      modalView === 'confirm-permanent'
                        ? 'bg-rose-500/12 dark:bg-rose-500/14 border-rose-500/45 dark:border-rose-500/50'
                        : 'bg-amber-500/12 dark:bg-amber-500/14 border-amber-500/45 dark:border-amber-400/45'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white leading-relaxed">
                      {modalView === 'confirm-permanent'
                        ? `تأكيد الحذف النهائي لحساب (${cust.fullName})؟ سيتم مسح الحساب وفك ارتباط معرف الجهاز لتمكينه من التسجيل لاحقاً بحساب جديد دون حظر أو تصنيف متعدد.`
                        : `تأكيد تعطيل وأرشفة حساب (${cust.fullName})؟`}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyUid === cust.uid}
                        onClick={() =>
                          void handleExecuteAction(
                            cust.uid,
                            modalView === 'confirm-permanent'
                              ? 'permanent'
                              : 'disable'
                          )
                        }
                        data-testid={`confirm-customer-action-${cust.uid}`}
                        className={`min-h-[40px] px-4 rounded-xl text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                          modalView === 'confirm-permanent'
                            ? 'bg-rose-600 hover:bg-rose-500'
                            : 'bg-amber-600 hover:bg-amber-500'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {modalView === 'confirm-permanent'
                            ? 'حذف نهائي وتحرير الجهاز'
                            : 'تأكيد التعطيل'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalView('actions')}
                        className="min-h-[40px] px-3.5 rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {modalView === 'edit' && (
                  <form
                    onSubmit={(e) => void handleSaveEdit(e, cust.uid)}
                    className="space-y-3"
                    noValidate
                  >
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

                      <label className="space-y-1 block sm:col-span-2">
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

                      <label className="space-y-1 block">
                        <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                          الصلاحية
                        </span>
                        <div className="relative flex items-center rounded-xl hud-input-chassis px-2">
                          <Shield className="w-3.5 h-3.5 text-[#9E7835] dark:text-[#D4B274] shrink-0" />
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
                        className="min-h-[40px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {busyUid === cust.uid ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalView('actions')}
                        className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-bold text-slate-600 dark:text-[#9CA8C7] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        );
      })()}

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
                <span className="w-10 h-10 rounded-xl bg-purple-500/14 dark:bg-[#C084FC]/16 border border-purple-500/40 dark:border-[#C084FC]/45 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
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
                      <span className="font-mono text-purple-700 dark:text-[#C084FC]">
                        {toArabicBytes(v.bytesUsed)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono text-[#9E7835] dark:text-[#E8C98F]">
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

