import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronLeft,
  RotateCcw,
} from 'lucide-react';
import type { AdminTabSection } from '../../../types/nitroFeatures';
import {
  countUnreadNotificationLog,
  getTotalAdminUnseenCount,
  type AdminNotificationLogEntry,
  type AdminSectionUnseenCounts,
} from '../../../utils/adminSectionAlertsLogic';
import type { AdminPriorityAlert } from '../../../utils/predictiveIntelligenceLogic';
import { AndroidBridge } from '../../../utils/androidBridge';
import { ADMIN_CONTROL_ICON_MAP } from './AdminControlHub';

interface AdminNotificationsSectionProps {
  entries: AdminNotificationLogEntry[];
  priorityAlerts: AdminPriorityAlert[];
  unseenCounts?: AdminSectionUnseenCounts;
  onOpenSection: (sectionId: AdminTabSection) => void;
  onMarkEntryRead: (entryId: string) => void;
  onMarkAllRead: () => void;
  onResetAll: () => void;
}

type NotificationFilterKey = 'ALL' | 'UNREAD' | AdminTabSection;

function formatNotificationTimestamp(millis: number): string {
  if (!millis || !Number.isFinite(millis)) return 'الآن';
  const diffSec = Math.max(0, Math.floor((Date.now() - millis) / 1000));
  if (diffSec < 60) return 'منذ لحظات';
  if (diffSec < 3600) return `منذ ${Math.floor(diffSec / 60)} د`;
  if (diffSec < 86400) return `منذ ${Math.floor(diffSec / 3600)} س`;
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(millis));
  } catch {
    return new Date(millis).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function AdminNotificationsSection({
  entries,
  priorityAlerts,
  unseenCounts,
  onOpenSection,
  onMarkEntryRead,
  onMarkAllRead,
  onResetAll,
}: AdminNotificationsSectionProps) {
  const [activeFilter, setActiveFilter] = useState<NotificationFilterKey>('ALL');

  const unreadCount = useMemo(
    () => countUnreadNotificationLog(entries),
    [entries]
  );

  const unseenTotal = useMemo(
    () => (unseenCounts ? getTotalAdminUnseenCount(unseenCounts) : 0),
    [unseenCounts]
  );

  const canReset = entries.length > 0 || unseenTotal > 0;

  const presentSections = useMemo(() => {
    const map = new Map<AdminTabSection, { title: string; count: number }>();
    for (const item of entries) {
      const existing = map.get(item.sectionId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.sectionId, { title: item.sectionTitle, count: 1 });
      }
    }
    return Array.from(map.entries());
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (activeFilter === 'ALL') return entries;
    if (activeFilter === 'UNREAD') return entries.filter((e) => !e.isRead);
    return entries.filter((e) => e.sectionId === activeFilter);
  }, [entries, activeFilter]);

  return (
    <section
      aria-label="مركز التنبيهات والأحداث"
      data-testid="admin-notifications-section"
      className="space-y-4"
    >
      {/* Header & Primary Reset Action */}
      <div className="rounded-2xl hud-glass-panel border border-indigo-500/18 dark:border-white/[0.09] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
              سجل التنبيهات والأحداث
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-[#9CA8C7] tabular-nums">
              <span>الإجمالي: {entries.length}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  unreadCount > 0
                    ? 'font-bold text-rose-600 dark:text-rose-400'
                    : ''
                }
              >
                غير مقروء: {unreadCount}
              </span>
              {priorityAlerts.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-amber-700 dark:text-amber-300">
                    أولويات نشطة: {priorityAlerts.length}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                data-testid="admin-notifications-mark-all-read-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onMarkAllRead();
                }}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-slate-200/80 dark:border-white/[0.1] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                <CheckCheck className="w-4 h-4 shrink-0" />
                <span>تحديد كمقروء</span>
              </button>
            )}

            <button
              type="button"
              disabled={!canReset}
              data-testid="admin-notifications-reset-btn"
              onClick={() => {
                AndroidBridge.haptic('success');
                setActiveFilter('ALL');
                onResetAll();
              }}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-black inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
                canReset
                  ? 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-500/20 dark:hover:bg-rose-500/30 border-transparent dark:border-rose-400/45 text-white dark:text-rose-200 cursor-pointer'
                  : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200/70 dark:border-white/[0.06] text-slate-400 dark:text-slate-600 cursor-not-allowed'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>تصفير التنبيهات</span>
            </button>
          </div>
        </div>

        {/* Interactive Filter Tabs */}
        {entries.length > 0 && (
          <div
            role="tablist"
            aria-label="تصفية التنبيهات"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'ALL'}
              data-testid="admin-notifications-filter-ALL"
              onClick={() => setActiveFilter('ALL')}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeFilter === 'ALL'
                  ? 'bg-purple-600 dark:bg-[#C084FC]/20 text-white dark:text-[#C084FC] border border-transparent dark:border-[#C084FC]/40'
                  : 'bg-slate-100/80 dark:bg-white/[0.05] text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              الكل ({entries.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'UNREAD'}
              data-testid="admin-notifications-filter-UNREAD"
              onClick={() => setActiveFilter('UNREAD')}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeFilter === 'UNREAD'
                  ? 'bg-rose-600 dark:bg-rose-500/20 text-white dark:text-rose-200 border border-transparent dark:border-rose-400/45'
                  : 'bg-slate-100/80 dark:bg-white/[0.05] text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              غير مقروء ({unreadCount})
            </button>

            {presentSections.map(([secId, info]) => (
              <button
                key={secId}
                type="button"
                role="tab"
                aria-selected={activeFilter === secId}
                data-testid={`admin-notifications-filter-${secId}`}
                onClick={() => setActiveFilter(secId)}
                className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeFilter === secId
                    ? 'bg-purple-600 dark:bg-[#C084FC]/20 text-white dark:text-[#C084FC] border border-transparent dark:border-[#C084FC]/40'
                    : 'bg-slate-100/80 dark:bg-white/[0.05] text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
                }`}
              >
                {info.title} ({info.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Operational Priority Alerts */}
      {priorityAlerts.length > 0 && (
        <div
          data-testid="admin-notifications-priority-list"
          className="rounded-2xl hud-glass-panel border border-amber-500/30 dark:border-amber-400/25 overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-900 dark:text-white">
              تنبيهات تشغيلية حالية تتطلب متابعة
            </span>
            <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-300 font-bold">
              {priorityAlerts.length}
            </span>
          </div>
          <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            {priorityAlerts.map((alert) => {
              const severityText =
                alert.severity === 'critical'
                  ? 'حرج'
                  : alert.severity === 'warning'
                  ? 'تنبيه'
                  : 'معلومة';
              const toneClass =
                alert.severity === 'critical'
                  ? 'text-rose-600 dark:text-rose-400'
                  : alert.severity === 'warning'
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-purple-700 dark:text-[#C084FC]';
              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onOpenSection(alert.targetSection);
                  }}
                  className="w-full px-4 py-3 text-right flex items-center justify-between gap-3 hover:bg-slate-100/70 dark:hover:bg-white/[0.04] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${toneClass}`}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                        {alert.titleAr}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-snug">
                        {alert.detailAr}
                      </p>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className={`font-bold ${toneClass}`}>
                          {severityText}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{alert.actionLabelAr}</span>
                      </div>
                    </div>
                  </div>
                  <ChevronLeft className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 ltr:rotate-180" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Chronological Persistent Notification Feed */}
      <div className="rounded-2xl hud-glass-panel nn-surface-smoked border border-slate-200/80 dark:border-white/[0.08] overflow-hidden">
        {filteredEntries.length === 0 ? (
          <div
            data-testid="admin-notifications-empty-state"
            className="px-6 py-10 text-center space-y-2.5"
          >
            <div className="w-11 h-11 mx-auto rounded-2xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center text-slate-500 dark:text-[#9CA8C7]">
              <BellOff className="w-5 h-5" />
            </div>
            <div className="text-sm font-black text-slate-900 dark:text-white">
              {entries.length === 0
                ? 'لا توجد تنبيهات مسجّلة حالياً'
                : 'لا توجد تنبيهات مطابقة للتصفية الحالية'}
            </div>
            <p className="text-xs text-slate-600 dark:text-[#9CA8C7] max-w-sm mx-auto leading-relaxed">
              {entries.length === 0
                ? 'سيتم تسجيل كل حدث جديد تلقائياً هنا عند انضمام عميل، وصول رسالة دعم، تسجيل فائز، أو تحديث المخزون والإعدادات.'
                : 'جرّب اختيار «الكل» لعرض جميع السجلات المحفوظة.'}
            </p>
          </div>
        ) : (
          <div
            data-testid="admin-notifications-feed"
            className="divide-y divide-slate-200/70 dark:divide-white/[0.06]"
          >
            {filteredEntries.map((entry) => {
              const Icon =
                ADMIN_CONTROL_ICON_MAP[entry.sectionId] ?? BellRing;
              return (
                <div
                  key={entry.id}
                  data-testid={`admin-notification-row-${entry.id}`}
                  className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                    !entry.isRead
                      ? 'bg-purple-500/[0.05] dark:bg-[#C084FC]/[0.05]'
                      : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                        !entry.isRead
                          ? 'bg-purple-500/12 dark:bg-[#C084FC]/15 border-purple-500/35 dark:border-[#C084FC]/40 text-purple-700 dark:text-[#C084FC]'
                          : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200/80 dark:border-white/[0.08] text-slate-500 dark:text-[#9CA8C7]'
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={2.1} />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                        {entry.headline}
                      </div>
                      {entry.summary && (
                        <p className="text-[11.5px] text-slate-600 dark:text-[#9CA8C7] leading-snug break-words">
                          {entry.summary}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          {entry.sectionTitle}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {formatNotificationTimestamp(entry.createdAtMillis)}
                        </span>
                        {entry.deltaCount > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              +{entry.deltaCount}
                            </span>
                          </>
                        )}
                        {!entry.isRead && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-purple-700 dark:text-[#C084FC]">
                              جديد
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`admin-notification-open-${entry.id}`}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onMarkEntryRead(entry.id);
                      onOpenSection(entry.sectionId);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-purple-500/15 dark:bg-white/[0.06] dark:hover:bg-[#C084FC]/18 border border-slate-200/80 dark:border-white/[0.1] text-[11px] font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  >
                    <span>فتح</span>
                    <ArrowUpLeft className="w-3.5 h-3.5 ltr:rotate-90" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
