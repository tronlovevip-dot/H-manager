import { motion } from 'motion/react';
import {
  AlertTriangle,
  BellRing,
  ChevronLeft,
  CloudDownload,
  Crown,
  Database,
  KeyRound,
  Layers,
  MapPin,
  Megaphone,
  MessageSquare,
  SlidersHorizontal,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import type { AdminTabSection } from '../../../types/nitroFeatures';
import {
  ADMIN_CONTROL_CENTER_SECTIONS,
  MAX_PINNED_ADMIN_SECTIONS,
  getControlSectionMetricLabel,
  type AdminControlHubSummaryMetrics,
  type AdminHubAccentTone,
} from '../../../utils/adminControlHubLogic';
import {
  createEmptyUnseenCounts,
  type AdminSectionUnseenCounts,
} from '../../../utils/adminSectionAlertsLogic';
import type { AdminPriorityAlert } from '../../../utils/predictiveIntelligenceLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface AdminControlHubProps {
  metrics: AdminControlHubSummaryMetrics;
  pinnedSections?: AdminTabSection[];
  unseenCounts?: AdminSectionUnseenCounts;
  priorityAlerts?: AdminPriorityAlert[];
  onSelectSection: (section: AdminTabSection) => void;
  onTogglePinSection?: (section: AdminTabSection) => void;
}

export const ADMIN_CONTROL_ICON_MAP: Record<AdminTabSection, typeof Users> = {
  notifications: BellRing,
  customers: Users,
  'device-locations': MapPin,
  'top-consumers': Crown,
  'wheel-winners': Trophy,
  'wheel-control': SlidersHorizontal,
  'prize-inventory': KeyRound,
  inbox: MessageSquare,
  'ads-control': Megaphone,
  'dropdown-content': Layers,
  'database-control': Database,
  'ota-updates': CloudDownload,
};

const TONE_STYLES: Record<
  AdminHubAccentTone,
  {
    iconBox: string;
    metricText: string;
    cardHover: string;
    topAccent: string;
  }
> = {
  cyan: {
    iconBox:
      'bg-sky-500/12 dark:bg-[#00E5FF]/14 border-sky-500/30 dark:border-[#00E5FF]/35 text-sky-700 dark:text-[#00E5FF]',
    metricText: 'text-sky-700 dark:text-[#00E5FF]',
    cardHover:
      'hover:border-sky-500/50 dark:hover:border-[#00E5FF]/55 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]',
    topAccent: 'via-sky-500/50 dark:via-[#00E5FF]/55',
  },
  amber: {
    iconBox:
      'bg-amber-500/12 dark:bg-amber-400/14 border-amber-500/35 dark:border-amber-400/35 text-amber-700 dark:text-amber-300',
    metricText: 'text-amber-700 dark:text-amber-300',
    cardHover:
      'hover:border-amber-500/55 dark:hover:border-amber-400/55 focus-visible:ring-amber-500 dark:focus-visible:ring-amber-400',
    topAccent: 'via-amber-500/55 dark:via-amber-400/55',
  },
  violet: {
    iconBox:
      'bg-violet-500/12 dark:bg-[#8B5CF6]/18 border-violet-500/35 dark:border-[#C084FC]/40 text-violet-700 dark:text-[#C4B5FD]',
    metricText: 'text-violet-700 dark:text-[#C4B5FD]',
    cardHover:
      'hover:border-violet-500/55 dark:hover:border-[#C084FC]/55 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC]',
    topAccent: 'via-violet-500/55 dark:via-[#C084FC]/55',
  },
  emerald: {
    iconBox:
      'bg-emerald-500/12 dark:bg-emerald-500/16 border-emerald-500/35 dark:border-emerald-400/35 text-emerald-700 dark:text-emerald-300',
    metricText: 'text-emerald-700 dark:text-emerald-300',
    cardHover:
      'hover:border-emerald-500/55 dark:hover:border-emerald-400/55 focus-visible:ring-emerald-500 dark:focus-visible:ring-emerald-400',
    topAccent: 'via-emerald-500/55 dark:via-emerald-400/55',
  },
  sky: {
    iconBox:
      'bg-cyan-500/12 dark:bg-cyan-400/14 border-cyan-500/35 dark:border-cyan-400/35 text-cyan-700 dark:text-cyan-300',
    metricText: 'text-cyan-700 dark:text-cyan-300',
    cardHover:
      'hover:border-cyan-500/55 dark:hover:border-cyan-400/55 focus-visible:ring-cyan-500 dark:focus-visible:ring-cyan-400',
    topAccent: 'via-cyan-500/55 dark:via-cyan-400/55',
  },
  fuchsia: {
    iconBox:
      'bg-fuchsia-500/12 dark:bg-fuchsia-500/16 border-fuchsia-500/35 dark:border-fuchsia-400/35 text-fuchsia-700 dark:text-fuchsia-300',
    metricText: 'text-fuchsia-700 dark:text-fuchsia-300',
    cardHover:
      'hover:border-fuchsia-500/55 dark:hover:border-fuchsia-400/55 focus-visible:ring-fuchsia-500 dark:focus-visible:ring-fuchsia-400',
    topAccent: 'via-fuchsia-500/55 dark:via-fuchsia-400/55',
  },
  rose: {
    iconBox:
      'bg-rose-500/12 dark:bg-rose-500/16 border-rose-500/35 dark:border-rose-400/35 text-rose-700 dark:text-rose-300',
    metricText: 'text-rose-700 dark:text-rose-300',
    cardHover:
      'hover:border-rose-500/55 dark:hover:border-rose-400/55 focus-visible:ring-rose-500 dark:focus-visible:ring-rose-400',
    topAccent: 'via-rose-500/55 dark:via-rose-400/55',
  },
  indigo: {
    iconBox:
      'bg-indigo-500/12 dark:bg-indigo-500/18 border-indigo-500/35 dark:border-indigo-400/40 text-indigo-700 dark:text-indigo-300',
    metricText: 'text-indigo-700 dark:text-indigo-300',
    cardHover:
      'hover:border-indigo-500/55 dark:hover:border-indigo-400/55 focus-visible:ring-indigo-500 dark:focus-visible:ring-indigo-400',
    topAccent: 'via-indigo-500/55 dark:via-indigo-400/55',
  },
};

