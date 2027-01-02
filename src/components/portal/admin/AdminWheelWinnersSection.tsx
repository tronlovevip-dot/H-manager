import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Eye,
  EyeOff,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  GameWinnerRecord,
  WheelDeliveryStatus,
  WheelWinnerStatusFilter,
} from '../../../types/nitroFeatures';
import {
  computeWheelWinnerStatusCounts,
  filterWheelOnlyWinners,
  maskPrizeCode,
  normalizeWinnerDeliveryStatus,
  reconcileVisibleWinnerSelection,
  wheelDeliveryStatusArabicLabel,
} from '../../../utils/adminHubLogic';
import { gameTypeArabicLabel } from '../../../utils/nitroFeaturesLogic';

interface AdminWheelWinnersSectionProps {
  winners: GameWinnerRecord[];
  onUpdateWinnerDeliveryStatus: (
    winId: string,
    status: WheelDeliveryStatus
  ) => Promise<void> | void;
  onRevealPrizeCode?: (prizeVoucherId: string) => Promise<string | null>;
  onDeleteWinners?: (ids: string[]) => Promise<void>;
}

type WinnersSubTab = 'list' | 'delete';

const DELIVERY_OPTIONS: Array<{ value: WheelDeliveryStatus; label: string }> = [
  { value: 'ASSIGNED', label: 'مخصص' },
  { value: 'DELIVERED', label: 'تم التسليم' },
  { value: 'REDEEMED', label: 'تم التفعيل' },
  { value: 'OUT_OF_STOCK', label: 'نفذ المخزون' },
];

const DELIVERY_STATUS_TEXT_COLOR: Record<WheelDeliveryStatus, string> = {
  ASSIGNED: 'text-purple-700 dark:text-[#C084FC]',
  DELIVERED: 'text-emerald-700 dark:text-emerald-300',
  REDEEMED: 'text-amber-800 dark:text-[#E8C98F]',
  OUT_OF_STOCK: 'text-rose-700 dark:text-rose-300',
  PENDING_ASSIGNMENT: 'text-amber-700 dark:text-amber-300',
};

