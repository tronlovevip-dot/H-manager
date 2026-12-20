import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarCheck,
  Clock,
  Database,
  Lock,
  Radio,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import type { SimulatedSession } from '../../types/hotspot';
import {
  AndroidBridge,
  loadSmartLiveNotificationSettings,
  saveSmartLiveNotificationSettings,
} from '../../utils/androidBridge';
import { parseDurationToSeconds } from '../../utils/hotspotLogic';
import {
  formatLiveConsumedPercentLabel,
  formatLivePingLabel,
  formatLiveRemainBytesLabel,
  formatLiveSessionTimeLeftLabel,
  formatLiveSpeedProfileLabel,
  getLiveConnectionHealthPresentation,
  getRuntimeStateSummaryAr,
  LIVE_NOTIFICATION_STATE_EVENT_NAME,
  resolveLiveCardValidityLabel,
  resolveLiveMonitorRuntimeState,
  type LiveNotificationRuntimeSnapshot,
  type SmartLiveNotificationSettings,
} from '../../utils/liveNotificationLogic';

import {
  getNitroLockedSectionLabelAr,
  type NitroSectionLockPolicy,
} from '../../utils/networkGuardLogic';
import { NitroNetworkSectionLockCard } from './NitroNetworkSectionLockCard';

interface SmartLiveNotificationCardProps {
  session?: SimulatedSession;
  onOpenPermissionsModal?: () => void;
  networkLock?: NitroSectionLockPolicy;
  isRecheckingNetwork?: boolean;
  onRecheckNetwork?: () => void;
  onOpenWifiSettings?: () => void;
}

interface LiveToggleRowProps {
  checked: boolean;
  disabled?: boolean;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  accentClass: string;
  testId: string;
  onToggle: () => void;
}

function LiveToggleRow({
  checked,
  disabled = false,
  title,
  subtitle,
  icon,
  accentClass,
  testId,
  onToggle,
}: LiveToggleRowProps) {
  return (
    <div
      className={`rounded-2xl hud-subpanel px-3.5 py-3 flex items-center justify-between gap-3 border border-slate-200/80 dark:border-white/[0.08] transition-opacity ${
        disabled ? 'opacity-55' : ''
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${accentClass}`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
            {title}
          </div>
          <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] mt-0.5 leading-snug">
            {subtitle}
          </div>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        data-testid={testId}
        onClick={onToggle}
        className="inline-flex items-center gap-2 min-h-[44px] px-1 -my-1.5 rounded-xl cursor-pointer disabled:cursor-not-allowed shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
      >
        <span
          className={`text-[11px] font-black transition-colors ${
            checked && !disabled
              ? 'text-sky-700 dark:text-[#00E5FF]'
              : 'text-slate-500 dark:text-[#9CA8C7]'
          }`}
        >
          {checked ? 'مفعّل' : 'مخفي'}
        </span>
        <span
          aria-hidden="true"
          dir="ltr"
          className={`relative inline-flex items-center w-11 h-6 p-0.5 rounded-full border transition-colors duration-200 ${
            checked && !disabled
              ? 'bg-sky-600 dark:bg-[#00B8D4] border-sky-500/70 dark:border-[#00E5FF]/80 justify-end'
              : 'bg-slate-200 dark:bg-white/[0.10] border-slate-300 dark:border-white/[0.16] justify-start'
          }`}
        >
          <span className="inline-block w-4 h-4 rounded-full bg-white shadow-sm transition-all duration-200" />
        </span>
      </button>
    </div>
  );
}

