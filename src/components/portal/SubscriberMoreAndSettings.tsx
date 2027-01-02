import {
  Activity,
  Bell,
  BellOff,
  BellRing,
  ChevronLeft,
  Clock,
  Gauge,
  Gift,
  Headset,
  Lock,
  Moon,
  MoonStar,
  RefreshCw,
  Settings,
  Shield,
  Sun,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  HotspotConfig,
  SimulatedSession,
} from '../../types/hotspot';
import type {
  PortalBottomTab,
  SmartAlertSensitivity,
  SmartAlertSettings,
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
import { NitroNetworkSectionLockCard } from './NitroNetworkSectionLockCard';
import { SmartLiveNotificationCard } from './SmartLiveNotificationCard';

export interface VoucherProtectionSummary {
  guardsCount: number;
  activeSessionsCount: number;
  alertsCount: number;
}

interface SubscriberMoreViewProps {
  config: HotspotConfig;
  isHotspotLoggedIn?: boolean;
  isCloudAdmin?: boolean;
  onBlockedAction?: (message: string) => void;
  onNavigateTab?: (tab: PortalBottomTab) => void;
  onOpenVoucherProtection?: () => void;
  voucherProtectionSummary?: VoucherProtectionSummary;
}

export function SubscriberMoreView({
  config,
  isHotspotLoggedIn = false,
  isCloudAdmin = false,
  onBlockedAction,
  onNavigateTab,
  onOpenVoucherProtection,
  voucherProtectionSummary,
}: SubscriberMoreViewProps) {
  const hasBroadcast = Boolean(config.moba?.trim());
  const liveBroadcastPolicy = resolveLiveBroadcastAccessPolicy({
    isHotspotLoggedIn,
    isCloudAdmin,
  });

  return (
    <div className="space-y-4" data-testid="subscriber-more-view">
      <section className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-3.5">
        <div className="nn-hairline-top-cyan" />
        <div>
          <div className="nn-eyebrow text-purple-700/90 dark:text-[#D8B4FE] mb-0.5">
            LIVE ENTERTAINMENT
          </div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-[#F4F7FB]">
            الخدمات الترفيهية والمحلية
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#8E9BB0]">
            الوصول المباشر إلى البث المباشر المحلي للشبكة
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3">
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
                className="w-full text-right rounded-2xl p-4 flex items-center justify-between gap-3 nn-surface-midnight border border-slate-300/60 dark:border-white/15 opacity-85 cursor-not-allowed transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-slate-200/60 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/20 flex items-center justify-center text-slate-700 dark:text-[#E2E8F0] shrink-0">
                    <Lock className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-slate-800 dark:text-[#F4F7FB]">
                        البث المباشر
                      </span>
                      <span className="text-[11px] font-bold text-slate-600 dark:text-[#CBD5E1]">
                        {liveBroadcastPolicy.badgeLabelAr}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-[#8E9BB0] truncate">
                      {liveBroadcastPolicy.subtitleAr}
                    </div>
                  </div>
                </div>
                <Lock className="w-4 h-4 text-slate-600 dark:text-[#CBD5E1] shrink-0" />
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
                className="rounded-2xl nn-surface-midnight p-4 flex items-center justify-between gap-3 border border-purple-500/30 dark:border-[#D8B4FE]/25 hover:border-purple-500/55 dark:hover:border-[#D8B4FE]/45 transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/12 border border-purple-500/35 dark:border-[#D8B4FE]/30 flex items-center justify-center text-purple-700 dark:text-[#D8B4FE] shrink-0">
                    <Tv className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
                      البث المباشر
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-[#8E9BB0] truncate">
                      {liveBroadcastPolicy.subtitleAr}
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-purple-700 dark:text-[#D8B4FE] shrink-0" />
              </a>
            ))}

        </div>

        {!hasBroadcast && (
          <div className="rounded-2xl nn-surface-midnight p-5 text-center text-xs text-slate-600 dark:text-[#8E9BB0]">
            لا توجد روابط مضافة حالياً للبث المباشر.
          </div>
        )}
      </section>

      {onNavigateTab && (
        <section
          data-testid="more-services-quick-hub"
          className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-4 sm:p-5 space-y-3"
        >
          <div className="nn-hairline-top-cyan" />
          <div>
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB]">
              مركز خدمات نيترو
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0]">
              وصول سريع لأهم أدوات التحكم ومتابعة الرصيد والدعم
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                {
                  tab: 'home',
                  title: 'لوحة الاتصال',
                  subtitle: 'الكرت والسرعة والرصيد',
                  icon: Gauge,
                  accent: 'text-purple-700 dark:text-[#D8B4FE] bg-purple-500/12 dark:bg-[#C084FC]/12 border-purple-500/30 dark:border-[#D8B4FE]/25',
                },
                {
                  tab: 'rewards',
                  title: 'هدايا نيترو',
                  subtitle: 'البطائق وتوقعات المباريات',
                  icon: Gift,
                  accent: 'text-slate-700 dark:text-[#E2E8F0] bg-slate-500/10 dark:bg-white/[0.08] border-slate-300/60 dark:border-white/20',
                },
                {
                  tab: 'chat',
                  title: 'الدعم الفني',
                  subtitle: 'رسائل وصوت مباشر',
                  icon: Headset,
                  accent: 'text-slate-700 dark:text-[#CBD5E1] bg-slate-500/10 dark:bg-white/[0.08] border-slate-300/60 dark:border-white/20',
                },
                {
                  tab: 'settings',
                  title: 'الإعدادات والتنبيهات',
                  subtitle: 'الإشعار الحي والصوت',
                  icon: Settings,
                  accent: 'text-purple-700 dark:text-[#D8B4FE] bg-purple-500/12 dark:bg-[#C084FC]/12 border-purple-500/30 dark:border-[#D8B4FE]/25',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  data-testid={`more-service-card-${item.tab}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    onNavigateTab(item.tab);
                  }}
                  className="text-right rounded-2xl nn-surface-midnight border border-slate-200/70 dark:border-white/[0.08] hover:border-purple-500/40 dark:hover:border-[#C084FC]/35 p-3 flex flex-col gap-2 cursor-pointer transition-colors"
                >
                  <span
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${item.accent}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-[#F4F7FB] truncate">
                      {item.title}
                    </div>
                    <div className="text-[10.5px] text-slate-500 dark:text-[#8E9BB0] truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {onOpenVoucherProtection && (
        <section
          data-testid="more-voucher-protection-entry"
          className="relative overflow-hidden rounded-[24px] hud-glass-panel nn-surface-smoked p-4 sm:p-5"
        >
          <div className="nn-hairline-top-cyan" />
          <button
            type="button"
            data-testid="more-service-card-voucher-protection"
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenVoucherProtection();
            }}
            className="w-full text-right rounded-2xl nn-surface-midnight border border-purple-500/35 dark:border-[#C084FC]/30 hover:border-purple-500/60 dark:hover:border-[#C084FC]/55 p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-xl bg-purple-500/14 dark:bg-[#C084FC]/14 border border-purple-500/40 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
                <Shield className="w-5 h-5" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
                    حماية الكروت
                  </span>
                  {voucherProtectionSummary &&
                    (voucherProtectionSummary.alertsCount > 0 ||
                      voucherProtectionSummary.activeSessionsCount > 0) && (
                      <span className="text-[11px] font-black text-purple-700 dark:text-[#D8B4FE] tabular-nums">
                        {voucherProtectionSummary.alertsCount > 0
                          ? `${voucherProtectionSummary.alertsCount} تنبيه`
                          : `${voucherProtectionSummary.activeSessionsCount} جلسة نشطة`}
                      </span>
                    )}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-[#8E9BB0] truncate">
                  قسم خاص لمراقبة الاستخدام المتعدد، السماح أو الحظر، وسجل الكروت المنتهية
                </div>
              </div>
            </div>
            <ChevronLeft className="w-4 h-4 text-purple-700 dark:text-[#C084FC] shrink-0" />
          </button>
        </section>
      )}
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
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onToggle}
      className="inline-flex items-center gap-2 min-h-[44px] px-1 -my-1.5 rounded-xl cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
    >
      <span
        className={`text-[11px] font-black transition-colors ${
          checked
            ? accent === 'sky'
              ? 'text-purple-700 dark:text-[#D8B4FE]'
              : accent === 'violet'
              ? 'text-slate-700 dark:text-[#E2E8F0]'
              : 'text-purple-700 dark:text-[#D8B4FE]'
            : 'text-slate-500 dark:text-[#8E9BB0]'
        }`}
      >
        {checked ? 'مفعّل' : 'متوقف'}
      </span>
      <span
        aria-hidden="true"
        dir="ltr"
        className={`nn-switch-track ${checked ? 'nn-switch-track-on justify-end' : 'justify-start'}`}
      >
        <span className="nn-switch-thumb" />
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
  onCheckForUpdates?: () => Promise<void> | void;
  isCheckingForUpdates?: boolean;
  updateCheckFeedback?: string | null;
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
  onCheckForUpdates,
  isCheckingForUpdates = false,
  updateCheckFeedback = null,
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
          className="relative rounded-[22px] nn-console-band p-4 flex items-center justify-between gap-3 overflow-hidden"
        >
          <div className="nn-hairline-top-cyan" />
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                isDarkMode
                  ? 'bg-purple-500/12 dark:bg-white/[0.08] border-purple-500/30 dark:border-white/20 text-purple-700 dark:text-[#D8B4FE]'
                  : 'bg-purple-500/12 border-purple-500/30 text-purple-700'
              }`}
            >
              {isDarkMode ? (
                <Moon className="w-5 h-5" />
              ) : (
                <Sun className="w-5 h-5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="nn-eyebrow text-purple-700/80 dark:text-[#D8B4FE] mb-0.5">
                DISPLAY CONSOLE
              </div>
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F7FB] leading-snug">
                الوضع الليلي
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0] mt-0.5">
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
        <section className="relative rounded-[22px] nn-console-band p-4 space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="nn-eyebrow text-purple-700/80 dark:text-[#C084FC]/80 mb-0.5">
                SYSTEM PERMISSIONS
              </div>
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
                أذونات التطبيق وتوفير البطارية
              </div>
            </div>
            <span className="text-[10.5px] font-bold text-slate-500 dark:text-[#8E9BB0]">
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
            className="w-full min-h-[50px] px-4 rounded-xl nn-btn-secondary flex items-center justify-between gap-2 text-xs font-extrabold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
          >
            <span className="inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-purple-700 dark:text-[#CBD5E1] shrink-0" />
              <span>مراجعة وتفعيل جميع الأذونات المطلوبة</span>
            </span>
            <ChevronLeft className="w-4 h-4 text-purple-700 dark:text-[#CBD5E1] shrink-0" />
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
        className="relative rounded-[26px] nn-console-band p-4 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                isAlertsLocked
                  ? 'bg-slate-200/70 dark:bg-white/[0.08] border-slate-300/70 dark:border-white/20 text-slate-700 dark:text-[#E2E8F0]'
                  : 'bg-purple-500/12 dark:bg-[#C084FC]/12 border-purple-500/35 dark:border-[#D8B4FE]/30 text-purple-700 dark:text-[#D8B4FE]'
              }`}
            >
              {isAlertsLocked ? <Lock className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
            </span>
            <div className="min-w-0">
              <div className="nn-eyebrow text-purple-700/80 dark:text-[#D8B4FE]/80 mb-0.5">
                ALERT MATRIX
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB]">
                  التنبيهات المتخصصة
                </h3>
                {isAlertsLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-[#CBD5E1]">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{networkLock?.badgeLabelAr ?? 'مغلق خارج الشبكة'}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0]">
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
            className={`rounded-[22px] nn-surface-midnight p-3.5 sm:p-4 space-y-3 border transition-colors ${
              notificationsSnoozed
                ? 'border-purple-500/35 dark:border-[#D8B4FE]/30'
                : 'border-slate-200/80 dark:border-white/[0.08]'
            }`}
          >
            {notificationsSnoozed ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-white/[0.08] border border-purple-500/30 dark:border-white/20 text-purple-700 dark:text-[#CBD5E1] flex items-center justify-center shrink-0">
                    <MoonStar className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                      الإشعارات المنسدلة متوقفة مؤقتاً
                    </div>
                    <p
                      data-testid="settings-snooze-remaining-text"
                      className="text-[11px] font-bold text-purple-700 dark:text-[#D8B4FE] tabular-nums"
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
                    className="w-full min-h-[44px] px-4 rounded-xl bg-purple-600 hover:bg-purple-700 dark:bg-white/[0.14] dark:hover:bg-white/[0.20] dark:border dark:border-white/20 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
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
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold text-slate-600 dark:text-[#CBD5E1]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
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
          className={`relative rounded-[22px] nn-surface-midnight p-4 space-y-3.5 border transition-all overflow-hidden ${
            quotaEnabled
              ? 'border-purple-500/35 dark:border-[#C084FC]/28'
              : 'border-slate-200/80 dark:border-white/[0.08] opacity-80'
          }`}
        >
          {quotaEnabled && <div className="nn-hairline-top-cyan" />}

          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  quotaEnabled
                    ? 'bg-purple-500/12 dark:bg-[#C084FC]/12 border-purple-500/35 dark:border-[#C084FC]/30 text-purple-700 dark:text-[#C084FC]'
                    : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#8E9BB0]'
                }`}
              >
                <Gauge className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-[#F4F7FB] leading-snug">
                  تنبيه نسبة المتبقي من الكرت
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0] mt-0.5">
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
              <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-purple-700 dark:text-[#C084FC]">
                {quotaPct}%
              </span>
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#8E9BB0]">
                حد التنبيه التلقائي (≤ {quotaPct}%)
              </span>
            </div>

            {liveRemainPct !== null && (
              <span
                className={`text-[11px] font-extrabold tabular-nums ${
                  isBalanceInAlertZone
                    ? 'text-purple-700 dark:text-[#D8B4FE]'
                    : 'text-slate-600 dark:text-[#CBD5E1]'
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
              className="relative h-2.5 w-full nn-meter-track overflow-visible"
            >
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  quotaEnabled
                    ? 'bg-gradient-to-r from-[#CBD5E1] via-[#D8B4FE] to-[#C084FC]'
                    : 'bg-slate-400/60 dark:bg-white/20'
                }`}
                style={{ width: `${quotaPct}%` }}
              />
              {liveRemainPct !== null && (
                <span
                  title={`الرصيد الحالي ${liveRemainPct}%`}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B1026] shadow-sm transition-all ${
                    isBalanceInAlertZone ? 'bg-[#D8B4FE]' : 'bg-emerald-400'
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
              className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.12] accent-purple-600 dark:accent-[#C084FC] cursor-pointer disabled:cursor-not-allowed"
            />

            <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-600 dark:text-[#8E9BB0] tabular-nums">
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
                      ? 'bg-purple-600 text-white dark:bg-white/[0.14] dark:text-white border-purple-500/60 dark:border-white/20 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : 'bg-white/75 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-[#CBD5E1] hover:border-purple-400/50 dark:hover:border-white/20'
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
          className={`relative rounded-[22px] nn-surface-midnight p-4 space-y-3.5 border transition-all overflow-hidden ${
            timeEnabled
              ? 'border-purple-500/35 dark:border-[#D8B4FE]/25'
              : 'border-slate-200/80 dark:border-white/[0.08] opacity-80'
          }`}
        >
          {timeEnabled && <div className="nn-hairline-top-cyan" />}

          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  timeEnabled
                    ? 'bg-purple-500/12 dark:bg-white/[0.08] border-purple-500/30 dark:border-white/20 text-purple-700 dark:text-[#CBD5E1]'
                    : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#8E9BB0]'
                }`}
              >
                <Clock className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-[#F4F7FB] leading-snug">
                  تنبيه قرب انتهاء وقت الجلسة
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0] mt-0.5">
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
              <span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-purple-700 dark:text-[#D8B4FE]">
                {timeWarnMins}
              </span>
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#8E9BB0]">
                دقيقة قبل انتهاء صلاحية الجلسة
              </span>
            </div>

            {liveRemainMins !== null && (
              <span
                className={`text-[11px] font-extrabold tabular-nums ${
                  isTimeInAlertZone
                    ? 'text-purple-700 dark:text-[#D8B4FE]'
                    : 'text-slate-600 dark:text-[#CBD5E1]'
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
            className="relative h-2.5 w-full nn-meter-track overflow-visible"
          >
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                timeEnabled
                  ? 'bg-gradient-to-r from-[#64748B] via-[#CBD5E1] to-[#D8B4FE]'
                  : 'bg-slate-400/60 dark:bg-white/20'
              }`}
              style={{ width: `${timeThresholdFillPct}%` }}
            />
            {liveTimeMarkerPct !== null && (
              <span
                title={`الوقت المتبقي ${liveRemainMins} دقيقة`}
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B1026] shadow-sm transition-all ${
                  isTimeInAlertZone ? 'bg-[#D8B4FE]' : 'bg-emerald-400'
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
                      ? 'bg-purple-600 text-white dark:bg-white/[0.14] border-purple-500/60 dark:border-white/20 dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : 'bg-white/75 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-[#CBD5E1] hover:border-purple-400/50 dark:hover:border-white/20'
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
        <div className="rounded-[22px] nn-surface-midnight p-4 space-y-3 border border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2.5 text-xs sm:text-[13px] font-black text-slate-900 dark:text-[#F4F7FB]">
              <span className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/12 border border-purple-500/30 dark:border-[#C084FC]/30 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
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
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#8E9BB0]">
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
                className="w-full min-h-[42px] px-3 rounded-xl nn-input-shell text-xs font-mono font-bold text-slate-900 dark:text-[#F4F7FB] tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-[#8E9BB0]">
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
                className="w-full min-h-[42px] px-3 rounded-xl nn-input-shell text-xs font-bold text-slate-900 dark:text-[#F4F7FB]"
              >
                <option
                  value="low"
                  className="bg-white text-slate-900 dark:bg-[#0B101B] dark:text-white"
                >
                  منخفضة
                </option>
                <option
                  value="medium"
                  className="bg-white text-slate-900 dark:bg-[#0B101B] dark:text-white"
                >
                  متوسطة
                </option>
                <option
                  value="high"
                  className="bg-white text-slate-900 dark:bg-[#0B101B] dark:text-white"
                >
                  عالية
                </option>
              </select>
            </label>
          </div>
        </div>

        {/* 3d. الأصوات والتنبيهات الصوتية HUD */}
        <div className="rounded-[22px] nn-surface-midnight p-3.5 flex items-center justify-between gap-2 border border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                soundEnabled
                  ? 'bg-purple-500/12 dark:bg-[#C084FC]/12 border-purple-500/35 dark:border-[#C084FC]/30 text-purple-700 dark:text-[#C084FC]'
                  : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-[#8E9BB0]'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </span>
            <div>
              <span className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-[#F4F7FB] block">
                الأصوات والتنبيهات الصوتية HUD
              </span>
              <span className="text-[10.5px] text-slate-500 dark:text-[#8E9BB0]">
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
        className="rounded-2xl nn-surface-midnight border border-slate-200/80 dark:border-white/[0.08] px-3.5 py-3 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-black text-slate-900 dark:text-[#F4F7FB]">
              إصدار واجهة نيترو والتحديثات
            </div>
            <div
              dir="ltr"
              className="text-[11px] font-mono text-slate-500 dark:text-[#9CA8C7] text-right"
            >
              {AndroidBridge.getOtaVersion()}
            </div>
          </div>
          {onCheckForUpdates && (
            <button
              type="button"
              data-testid="settings-check-updates-btn"
              disabled={isCheckingForUpdates}
              onClick={() => {
                AndroidBridge.haptic('light');
                void onCheckForUpdates();
              }}
              className="min-h-[38px] px-3 rounded-xl nn-header-chip text-xs font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isCheckingForUpdates ? 'animate-spin' : ''}`}
              />
              <span>{isCheckingForUpdates ? 'جاري الفحص...' : 'التحقق من التحديثات'}</span>
            </button>
          )}
        </div>
        {updateCheckFeedback && (
          <div
            role="status"
            data-testid="settings-update-feedback"
            className="text-[11px] font-bold text-slate-600 dark:text-[#9AA5BC]"
          >
            {updateCheckFeedback}
          </div>
        )}
      </div>
    </div>
  );
}
