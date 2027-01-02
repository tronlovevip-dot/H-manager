import {
  AlertTriangle,
  BarChart3,
  BellRing,
  ChevronLeft,
  Crown,
  Database,
  Gauge,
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
  onPreloadSection?: (section: AdminTabSection) => void;
  onTogglePinSection?: (section: AdminTabSection) => void;
}

export const ADMIN_CONTROL_ICON_MAP: Record<AdminTabSection, typeof Users> = {
  notifications: BellRing,
  customers: Users,
  'device-locations': MapPin,
  'top-consumers': Crown,
  'general-consumption': BarChart3,
  'wheel-winners': Trophy,
  'wheel-control': SlidersHorizontal,
  'prize-inventory': KeyRound,
  inbox: MessageSquare,
  'ads-control': Megaphone,
  'dropdown-content': Layers,
  'speed-control': Gauge,
  'database-control': Database,
};

const NEUTRAL_ICON_BOX =
  'bg-slate-100 dark:bg-[#0D1322] border-slate-200/90 dark:border-white/[0.09]';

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
    iconBox: `${NEUTRAL_ICON_BOX} text-purple-700 dark:text-[#C084FC]`,
    metricText: 'text-slate-700 dark:text-[#CBD5E1]',
    cardHover:
      'hover:border-purple-500/40 dark:hover:border-[#C084FC]/40 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]',
    topAccent: 'via-purple-500/35 dark:via-[#C084FC]/40',
  },
  amber: {
    iconBox: `${NEUTRAL_ICON_BOX} text-amber-700 dark:text-[#E8CFA0]`,
    metricText: 'text-amber-700 dark:text-[#E8CFA0]',
    cardHover:
      'hover:border-amber-500/40 dark:hover:border-[#D4B274]/45 focus-visible:ring-amber-500 dark:focus-visible:ring-[#D4B274]',
    topAccent: 'via-amber-500/35 dark:via-[#D4B274]/45',
  },
  violet: {
    iconBox: `${NEUTRAL_ICON_BOX} text-slate-700 dark:text-[#D9E0EC]`,
    metricText: 'text-slate-700 dark:text-[#CBD5E1]',
    cardHover:
      'hover:border-purple-500/40 dark:hover:border-[#C084FC]/40 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]',
    topAccent: 'via-slate-400/30 dark:via-white/20',
  },
  emerald: {
    iconBox: `${NEUTRAL_ICON_BOX} text-emerald-700 dark:text-emerald-300`,
    metricText: 'text-emerald-700 dark:text-emerald-300',
    cardHover:
      'hover:border-emerald-500/40 dark:hover:border-emerald-400/40 focus-visible:ring-emerald-500 dark:focus-visible:ring-emerald-400',
    topAccent: 'via-emerald-500/35 dark:via-emerald-400/35',
  },
  sky: {
    iconBox: `${NEUTRAL_ICON_BOX} text-purple-700 dark:text-[#C084FC]`,
    metricText: 'text-slate-700 dark:text-[#CBD5E1]',
    cardHover:
      'hover:border-purple-500/40 dark:hover:border-[#C084FC]/40 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]',
    topAccent: 'via-purple-500/35 dark:via-[#C084FC]/40',
  },
  fuchsia: {
    iconBox: `${NEUTRAL_ICON_BOX} text-amber-700 dark:text-[#E8CFA0]`,
    metricText: 'text-slate-700 dark:text-[#CBD5E1]',
    cardHover:
      'hover:border-amber-500/40 dark:hover:border-[#D4B274]/45 focus-visible:ring-amber-500 dark:focus-visible:ring-[#D4B274]',
    topAccent: 'via-amber-400/30 dark:via-[#D4B274]/35',
  },
  rose: {
    iconBox: `${NEUTRAL_ICON_BOX} text-rose-700 dark:text-rose-300`,
    metricText: 'text-rose-700 dark:text-rose-300',
    cardHover:
      'hover:border-rose-500/40 dark:hover:border-rose-400/40 focus-visible:ring-rose-500 dark:focus-visible:ring-rose-400',
    topAccent: 'via-rose-500/35 dark:via-rose-400/35',
  },
  indigo: {
    iconBox: `${NEUTRAL_ICON_BOX} text-slate-700 dark:text-[#D9E0EC]`,
    metricText: 'text-slate-700 dark:text-[#CBD5E1]',
    cardHover:
      'hover:border-purple-500/40 dark:hover:border-[#C084FC]/40 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]',
    topAccent: 'via-slate-400/30 dark:via-white/20',
  },
};

