import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Database,
  History,
  Users,
  X,
} from 'lucide-react';
import type { RejectedVoucherAnalysisReport } from '../../types/nitroFeatures';
import { toArabicBytes } from '../../utils/hotspotLogic';
import { formatCompactArabicDuration } from '../../utils/nitroFeaturesLogic';

interface RejectedVoucherNoticeModalProps {
  report: RejectedVoucherAnalysisReport | null;
  onDismiss: (report: RejectedVoucherAnalysisReport) => void;
}

function formatArabicDateTime(millis: number): string {
  if (!millis) return 'غير محدد';
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'غير محدد';
  }
}

export function RejectedVoucherNoticeModal({
  report,
  onDismiss,
}: RejectedVoucherNoticeModalProps) {
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    setShowDetails(false);
  }, [report?.id]);

  useEffect(() => {
    if (!report) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onDismiss(report);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [report, onDismiss]);

  if (!report) return null;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="إشعار كرت مستخدم مسبقاً"
      data-testid="rejected-voucher-notice-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 dark:bg-[#050712]/86 nitro-safe-modal backdrop-blur-md p-3 sm:p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) {
          onDismiss(report);
        }
      }}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        className="relative w-full max-w-md max-h-[88vh] flex flex-col rounded-[24px] hud-glass-panel shadow-2xl overflow-hidden"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px hud-top-hairline"
        />

        {/* Header */}
        <div className="p-4 sm:p-5 pb-3 border-b border-slate-900/10 dark:border-white/[0.08] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-amber-500/15 dark:bg-amber-400/15 border border-amber-500/35 dark:border-amber-400/35 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug">
                {report.previouslyUsedByCurrentUser
                  ? 'لقد سبق أن استخدمت هذا الكود من قبل'
                  : 'سُجّل استخدام سابق لهذا الكود'}
              </h2>
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                الكرت: {report.maskedCode} · السبب:{' '}
                <span className="text-rose-700 dark:text-rose-300 font-black">
                  {report.expirationReasonTitleAr}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="إغلاق الرسالة"
            data-testid="rejected-voucher-close-x-btn"
            onClick={() => onDismiss(report)}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5">
          <div className="rounded-2xl hud-subpanel border border-rose-500/25 dark:border-rose-400/25 p-3.5 space-y-1.5">
            <div className="text-xs font-black text-rose-700 dark:text-rose-300">
              سبب انتهاء الكرت: {report.expirationReasonTitleAr}
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {report.expirationReasonDetailAr}
            </p>
            {report.mikrotikRawError && (
              <div className="pt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                رد النظام: {report.mikrotikRawError}
              </div>
            )}
          </div>

          {/* Summary Telemetry Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-right">
            <div className="rounded-xl hud-subpanel p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                استهلاكك المسجل
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {toArabicBytes(report.totalBytesUsed)}
              </div>
            </div>
            <div className="rounded-xl hud-subpanel p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                المتبقي الأخير
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {report.hasDataQuota === false && report.remainBytes === 0
                  ? 'غير محدود'
                  : toArabicBytes(report.remainBytes)}
              </div>
            </div>
            <div className="rounded-xl hud-subpanel p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                عدد الجلسات
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {report.sessionsCount}
              </div>
            </div>
            <div className="rounded-xl hud-subpanel p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                آخر استخدام
              </div>
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200 tabular-nums">
                {formatArabicDateTime(report.lastUsedAtMillis)}
              </div>
            </div>
          </div>

          {/* Toggle Details Button */}
          <button
            type="button"
            data-testid="rejected-voucher-details-toggle"
            onClick={() => setShowDetails((prev) => !prev)}
            className="w-full min-h-[44px] px-4 rounded-xl hud-action-tile border border-purple-500/35 dark:border-[#C084FC]/35 flex items-center justify-between gap-2 text-xs sm:text-sm font-black text-purple-800 dark:text-[#C084FC] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <History className="w-4 h-4 shrink-0" />
              <span>عرض التفاصيل (تاريخ الرصيد واليوم والحسابات)</span>
            </span>
            {showDetails ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>

          {/* Expandable Details */}
          {showDetails && (
            <div
              data-testid="rejected-voucher-details-panel"
              className="space-y-3 pt-1"
            >
              {/* 1. Cross-account usage shares */}
              <div className="rounded-2xl hud-subpanel border border-slate-900/10 dark:border-white/[0.1] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                    <Users className="w-4 h-4 text-[#9E7835] dark:text-[#D4B274]" />
                    <span>الحسابات المستخدمة للكرت ونسب الاستهلاك</span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                    {report.accountShares.length} حساب
                  </span>
                </div>

                {report.accountShares.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    لا توجد بيانات استهلاك مسجلة لحسابات أخرى على هذا الكرت.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {report.accountShares.map((share) => (
                      <div
                        key={share.uid}
                        className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.03] border border-slate-900/10 dark:border-white/[0.08] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="font-black text-slate-900 dark:text-white truncate">
                            {share.accountName}{' '}
                            <span className="font-bold text-slate-500 dark:text-slate-400">
                              {share.isCurrentUser ? '· حسابك' : '· حساب آخر'}
                            </span>
                          </div>
                          <div className="font-black text-purple-700 dark:text-[#C084FC] tabular-nums whitespace-nowrap shrink-0">
                            {share.hasMeasuredUsage
                              ? `${share.percentOfTotal}%`
                              : 'مسجل بدون قراءة رصيد'}
                          </div>
                        </div>

                        {share.hasMeasuredUsage && (
                          <>
                            <div className="h-2 w-full rounded-sm bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                              <div
                                className={`h-full rounded-sm transition-all ${
                                  share.isCurrentUser
                                    ? 'bg-purple-600 dark:bg-[#C084FC]'
                                    : 'bg-[#A9833C] dark:bg-[#D4B274]'
                                }`}
                                style={{
                                  width: `${Math.max(4, Math.min(100, share.percentOfTotal))}%`,
                                }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                              <span>الاستهلاك: {toArabicBytes(share.bytesUsed)}</span>
                              <span>
                                المدة: {formatCompactArabicDuration(share.secondsUsed)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Daily Balance & Usage History */}
              <div className="rounded-2xl hud-subpanel border border-slate-900/10 dark:border-white/[0.1] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                    <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>تاريخ الاستخدام اليومي والرصيد</span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                    {report.dailyUsageHistory.length} يوم
                  </span>
                </div>

                {report.dailyUsageHistory.length === 0 ? (
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                    <Database className="w-4 h-4 shrink-0 text-slate-400" />
                    <span>لم تُسجل تفاصيل يومية مجزأة لهذا الكرت على الهاتف.</span>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
                    {report.dailyUsageHistory.map((day) => (
                      <div
                        key={day.dateYmd}
                        className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 dark:text-white tabular-nums">
                            {day.dateYmd}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {day.sessionsCount > 0
                              ? `${day.sessionsCount} جلسة · `
                              : ''}
                            مدة: {formatCompactArabicDuration(day.secondsUsed)}
                          </div>
                        </div>
                        <div className="text-left shrink-0 tabular-nums">
                          <div className="font-black text-emerald-700 dark:text-emerald-300">
                            {toArabicBytes(day.bytesUsed)}
                          </div>
                          {(day.downloadBytes > 0 || day.uploadBytes > 0) && (
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              ↓ {toArabicBytes(day.downloadBytes)} · ↑{' '}
                              {toArabicBytes(day.uploadBytes)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-relaxed">
            عند إغلاق هذه الرسالة سيتم حفظ نسخة تلقائياً في قسم «الاستخدام المتعدد» بتخزين الهاتف.
          </p>
        </div>

        {/* Footer */}
        <div className="p-4 pt-3 border-t border-slate-900/10 dark:border-white/[0.08]">
          <button
            type="button"
            data-testid="rejected-voucher-dismiss-btn"
            onClick={() => onDismiss(report)}
            className="w-full min-h-[46px] rounded-xl hud-cta-primary text-sm font-black cursor-pointer"
          >
            إغلاق وحفظ في الاستخدام المتعدد
          </button>
        </div>
      </motion.div>
    </div>
  );
}
