import { useState } from 'react';
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  LogOut,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../../types/nitroFeatures';
import { toArabicBytes } from '../../utils/hotspotLogic';
import { buildAllowedActorKey } from '../../utils/multiUseProtectionLogic';
import { formatCompactArabicDuration } from '../../utils/nitroFeaturesLogic';

interface MultiUseProtectionViewProps {
  ownedGuards: VoucherGuardRecord[];
  activeConnectedSessions: VoucherGuardSessionRecord[];
  incidents: MultiUseIncidentRecord[];
  blocks: VoucherGuardBlockRecord[];
  allowedActorKeys?: string[];
  archivedRejectedNotices: RejectedVoucherAnalysisReport[];
  isBusy: boolean;
  onIncidentAction: (
    incident: MultiUseIncidentRecord,
    action: 'ALLOWED' | 'KICKED' | 'BLOCKED' | 'UNBLOCKED'
  ) => Promise<void> | void;
  onToggleBlock: (
    block: VoucherGuardBlockRecord,
    nextIsActive: boolean
  ) => Promise<void> | void;
  onDeleteArchivedNotice: (id: string) => Promise<void> | void;
}

function formatDateTimeAr(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString('ar-YE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function MultiUseProtectionView({
  ownedGuards,
  activeConnectedSessions,
  incidents,
  blocks,
  allowedActorKeys = [],
  archivedRejectedNotices,
  isBusy,
  onIncidentAction,
  onToggleBlock,
  onDeleteArchivedNotice,
}: MultiUseProtectionViewProps) {
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const allowedKeysSet = new Set(allowedActorKeys);

  const otherConnectedSessions = activeConnectedSessions.filter((sess) => {
    const guard = ownedGuards.find(
      (g) => g.voucherHash.toLowerCase() === sess.voucherHash.toLowerCase()
    );
    const sessUid = (sess.actorUid || '').trim();
    const ownerUid = (guard?.ownerUid || '').trim();
    if (!guard) return Boolean(sessUid);
    return !sessUid || sessUid !== ownerUid;
  });

  return (
    <section
      data-testid="multi-use-protection-section"
      className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-4"
    >
      <div className="nn-hairline-top-cyan" />
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-11 h-11 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/12 border border-purple-500/35 dark:border-[#C084FC]/30 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="nn-eyebrow text-purple-700/80 dark:text-[#C084FC]/80">
              VOUCHER GUARD
            </div>
            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-[#F4F7FB]">
              الاستخدام المتعدد
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#8E9BB0] leading-relaxed">
              حماية بطاقات الإنترنت من الاستخدام غير المصرح به، مراجعة الجلسات، وسجل الكروت المنتهية المحفوظ بالهاتف
            </p>
          </div>
        </div>
        <div className="text-left shrink-0 tabular-nums text-[11px] font-bold text-slate-600 dark:text-[#EAD2A2]">
          <div>{ownedGuards.length} بطاقة محمية</div>
          <div>{incidents.length} تنبيه</div>
        </div>
      </div>

      {/* 1. Active Connected Sessions (Other Users Only) */}
      <div className="space-y-2.5 pt-2 editorial-divider">
        <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-[#F4F7FB]">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <span>جلسات المستخدمين الآخرين على بطاقاتك</span>
          </span>
          <span className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0] tabular-nums">
            {otherConnectedSessions.length} جلسة
          </span>
        </div>

        {otherConnectedSessions.length === 0 ? (
          <div className="rounded-2xl nn-surface-midnight p-3.5 text-xs text-slate-600 dark:text-[#8E9BB0]">
            لا توجد جلسات نشطة من مستخدمين آخرين حالياً على بطاقاتك المحمية.
          </div>
        ) : (
          <div className="space-y-2">
            {otherConnectedSessions.map((sess) => {
              const guard = ownedGuards.find(
                (g) =>
                  g.voucherHash.toLowerCase() === sess.voucherHash.toLowerCase()
              );
              const isAllowed = allowedKeysSet.has(
                buildAllowedActorKey(sess.voucherHash, sess.actorUid)
              );
              return (
                <div
                  key={sess.sessionId}
                  className="rounded-xl nn-surface-midnight p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {sess.actorName}{' '}
                      <span className="font-bold text-slate-500 dark:text-slate-400">
                        · {isAllowed ? 'مسموح له' : 'مستخدم آخر'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      البطاقة: {guard?.maskedCode ?? '••••'} · آخر نشاط:{' '}
                      {formatDateTimeAr(sess.lastSeenAtMillis)}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
                      isAllowed
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {isAllowed ? 'مسموح · متصل' : 'متصل الآن'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Multi-Use Alerts & Blocks Log */}
      <div className="space-y-2.5 pt-2 editorial-divider">
        <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-white">
          <span className="inline-flex items-center gap-1.5">
            <Ban className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>سجل تنبيهات الاستخدام المتعدد والحظر</span>
          </span>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            {incidents.length} حالة
          </span>
        </div>

        {incidents.length === 0 && blocks.length === 0 ? (
          <div className="rounded-2xl nn-surface-midnight p-3.5 text-xs text-slate-600 dark:text-[#8E9BB0]">
            لم يتم رصد أي استخدام من أشخاص آخرين على بطاقاتك حتى الآن.
          </div>
        ) : (
          <div className="space-y-2.5">
            {incidents.map((inc) => (
              <div
                key={inc.id}
                data-testid={`multi-use-incident-${inc.id}`}
                className="rounded-2xl nn-surface-midnight p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span>
                        {inc.otherActorName} · {inc.maskedCode}
                      </span>
                      {inc.actionTaken === 'ALLOWED' && (
                        <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                          · مسموح
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[11px] tabular-nums ${
                        inc.actionTaken === 'ALLOWED'
                          ? 'text-emerald-700 dark:text-emerald-300 font-bold'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {inc.statusLabelAr} · {formatDateTimeAr(inc.detectedAtMillis)}
                    </div>
                  </div>
                  {(inc.ownerBytesUsed > 0 || inc.otherBytesUsed > 0) && (
                    <div className="text-[11px] font-black text-purple-700 dark:text-[#C084FC] tabular-nums whitespace-nowrap shrink-0">
                      أنت {inc.ownerPercent}% · الآخر {inc.otherPercent}%
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {inc.actionTaken !== 'ALLOWED' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      data-testid={`multi-use-allow-btn-${inc.id}`}
                      onClick={() => void onIncidentAction(inc, 'ALLOWED')}
                      className="min-h-[44px] px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>السماح</span>
                    </button>
                  )}

                  {inc.actionTaken !== 'KICKED' && inc.actionTaken !== 'BLOCKED' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onIncidentAction(inc, 'KICKED')}
                      className="min-h-[44px] px-3 rounded-xl bg-amber-500/12 hover:bg-amber-500/22 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>منع (تسجيل خروج)</span>
                    </button>
                  )}

                  {inc.actionTaken !== 'BLOCKED' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onIncidentAction(inc, 'BLOCKED')}
                      className="min-h-[44px] px-3 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/35 text-rose-800 dark:text-rose-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>حظر</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onIncidentAction(inc, 'UNBLOCKED')}
                      className="min-h-[44px] px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>إلغاء الحظر</span>
                    </button>
                  )}
                </div>
              </div>
            ))}

            {blocks
              .filter((b) => b.isActive)
              .map((blk) => (
                <div
                  key={blk.id}
                  className="rounded-xl hud-subpanel border border-rose-500/30 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-black text-rose-700 dark:text-rose-300 truncate">
                      حظر نشط: {blk.blockedActorName}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      البطاقة: {blk.maskedCode} · {formatDateTimeAr(blk.createdAtMillis)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onToggleBlock(blk, false)}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-xs font-black text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    فك الحظر
                  </button>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* 3. Phone-Persisted Rejected / Expired Voucher Usage Reports */}
      <div
        data-testid="archived-rejected-vouchers-section"
        className="space-y-2.5 pt-2 editorial-divider"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-white">
          <span className="inline-flex items-center gap-1.5">
            <History className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            <span>سجل الكروت المنتهية والمرفوضة (محفوظ بالهاتف)</span>
          </span>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            {archivedRejectedNotices.length} تقرير
          </span>
        </div>

        {archivedRejectedNotices.length === 0 ? (
          <div className="rounded-2xl nn-surface-midnight p-3.5 text-xs text-slate-600 dark:text-[#8E9BB0]">
            عند إدخال كرت قديم مرفوض وإغلاق إشعاره، تُحفظ نسخة كاملة منه هنا بتخزين الهاتف مع سبب الانتهاء ونسب استخدام الحسابات.
          </div>
        ) : (
          <div className="space-y-2.5">
            {archivedRejectedNotices.map((rep) => {
              const isExpanded = expandedReportId === rep.id;
              return (
                <div
                  key={rep.id}
                  data-testid={`archived-rejected-card-${rep.id}`}
                  className="rounded-2xl nn-surface-midnight p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        {rep.maskedCode} ·{' '}
                        <span className="text-rose-700 dark:text-rose-300">
                          {rep.expirationReasonTitleAr}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                        {rep.previouslyUsedByCurrentUser
                          ? 'استخدمته سابقاً'
                          : 'مستخدم من حساب آخر'}{' '}
                        · استهلاكك: {toArabicBytes(rep.totalBytesUsed)} · حُفظ:{' '}
                        {formatDateTimeAr(
                          rep.archivedToMultiUseAtMillis ?? rep.analyzedAtMillis
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label="حذف التقرير المحفوظ"
                      onClick={() => void onDeleteArchivedNotice(rep.id)}
                      className="min-w-[44px] min-h-[44px] rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Quick summary of other accounts if present */}
                  {rep.accountShares.length > 0 && (
                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      توزيع الاستهلاك:{' '}
                      {rep.accountShares
                        .map((s) =>
                          s.hasMeasuredUsage
                            ? `${s.accountName} (${s.percentOfTotal}%)`
                            : `${s.accountName}`
                        )
                        .join(' · ')}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReportId((prev) =>
                        prev === rep.id ? null : rep.id
                      )
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] flex items-center justify-between gap-2 text-xs font-extrabold text-purple-800 dark:text-[#C084FC] cursor-pointer"
                  >
                    <span>
                      {isExpanded
                        ? 'إخفاء التفاصيل'
                        : 'عرض التفاصيل (الرصيد واليوم والحسابات)'}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="pt-2 space-y-3 border-t border-slate-900/10 dark:border-white/[0.08]">
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        {rep.expirationReasonDetailAr}
                      </p>

                      {rep.accountShares.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-black text-slate-900 dark:text-white">
                            تفصيل الحسابات المستخدمة لنفس الكرت
                          </div>
                          {rep.accountShares.map((s) => (
                            <div
                              key={s.uid}
                              className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.03] p-2.5 space-y-1 text-xs"
                            >
                              <div className="flex items-center justify-between font-bold tabular-nums">
                                <span className="text-slate-900 dark:text-white">
                                  {s.accountName}{' '}
                                  {s.isCurrentUser ? '(حسابك)' : '(حساب آخر)'}
                                </span>
                                <span className="text-purple-700 dark:text-[#C084FC]">
                                  {s.hasMeasuredUsage
                                    ? `${s.percentOfTotal}% · ${toArabicBytes(s.bytesUsed)}`
                                    : 'بدون قياس رصيد'}
                                </span>
                              </div>
                              {s.hasMeasuredUsage && (
                                <div className="h-1.5 w-full rounded-sm bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-sm bg-purple-600 dark:bg-[#C084FC]"
                                    style={{
                                      width: `${Math.max(4, Math.min(100, s.percentOfTotal))}%`,
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {rep.dailyUsageHistory.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-900 dark:text-white">
                            <CalendarDays className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>السجل اليومي للرصيد</span>
                          </div>
                          <div className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
                            {rep.dailyUsageHistory.map((d) => (
                              <div
                                key={d.dateYmd}
                                className="py-1.5 flex items-center justify-between text-xs tabular-nums"
                              >
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {d.dateYmd} ·{' '}
                                  {formatCompactArabicDuration(d.secondsUsed)}
                                </span>
                                <span className="font-black text-emerald-700 dark:text-emerald-300">
                                  {toArabicBytes(d.bytesUsed)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
