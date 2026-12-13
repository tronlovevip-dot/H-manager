import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  ChevronLeft,
  Clock,
  Coffee,
  Download,
  Shield,
  Smartphone,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HotspotConfig, NitroAppItem } from '../../types/hotspot';
import type {
  AppUsagePeriod,
  PortalSubRoute,
  SmartAlertSensitivity,
  SmartAlertSettings,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { HudAudio } from '../../utils/hudAudioEngine';
import { AppDataUsageView } from './AppDataUsageView';

interface SubscriberMoreViewProps {
  config: HotspotConfig;
  cloudApps?: NitroAppItem[];
}

export function SubscriberMoreView({
  config,
  cloudApps = [],
}: SubscriberMoreViewProps) {
  const hasBroadcast = Boolean(config.moba?.trim());
  const hasBreak = Boolean(config.estr?.trim());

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
          {hasBroadcast && (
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
                    مشاهدة القنوات والمباريات المحلية
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
            </a>
          )}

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
    </div>
  );
}

interface SubscriberSettingsViewProps {
  alertSettings: SmartAlertSettings;
  onUpdateAlertSettings: (next: SmartAlertSettings) => void;
  onNavigateRoute: (route: PortalSubRoute) => void;
  appUsagePeriod: AppUsagePeriod;
  onSelectAppUsagePeriod: (period: AppUsagePeriod) => void;
  onRefreshAppUsage: () => void;
  sessionStartMillis?: number | null;
}