export function AdminControlHub({
  metrics,
  pinnedSections = [],
  unseenCounts,
  priorityAlerts = [],
  onSelectSection,
  onPreloadSection,
  onTogglePinSection,
}: AdminControlHubProps) {
  const effectiveUnseen = unseenCounts ?? createEmptyUnseenCounts();

  return (
    <section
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
                : 'bg-purple-500/10 dark:bg-[#C084FC]/10 border-purple-500/35 text-purple-800 dark:text-[#D8B4FE]';
            return (
              <button
                key={alert.id}
                type="button"
                data-testid={`admin-priority-alert-${alert.id}`}
                onPointerDown={() => onPreloadSection?.(alert.targetSection)}
                onMouseEnter={() => onPreloadSection?.(alert.targetSection)}
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onSelectSection(alert.targetSection);
                }}
                className={`w-full rounded-[18px] border px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] ${alertStyle}`}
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
          <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
            COMMAND MATRIX
          </span>
          <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA] tracking-tight">
            أقسام الإدارة والتحكم
          </h3>
          <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC] truncate">
            اضغط النجمة لتثبيت حتى {MAX_PINNED_ADMIN_SECTIONS} اختصارات بالقائمة السفلية
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-black font-mono tabular-nums whitespace-nowrap shrink-0">
          <span className="text-amber-700 dark:text-[#E8CFA0]">
            ★ {pinnedSections.length}/{MAX_PINNED_ADMIN_SECTIONS}
          </span>
          <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
            ·
          </span>
          <span className="text-purple-700 dark:text-[#C084FC]">
            {ADMIN_CONTROL_CENTER_SECTIONS.length} أقسام
          </span>
        </div>
      </div>

      {/* Always 2 side-by-side cards per row across mobile & desktop */}
      <div
        data-testid="control-hub-two-column-grid"
        className="grid grid-cols-2 gap-2.5 sm:gap-3 pt-2"
      >
        {ADMIN_CONTROL_CENTER_SECTIONS.map((section) => {
          const Icon = ADMIN_CONTROL_ICON_MAP[section.id];
          const tone = TONE_STYLES[section.tone];
          const metricLabel = getControlSectionMetricLabel(section.id, metrics);
          const isPinned = pinnedSections.includes(section.id);
          const rawNewCount =
            section.id === 'inbox'
              ? Math.max(0, metrics.unreadThreadsCount)
              : section.id === 'notifications'
              ? Math.max(
                  metrics.unreadNotificationsCount ?? 0,
                  effectiveUnseen.notifications || 0
                )
              : Math.max(0, effectiveUnseen[section.id] || 0);

          return (
            <div key={section.id} className="relative flex flex-col">
              {/* Numeric counter badge placed cleanly above each card */}
              {rawNewCount > 0 && (
                <span
                  data-testid={`control-hub-badge-${section.id}`}
                  aria-label={`${rawNewCount} بيانات جديدة في ${section.title}`}
                  className="pointer-events-none absolute -top-2.5 rtl:right-2.5 ltr:left-2.5 z-20 min-w-[24px] h-[22px] px-1.5 rounded-full bg-rose-600 dark:bg-rose-500 text-white text-[11px] font-black font-mono tabular-nums inline-flex items-center justify-center shadow-[0_4px_12px_rgba(225,29,72,0.45)] ring-2 ring-white dark:ring-[#0B101D]"
                >
                  {rawNewCount > 99 ? '99+' : rawNewCount}
                </span>
              )}

              <div
                className={`group relative h-full w-full rounded-[20px] hud-glass-panel nn-admin-tile border transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 overflow-hidden ${
                  isPinned
                    ? 'border-amber-500/45 dark:border-[#D4B274]/45'
                    : 'border-slate-200/80 dark:border-white/[0.08]'
                } ${tone.cardHover}`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent ${
                    isPinned ? 'via-amber-500/75 dark:via-[#D4B274]/75' : tone.topAccent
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
                    className={`absolute top-1.5 rtl:left-1.5 ltr:right-1.5 z-10 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B274] ${
                      isPinned
                        ? 'bg-amber-500/16 dark:bg-[#D4B274]/18 text-amber-600 dark:text-[#E8CFA0] border border-amber-500/35 dark:border-[#D4B274]/40'
                        : 'text-slate-400 hover:text-amber-600 hover:bg-amber-500/10 dark:text-[#64748B] dark:hover:text-[#E8CFA0] dark:hover:bg-white/[0.06] border border-transparent'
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
                  onPointerDown={() => onPreloadSection?.(section.id)}
                  onMouseEnter={() => onPreloadSection?.(section.id)}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onSelectSection(section.id);
                  }}
                  className="w-full h-full text-start p-3 sm:p-4 flex flex-col justify-between gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] rounded-[18px]"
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
                      className="w-3.5 h-3.5 text-slate-400 dark:text-[#64748B] group-hover:text-purple-600 dark:group-hover:text-[#C084FC] shrink-0 transition-transform duration-200 rtl:group-hover:-translate-x-0.5 ltr:rotate-180 ltr:group-hover:translate-x-0.5"
                    />
                  </div>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