export function AdminControlHub({
  metrics,
  pinnedSections = [],
  unseenCounts,
  priorityAlerts = [],
  onSelectSection,
  onTogglePinSection,
}: AdminControlHubProps) {
  const effectiveUnseen = unseenCounts ?? createEmptyUnseenCounts();

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      aria-label="أقسام لوحة التحكم"
      data-testid="admin-control-hub"
      className="space-y-3"
    >
      {/* Smart Actionable Priorities Strip (only rendered when operational attention is needed) */}
      {priorityAlerts.length > 0 && (
        <div
          data-testid="admin-priority-alerts"
          aria-label="أولويات تتطلب إجراءً"
          className="space-y-2"
        >
          {priorityAlerts.map((alert) => {
            const alertStyle =
              alert.severity === 'critical'
                ? 'bg-rose-500/10 dark:bg-rose-500/14 border-rose-500/40 text-rose-700 dark:text-rose-200'
                : alert.severity === 'warning'
                ? 'bg-amber-500/10 dark:bg-amber-400/12 border-amber-500/40 text-amber-800 dark:text-amber-200'
                : 'bg-sky-500/10 dark:bg-[#00E5FF]/10 border-sky-500/35 text-sky-800 dark:text-sky-200';
            return (
              <button
                key={alert.id}
                type="button"
                data-testid={`admin-priority-alert-${alert.id}`}
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onSelectSection(alert.targetSection);
                }}
                className={`w-full rounded-[18px] border px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] ${alertStyle}`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white leading-snug">
                      {alert.titleAr}
                    </div>
                    <p className="text-[10.5px] leading-snug opacity-85 truncate">
                      {alert.detailAr}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-white/75 dark:bg-white/[0.08] text-[10.5px] font-black text-slate-900 dark:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                  <span>{alert.actionLabelAr}</span>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
            أقسام الإدارة والتحكم
          </h3>
          <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
            اضغط النجمة لتثبيت حتى {MAX_PINNED_ADMIN_SECTIONS} اختصارات بالقائمة السفلية
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-black font-mono tabular-nums whitespace-nowrap shrink-0">
          <span className="text-amber-600 dark:text-amber-300">
            ★ {pinnedSections.length}/{MAX_PINNED_ADMIN_SECTIONS}
          </span>
          <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
            ·
          </span>
          <span className="text-sky-700 dark:text-[#00E5FF]">
            {ADMIN_CONTROL_CENTER_SECTIONS.length} أقسام
          </span>
        </div>
      </div>

      {/* Always 2 side-by-side cards per row across mobile & desktop */}
      <div
        data-testid="control-hub-two-column-grid"
        className="grid grid-cols-2 gap-2.5 sm:gap-3 pt-2"
      >
        {ADMIN_CONTROL_CENTER_SECTIONS.map((section, idx) => {
          const Icon = ADMIN_CONTROL_ICON_MAP[section.id];
          const tone = TONE_STYLES[section.tone];
          const metricLabel = getControlSectionMetricLabel(section.id, metrics);
          const isPinned = pinnedSections.includes(section.id);
          const rawNewCount =
            section.id === 'inbox'
              ? Math.max(
                  metrics.unreadThreadsCount,
                  effectiveUnseen.inbox || 0
                )
              : section.id === 'notifications'
              ? Math.max(
                  metrics.unreadNotificationsCount ?? 0,
                  effectiveUnseen.notifications || 0
                )
              : section.id === 'ota-updates'
              ? Math.max(
                  metrics.pendingOtaUpdatesCount ?? 0,
                  effectiveUnseen['ota-updates'] || 0
                )
              : Math.max(0, effectiveUnseen[section.id] || 0);

          return (
            <motion.div
              key={section.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.18,
                delay: Math.min(idx * 0.025, 0.16),
                ease: [0.16, 1, 0.3, 1],
              }}
              className="relative flex flex-col"
            >
              {/* Numeric counter badge placed cleanly above each card */}
              {rawNewCount > 0 && (
                <motion.span
                  key={`${section.id}-${rawNewCount}`}
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.18 }}
                  data-testid={`control-hub-badge-${section.id}`}
                  aria-label={`${rawNewCount} بيانات جديدة في ${section.title}`}
                  className="pointer-events-none absolute -top-2.5 rtl:right-2.5 ltr:left-2.5 z-20 min-w-[24px] h-[22px] px-1.5 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[11px] font-black font-mono tabular-nums inline-flex items-center justify-center shadow-[0_4px_12px_rgba(225,29,72,0.45)] ring-2 ring-white dark:ring-[#0B101D]"
                >
                  {rawNewCount > 99 ? '99+' : rawNewCount}
                </motion.span>
              )}

              <div
                className={`group relative h-full w-full rounded-[18px] hud-glass-panel border transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 overflow-hidden ${
                  isPinned
                    ? 'border-amber-500/45 dark:border-amber-400/45'
                    : 'border-indigo-500/18 dark:border-white/[0.09]'
                } ${tone.cardHover}`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent ${
                    isPinned ? 'via-amber-500/70 dark:via-amber-400/70' : tone.topAccent
                  } to-transparent opacity-80 group-hover:opacity-100 transition-opacity`}
                />

                {/* Favorite Star Pin Button (sibling of card button; valid non-nested HTML) */}
                {onTogglePinSection && (
                  <button
                    type="button"
                    aria-pressed={isPinned}
                    aria-label={
                      isPinned
                        ? `إزالة ${section.title} من المفضلة`
                        : `تثبيت ${section.title} في القائمة السفلية`
                    }
                    title={
                      isPinned
                        ? 'مثبت في القائمة السفلية (اضغط للإزالة)'
                        : 'تثبيت كمفضلة في القائمة السفلية'
                    }
                    data-testid={`control-hub-star-${section.id}`}
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      onTogglePinSection(section.id);
                    }}
                    className={`absolute top-1.5 rtl:left-1.5 ltr:right-1.5 z-10 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                      isPinned
                        ? 'bg-amber-500/18 dark:bg-amber-400/20 text-amber-600 dark:text-amber-300 border border-amber-500/35 dark:border-amber-400/40'
                        : 'text-slate-400 hover:text-amber-600 hover:bg-amber-500/10 dark:text-[#64748B] dark:hover:text-amber-300 dark:hover:bg-white/[0.06] border border-transparent'
                    }`}
                  >
                    <Star
                      className="w-4 h-4"
                      strokeWidth={2.2}
                      fill={isPinned ? 'currentColor' : 'none'}
                    />
                  </button>
                )}

                <button
                  type="button"
                  data-testid={`control-hub-card-${section.id}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onSelectSection(section.id);
                  }}
                  className="w-full h-full text-start p-3 sm:p-4 flex flex-col justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] rounded-[18px]"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 rtl:pl-9 ltr:pr-9">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${tone.iconBox}`}
                      >
                        <Icon className="w-[19px] h-[19px]" strokeWidth={2.15} />
                      </div>
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] sm:text-sm font-black text-slate-900 dark:text-white leading-snug line-clamp-1">
                        {section.title}
                      </div>
                      <p className="text-[10.5px] leading-snug text-slate-600 dark:text-[#9CA8C7] line-clamp-1">
                        {section.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[10.5px] sm:text-[11px] font-extrabold tabular-nums truncate ${tone.metricText}`}
                    >
                      {metricLabel}
                    </span>
                    <ChevronLeft
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-slate-400 dark:text-[#64748B] group-hover:text-sky-600 dark:group-hover:text-[#00E5FF] shrink-0 transition-transform duration-200 rtl:group-hover:-translate-x-0.5 ltr:rotate-180 ltr:group-hover:translate-x-0.5"
                    />
                  </div>
                </button>
              </div>
            </motion.div>
          );
        })}
      </div>
    </motion.section>
  );
}