export function SubscriberSettingsView({
  alertSettings,
  onUpdateAlertSettings,
  onNavigateRoute,
  appUsagePeriod,
  onSelectAppUsagePeriod,
  onRefreshAppUsage,
  sessionStartMillis = null,
}: SubscriberSettingsViewProps) {
  const [showAppUsageDetail, setShowAppUsageDetail] = useState(false);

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

  if (showAppUsageDetail) {
    return (
      <div className="space-y-3.5" data-testid="settings-app-usage-detail">
        <button
          type="button"
          data-testid="settings-back-from-app-usage-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            setShowAppUsageDetail(false);
          }}
          className="min-h-[40px] px-3.5 rounded-xl hud-action-tile inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-700 dark:text-[#00E5FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <ArrowRight className="w-4 h-4 shrink-0" />
          <span>العودة إلى الإعدادات</span>
        </button>

        <AppDataUsageView
          period={appUsagePeriod}
          onSelectPeriod={onSelectAppUsagePeriod}
          onRefresh={onRefreshAppUsage}
          onOpenUsageAnalytics={() => onNavigateRoute('usage-analytics')}
          sessionStartMillis={sessionStartMillis}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="subscriber-settings-view">
      {/* 1. استهلاك التطبيقات (نُقل من القائمة السفلية إلى الإعدادات) */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-2.5 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            استهلاك التطبيقات
          </div>
          <span className="text-[10.5px] font-bold text-slate-500 dark:text-[#9CA8C7]">
            مراقبة الشبكة لكل تطبيق
          </span>
        </div>
        <button
          type="button"
          data-testid="settings-open-app-usage-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            setShowAppUsageDetail(true);
          }}
          className="w-full min-h-[50px] px-4 rounded-xl hud-action-tile flex items-center justify-between gap-2 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <span className="inline-flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
            <span>استهلاك التطبيقات</span>
          </span>
          <ChevronLeft className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
        </button>
      </section>

      {/* 2. تقارير الاستهلاك والكروت (نُقل من تبويب حسابي) */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-2.5 overflow-hidden">
        <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white pb-0.5">
          تقارير الاستهلاك والكروت
        </div>
        <button
          type="button"
          data-testid="settings-open-usage-analytics-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            onNavigateRoute('usage-analytics');
          }}
          className="w-full min-h-[50px] px-4 rounded-xl hud-action-tile flex items-center justify-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
        >
          <BarChart3 className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
          <span>الاستهلاك وكروتي المستخدمة</span>
        </button>
      </section>

      {/* 3. التنبيهات المتخصصة (نُقل من تبويب حسابي) */}
      <section
        data-testid="settings-specialized-alerts-section"
        className="rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-4 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                التنبيهات المتخصصة
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                تحكم بنسبة الرصيد المتبقي، الوقت، التطبيقات، والمؤثرات الصوتية
              </p>
            </div>
          </div>
        </div>

        {/* 3a. تنبيه نسبة المتبقي من الكرت */}
        <div className="rounded-2xl hud-subpanel p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-900 dark:text-white">
              تنبيه نسبة المتبقي من الكرت ({quotaPct}%)
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={quotaEnabled}
              onClick={() =>
                onUpdateAlertSettings({
                  ...alertSettings,
                  quotaAlertEnabled: !quotaEnabled,
                })
              }
              className={`min-h-[32px] px-3 rounded-lg text-[10.5px] font-black border cursor-pointer ${
                quotaEnabled
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {quotaEnabled ? 'مفعّل' : 'متوقف'}
            </button>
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
              onUpdateAlertSettings({
                ...alertSettings,
                quotaWarningPercent: Number(e.target.value),
              })
            }
            className="w-full accent-sky-600 dark:accent-[#00E5FF] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-[#9CA8C7] tabular-nums">
            <span>5% (حرج)</span>
            <span className="text-sky-700 dark:text-[#00E5FF] font-black">
              ينبه عند ≤ {quotaPct}%
            </span>
            <span>80% (مبكر)</span>
          </div>
        </div>

        {/* 3b. تنبيه قرب انتهاء وقت الجلسة */}
        <div className="rounded-2xl hud-subpanel p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
              <Clock className="w-3.5 h-3.5 text-violet-600 dark:text-[#C084FC]" />
              <span>تنبيه قرب انتهاء وقت الجلسة</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={timeEnabled}
              onClick={() =>
                onUpdateAlertSettings({
                  ...alertSettings,
                  timeAlertEnabled: !timeEnabled,
                })
              }
              className={`min-h-[32px] px-3 rounded-lg text-[10.5px] font-black border cursor-pointer ${
                timeEnabled
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {timeEnabled ? 'مفعّل' : 'متوقف'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[5, 10, 15, 30, 60].map((mins) => (
              <button
                key={mins}
                type="button"
                disabled={!timeEnabled}
                onClick={() =>
                  onUpdateAlertSettings({
                    ...alertSettings,
                    timeWarningMinutes: mins,
                  })
                }
                className={`min-h-[34px] px-3 rounded-xl text-[11px] font-extrabold border cursor-pointer tabular-nums ${
                  timeWarnMins === mins
                    ? 'bg-violet-600/16 dark:bg-[#8B5CF6]/25 border-violet-500/55 dark:border-[#C084FC]/60 text-violet-800 dark:text-white'
                    : 'bg-slate-100/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                {mins} دقيقة
              </button>
            ))}
          </div>
        </div>

        {/* 3c. تنبيه استهلاك التطبيقات المرتفع */}
        <div className="rounded-2xl hud-subpanel p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
              <Activity className="w-3.5 h-3.5 text-sky-600 dark:text-[#00E5FF]" />
              <span>تنبيه استهلاك التطبيقات المرتفع</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={alertSettings.enabled}
              onClick={() =>
                onUpdateAlertSettings({
                  ...alertSettings,
                  enabled: !alertSettings.enabled,
                })
              }
              className={`min-h-[32px] px-3 rounded-lg text-[10.5px] font-black border cursor-pointer ${
                alertSettings.enabled
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {alertSettings.enabled ? 'مفعّل' : 'متوقف'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                الحد (ميجابايت)
              </span>
              <input
                type="number"
                min={10}
                max={10240}
                value={alertSettings.minThresholdMb}
                onChange={(e) =>
                  onUpdateAlertSettings({
                    ...alertSettings,
                    minThresholdMb: Math.max(10, Number(e.target.value) || 50),
                  })
                }
                className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#070A19] border border-slate-200 dark:border-white/[0.12] text-xs font-mono text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                الحساسية
              </span>
              <select
                value={alertSettings.sensitivity}
                onChange={(e) =>
                  onUpdateAlertSettings({
                    ...alertSettings,
                    sensitivity: e.target.value as SmartAlertSensitivity,
                  })
                }
                className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#070A19] border border-slate-200 dark:border-white/[0.12] text-xs font-bold text-slate-900 dark:text-white"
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
        <div className="rounded-2xl hud-subpanel p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500 dark:text-[#9CA8C7]" />
            )}
            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
              الأصوات والتنبيهات الصوتية HUD
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soundEnabled}
            data-testid="sound-alerts-toggle"
            onClick={() => {
              const nextSound = !soundEnabled;
              HudAudio.setEnabled(nextSound);
              if (nextSound) HudAudio.play('ui-tap', { force: true });
              onUpdateAlertSettings({
                ...alertSettings,
                soundAlertsEnabled: nextSound,
              });
            }}
            className={`min-h-[32px] px-3 rounded-lg text-[10.5px] font-black border cursor-pointer ${
              soundEnabled
                ? 'bg-sky-500/15 dark:bg-[#00E5FF]/20 border-sky-500/45 dark:border-[#00E5FF]/50 text-sky-700 dark:text-[#00E5FF]'
                : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
            }`}
          >
            {soundEnabled ? 'مفعّل' : 'صامت'}
          </button>
        </div>
      </section>
    </div>
  );
}