export function SmartLiveNotificationCard({
  session,
  onOpenPermissionsModal,
  networkLock,
  isRecheckingNetwork = false,
  onRecheckNetwork,
  onOpenWifiSettings,
}: SmartLiveNotificationCardProps) {
  const isNetworkLocked = Boolean(networkLock?.isLocked);
  const [settings, setSettings] = useState<SmartLiveNotificationSettings>(() =>
    loadSmartLiveNotificationSettings()
  );
  const [runtime, setRuntime] = useState<LiveNotificationRuntimeSnapshot>(() =>
    AndroidBridge.getLiveNotificationState(loadSmartLiveNotificationSettings())
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  const syncFromNative = useCallback(
    (overrideSettings?: SmartLiveNotificationSettings) => {
      const currentSettings = overrideSettings ?? loadSmartLiveNotificationSettings();
      setSettings(currentSettings);
      setRuntime(AndroidBridge.getLiveNotificationState(currentSettings));
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStateEvent = (ev: Event) => {
      const detail = (
        ev as CustomEvent<Partial<LiveNotificationRuntimeSnapshot> | null | undefined>
      ).detail;
      if (detail && typeof detail === 'object') {
        const latestSettings = loadSmartLiveNotificationSettings();
        setSettings(latestSettings);
        setRuntime(AndroidBridge.getLiveNotificationState(latestSettings));
        return;
      }
      syncFromNative();
    };
    const handleExternalSync = () => syncFromNative();

    window.addEventListener(LIVE_NOTIFICATION_STATE_EVENT_NAME, handleStateEvent);
    window.addEventListener('nitro:permissions-updated', handleExternalSync);
    window.addEventListener('nitro:wifi-change', handleExternalSync);
    window.addEventListener('nitro:app-resume', handleExternalSync);
    window.addEventListener('focus', handleExternalSync);
    return () => {
      window.removeEventListener(LIVE_NOTIFICATION_STATE_EVENT_NAME, handleStateEvent);
      window.removeEventListener('nitro:permissions-updated', handleExternalSync);
      window.removeEventListener('nitro:wifi-change', handleExternalSync);
      window.removeEventListener('nitro:app-resume', handleExternalSync);
      window.removeEventListener('focus', handleExternalSync);
    };
  }, [syncFromNative]);

  const updateSettings = (patch: Partial<SmartLiveNotificationSettings>) => {
    if (isNetworkLocked) {
      AndroidBridge.haptic('error');
      return;
    }
    AndroidBridge.haptic('light');
    const saved = saveSmartLiveNotificationSettings({
      ...settings,
      ...patch,
    });
    setSettings(saved);
    setRuntime(AndroidBridge.getLiveNotificationState(saved));
  };

  const handleRequestPermission = () => {
    AndroidBridge.haptic('medium');
    if (AndroidBridge.requestNotificationsPermission()) {
      return;
    }
    if (AndroidBridge.openAppNotificationSettings()) {
      return;
    }
    onOpenPermissionsModal?.();
  };

  const handleManualRefresh = () => {
    if (isNetworkLocked) {
      AndroidBridge.haptic('error');
      return;
    }
    AndroidBridge.haptic('light');
    setIsRefreshing(true);
    AndroidBridge.refreshLiveNotificationNow();
    syncFromNative(settings);
    window.setTimeout(() => setIsRefreshing(false), 700);
  };

  // Combine truthful OS state with current app session context (never claiming active if permission denied or web-only)
  const effectiveLoggedIn = runtime.hotspotLoggedIn || Boolean(session?.loggedIn);
  const resolvedRuntimeState = runtime.supported
    ? resolveLiveMonitorRuntimeState({
        supported: true,
        enabled: settings.enabled,
        permissionGranted: runtime.permissionGranted,
        wifiConnected: runtime.wifiConnected,
        hotspotLoggedIn: effectiveLoggedIn,
      })
    : settings.enabled
    ? 'UNSUPPORTED_WEB'
    : 'DISABLED';

  const runtimeSummary = getRuntimeStateSummaryAr(resolvedRuntimeState);
  const healthPresentation = getLiveConnectionHealthPresentation(
    runtime.connectionHealth,
    settings.gatewayHost
  );

  // Real telemetry values ONLY (sourced from native runtime or live session — zero fake numbers)
  const sessionHasRemainKnown = Boolean(
    session?.loggedIn &&
      (session?.remainBytesKnown ||
        session?.hasDataQuota ||
        (session?.remainBytesTotal ?? 0) > 0)
  );
  const sessionHasTimeKnown = Boolean(
    session?.loggedIn &&
      (session?.timeLeftKnown || Boolean(session?.sessionTimeLeft?.trim()))
  );
  const effectiveRemainBytes =
    runtime.remainBytes !== null
      ? runtime.remainBytes
      : sessionHasRemainKnown && session
      ? session.remainBytesTotal
      : null;
  const effectiveHasQuota =
    runtime.hasDataQuota ||
    (Boolean(session?.loggedIn) &&
      (Boolean(session?.hasDataQuota) || (session?.remainBytesTotal ?? 0) > 0));
  const effectiveTimeLeftSec =
    runtime.timeLeftSeconds !== null
      ? runtime.timeLeftSeconds
      : session?.loggedIn && session.sessionTimeLeft.trim()
      ? parseDurationToSeconds(session.sessionTimeLeft)
      : null;
  const effectiveHasTimeLimit =
    runtime.hasTimeLimit ||
    (Boolean(session?.loggedIn) && Boolean(session?.sessionTimeLeft?.trim()));
  const effectiveTelemetryKnown =
    Boolean(runtime.telemetryKnown) ||
    sessionHasRemainKnown ||
    sessionHasTimeKnown;
  const effectiveValidity =
    runtime.validityLabelAr ??
    resolveLiveCardValidityLabel({
      explicitValidityRaw: session?.validity,
      timeLeftSeconds: effectiveTimeLeftSec,
      hasTimeLimit: effectiveHasTimeLimit,
      telemetryKnown: effectiveTelemetryKnown,
    });

  const effectiveUsedBytes =
    typeof runtime.usedBytes === 'number' && Number.isFinite(runtime.usedBytes)
      ? runtime.usedBytes
      : session?.loggedIn
      ? Math.max(0, (session.bytesIn ?? 0) + (session.bytesOut ?? 0))
      : null;

  const pingReadout = formatLivePingLabel({
    pingEnabled: settings.pingEnabled,
    wifiConnected: runtime.wifiConnected,
    pingMs: runtime.pingMs,
    consecutiveFailures: runtime.consecutivePingFailures,
  });
  const balanceReadout = formatLiveRemainBytesLabel({
    remainBytes: effectiveRemainBytes,
    hasDataQuota: effectiveHasQuota,
  });
  const timeLeftReadout = formatLiveSessionTimeLeftLabel({
    timeLeftSeconds: effectiveTimeLeftSec,
    hasTimeLimit: effectiveHasTimeLimit,
    telemetryKnown: effectiveTelemetryKnown,
  });
  const speedReadout =
    runtime.speedProfileLabelAr ||
    formatLiveSpeedProfileLabel(runtime.speedProfile || session?.speedValue);
  const consumedPercentReadout =
    runtime.consumedPercentLabelAr ||
    formatLiveConsumedPercentLabel({
      usedBytes: effectiveUsedBytes,
      remainBytes: effectiveRemainBytes,
      hasDataQuota: effectiveHasQuota,
    });

  const bannerToneClasses =
    runtimeSummary.tone === 'emerald'
      ? 'border-emerald-500/40 dark:border-emerald-400/40 bg-emerald-50/90 dark:bg-emerald-950/45'
      : runtimeSummary.tone === 'rose'
      ? 'border-rose-500/45 dark:border-rose-400/45 bg-rose-50/95 dark:bg-rose-950/50'
      : runtimeSummary.tone === 'amber'
      ? 'border-amber-500/45 dark:border-amber-400/45 bg-amber-50/90 dark:bg-amber-950/45'
      : runtimeSummary.tone === 'sky'
      ? 'border-sky-500/40 dark:border-sky-400/40 bg-sky-50/90 dark:bg-sky-950/45'
      : 'border-slate-200 dark:border-white/15 bg-slate-100/90 dark:bg-slate-900/60';

  const bannerTitleToneClass =
    runtimeSummary.tone === 'emerald'
      ? 'text-emerald-900 dark:text-emerald-200'
      : runtimeSummary.tone === 'rose'
      ? 'text-rose-900 dark:text-rose-200'
      : runtimeSummary.tone === 'amber'
      ? 'text-amber-900 dark:text-amber-200'
      : runtimeSummary.tone === 'sky'
      ? 'text-sky-900 dark:text-sky-200'
      : 'text-slate-900 dark:text-slate-100';

  const bannerDetailToneClass =
    runtimeSummary.tone === 'emerald'
      ? 'text-emerald-800/90 dark:text-emerald-100/85'
      : runtimeSummary.tone === 'rose'
      ? 'text-rose-800/90 dark:text-rose-100/85'
      : runtimeSummary.tone === 'amber'
      ? 'text-amber-800/90 dark:text-amber-100/85'
      : runtimeSummary.tone === 'sky'
      ? 'text-sky-800/90 dark:text-sky-100/85'
      : 'text-slate-600 dark:text-slate-300';

  const isLtrMetric = (val: string) => /^[0-9]/.test(val.trim());

  const healthDotClass =
    healthPresentation.tone === 'emerald'
      ? 'bg-emerald-500'
      : healthPresentation.tone === 'amber'
      ? 'bg-amber-500'
      : healthPresentation.tone === 'rose'
      ? 'bg-rose-500'
      : healthPresentation.tone === 'cyan'
      ? 'bg-sky-500 animate-pulse'
      : 'bg-slate-400';

  return (
    <section
      data-testid="smart-live-notification-section"
      data-locked={isNetworkLocked ? 'true' : undefined}
      className="relative rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-4 overflow-hidden"
    >
      {settings.enabled && !isNetworkLocked && resolvedRuntimeState !== 'PERMISSION_DENIED' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-[2px] bg-gradient-to-l from-transparent via-sky-500 dark:via-[#00E5FF] to-transparent"
        />
      )}

      {/* Header + Master Toggle */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
              isNetworkLocked
                ? 'bg-amber-500/14 dark:bg-amber-500/18 border-amber-500/40 dark:border-amber-400/40 text-amber-700 dark:text-amber-300'
                : settings.enabled && resolvedRuntimeState !== 'PERMISSION_DENIED'
                ? 'bg-sky-500/14 dark:bg-[#00E5FF]/15 border-sky-500/40 dark:border-[#00E5FF]/40 text-sky-700 dark:text-[#00E5FF]'
                : 'bg-slate-200/70 dark:bg-white/[0.06] border-slate-300 dark:border-white/[0.12] text-slate-500 dark:text-[#9CA8C7]'
            }`}
          >
            {isNetworkLocked ? <Lock className="w-5 h-5" /> : <Radio className="w-5 h-5" />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug">
                إشعار معلومات الاتصال الذكي
              </h3>
              {isNetworkLocked && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{networkLock?.badgeLabelAr ?? 'مغلق خارج الشبكة'}</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] mt-0.5">
              إشعار مستمر وصامت يعرض حالة الشبكة وقياس Ping والرصيد والوقت والصلاحية
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          aria-label="تفعيل أو إيقاف إشعار معلومات الاتصال الذكي"
          disabled={isNetworkLocked}
          data-testid="smart-live-notif-master-toggle"
          onClick={() => updateSettings({ enabled: !settings.enabled })}
          className="inline-flex items-center gap-2 min-h-[44px] px-1 -my-1.5 rounded-xl cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <span
            className={`text-[11px] font-black transition-colors ${
              settings.enabled
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 dark:text-[#9CA8C7]'
            }`}
          >
            {settings.enabled ? 'مفعّل' : 'متوقف'}
          </span>
          <span
            aria-hidden="true"
            dir="ltr"
            className={`relative inline-flex items-center w-11 h-6 p-0.5 rounded-full border transition-colors duration-200 ${
              settings.enabled
                ? 'bg-emerald-600 dark:bg-emerald-500 border-emerald-500/70 dark:border-emerald-300/80 justify-end'
                : 'bg-slate-200 dark:bg-white/[0.10] border-slate-300 dark:border-white/[0.16] justify-start'
            }`}
          >
            <span className="inline-block w-4 h-4 rounded-full bg-white shadow-sm transition-all duration-200" />
          </span>
        </button>
      </div>

      {isNetworkLocked && networkLock && (
        <NitroNetworkSectionLockCard
          sectionLabelAr={getNitroLockedSectionLabelAr('smart-live-notification')}
          lockPolicy={networkLock}
          isRechecking={isRecheckingNetwork}
          onRecheck={() => onRecheckNetwork?.()}
          onOpenWifiSettings={() => onOpenWifiSettings?.()}
          compact
          testId="smart-live-notification-network-lock"
        />
      )}

      {/* Truthful Runtime Status Banner */}
      <div
        data-testid="smart-live-notif-runtime-banner"
        data-runtime-state={resolvedRuntimeState}
        className={`rounded-2xl p-3.5 border space-y-2.5 transition-colors ${bannerToneClasses}`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="mt-0.5 shrink-0">
              {resolvedRuntimeState === 'PERMISSION_DENIED' ? (
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-300" />
              ) : resolvedRuntimeState === 'PAUSED_NO_WIFI' ? (
                <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-300" />
              ) : resolvedRuntimeState === 'ACTIVE' ? (
                <span className="inline-flex items-center justify-center w-4 h-4">
                  <span className={`w-2.5 h-2.5 rounded-full ${healthDotClass}`} />
                </span>
              ) : (
                <AlertTriangle className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              )}
            </span>
            <div className="min-w-0">
              <div className={`text-xs font-black leading-snug ${bannerTitleToneClass}`}>
                {runtimeSummary.titleAr}
              </div>
              <p className={`text-[11px] mt-0.5 leading-relaxed ${bannerDetailToneClass}`}>
                {runtimeSummary.detailAr}
              </p>
            </div>
          </div>

          {resolvedRuntimeState === 'ACTIVE' && runtime.supported && !isNetworkLocked && (
            <button
              type="button"
              data-testid="smart-live-notif-refresh-btn"
              onClick={handleManualRefresh}
              aria-label="تحديث بيانات الإشعار الذكي الآن"
              className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-white/10 border border-emerald-500/40 text-[11px] font-black text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0 hover:bg-emerald-50 dark:hover:bg-white/15 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>تحديث</span>
            </button>
          )}
        </div>

        {resolvedRuntimeState === 'PERMISSION_DENIED' && (
          <button
            type="button"
            data-testid="smart-live-notif-grant-permission-btn"
            onClick={handleRequestPermission}
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>تفعيل إذن الإشعارات في نظام Android</span>
          </button>
        )}

        {/* Live telemetry readout — shown ONLY when an actual hotspot session is active */}
        {effectiveLoggedIn && settings.enabled && resolvedRuntimeState !== 'PERMISSION_DENIED' && (
          <div
            data-testid="smart-live-notif-live-readout"
            className="pt-2.5 border-t border-slate-900/10 dark:border-white/10 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className={`font-bold ${bannerDetailToneClass}`}>
                حالة النظام
              </span>
              <span className={`inline-flex items-center gap-1.5 font-black ${bannerTitleToneClass}`}>
                <span className={`w-2 h-2 rounded-full ${healthDotClass}`} />
                <span>{healthPresentation.labelAr}</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {settings.pingEnabled && (
                <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                  <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                    البنق (Ping)
                  </div>
                  <div
                    dir={runtime.supported && isLtrMetric(pingReadout) ? 'ltr' : 'rtl'}
                    className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 text-right"
                  >
                    {runtime.supported ? pingReadout : 'عبر Android'}
                  </div>
                </div>
              )}
              {settings.showBalance && (
                <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                  <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                    الرصيد المتبقي
                  </div>
                  <div
                    dir={isLtrMetric(balanceReadout) ? 'ltr' : 'rtl'}
                    className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 text-right"
                  >
                    {balanceReadout}
                  </div>
                </div>
              )}
              {settings.showTimeLeft && (
                <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                  <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                    الوقت المتبقي
                  </div>
                  <div
                    dir={isLtrMetric(timeLeftReadout) ? 'ltr' : 'rtl'}
                    className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 text-right"
                  >
                    {timeLeftReadout}
                  </div>
                </div>
              )}
              {settings.showValidity && (
                <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                  <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                    صلاحية الكرت
                  </div>
                  <div className="text-xs font-black text-slate-900 dark:text-white mt-0.5">
                    {effectiveValidity}
                  </div>
                </div>
              )}
              <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  نوع السرعة
                </div>
                <div className="text-xs font-black text-slate-900 dark:text-white mt-0.5">
                  {speedReadout}
                </div>
              </div>
              <div className="rounded-xl hud-subpanel border border-slate-200/90 dark:border-white/10 px-2.5 py-2">
                <div className="text-[10px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  الرصيد المستهلك
                </div>
                <div
                  dir={isLtrMetric(consumedPercentReadout) ? 'ltr' : 'rtl'}
                  className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 text-right"
                >
                  {consumedPercentReadout}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Individual Display & Telemetry Toggles */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-black text-slate-700 dark:text-slate-300">
            العناصر المعروضة داخل الإشعار
          </span>
          <span className="text-[10.5px] font-bold text-slate-500 dark:text-[#9CA8C7]">
            النظام • Wi-Fi
          </span>
        </div>

        <LiveToggleRow
          checked={settings.pingEnabled}
          disabled={!settings.enabled || isNetworkLocked}
          title="قياس استجابة النظام (Ping)"
          subtitle="فحص ذكي كل 10 ثوانٍ عبر Wi-Fi فقط مع توزيع الحمل وتوفير البطارية"
          icon={<Activity className="w-4 h-4" />}
          accentClass="bg-sky-500/12 dark:bg-[#00E5FF]/14 border-sky-500/35 dark:border-[#00E5FF]/35 text-sky-700 dark:text-[#00E5FF]"
          testId="smart-live-notif-ping-toggle"
          onToggle={() => updateSettings({ pingEnabled: !settings.pingEnabled })}
        />

        <LiveToggleRow
          checked={settings.showBalance}
          disabled={!settings.enabled || isNetworkLocked}
          title="عرض الرصيد المتبقي من الإنترنت"
          subtitle="إظهار المتبقي الفعلي من باقة الكرت بشكل منسّق (MB / GB)"
          icon={<Database className="w-4 h-4" />}
          accentClass="bg-emerald-500/12 dark:bg-emerald-500/16 border-emerald-500/35 dark:border-emerald-400/35 text-emerald-700 dark:text-emerald-300"
          testId="smart-live-notif-balance-toggle"
          onToggle={() => updateSettings({ showBalance: !settings.showBalance })}
        />

        <LiveToggleRow
          checked={settings.showTimeLeft}
          disabled={!settings.enabled || isNetworkLocked}
          title="عرض الوقت المتبقي للجلسة"
          subtitle="عداد حي للوقت المتبقي من الجلسة النشطة في النظام"
          icon={<Clock className="w-4 h-4" />}
          accentClass="bg-amber-500/12 dark:bg-amber-500/16 border-amber-500/35 dark:border-amber-400/35 text-amber-700 dark:text-amber-300"
          testId="smart-live-notif-time-toggle"
          onToggle={() => updateSettings({ showTimeLeft: !settings.showTimeLeft })}
        />

        <LiveToggleRow
          checked={settings.showValidity}
          disabled={!settings.enabled || isNetworkLocked}
          title="عرض مدة صلاحية بطاقة الإنترنت"
          subtitle="يعرض الصلاحية الحقيقية من النظام أو «غير محددة» عند عدم توفرها"
          icon={<CalendarCheck className="w-4 h-4" />}
          accentClass="bg-indigo-500/12 dark:bg-indigo-500/18 border-indigo-500/35 dark:border-indigo-400/35 text-indigo-700 dark:text-indigo-300"
          testId="smart-live-notif-validity-toggle"
          onToggle={() => updateSettings({ showValidity: !settings.showValidity })}
        />
      </div>
    </section>
  );
}
