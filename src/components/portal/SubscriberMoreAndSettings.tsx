import {
  Activity,
  Bell,
  BellOff,
  BellRing,
  ChevronLeft,
  Clock,
  Coffee,
  Download,
  Gauge,
  Lock,
  Moon,
  MoonStar,
  Shield,
  Smartphone,
  Sun,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  HotspotConfig,
  NitroAppItem,
  SimulatedSession,
} from '../../types/hotspot';
import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  SmartAlertSensitivity,
  SmartAlertSettings,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { parseDurationToSeconds } from '../../utils/hotspotLogic';
import { formatBytesCompact } from '../../utils/hybridSyncLogic';
import { HudAudio } from '../../utils/hudAudioEngine';
import {
  formatSnoozeRemainingAr,
  formatSnoozeResumeTimeAr,
  isNotificationsSnoozed,
  NOTIFICATION_ACTION_DISABLE_LABEL_AR,
} from '../../utils/notificationSnoozeLogic';
import { resolveLiveBroadcastAccessPolicy } from '../../utils/liveBroadcastLockLogic';
import {
  getNitroLockedSectionLabelAr,
  type NitroSectionLockPolicy,
} from '../../utils/networkGuardLogic';
import type { ThemeMode } from '../../utils/themeMode';
import { MultiUseProtectionView } from './MultiUseProtectionView';
import { NitroNetworkSectionLockCard } from './NitroNetworkSectionLockCard';
import { SmartLiveNotificationCard } from './SmartLiveNotificationCard';

export interface SubscriberMoreMultiUseProps {
  ownedGuards: VoucherGuardRecord[];
  activeConnectedSessions: VoucherGuardSessionRecord[];
  incidents: MultiUseIncidentRecord[];
  blocks: VoucherGuardBlockRecord[];
  archivedRejectedNotices: RejectedVoucherAnalysisReport[];
  isBusy: boolean;
  onIncidentAction: (
    incident: MultiUseIncidentRecord,
    action: 'KICKED' | 'BLOCKED' | 'UNBLOCKED'
  ) => Promise<void> | void;
  onToggleBlock: (
    block: VoucherGuardBlockRecord,
    nextIsActive: boolean
  ) => Promise<void> | void;
  onDeleteArchivedNotice: (id: string) => Promise<void> | void;
}

interface SubscriberMoreViewProps {
  config: HotspotConfig;
  cloudApps?: NitroAppItem[];
  multiUseProps?: SubscriberMoreMultiUseProps;
  isHotspotLoggedIn?: boolean;
  isCloudAdmin?: boolean;
  onBlockedAction?: (message: string) => void;
}

