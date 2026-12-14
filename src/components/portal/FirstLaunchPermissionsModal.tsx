import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AndroidBridge, type NativePermissionsStatus } from '../../utils/androidBridge';
import {
  buildPermissionsChecklist,
  countGrantedPermissions,
  getNextPendingPermissionId,
  markFirstLaunchPermissionsSeen,
  type PermissionItemId,
} from '../../utils/permissionsOnboardingLogic';

interface FirstLaunchPermissionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function FirstLaunchPermissionsModal({
  open,
  onClose,
}: FirstLaunchPermissionsModalProps) {
  const [status, setStatus] = useState<NativePermissionsStatus>(() =>
    AndroidBridge.getPermissionsStatus()
  );
  const [helperNotice, setHelperNotice] = useState<string | null>(null);

  const refreshStatus = useCallback(() => {
    setStatus(AndroidBridge.getPermissionsStatus());
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshStatus();

    const onNativeUpdate = (event: Event) => {
      const detail = (event as CustomEvent<Partial<NativePermissionsStatus>>).detail;
      if (detail && typeof detail === 'object') {
        const notificationsGranted = Boolean(detail.notificationsGranted);
        const batteryOptimizationDisabled = Boolean(detail.batteryOptimizationDisabled);
        const usageAccessGranted = Boolean(detail.usageAccessGranted);
        const cameraGranted = Boolean(detail.cameraGranted);
        setStatus({
          supported: Boolean(detail.supported ?? true),
          sdkInt: typeof detail.sdkInt === 'number' ? detail.sdkInt : 0,
          notificationsGranted,
          batteryOptimizationDisabled,
          usageAccessGranted,
          cameraGranted,
          allCriticalGranted:
            notificationsGranted && batteryOptimizationDisabled && usageAccessGranted,
          allGranted:
            notificationsGranted &&
            batteryOptimizationDisabled &&
            usageAccessGranted &&
            cameraGranted,
        });
      } else {
        refreshStatus();
      }
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshStatus();
      }
    };

    window.addEventListener('nitro:permissions-updated', onNativeUpdate);
    window.addEventListener('focus', refreshStatus);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      window.removeEventListener('nitro:permissions-updated', onNativeUpdate);
      window.removeEventListener('focus', refreshStatus);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [open, refreshStatus]);

  if (!open) return null;

  const items = buildPermissionsChecklist(status);
  const { grantedCount, totalCount, criticalPendingCount } =
    countGrantedPermissions(status);
  const nextPendingId = getNextPendingPermissionId(status);

  function triggerPermissionAction(id: PermissionItemId) {
    AndroidBridge.haptic('light');
    setHelperNotice(null);

    let invoked = false;
    switch (id) {
      case 'battery':
        invoked = AndroidBridge.requestBatteryOptimizationExemption();
        if (!invoked) {
          setHelperNotice(
            'على هاتف أندرويد، سينقلك هذا الزر مباشرة إلى شاشة «استثناء تحسين البطارية» لاختيار «السماح / عدم التحسين» لتطبيق NITRO 5G-NET.'
          );
        }
        break;
      case 'notifications':
        invoked = AndroidBridge.requestNotificationsPermission();
        if (!invoked && typeof Notification !== 'undefined') {
          void Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              setStatus((prev) => ({
                ...prev,
                notificationsGranted: true,
              }));
            }
          });
          invoked = true;
        }
        if (!invoked) {
          setHelperNotice(
            'على هاتف أندرويد، سينقلك هذا الزر مباشرة إلى إعدادات إشعارات التطبيق لتفعيلها.'
          );
        }
        break;
      case 'usage_access':
        invoked = AndroidBridge.openUsageAccessSettings();
        if (!invoked) {
          setHelperNotice(
            'على هاتف أندرويد، سينقلك هذا الزر مباشرة إلى شاشة «الوصول إلى بيانات الاستخدام» لتفعيل إذن NITRO 5G-NET.'
          );
        }
        break;
    }
  }

  function handleDismissAndContinue() {
    AndroidBridge.haptic('light');
    markFirstLaunchPermissionsSeen();
    onClose();
  }

  function renderIcon(id: PermissionItemId) {
    switch (id) {
      case 'battery':
        return <BatteryCharging className="w-5 h-5" />;
      case 'notifications':
        return <BellRing className="w-5 h-5" />;
      case 'usage_access':
        return <Activity className="w-5 h-5" />;
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-launch-permissions-title"
      data-testid="first-launch-permissions-modal"
      className="fixed inset-0 z-[92] flex items-center justify-center bg-slate-950/75 backdrop-blur-md nitro-safe-modal p-3 sm:p-4"
    >
      <div className="w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden rounded-[26px] bg-white/97 dark:bg-[#0B1124]/97 border border-indigo-500/25 dark:border-[#00E5FF]/25 shadow-[0_24px_64px_-12px_rgba(2,6,23,0.68)]">
        {/* Sticky Header + Progress */}
        <div className="shrink-0 px-4 pt-4 pb-3 border-b border-slate-200/80 dark:border-white/[0.08] space-y-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500/20 via-indigo-500/20 to-violet-500/20 border border-sky-500/35 dark:border-[#00E5FF]/40 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h2
                  id="first-launch-permissions-title"
                  className="text-[15px] font-black text-slate-900 dark:text-white leading-snug"
                >
                  تفعيل أذونات التشغيل الأساسية
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                  لضمان استلام التنبيهات الجماعية وتحديث رصيدك واستهلاك التطبيقات بدقة دون توقف.
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="first-launch-permissions-close-btn"
              aria-label="إغلاق نافذة الأذونات"
              onClick={handleDismissAndContinue}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.07] dark:hover:bg-white/[0.14] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-extrabold">
              <span className="text-slate-700 dark:text-slate-200">
                حالة الأذونات على جهازك
              </span>
              <span className="font-mono tabular-nums text-sky-700 dark:text-[#00E5FF]">
                {grantedCount} / {totalCount} مفعّل
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-500 via-sky-500 to-indigo-500 transition-all duration-300"
                style={{ width: `${Math.round((grantedCount / totalCount) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Scrollable Permissions List */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              data-testid={`perm-row-${item.id}`}
              className={`rounded-2xl border p-3 transition-colors ${
                item.granted
                  ? 'border-emerald-500/35 bg-emerald-500/[0.07] dark:bg-emerald-500/[0.09]'
                  : 'border-slate-200/90 dark:border-white/[0.1] bg-slate-50/90 dark:bg-white/[0.03]'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                      item.granted
                        ? 'bg-emerald-500/16 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-sky-500/12 dark:bg-[#00E5FF]/14 border-sky-500/30 dark:border-[#00E5FF]/35 text-sky-700 dark:text-[#00E5FF]'
                    }`}
                  >
                    {item.granted ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      renderIcon(item.id)
                    )}
                  </span>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-slate-900 dark:text-white">
                        {item.titleAr}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${
                          item.granted
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : item.required
                              ? 'bg-amber-500/16 text-amber-800 dark:text-amber-300'
                              : 'bg-slate-200/80 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.granted
                          ? 'مفعّل'
                          : item.required
                            ? 'مطلوب'
                            : 'مُوصى به'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-snug">
                      {item.descriptionAr}
                    </p>
                  </div>
                </div>
              </div>

              {!item.granted && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    data-testid={`perm-action-${item.id}`}
                    onClick={() => triggerPermissionAction(item.id)}
                    className="min-h-[34px] px-3 py-1 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-[#00E5FF]/20 dark:hover:bg-[#00E5FF]/30 border border-sky-500/40 dark:border-[#00E5FF]/50 text-white dark:text-[#00E5FF] text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span>{item.actionLabelAr}</span>
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          ))}

          {helperNotice && (
            <div
              data-testid="first-launch-permissions-helper-notice"
              className="rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] font-bold text-sky-900 dark:text-sky-200 leading-relaxed"
            >
              {helperNotice}
            </div>
          )}
        </div>

        {/* Sticky Footer CTAs */}
        <div className="shrink-0 px-4 pt-3 pb-4 border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#0B1124]/95 flex flex-col gap-2">
          {nextPendingId ? (
            <button
              type="button"
              data-testid="first-launch-permissions-next-btn"
              onClick={() => triggerPermissionAction(nextPendingId)}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl arch-cta text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {criticalPendingCount > 0
                  ? 'الانتقال لتفعيل الإذن التالي'
                  : 'تفعيل الإذن المتبقي'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="first-launch-permissions-complete-btn"
              onClick={handleDismissAndContinue}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>جميع الأذونات مفعّلة — ابدأ الآن</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="first-launch-open-system-settings-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                if (!AndroidBridge.openAppSystemSettings()) {
                  setHelperNotice(
                    'على هاتف أندرويد، يفتح هذا الزر صفحة تفاصيل وأذونات التطبيق في إعدادات النظام.'
                  );
                }
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 shrink-0" />
              <span>إعدادات التطبيق</span>
            </button>

            <button
              type="button"
              data-testid="first-launch-permissions-continue-btn"
              onClick={handleDismissAndContinue}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center justify-center cursor-pointer"
            >
              <span>المتابعة للتطبيق</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
