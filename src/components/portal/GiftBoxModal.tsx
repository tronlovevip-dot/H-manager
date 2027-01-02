import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Gift,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { UserMyPrizeRecord } from '../../types/nitroFeatures';
import {
  filterVisibleCustomerGifts,
  GIFT_BOX_SOFT_DELETE_NOTICE_AR,
  resolveGiftBoxStatus,
} from '../../utils/nitroGiftBoxLogic';
import {
  filterGiftBoxByTab,
  type GiftBoxFilterTab,
} from '../../utils/hudMotionAndUxLogic';
import { gameTypeArabicLabel } from '../../utils/nitroFeaturesLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';

interface GiftBoxModalProps {
  isOpen: boolean;
  onClose: () => void;
  uid: string;
  prizes: UserMyPrizeRecord[];
  onSoftDeleteGift: (prizeDeliveryId: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onUseGiftCode?: (code: string) => void;
  isRefreshing?: boolean;
}

function formatGiftDateAr(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'غير محدد';
  try {
    return new Date(ms).toLocaleString('ar-YE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

export function GiftBoxModal({
  isOpen,
  onClose,
  uid,
  prizes,
  onSoftDeleteGift,
  onRefresh,
  onUseGiftCode,
  isRefreshing = false,
}: GiftBoxModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    id: string;
    messageAr: string;
    isWarning: boolean;
  } | null>(null);
  const [expandedDetailsId, setExpandedDetailsId] = useState<string | null>(null);
  const [confirmDeleteGift, setConfirmDeleteGift] =
    useState<UserMyPrizeRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<GiftBoxFilterTab>('ALL');

  const visibleGifts = useMemo(
    () => filterVisibleCustomerGifts(prizes, uid || undefined),
    [prizes, uid]
  );

  const filterSummary = useMemo(
    () => filterGiftBoxByTab(visibleGifts, activeFilter),
    [visibleGifts, activeFilter]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (confirmDeleteGift) {
        if (!deletingId) {
          setConfirmDeleteGift(null);
        }
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, confirmDeleteGift, deletingId, onClose]);

  useHardwareBackHandler(
    isOpen,
    () => {
      if (confirmDeleteGift) {
        if (!deletingId) {
          setConfirmDeleteGift(null);
        }
        return;
      }
      onClose();
    },
    BACK_PRIORITY_MODAL
  );

  if (!isOpen) return null;

  async function handleCopyCode(gift: UserMyPrizeRecord) {
    const code = (gift.prizeCode || '').trim();
    if (!code) return;
    AndroidBridge.haptic('light');
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }

    const meta = resolveGiftBoxStatus(gift);
    setCopiedId(gift.prizeDeliveryId);
    setCopyFeedback({
      id: gift.prizeDeliveryId,
      isWarning: !meta.canCopyNormally,
      messageAr: meta.canCopyNormally
        ? 'تم نسخ كود الجائزة بنجاح.'
        : `تم النسخ، تنبيه: هذا الكود ${meta.labelAr}.`,
    });
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === gift.prizeDeliveryId ? null : prev));
    }, 2400);
  }

  async function handleConfirmSoftDelete() {
    if (!confirmDeleteGift || deletingId) return;
    const target = confirmDeleteGift;
    setDeletingId(target.prizeDeliveryId);
    AndroidBridge.haptic('medium');
    try {
      await onSoftDeleteGift(target.prizeDeliveryId);
      setConfirmDeleteGift(null);
      if (expandedDetailsId === target.prizeDeliveryId) {
        setExpandedDetailsId(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  const filterTabs: Array<{
    id: GiftBoxFilterTab;
    label: string;
    count: number;
  }> = [
    { id: 'ALL', label: 'الكل', count: filterSummary.allCount },
    { id: 'AVAILABLE', label: 'متاح', count: filterSummary.availableCount },
    { id: 'ARCHIVE', label: 'مستخدم / منتهي', count: filterSummary.archiveCount },
  ];

  const modalContent = (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="صندوق الهدايا"
      data-testid="nitro-gift-box-modal"
      className="fixed inset-0 z-[90] flex items-center justify-center nitro-safe-modal bg-slate-950/65 dark:bg-[#050311]/88 backdrop-blur-md"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget && !confirmDeleteGift) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="relative w-full max-w-lg max-h-[88vh] flex flex-col rounded-[28px] hud-glass-panel border border-[#D4B274]/45 dark:border-[#C084FC]/35 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.32)] dark:shadow-[0_28px_70px_-12px_rgba(0,0,0,0.92)] overflow-hidden"
      >
        {/* Decorative top glow line */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#D4B274]/80 via-[#C084FC]/75 to-transparent"
        />

        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0 bg-gradient-to-l from-[#C084FC]/[0.06] via-transparent to-[#D4B274]/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#D4B274]/26 via-[#D4B274]/14 to-[#C084FC]/16 border border-[#D4B274]/50 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F] shadow-[0_6px_18px_-8px_rgba(212,178,116,0.45)] shrink-0">
              <Gift className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
                  صندوق الهدايا
                </h2>
                <span
                  data-testid="gift-box-modal-count"
                  className="px-2 py-0.5 rounded-lg bg-amber-500/18 dark:bg-amber-400/20 border border-amber-500/40 text-[11px] font-mono font-black text-amber-800 dark:text-amber-200 tabular-nums"
                >
                  {visibleGifts.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#A5B4D4] truncate">
                أكواد الجوائز المحفوظة في حسابك من لعبة بطائق نيترو
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRefresh && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void onRefresh()}
                aria-label="تحديث صندوق الهدايا"
                className="min-w-[40px] min-h-[40px] rounded-xl hud-action-tile flex items-center justify-center text-purple-700 dark:text-[#C084FC] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق صندوق الهدايا"
              data-testid="gift-box-close-btn"
              className="min-w-[40px] min-h-[40px] rounded-xl hud-action-tile flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Segmented Filter Tabs */}
        {visibleGifts.length > 0 && (
          <div
            role="tablist"
            aria-label="تصفية هدايا صندوق الهدايا"
            data-testid="gift-box-filter-tabs"
            className="px-4 sm:px-5 pt-3 pb-1 shrink-0"
          >
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]">
              {filterTabs.map((tab) => {
                const isSelected = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`gift-box-filter-${tab.id.toLowerCase()}`}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      setActiveFilter(tab.id);
                    }}
                    className={`min-h-[36px] px-2 rounded-xl text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] ${
                      isSelected
                        ? 'bg-white dark:bg-[#131B36] text-slate-900 dark:text-white border border-purple-500/35 dark:border-[#C084FC]/40 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    <span
                      className={`font-mono text-[10px] font-black tabular-nums px-1.5 py-0.5 rounded-md ${
                        isSelected
                          ? 'bg-purple-500/15 dark:bg-[#C084FC]/18 text-purple-700 dark:text-[#C084FC]'
                          : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Gift Cards Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {visibleGifts.length === 0 ? (
            <div
              data-testid="gift-box-empty-state"
              className="rounded-2xl hud-subpanel p-8 text-center space-y-3"
            >
              <div className="w-14 h-14 mx-auto rounded-2xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-400/35 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-600 dark:text-[#C084FC]">
                <Sparkles className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  صندوق الهدايا فارغ حالياً
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed max-w-xs mx-auto">
                  عند فوزك بأي جائزة في لعبة بطائق نيترو سيتم حفظ كود الجائزة هنا تلقائياً ليبقى متاحاً في حسابك عبر جميع أجهزتك.
                </p>
              </div>
            </div>
          ) : filterSummary.filtered.length === 0 ? (
            <div
              data-testid="gift-box-filtered-empty"
              className="rounded-2xl hud-subpanel p-6 text-center space-y-3"
            >
              <div className="text-sm font-black text-slate-900 dark:text-white">
                لا توجد هدايا ضمن هذا التصنيف
              </div>
              <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
                يمكنك عرض جميع الهدايا المحفوظة في صندوقك بنقرة واحدة.
              </p>
              <button
                type="button"
                onClick={() => setActiveFilter('ALL')}
                className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-extrabold text-purple-700 dark:text-[#C084FC] cursor-pointer"
              >
                عرض كل الهدايا ({filterSummary.allCount})
              </button>
            </div>
          ) : (
            filterSummary.filtered.map((gift) => {
              const statusMeta = resolveGiftBoxStatus(gift);
              const isCopied = copiedId === gift.prizeDeliveryId;
              const isExpanded = expandedDetailsId === gift.prizeDeliveryId;
              const feedbackForItem =
                copyFeedback?.id === gift.prizeDeliveryId ? copyFeedback : null;
              const trimmedCode = (gift.prizeCode || '').trim();
              const canOneTapApply =
                statusMeta.codeStatus === 'AVAILABLE' &&
                Boolean(onUseGiftCode) &&
                Boolean(trimmedCode);

              const statusBadgeClass =
                statusMeta.codeStatus === 'AVAILABLE'
                  ? 'bg-emerald-500/14 dark:bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                  : statusMeta.codeStatus === 'USED'
                  ? 'bg-amber-500/14 dark:bg-amber-500/20 border-amber-500/45 text-amber-800 dark:text-amber-200'
                  : 'bg-rose-500/14 dark:bg-rose-500/20 border-rose-500/45 text-rose-700 dark:text-rose-200';

              return (
                <article
                  key={gift.prizeDeliveryId}
                  data-testid={`gift-box-card-${gift.prizeDeliveryId}`}
                  className="rounded-2xl hud-subpanel border border-amber-400/35 dark:border-purple-400/25 p-3.5 space-y-3"
                >
                  {/* Card Top: Prize Name + Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                        {gift.prizeProfile || 'جائزة نيترو'}
                      </h3>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                        <Calendar className="w-3.5 h-3.5 shrink-0 text-purple-600 dark:text-[#C084FC]" />
                        <span>
                          {formatGiftDateAr(
                            gift.awardedAtMillis || gift.deliveredAtMillis
                          )}
                        </span>
                      </div>
                    </div>

                    <span
                      data-testid={`gift-status-badge-${gift.prizeDeliveryId}`}
                      className={`px-2.5 py-1 rounded-xl border text-[10.5px] font-black whitespace-nowrap shrink-0 ${statusBadgeClass}`}
                    >
                      {statusMeta.labelAr}
                    </span>
                  </div>

                  {/* Prize Code Plate (crisp LTR monospace) */}
                  <div
                    dir="ltr"
                    data-testid={`gift-code-value-${gift.prizeDeliveryId}`}
                    className="rounded-xl bg-slate-900/[0.06] dark:bg-[#070B14]/92 border border-purple-500/40 dark:border-[#C084FC]/40 px-3 py-2.5 font-mono text-sm sm:text-base font-black tracking-widest text-center text-purple-900 dark:text-[#C084FC] select-all"
                  >
                    {gift.prizeCode}
                  </div>

                  {feedbackForItem && (
                    <div
                      role="status"
                      className={`rounded-xl px-3 py-1.5 text-[11px] font-bold border ${
                        feedbackForItem.isWarning
                          ? 'bg-amber-500/12 border-amber-500/40 text-amber-800 dark:text-amber-200'
                          : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {feedbackForItem.messageAr}
                    </div>
                  )}

                  {/* One-Tap Apply CTA for available prizes */}
                  {canOneTapApply && (
                    <button
                      type="button"
                      data-testid={`gift-use-code-btn-${gift.prizeDeliveryId}`}
                      onClick={() => onUseGiftCode?.(trimmedCode)}
                      className="w-full min-h-[42px] px-3 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      <span>استخدام الكود للاتصال الآن</span>
                    </button>
                  )}

                  {/* Actions Row: Copy Code · View Details · Soft Delete */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid={`gift-copy-btn-${gift.prizeDeliveryId}`}
                      onClick={() => void handleCopyCode(gift)}
                      className="min-h-[42px] px-2 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span>نسخ الكود</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid={`gift-details-btn-${gift.prizeDeliveryId}`}
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedDetailsId((prev) =>
                          prev === gift.prizeDeliveryId
                            ? null
                            : gift.prizeDeliveryId
                        )
                      }
                      className="min-h-[42px] px-2 rounded-xl hud-action-tile text-[11px] sm:text-xs font-extrabold text-purple-700 dark:text-[#C084FC] inline-flex items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
                    >
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>التفاصيل</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3 h-3 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3 h-3 shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid={`gift-delete-btn-${gift.prizeDeliveryId}`}
                      onClick={() => setConfirmDeleteGift(gift)}
                      className="min-h-[42px] px-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/35 text-rose-700 dark:text-rose-200 text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>حذف</span>
                    </button>
                  </div>

                  {/* Expandable Gift Details */}
                  {isExpanded && (
                    <div
                      data-testid={`gift-details-panel-${gift.prizeDeliveryId}`}
                      className="rounded-xl bg-slate-100/90 dark:bg-black/35 border border-slate-200 dark:border-white/[0.08] p-3 space-y-2 text-[11px]"
                    >
                      <p className="font-bold text-slate-700 dark:text-slate-200 leading-relaxed">
                        {statusMeta.hintAr}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                        <div>
                          اللعبة:{' '}
                          <span className="font-sans font-bold text-slate-900 dark:text-white">
                            {gameTypeArabicLabel(gift.sourceGame)}
                          </span>
                        </div>
                        <div>
                          التسليم:{' '}
                          <span className="font-sans font-bold text-slate-900 dark:text-white">
                            {gift.fulfilledFromBackorder
                              ? 'تم التزويد بعد توفر المخزون'
                              : 'تسليم فوري'}
                          </span>
                        </div>
                        <div dir="ltr" className="truncate text-right">
                          Card: {gift.cardId || '—'}
                        </div>
                        <div dir="ltr" className="truncate text-right">
                          Round: {gift.roundId || '—'}
                        </div>
                        <div className="sm:col-span-2">
                          تاريخ الاستلام:{' '}
                          <span className="font-sans font-bold text-slate-800 dark:text-slate-200">
                            {formatGiftDateAr(gift.deliveredAtMillis)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Modal Footer Note */}
        <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center gap-1.5 text-[10.5px] text-slate-600 dark:text-[#9CA8C7] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300 shrink-0" />
          <span>الجوائز محفوظة ومزامنة بأمان لحسابك الشخصي فقط</span>
        </div>

        {/* Soft Delete Confirmation Overlay */}
        {confirmDeleteGift && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="تأكيد إخفاء الهدية من صندوق الهدايا"
            data-testid="gift-soft-delete-confirm-dialog"
            className="absolute inset-0 z-20 bg-slate-950/70 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-sm rounded-2xl hud-glass-panel border-rose-500/45 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-600 dark:text-rose-300 shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">
                    حذف الهدية من صندوق الهدايا
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {GIFT_BOX_SOFT_DELETE_NOTICE_AR}
                  </p>
                </div>
              </div>

              <div
                dir="ltr"
                className="rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 px-3 py-2 font-mono text-xs font-black text-center text-slate-900 dark:text-[#D8B4FE]"
              >
                {confirmDeleteGift.prizeProfile} · {confirmDeleteGift.prizeCode}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={Boolean(deletingId)}
                  data-testid="gift-confirm-soft-delete-btn"
                  onClick={() => void handleConfirmSoftDelete()}
                  className="flex-1 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {deletingId ? 'جاري الإخفاء...' : 'نعم، إخفاء من الصندوق'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingId)}
                  data-testid="gift-cancel-soft-delete-btn"
                  onClick={() => setConfirmDeleteGift(null)}
                  className="flex-1 min-h-[42px] rounded-xl hud-action-tile text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