function formatWinnerDate(millis: number): string {
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminWheelWinnersSection({
  winners,
  onUpdateWinnerDeliveryStatus,
  onRevealPrizeCode,
  onDeleteWinners,
}: AdminWheelWinnersSectionProps) {
  const [subTab, setSubTab] = useState<WinnersSubTab>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDateYmd, setFromDateYmd] = useState('');
  const [toDateYmd, setToDateYmd] = useState('');
  const [deliveryStatusFilter, setDeliveryStatusFilter] =
    useState<WheelWinnerStatusFilter>('ALL');
  const [revealedCodes, setRevealedCodes] = useState<Record<string, string>>(
    {}
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null
  );
  const [deleteBusy, setDeleteBusy] = useState(false);

  const statusCounts = useMemo(
    () =>
      computeWheelWinnerStatusCounts({
        winners,
        searchQuery,
        fromDateYmd: fromDateYmd || undefined,
        toDateYmd: toDateYmd || undefined,
      }),
    [winners, searchQuery, fromDateYmd, toDateYmd]
  );

  const filteredWinners = useMemo(
    () =>
      filterWheelOnlyWinners({
        winners,
        searchQuery,
        fromDateYmd: fromDateYmd || undefined,
        toDateYmd: toDateYmd || undefined,
        deliveryStatusFilter,
      }),
    [winners, searchQuery, fromDateYmd, toDateYmd, deliveryStatusFilter]
  );

  const statusFilterButtons = useMemo(() => {
    const base: Array<{
      id: WheelWinnerStatusFilter;
      label: string;
      count: number;
      activeClass: string;
    }> = [
      {
        id: 'ALL',
        label: 'الكل',
        count: statusCounts.ALL,
        activeClass:
          'bg-[#7C3AED]/14 dark:bg-[#C084FC]/16 border-purple-500/55 dark:border-[#C084FC]/55 text-purple-900 dark:text-white',
      },
      {
        id: 'ASSIGNED',
        label: 'مخصص',
        count: statusCounts.ASSIGNED,
        activeClass:
          'bg-purple-500/18 dark:bg-[#C084FC]/20 border-purple-500/60 dark:border-[#C084FC]/55 text-purple-900 dark:text-[#C084FC]',
      },
      {
        id: 'DELIVERED',
        label: 'تم التسليم',
        count: statusCounts.DELIVERED,
        activeClass:
          'bg-emerald-500/18 dark:bg-emerald-500/22 border-emerald-500/60 dark:border-emerald-400/55 text-emerald-900 dark:text-emerald-200',
      },
      {
        id: 'REDEEMED',
        label: 'تم التفعيل',
        count: statusCounts.REDEEMED,
        activeClass:
          'bg-[#A9833C]/16 dark:bg-[#D4B274]/18 border-[#A9833C]/50 dark:border-[#D4B274]/55 text-[#7A591F] dark:text-[#E8C98F]',
      },
      {
        id: 'OUT_OF_STOCK',
        label: 'نفذ المخزون',
        count: statusCounts.OUT_OF_STOCK,
        activeClass:
          'bg-rose-500/18 dark:bg-rose-500/22 border-rose-500/60 dark:border-rose-400/55 text-rose-900 dark:text-rose-200',
      },
    ];
    if (statusCounts.PENDING_ASSIGNMENT > 0) {
      base.push({
        id: 'PENDING_ASSIGNMENT',
        label: 'قيد التخصيص',
        count: statusCounts.PENDING_ASSIGNMENT,
        activeClass:
          'bg-amber-500/18 dark:bg-amber-500/22 border-amber-500/60 dark:border-amber-400/55 text-amber-900 dark:text-amber-200',
      });
    }
    return base;
  }, [statusCounts]);

  const visibleIds = useMemo(
    () => filteredWinners.map((item) => item.winner.id),
    [filteredWinners]
  );

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const reconciled = reconcileVisibleWinnerSelection(prev, visibleIds);
      if (reconciled.length === prev.size) return prev;
      return new Set(reconciled);
    });
  }, [visibleIds]);

  const activeScopeSummary = useMemo(() => {
    const parts: string[] = [];
    const statusLabel =
      deliveryStatusFilter === 'ALL'
        ? 'كل الحالات'
        : wheelDeliveryStatusArabicLabel(deliveryStatusFilter);
    parts.push(statusLabel);
    if (fromDateYmd || toDateYmd) {
      const fromText = fromDateYmd || 'البداية';
      const toText = toDateYmd || 'الآن';
      parts.push(`${fromText} ← ${toText}`);
    }
    if (searchQuery.trim()) {
      parts.push(`بحث: "${searchQuery.trim()}"`);
    }
    return parts.join(' · ');
  }, [deliveryStatusFilter, fromDateYmd, toDateYmd, searchQuery]);

  const selectedVisibleCount = useMemo(
    () => visibleIds.filter((id) => selectedIds.has(id)).length,
    [visibleIds, selectedIds]
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      fromDateYmd ||
      toDateYmd ||
      deliveryStatusFilter !== 'ALL'
  );

  function handleResetFilters() {
    setSearchQuery('');
    setFromDateYmd('');
    setToDateYmd('');
    setDeliveryStatusFilter('ALL');
  }

  function handleToggleSelectOne(winId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(winId)) {
        next.delete(winId);
      } else {
        next.add(winId);
      }
      return next;
    });
  }

  function handleToggleSelectAllVisible() {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        return new Set();
      }
      return new Set(visibleIds);
    });
  }

  async function handleToggleReveal(w: GameWinnerRecord) {
    if (revealedCodes[w.id]) {
      setRevealedCodes((prev) => {
        const next = { ...prev };
        delete next[w.id];
        return next;
      });
      return;
    }

    if (w.prizeVoucherId && onRevealPrizeCode) {
      const decrypted = await onRevealPrizeCode(w.prizeVoucherId);
      if (decrypted) {
        setRevealedCodes((prev) => ({ ...prev, [w.id]: decrypted }));
        return;
      }
    }

    if (w.freeVoucher) {
      setRevealedCodes((prev) => ({ ...prev, [w.id]: w.freeVoucher }));
    }
  }

  async function handleConfirmDelete() {
    if (!onDeleteWinners || !pendingDeleteIds || pendingDeleteIds.length === 0) {
      return;
    }
    setDeleteBusy(true);
    try {
      await onDeleteWinners(pendingDeleteIds);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of pendingDeleteIds) next.delete(id);
        return next;
      });
      setPendingDeleteIds(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="admin-wheel-winners-section">
      {/* Sub-Tabs Switcher: قائمة الفائزون | حذف */}
      <div
        role="tablist"
        aria-label="أقسام الفائزون"
        className="rounded-2xl hud-glass-panel p-1.5 grid grid-cols-2 gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'list'}
          data-testid="winners-subtab-list"
          onClick={() => setSubTab('list')}
          className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'list'
              ? 'bg-gradient-to-r from-[#A9833C]/18 to-purple-500/16 dark:from-[#D4B274]/22 dark:to-[#C084FC]/18 border border-[#A9833C]/45 dark:border-[#D4B274]/50 text-slate-900 dark:text-white'
              : 'text-slate-600 dark:text-[#9CA8C7] hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <Trophy className="w-3.5 h-3.5 text-[#9E7835] dark:text-[#E8C98F]" />
          <span>قائمة الفائزون</span>
          <span className="font-mono tabular-nums text-[11px] opacity-80">
            ({statusCounts.ALL})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'delete'}
          data-testid="winners-subtab-delete"
          onClick={() => setSubTab('delete')}
          className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'delete'
              ? 'bg-rose-500/18 dark:bg-rose-500/24 border border-rose-500/55 dark:border-rose-400/55 text-rose-800 dark:text-rose-100'
              : 'text-slate-600 dark:text-[#9CA8C7] hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-300" />
          <span>حذف</span>
          {selectedIds.size > 0 && (
            <span className="font-mono tabular-nums text-[11px] text-rose-700 dark:text-rose-200">
              ({selectedIds.size})
            </span>
          )}
        </button>
      </div>

      {/* Wheel Winners Filter Bar */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {subTab === 'delete' ? (
              <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-300 shrink-0" />
            ) : (
              <Trophy className="w-4 h-4 text-[#9E7835] dark:text-[#E8C98F] shrink-0" />
            )}
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
              {subTab === 'delete'
                ? `تنظيف وحذف سجلات الفائزين (${filteredWinners.length})`
                : `الفائزون ببطائق نيترو والسجل التاريخي (${filteredWinners.length})`}
            </h3>
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[10.5px] font-bold text-purple-700 dark:text-[#C084FC] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>مسح الفلاتر</span>
            </button>
          ) : (
            <span className="text-[10.5px] font-mono text-purple-700 dark:text-[#C084FC] whitespace-nowrap shrink-0">
              NITRO CARDS · ADMIN MT
            </span>
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#9CA8C7] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الفائز، المعرف UID، رقم الهاتف، أو الكود..."
            aria-label="بحث في سجل الفائزين ببطائق نيترو"
            className="w-full h-9 pr-9 pl-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none focus:border-purple-500 dark:focus:border-[#C084FC]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="rounded-xl hud-subpanel px-2.5 py-1.5 block">
            <span className="text-[10px] text-slate-600 dark:text-[#9CA8C7] block">
              من تاريخ
            </span>
            <input
              type="date"
              value={fromDateYmd}
              onChange={(e) => setFromDateYmd(e.target.value)}
              className="w-full h-7 bg-transparent text-[11px] font-mono text-slate-900 dark:text-white focus:outline-none"
            />
          </label>
          <label className="rounded-xl hud-subpanel px-2.5 py-1.5 block">
            <span className="text-[10px] text-slate-600 dark:text-[#9CA8C7] block">
              إلى تاريخ
            </span>
            <input
              type="date"
              value={toDateYmd}
              onChange={(e) => setToDateYmd(e.target.value)}
              className="w-full h-7 bg-transparent text-[11px] font-mono text-slate-900 dark:text-white focus:outline-none"
            />
          </label>
        </div>

        {/* Gift / Delivery Status Quick Filters with Counts right below dates */}
        <div
          data-testid="winners-status-filter-bar"
          className="pt-1 border-t border-slate-200/80 dark:border-white/[0.08] space-y-1.5"
        >
          <div className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            فرز حسب حالة الهدية:
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {statusFilterButtons.map((btn) => {
              const isActive = deliveryStatusFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  data-testid={`winner-status-filter-${btn.id}`}
                  aria-pressed={isActive}
                  onClick={() => setDeliveryStatusFilter(btn.id)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? btn.activeClass
                      : 'bg-white/70 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.12] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <span>{btn.label}</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-90">
                    ({btn.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Sub-Tab 1: Winners List */}
      {subTab === 'list' && (
        <>
          {filteredWinners.length === 0 ? (
            <div className="rounded-[22px] hud-glass-panel p-6 text-center space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
                لا توجد حالات فوز مطابقة للتصفية المحددة.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl hud-action-tile text-xs font-bold text-purple-700 dark:text-[#C084FC] cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>عرض كل الفائزين</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredWinners.map(({ winner: w, priorWinsCount }) => {
                const revealed = revealedCodes[w.id];
                const currentDelivery = normalizeWinnerDeliveryStatus(w);
                const maskedDisplay =
                  currentDelivery === 'OUT_OF_STOCK'
                    ? 'نفذ المخزون'
                    : revealed ?? w.maskedPrizeCode ?? maskPrizeCode(w.freeVoucher);

                return (
                  <div
                    key={w.id}
                    data-testid={`wheel-winner-row-${w.id}`}
                    className="rounded-[20px] hud-glass-panel p-3.5 space-y-2.5 overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                            {w.userName || 'مشترك نيترو'}
                          </span>
                          <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                            {gameTypeArabicLabel(w.gameType)}
                            {priorWinsCount > 0 && (
                              <span className="text-purple-700 dark:text-[#C084FC] font-mono tabular-nums">
                                {' '}
                                · فوز سابق: {priorWinsCount}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                          <span>UID: {w.uid || '—'}</span>
                          {w.userPhone && (
                            <>
                              <span>·</span>
                              <span dir="ltr">{w.userPhone}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatWinnerDate(w.wonAtMillis)}</span>
                        </div>
                      </div>

                      {/* Delivery Status Selector */}
                      <select
                        value={currentDelivery}
                        onChange={(e) =>
                          void onUpdateWinnerDeliveryStatus(
                            w.id,
                            e.target.value as WheelDeliveryStatus
                          )
                        }
                        aria-label={`حالة تسليم جائزة ${w.userName || w.id}`}
                        className="h-8 px-2 rounded-xl bg-white dark:bg-[#070A19] border border-slate-200 dark:border-white/[0.15] text-[11px] font-extrabold text-slate-900 dark:text-white focus:outline-none shrink-0"
                      >
                        {DELIVERY_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white"
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="rounded-xl hud-subpanel px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] shrink-0">
                          كرت الجائزة:
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono font-black text-emerald-700 dark:text-emerald-300 truncate"
                        >
                          {maskedDisplay}
                        </span>
                        {currentDelivery !== 'OUT_OF_STOCK' &&
                          (w.prizeVoucherId || w.freeVoucher) && (
                            <button
                              type="button"
                              onClick={() => void handleToggleReveal(w)}
                              aria-label={
                                revealed ? 'إخفاء كرت الجائزة' : 'كشف كرت الجائزة'
                              }
                              className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] flex items-center justify-center text-purple-700 dark:text-[#D8B4FE] cursor-pointer shrink-0"
                            >
                              {revealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                      </div>
                      <span className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                        {w.prizeProfile}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Sub-Tab 2: Bulk Delete Winners (Local + Cloud) */}
      {subTab === 'delete' && (
        <section
          data-testid="winners-delete-tab-panel"
          className="space-y-3"
        >
          {/* Bulk Action Toolbar */}
          <div className="rounded-[20px] hud-glass-panel p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                data-testid="winners-select-all-btn"
                disabled={visibleIds.length === 0 || deleteBusy}
                onClick={handleToggleSelectAllVisible}
                className="min-h-[38px] px-3 py-1.5 rounded-xl hud-action-tile text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
                ) : (
                  <Square className="w-4 h-4 text-slate-500 dark:text-[#9CA8C7]" />
                )}
                <span>
                  {allVisibleSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
                </span>
              </button>

              <div className="space-y-0.5">
                <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-[#9CA8C7] block">
                  المحدد: {selectedVisibleCount} من {visibleIds.length}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-[#94A3B8] block">
                  ضمن النطاق المعروض: {activeScopeSummary}
                </span>
              </div>
            </div>

            <button
              type="button"
              data-testid="winners-delete-selected-btn"
              disabled={selectedVisibleCount === 0 || deleteBusy || !onDeleteWinners}
              onClick={() =>
                setPendingDeleteIds(reconcileVisibleWinnerSelection(selectedIds, visibleIds))
              }
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-rose-600/35 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف المحدد نهائياً ({selectedVisibleCount})</span>
            </button>
          </div>

          {filteredWinners.length === 0 ? (
            <div className="rounded-[22px] hud-glass-panel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
              لا توجد سجلات فائزين متاحة للحذف في النطاق المحدد.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredWinners.map(({ winner: w }) => {
                const isSelected = selectedIds.has(w.id);
                const status = normalizeWinnerDeliveryStatus(w);
                const statusLabel = wheelDeliveryStatusArabicLabel(status);
                const maskedDisplay =
                  status === 'OUT_OF_STOCK'
                    ? 'نفذ المخزون'
                    : w.maskedPrizeCode ?? maskPrizeCode(w.freeVoucher);

                return (
                  <button
                    key={w.id}
                    type="button"
                    data-testid={`winner-delete-row-${w.id}`}
                    aria-pressed={isSelected}
                    onClick={() => handleToggleSelectOne(w.id)}
                    className={`w-full text-right rounded-[18px] p-3 border transition-colors flex items-start justify-between gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'bg-rose-500/10 dark:bg-rose-500/16 border-rose-500/55 dark:border-rose-400/55'
                        : 'hud-glass-panel border-slate-200/80 dark:border-white/[0.1] hover:border-slate-300 dark:hover:border-white/[0.22]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="mt-0.5 text-rose-600 dark:text-rose-300 shrink-0">
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-[#64748B]" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {w.userName || 'مشترك نيترو'}
                          </span>
                          <span
                            className={`text-[10.5px] font-extrabold ${DELIVERY_STATUS_TEXT_COLOR[status]}`}
                          >
                            · {statusLabel}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-mono tabular-nums text-slate-600 dark:text-[#9CA8C7] flex flex-wrap items-center gap-1.5">
                          <span>UID: {w.uid || '—'}</span>
                          {w.userPhone && (
                            <>
                              <span>·</span>
                              <span dir="ltr">{w.userPhone}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatWinnerDate(w.wonAtMillis)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-left shrink-0 space-y-0.5">
                      <div
                        dir="ltr"
                        className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-300"
                      >
                        {maskedDisplay}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate max-w-[130px]">
                        {w.prizeProfile}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Confirmation Dialog for Permanent Dual Deletion (Local + Cloud) */}
      {pendingDeleteIds && pendingDeleteIds.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-winners-delete-title"
          data-testid="confirm-winners-delete-dialog"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
        >
          <div className="w-full max-w-md rounded-[24px] hud-glass-panel border border-rose-500/45 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-rose-500/18 border border-rose-500/45 flex items-center justify-center text-rose-600 dark:text-rose-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div>
                  <h4
                    id="confirm-winners-delete-title"
                    className="text-sm font-black text-slate-900 dark:text-white"
                  >
                    تأكيد الحذف النهائي للفائزين
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                    إجراء نهائي من القاعدة المحلية والسحابة معاً
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setPendingDeleteIds(null)}
                aria-label="إغلاق نافذة التأكيد"
                className="w-8 h-8 rounded-lg hud-action-tile flex items-center justify-center text-slate-500 dark:text-[#9CA8C7] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl hud-subpanel p-3 text-xs text-slate-800 dark:text-slate-200 leading-relaxed space-y-1.5">
              <p>
                سيتم حذف{' '}
                <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-300">
                  {pendingDeleteIds.length}
                </strong>{' '}
                سجل فائز نهائياً من{' '}
                <strong>التخزين المحلي وسحابة Firestore</strong> معاً لتنظيف القائمة المتراكمة.
              </p>
              <p className="text-[11px] text-purple-700 dark:text-[#C084FC] font-semibold">
                النطاق المحدد للحذف: {activeScopeSummary} (من أصل {visibleIds.length} ظاهر)
              </p>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                لا يمكن التراجع عن هذا الحذف بعد التأكيد، بينما تبقى حسابات العملاء وكروت الجوائز وسجلات الاستخدام منفصلة تماماً.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setPendingDeleteIds(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl hud-action-tile text-xs font-bold text-slate-700 dark:text-[#CBD5E1] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="confirm-winners-delete-submit"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {deleteBusy ? 'جارٍ الحذف النهائي...' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