export function SubscriberMoreView({
  config,
  cloudApps = [],
  multiUseProps,
  isHotspotLoggedIn = false,
  isCloudAdmin = false,
  onBlockedAction,
}: SubscriberMoreViewProps) {
  const hasBroadcast = Boolean(config.moba?.trim());
  const hasBreak = Boolean(config.estr?.trim());
  const liveBroadcastPolicy = resolveLiveBroadcastAccessPolicy({
    isHotspotLoggedIn,
    isCloudAdmin,
  });

  return (
    <div className="space-y-4" data-testid="subscriber-more-view">
      <section className="rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-3.5">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
            الخدمات الترفيهية والمحلية
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
            الوصول المباشر إلى البث المباشر والاستراحة المحلية للشبكة
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {hasBroadcast &&
            (liveBroadcastPolicy.locked ? (
              <button
                type="button"
                aria-disabled="true"
                data-locked="true"
                data-testid="more-live-broadcast-link"
                onClick={() => {
                  AndroidBridge.haptic('error');
                  onBlockedAction?.(liveBroadcastPolicy.alertMessageAr);
                }}
                className="w-full text-right rounded-2xl p-4 flex items-center justify-between gap-3 border border-amber-500/35 dark:border-amber-400/30 bg-slate-100/80 dark:bg-white/[0.04] opacity-80 cursor-not-allowed transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-amber-500/14 dark:bg-amber-500/18 border border-amber-500/40 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                    <Lock className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-slate-800 dark:text-slate-100">
                        البث المباشر
                      </span>
                      <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                        {liveBroadcastPolicy.badgeLabelAr}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                      {liveBroadcastPolicy.subtitleAr}
                    </div>
                  </div>
                </div>
                <Lock className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
              </button>
            ) : (
              <a
                href={config.moba}
                target="_blank"
                rel="noreferrer"
                data-testid="more-live-broadcast-link"
                onClick={(e) => {
                  AndroidBridge.haptic('light');
                  if (AndroidBridge.hasNativeInterface()) {
                    e.preventDefault();
                    AndroidBridge.openExternalUrl(config.moba);
                  }
                }}
                className="rounded-2xl hud-action-tile p-4 flex items-center justify-between gap-3 border border-emerald-500/35 dark:border-emerald-400/35 hover:border-emerald-500/60 transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-emerald-500/14 dark:bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
                    <Tv className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-black text-slate-900 dark:text-white">
                      البث المباشر
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                      {liveBroadcastPolicy.subtitleAr}
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
              </a>
            ))}

          {hasBreak && (
            <a
              href={config.estr}
              target="_blank"
              rel="noreferrer"
              data-testid="more-local-break-link"
              onClick={(e) => {
                AndroidBridge.haptic('light');
                if (AndroidBridge.hasNativeInterface()) {
                  e.preventDefault();
                  AndroidBridge.openExternalUrl(config.estr);
                }
              }}
              className="rounded-2xl hud-action-tile hud-action-tile-blue p-4 flex items-center justify-between gap-3 border border-sky-500/35 dark:border-[#00E5FF]/35 hover:border-sky-500/60 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-xl bg-sky-500/14 dark:bg-[#00E5FF]/15 border border-sky-500/40 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                  <Coffee className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-black text-slate-900 dark:text-white">
                    الاستراحة
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                    المحتوى والأفلام والملفات المحلية
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-4 h-4 text-sky-700 dark:text-[#00E5FF] shrink-0" />
            </a>
          )}
        </div>

        {!hasBroadcast && !hasBreak && (
          <div className="rounded-2xl hud-subpanel p-5 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
            لا توجد روابط مضافة حالياً للبث المباشر أو الاستراحة.
          </div>
        )}
      </section>

      {cloudApps.length > 0 && (
        <section
          data-testid="more-cloud-apps-section"
          className="rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-3"
        >
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              تطبيقات شبكة نيترو
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
              روابط التحميل المرفوعة مباشرة من إدارة الشبكة
            </p>
          </div>
          <div className="space-y-2.5">
            {cloudApps.map((app) => {
              const Icon =
                app.icon === 'tv'
                  ? Tv
                  : app.icon === 'shield'
                  ? Shield
                  : Smartphone;
              return (
                <a
                  key={app.id}
                  href={app.apkFile}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    AndroidBridge.haptic('light');
                    if (AndroidBridge.hasNativeInterface()) {
                      e.preventDefault();
                      AndroidBridge.openExternalUrl(app.apkFile);
                    }
                  }}
                  className="rounded-2xl hud-action-tile p-3.5 flex items-center justify-between gap-3 border border-sky-500/35 dark:border-[#00E5FF]/35"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-sky-500/14 dark:bg-[#00E5FF]/15 border border-sky-500/40 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-black text-slate-900 dark:text-white truncate">
                        {app.name}
                      </div>
                      {app.description && (
                        <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {app.description}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-500/15 dark:bg-[#00E5FF]/15 text-xs font-black text-sky-700 dark:text-[#00E5FF] shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل</span>
                  </span>
                </a>
              );
            })}
          </div>
        </section>
      )}
      {multiUseProps && <MultiUseProtectionView {...multiUseProps} />}
    </div>
  );
}

interface AlertToggleSwitchProps {
  checked: boolean;
  label: string;
  accent?: 'sky' | 'violet' | 'emerald';
  testId?: string;
  onToggle: () => void;
}

function AlertToggleSwitch({
  checked,
  label,
  accent = 'emerald',
  testId,
  onToggle,
}: AlertToggleSwitchProps) {
  const activeTrackClass =
    accent === 'sky'
      ? 'bg-sky-600 dark:bg-[#00B8D4] border-sky-500/70 dark:border-[#00E5FF]/80'
      : accent === 'violet'
      ? 'bg-violet-600 dark:bg-[#8B5CF6] border-violet-500/70 dark:border-[#C084FC]/80'
      : 'bg-emerald-600 dark:bg-emerald-500 border-emerald-500/70 dark:border-emerald-300/80';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onToggle}
      className="inline-flex items-center gap-2 min-h-[44px] px-1 -my-1.5 rounded-xl cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
    >
      <span
        className={`text-[11px] font-black transition-colors ${
          checked
            ? accent === 'sky'
              ? 'text-sky-700 dark:text-[#00E5FF]'
              : accent === 'violet'
              ? 'text-violet-700 dark:text-[#C084FC]'
              : 'text-emerald-700 dark:text-emerald-300'
            : 'text-slate-500 dark:text-[#9CA8C7]'
        }`}
      >
        {checked ? 'مفعّل' : 'متوقف'}
      </span>
      <span
        aria-hidden="true"
        dir="ltr"
        className={`relative inline-flex items-center w-11 h-6 p-0.5 rounded-full border transition-colors duration-200 ${
          checked
            ? `${activeTrackClass} justify-end`
            : 'bg-slate-200 dark:bg-white/[0.10] border-slate-300 dark:border-white/[0.16] justify-start'
        }`}
      >
        <span className="inline-block w-4 h-4 rounded-full bg-white shadow-sm transition-all duration-200" />
      </span>
    </button>
  );
}

const QUOTA_PRESET_PERCENTS = [10, 20, 30, 50] as const;
const TIME_PRESET_MINUTES = [5, 10, 15, 30, 60] as const;

interface SubscriberSettingsViewProps {
  alertSettings: SmartAlertSettings;
  session?: SimulatedSession;
  onUpdateAlertSettings: (next: SmartAlertSettings) => void;
  onOpenPermissionsModal?: () => void;
  themeMode?: ThemeMode;
  onToggleThemeMode?: () => void;
  notificationSnoozeUntil?: number;
  onSnoozeNotifications12h?: () => void;
  onResumeNotifications?: () => void;
  onOpenDisableNotificationsGuide?: () => void;
  networkLock?: NitroSectionLockPolicy;
  isRecheckingNetwork?: boolean;
  onRecheckNetwork?: () => void;
  onOpenWifiSettings?: () => void;
}

export function SubscriberSettingsView({
  alertSettings,
  session,
  onUpdateAlertSettings,
  onOpenPermissionsModal,
  themeMode = 'dark',
  onToggleThemeMode,
  notificationSnoozeUntil = 0,
  onSnoozeNotifications12h,
  onResumeNotifications,
  onOpenDisableNotificationsGuide,
  networkLock,
  isRecheckingNetwork = false,
  onRecheckNetwork,
  onOpenWifiSettings,
}: SubscriberSettingsViewProps) {
  const isAlertsLocked = Boolean(networkLock?.isLocked);
  const safeUpdateAlertSettings = (next: SmartAlertSettings) => {
    if (isAlertsLocked) {
      AndroidBridge.haptic('error');
      return;
    }
    onUpdateAlertSettings(next);
  };
  const isDarkMode = themeMode === 'dark';
  const notificationsSnoozed = isNotificationsSnoozed(notificationSnoozeUntil);
  const quotaPct = Math.max(
    5,
    Math.min(80, alertSettings.quotaWarningPercent ?? 20)
  );
  const timeWarnMins = Math.max(
    5,
    Math.min(180, alertSettings.timeWarningMinutes ?? 15)
  );
  const quotaEnabled = alertSettings.quotaAlertEnabled !== false;
  const timeEnabled = alertSettings.timeAlertEnabled !== false;
  const soundEnabled = alertSettings.soundAlertsEnabled !== false;

  // Live session context for Balance & Time alerts (shown only when actually connected)
  const isConnected = Boolean(session?.loggedIn);
  const totalBytes = isConnected
    ? (session?.bytesIn ?? 0) +
      (session?.bytesOut ?? 0) +
      (session?.remainBytesTotal ?? 0)
    : 0;
  const hasLiveQuota =
    isConnected && totalBytes > 0 && (session?.remainBytesTotal ?? 0) > 0;
  const liveRemainPct = hasLiveQuota
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(((session?.remainBytesTotal ?? 0) / totalBytes) * 100)
        )
      )
    : null;
  const isBalanceInAlertZone =
    liveRemainPct !== null && liveRemainPct <= quotaPct;

  const hasLiveTime =
    isConnected && Boolean(session?.sessionTimeLeft?.trim().length);
  const liveRemainSecs = hasLiveTime
    ? parseDurationToSeconds(session?.sessionTimeLeft ?? '')
    : null;
  const liveRemainMins =
    liveRemainSecs !== null ? Math.max(0, Math.ceil(liveRemainSecs / 60)) : null;
  const isTimeInAlertZone =
    liveRemainMins !== null && liveRemainMins <= timeWarnMins;

  const timeTimelineMaxMins = Math.max(60, timeWarnMins * 2, liveRemainMins ?? 0);
  const timeThresholdFillPct = Math.min(
    92,
    Math.max(10, Math.round((timeWarnMins / timeTimelineMaxMins) * 100))
  );
  const liveTimeMarkerPct =
    liveRemainMins !== null
      ? Math.min(98, Math.max(2, Math.round((liveRemainMins / timeTimelineMaxMins) * 100)))
      : null;

  return (
    <div className="space-y-4" data-testid="subscriber-settings-view">
      {onToggleThemeMode && (
        <section
          data-testid="settings-theme-mode-section"
          className="rounded-[22px] hud-glass-panel p-4 flex items-center justify-between gap-3 overflow-hidden"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                isDarkMode
                  ? 'bg-indigo-500/16 dark:bg-[#8B5CF6]/18 border-indigo-500/35 dark:border-[#C084FC]/40 text-indigo-700 dark:text-amber-300'
                  : 'bg-amber-500/14 border-amber-500/35 text-amber-600'
              }`}
            >
              {isDarkMode ? (
                <Moon className="w-5 h-5" />
              ) : (
                <Sun className="w-5 h-5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-snug">
                الوضع الليلي
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] mt-0.5">
                {isDarkMode
                  ? 'الوضع الداكن مفعّل لراحة العين'
                  : 'الوضع النهاري الفاتح مفعّل حالياً'}
              </p>
            </div>
          </div>

          <AlertToggleSwitch
            checked={isDarkMode}
            accent="violet"
            testId="theme-mode-toggle-btn"
            label={
              isDarkMode
                ? 'التبديل إلى الوضع النهاري'
                : 'التبديل إلى الوضع الليلي'
            }
            onToggle={() => {
              AndroidBridge.haptic('light');
              onToggleThemeMode();
            }}
          />
        </section>
      )}

      {onOpenPermissionsModal && (
        <section className="rounded-[22px] hud-glass-panel p-4 space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              أذونات التطبيق وتوفير البطارية
            </div>
            <span className="text-[10.5px] font-bold text-slate-500 dark:text-[#9CA8C7]">
              إلغاء توفير البطارية والإشعارات
            </span>
          </div>
          <button
            type="button"
            data-testid="settings-open-permissions-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenPermissionsModal();
            }}
            className="w-full min-h-[50px] px-4 rounded-xl hud-action-tile flex items-center justify-between gap-2 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
          >
            <span className="inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
              <span>مراجعة وتفعيل جميع الأذونات المطلوبة</span>
            </span>
            <ChevronLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
          </button>
        </section>
      )}

      {/* إشعار معلومات الاتصال الذكي */}
      <SmartLiveNotificationCard
        session={session}
        onOpenPermissionsModal={onOpenPermissionsModal}
        networkLock={networkLock}
        isRecheckingNetwork={isRecheckingNetwork}
        onRecheckNetwork={onRecheckNetwork}
        onOpenWifiSettings={onOpenWifiSettings}
      />

      {/* التنبيهات المتخصصة */}
      <section
        data-testid="settings-specialized-alerts-section"
        data-locked={isAlertsLocked ? 'true' : undefined}
        className="rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                isAlertsLocked
                  ? 'bg-amber-500/14 dark:bg-amber-500/18 border-amber-500/40 dark:border-amber-400/40 text-amber-700 dark:text-amber-300'
                  : 'bg-sky-500/14 dark:bg-[#00E5FF]/14 border-sky-500/35 dark:border-[#00E5FF]/35 text-sky-700 dark:text-[#00E5FF]'
              }`}
            >
              {isAlertsLocked ? <Lock className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  التنبيهات المتخصصة
                </h3>
                {isAlertsLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{networkLock?.badgeLabelAr ?? 'مغلق خارج الشبكة'}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                إشعارات فورية للرصيد المتبقي، وقت الجلسة، استهلاك التطبيقات، والصوت
              </p>
            </div>
          </div>
        </div>

        {isAlertsLocked && networkLock && (
          <NitroNetworkSectionLockCard
            sectionLabelAr={getNitroLockedSectionLabelAr('smart-alerts')}
            lockPolicy={networkLock}
            isRechecking={isRecheckingNetwork}
            onRecheck={() => onRecheckNetwork?.()}
            onOpenWifiSettings={() => onOpenWifiSettings?.()}
            compact
            testId="smart-alerts-network-lock"
          />
        )}

        <fieldset
          disabled={isAlertsLocked}
          className={`space-y-4 border-0 p-0 m-0 min-w-0 ${
            isAlertsLocked ? 'opacity-50 pointer-events-none select-none' : ''
          }`}
        >

        {/* حالة الإشعارات المنسدلة (إيقاف مؤقت 12 ساعة / دليل إيقاف التنبيهات) */}
        {(onSnoozeNotifications12h || onResumeNotifications || onOpenDisableNotificationsGuide) && (
          <div
            data-testid="settings-notification-snooze-card"
            className={`rounded-[22px] hud-subpanel p-3.5 sm:p-4 space-y-3 border transition-colors ${
              notificationsSnoozed
                ? 'border-amber-500/45 dark:border-amber-400/40 bg-amber-500/[0.06] dark:bg-amber-500/[0.08]'
                : 'border-slate-200/80 dark:border-white/[0.08]'
            }`}
          >
            {notificationsSnoozed ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-amber-500/16 dark:bg-amber-500/20 border border-amber-500/35 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <MoonStar className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                      الإشعارات المنسدلة متوقفة مؤقتاً
                    </div>
                    <p
                      data-testid="settings-snooze-remaining-text"
                      className="text-[11px] font-bold text-amber-800 dark:text-amber-200 tabular-nums"
                    >
                      {formatSnoozeRemainingAr(notificationSnoozeUntil)}
                      {formatSnoozeResumeTimeAr(notificationSnoozeUntil)
                        ? ` · تعود تلقائياً ${formatSnoozeResumeTimeAr(notificationSnoozeUntil)}`
                        : ''}
                    </p>
                  </div>
                </div>

                {onResumeNotifications && (
                  <button
                    type="button"
                    data-testid="settings-resume-notifications-btn"
                    onClick={onResumeNotifications}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <BellRing className="w-4 h-4 shrink-0" />
                    <span>إعادة التفعيل الآن</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900 dark:text-white">
                    التحكم السريع بالإشعارات المنسدلة
                  </span>
                  <span className="text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    نشطة
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {onSnoozeNotifications12h && (
                    <button
                      type="button"
                      data-testid="settings-snooze-12h-btn"
                      onClick={onSnoozeNotifications12h}
                      className="min-h-[42px] px-2.5 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.10] text-slate-800 dark:text-slate-100 text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <MoonStar className="w-3.5 h-3.5 shrink-0" />
                      <span>إيقاف مؤقت 12 ساعة</span>
                    </button>
                  )}
                  {onOpenDisableNotificationsGuide && (
                    <button
                      type="button"
                      data-testid="settings-disable-notifications-guide-btn"
                      onClick={onOpenDisableNotificationsGuide}
                      className="min-h-[42px] px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/16 dark:bg-rose-500/14 dark:hover:bg-rose-500/22 border border-rose-500/30 dark:border-rose-400/35 text-rose-700 dark:text-rose-200 text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <BellOff className="w-3.5 h-3.5 shrink-0" />
                      <span>{NOTIFICATION_ACTION_DISABLE_LABEL_AR}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3a. أداة تنبيه انتهاء ونسبة الرصيد المتبقي */}
        <div
          data-testid="balance-alert-card"
          className={`relative rounded-[22px] hud-subpanel p-4 space-y-3.5 border transition-all overflow-hidden ${
            quotaEnabled
              ? 'border-sky-500/35 dark:border-[#00E5FF]/30'
              : 'border-slate-200/80 dark:border-white/[0.08] opacity-80'
          }`}
        >
          {quotaEnabled && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-[2px] bg-gradient-to-l from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent"
            />
          )}

          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  quotaEnabled
                    ? 'bg-sky-500/14 dark:bg-[#00E5FF]/14 border-sky-500/40 dark:border-[#00E5FF]/40 text-sky-700 dark:text-[#00E5FF]'
                    : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#9CA8C7]'
                }`}
              >
                <Gauge className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                  تنبيه نسبة المتبقي من الكرت
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] mt-0.5">
                  إشعار فوري عند انخفاض الرصيد أو نفاد الباقة بالكامل
                </p>
              </div>
            </div>

            <AlertToggleSwitch
              checked={quotaEnabled}
              accent="sky"
              testId="quota-alert-toggle"
              label="تفعيل أو إيقاف تنبيه نسبة المتبقي من الكرت"
              onToggle={() => {
                AndroidBridge.haptic('light');
                safeUpdateAlertSettings({
                  ...alertSettings,
                  quotaAlertEnabled: !quotaEnabled,
                });
              }}
            />
          </div>

          {/* Primary Readout + Live Session Balance Status */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-0.5">
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-sky-700 dark:text-[#00E5FF]">
                {quotaPct}%
              </span>
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                حد التنبيه التلقائي (≤ {quotaPct}%)
              </span>
            </div>

            {liveRemainPct !== null && (
              <span
                className={`text-[11px] font-extrabold tabular-nums ${
                  isBalanceInAlertZone
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                المتبقي الآن: {liveRemainPct}% ·{' '}
                {formatBytesCompact(session?.remainBytesTotal ?? 0)}
              </span>
            )}
          </div>

          {/* Visual Threshold Split Gauge + Aligned Numeric Slider */}
          <div dir="ltr" className="space-y-2">
            <div
              aria-hidden="true"
              className="relative h-2.5 w-full rounded-full bg-slate-200/90 dark:bg-white/[0.10] overflow-visible"
            >
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  quotaEnabled
                    ? 'bg-gradient-to-r from-rose-500 via-amber-400 to-sky-500 dark:from-rose-400 dark:via-amber-300 dark:to-[#00E5FF]'
                    : 'bg-slate-400/60 dark:bg-white/20'
                }`}
                style={{ width: `${quotaPct}%` }}
              />
              {liveRemainPct !== null && (
                <span
                  title={`الرصيد الحالي ${liveRemainPct}%`}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B1026] shadow-sm transition-all ${
                    isBalanceInAlertZone ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ left: `${Math.min(98, Math.max(2, liveRemainPct))}%` }}
                />
              )}
            </div>

            <input
              type="range"
              min={5}
              max={80}
              step={5}
              value={quotaPct}
              disabled={!quotaEnabled}
              aria-label="تحديد نسبة الرصيد المتبقي للتنبيه"
              data-testid="quota-warning-percent-slider"
              onChange={(e) =>
                safeUpdateAlertSettings({
                  ...alertSettings,
                  quotaWarningPercent: Number(e.target.value),
                })
              }
              className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.14] accent-sky-600 dark:accent-[#00E5FF] cursor-pointer disabled:cursor-not-allowed"
            />

            <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-600 dark:text-[#9CA8C7] tabular-nums">
              <span>5% حرج</span>
              <span>80% مبكر</span>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="grid grid-cols-4 gap-2">
            {QUOTA_PRESET_PERCENTS.map((pct) => {
              const isSelected = quotaPct === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  disabled={!quotaEnabled}
                  data-testid={`quota-preset-${pct}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    safeUpdateAlertSettings({
                      ...alertSettings,
                      quotaWarningPercent: pct,
                    });
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-black font-mono tabular-nums border transition-all cursor-pointer disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-sky-600/15 dark:bg-[#00E5FF]/20 border-sky-500/65 dark:border-[#00E5FF]/70 text-sky-800 dark:text-white'
                      : 'bg-white/75 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.09] text-slate-700 dark:text-[#CBD5E1] hover:border-sky-400/50'
                  }`}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>

        {/* 3b. أداة تنبيه قرب انتهاء وقت الجلسة */}
        <div
          data-testid="time-alert-card"
          className={`relative rounded-[22px] hud-subpanel p-4 space-y-3.5 border transition-all overflow-hidden ${
            timeEnabled
              ? 'border-violet-500/35 dark:border-[#C084FC]/30'
              : 'border-slate-200/80 dark:border-white/[0.08] opacity-80'
          }`}
        >
          {timeEnabled && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-[2px] bg-gradient-to-l from-transparent via-violet-500 dark:via-[#C084FC] to-transparent"
            />
          )}

          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  timeEnabled
                    ? 'bg-violet-500/14 dark:bg-[#8B5CF6]/20 border-violet-500/40 dark:border-[#C084FC]/45 text-violet-700 dark:text-[#C084FC]'
                    : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#9CA8C7]'
                }`}
              >
                <Clock className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                  تنبيه قرب انتهاء وقت الجلسة
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] mt-0.5">
                  ينبهك قبل انتهاء مدة الكرت لتجهيز كرت بديل دون انقطاع
                </p>
              </div>
            </div>

            <AlertToggleSwitch
              checked={timeEnabled}
              accent="violet"
              testId="time-alert-toggle"
              label="تفعيل أو إيقاف تنبيه قرب انتهاء وقت الجلسة"
              onToggle={() => {
                AndroidBridge.haptic('light');
                safeUpdateAlertSettings({
                  ...alertSettings,
                  timeAlertEnabled: !timeEnabled,
                });
              }}
            />
          </div>

          {/* Primary Readout + Live Remaining Session Time */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-0.5">
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-violet-700 dark:text-[#C084FC]">
                {timeWarnMins}
              </span>
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                دقيقة قبل انتهاء صلاحية الجلسة
              </span>
            </div>

            {liveRemainMins !== null && (
              <span
                className={`text-[11px] font-extrabold tabular-nums ${
                  isTimeInAlertZone
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                المتبقي الآن: {liveRemainMins} دقيقة
              </span>
            )}
          </div>

          {/* Visual Warning Window Bar */}
          <div
            dir="ltr"
            aria-hidden="true"
            className="relative h-2.5 w-full rounded-full bg-slate-200/90 dark:bg-white/[0.08] overflow-visible"
          >
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                timeEnabled
                  ? 'bg-gradient-to-r from-rose-500 via-violet-500 to-indigo-400 dark:from-rose-400 dark:via-[#A855F7] dark:to-[#C084FC]'
                  : 'bg-slate-400/60 dark:bg-white/20'
              }`}
              style={{ width: `${timeThresholdFillPct}%` }}
            />
            {liveTimeMarkerPct !== null && (
              <span
                title={`الوقت المتبقي ${liveRemainMins} دقيقة`}
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B1026] shadow-sm transition-all ${
                  isTimeInAlertZone ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ left: `${liveTimeMarkerPct}%` }}
              />
            )}
          </div>

          {/* 5-Button Responsive Duration Presets */}
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {TIME_PRESET_MINUTES.map((mins) => {
              const isSelected = timeWarnMins === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  disabled={!timeEnabled}
                  data-testid={`time-preset-${mins}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    safeUpdateAlertSettings({
                      ...alertSettings,
                      timeWarningMinutes: mins,
                    });
                  }}
                  className={`min-h-[44px] px-1 rounded-xl flex flex-col items-center justify-center border transition-all cursor-pointer disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-violet-600/16 dark:bg-[#8B5CF6]/28 border-violet-500/65 dark:border-[#C084FC]/75 text-violet-900 dark:text-white'
                      : 'bg-white/75 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.09] text-slate-700 dark:text-[#CBD5E1] hover:border-violet-400/50'
                  }`}
                >
                  <span className="text-xs font-black font-mono tabular-nums leading-none">
                    {mins}
                  </span>
                  <span className="text-[10px] font-bold opacity-80 mt-0.5 leading-none">
                    دقيقة
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3c. تنبيه استهلاك التطبيقات المرتفع */}
        <div className="rounded-[22px] hud-subpanel p-4 space-y-3 border border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2.5 text-xs sm:text-[13px] font-black text-slate-900 dark:text-white">
              <span className="w-9 h-9 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/12 border border-sky-500/30 dark:border-[#00E5FF]/30 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                <Activity className="w-4 h-4" />
              </span>
              <span>تنبيه استهلاك التطبيقات المرتفع</span>
            </span>
            <AlertToggleSwitch
              checked={alertSettings.enabled}
              accent="emerald"
              label="تفعيل أو إيقاف تنبيه استهلاك التطبيقات المرتفع"
              onToggle={() => {
                AndroidBridge.haptic('light');
                safeUpdateAlertSettings({
                  ...alertSettings,
                  enabled: !alertSettings.enabled,
                });
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                الحد (ميجابايت)
              </span>
              <input
                type="number"
                min={10}
                max={10240}
                value={alertSettings.minThresholdMb}
                onChange={(e) =>
                  safeUpdateAlertSettings({
                    ...alertSettings,
                    minThresholdMb: Math.max(10, Number(e.target.value) || 50),
                  })
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#070A19] border border-slate-200 dark:border-white/[0.12] text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                الحساسية
              </span>
              <select
                value={alertSettings.sensitivity}
                onChange={(e) =>
                  safeUpdateAlertSettings({
                    ...alertSettings,
                    sensitivity: e.target.value as SmartAlertSensitivity,
                  })
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#070A19] border border-slate-200 dark:border-white/[0.12] text-xs font-bold text-slate-900 dark:text-white"
              >
                <option
                  value="low"
                  className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white"
                >
                  منخفضة
                </option>
                <option
                  value="medium"
                  className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white"
                >
                  متوسطة
                </option>
                <option
                  value="high"
                  className="bg-white text-slate-900 dark:bg-[#0B0F23] dark:text-white"
                >
                  عالية
                </option>
              </select>
            </label>
          </div>
        </div>

        {/* 3d. الأصوات والتنبيهات الصوتية HUD */}
        <div className="rounded-[22px] hud-subpanel p-3.5 flex items-center justify-between gap-2 border border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                soundEnabled
                  ? 'bg-sky-500/12 dark:bg-[#00E5FF]/14 border-sky-500/35 dark:border-[#00E5FF]/35 text-sky-700 dark:text-[#00E5FF]'
                  : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#9CA8C7]'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </span>
            <div>
              <span className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white block">
                الأصوات والتنبيهات الصوتية HUD
              </span>
              <span className="text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
                {soundEnabled ? 'تفعيل نغمة التنبيهات الفورية' : 'الإشعارات في الوضع الصامت'}
              </span>
            </div>
          </div>
          <AlertToggleSwitch
            checked={soundEnabled}
            accent="sky"
            testId="sound-alerts-toggle"
            label="تفعيل أو إيقاف الأصوات والتنبيهات الصوتية"
            onToggle={() => {
              const nextSound = !soundEnabled;
              HudAudio.setEnabled(nextSound);
              if (nextSound) HudAudio.play('ui-tap', { force: true });
              safeUpdateAlertSettings({
                ...alertSettings,
                soundAlertsEnabled: nextSound,
              });
            }}
          />
        </div>
        </fieldset>
      </section>

      <div
        data-testid="settings-ota-version-row"
        className="px-2 pt-1 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-[#9CA8C7]"
      >
        <span>إصدار واجهة نيترو</span>
        <span dir="ltr">{AndroidBridge.getOtaVersion()}</span>
      </div>
    </div>
  );
}
