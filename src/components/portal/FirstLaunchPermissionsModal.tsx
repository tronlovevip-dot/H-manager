import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  Lock,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AndroidBridge, type NativePermissionsStatus } from '../../utils/androidBridge';
import {
  buildPermissionsChecklist,
  countGrantedPermissions,
  detectRecommendedOemGuide,
  getNextPendingPermissionId,
  hasMandatoryPostSignupPermissionsGranted,
  markFirstLaunchPermissionsSeen,
  PERMISSION_OEM_GUIDES,
  type PermissionItemId,
  type PermissionOemId,
} from '../../utils/permissionsOnboardingLogic';

interface FirstLaunchPermissionsModalProps {
  open: boolean;
  onClose: () => void;
  mandatoryPostSignup?: boolean;
  onMandatoryCompleted?: () => void;
}

export function FirstLaunchPermissionsModal({
  open,
  onClose,
  mandatoryPostSignup = false,
  onMandatoryCompleted,
}: FirstLaunchPermissionsModalProps) {
  const [status, setStatus] = useState<NativePermissionsStatus>(() =>
    AndroidBridge.getPermissionsStatus()
  );
  const [helperNotice, setHelperNotice] = useState<string | null>(null);
  const [selectedOem, setSelectedOem] = useState<PermissionOemId>(() =>
    detectRecommendedOemGuide(
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
      AndroidBridge.getPermissionsStatus().sdkInt
    )
  );
  const [showOemGuide, setShowOemGuide] = useState(false);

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

  const mandatorySatisfied = hasMandatoryPostSignupPermissionsGranted(status);
  const mandatoryLocked = mandatoryPostSignup && !mandatorySatisfied;

  useEffect(() => {
    if (open && mandatoryPostSignup && mandatorySatisfied) {
      onMandatoryCompleted?.();
    }
  }, [open, mandatoryPostSignup, mandatorySatisfied, onMandatoryCompleted]);

  if (!open) return null;

  const items = buildPermissionsChecklist(status, { mandatoryPostSignup });
  const { grantedCount, totalCount, criticalPendingCount } = countGrantedPermissions(
    status,
    { mandatoryPostSignup }
  );
  const nextPendingId = getNextPendingPermissionId(status, { mandatoryPostSignup });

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
        if (!invoked) {
          invoked = AndroidBridge.openAppNotificationSettings();
        }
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
            'على هاتف أندرويد، سينقلك هذا الخيار مباشرة إلى إعدادات إشعارات التطبيق لتفعيلها.'
          );
        }
        break;
      case 'usage_access':
        invoked = AndroidBridge.openUsageAccessSettings();
        if (!invoked) {
          setHelperNotice(
            'على هاتف أندرويد، سينقلك هذا الخيار مباشرة إلى شاشة «الوصول إلى بيانات الاستخدام» لتفعيل إذن NITRO 5G-NET.'
          );
        }
        break;
    }
  }

  function handleDismissAndContinue() {
    if (mandatoryLocked) {
      AndroidBridge.haptic('error');
      setHelperNotice(
        'للمتابعة بعد إنشاء الحساب، يجب تفعيل إذن «الوصول لبيانات استخدام التطبيقات» وإذن «الإشعارات والتنبيهات» أولاً بالضغط عليهما أدناه.'
      );
      return;
    }
    AndroidBridge.haptic('light');
    markFirstLaunchPermissionsSeen();
    if (mandatoryPostSignup && mandatorySatisfied) {
      onMandatoryCompleted?.();
    }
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
      data-noir-scope="true"
      data-mandatory-post-signup={mandatoryPostSignup ? 'true' : 'false'}
      data-mandatory-locked={mandatoryLocked ? 'true' : 'false'}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-[#04060B]/80 backdrop-blur-md nitro-safe-modal p-3 sm:p-4"
    >
      <div className="relative w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden rounded-[26px] hud-glass-panel nn-surface-floating border-slate-300/60 dark:border-[#9CA7B8]/25">
        <span aria-hidden="true" className="nn-hairline-top-cyan" />
        {/* Sticky Header + Progress */}
        <div className="shrink-0 px-4 pt-4 pb-3 border-b border-slate-200/80 dark:border-[#9CA7B8]/14 space-y-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#8B5CF6]/16 border border-[#A78BFA]/40 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-[11px] font-extrabold text-violet-700 dark:text-[#C4B5FD]">
                  أذونات النظام
                </div>
                <h2
                  id="first-launch-permissions-title"
                  className="text-[15px] font-black text-slate-900 dark:text-[#F6F8FC] leading-snug"
                >
                  {mandatoryPostSignup
                    ? 'الموافقة الإلزامية على الأذونات بعد إنشاء الحساب'
                    : 'تفعيل أذونات التشغيل الأساسية'}
                </h2>
                <p className="text-xs text-slate-600 dark:text-[#9AA3B5] leading-relaxed">
                  {mandatoryPostSignup
                    ? 'اضغط على كل إذن إلزامي أدناه للانتقال مباشرةً إلى مكان تشغيله في إعدادات الهاتف، وسيُفتح الدخول تلقائياً فور التفعيل.'
                    : 'لضمان استلام التنبيهات الجماعية وتحديث رصيدك واستهلاك التطبيقات بدقة دون توقف.'}
                </p>
              </div>
            </div>

            {!mandatoryLocked && (
              <button
                type="button"
                data-testid="first-launch-permissions-close-btn"
                aria-label="إغلاق نافذة الأذونات"
                onClick={handleDismissAndContinue}
                className="min-w-[44px] min-h-[44px] rounded-xl nn-header-chip text-slate-700 dark:text-[#D5DCE8] inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-slate-700 dark:text-[#D5DCE8]">
                {mandatoryLocked
                  ? `متبقّي ${criticalPendingCount} إذن إلزامي للدخول`
                  : 'حالة الأذونات على جهازك'}
              </span>
              <span className="font-mono tabular-nums text-violet-700 dark:text-[#C4B5FD]">
                {grantedCount} / {totalCount} مفعّل
              </span>
            </div>
            <div className="nn-meter-track h-1.5 w-full">
              <div
                className="nn-meter-fill-cyan h-full transition-all duration-300"
                style={{ width: `${Math.round((grantedCount / totalCount) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Scrollable Permissions List */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-3">
          <div className="rounded-2xl nn-surface-midnight border border-slate-200/80 dark:border-white/[0.08] divide-y divide-slate-200/75 dark:divide-white/[0.07] overflow-hidden">
            {items.map((item) => {
              const statusText = item.granted
                ? 'مفعّل'
                : item.required
                  ? mandatoryPostSignup
                    ? 'إلزامي'
                    : 'مطلوب'
                  : 'مُوصى به';

              if (!item.granted) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`perm-row-${item.id}`}
                    aria-label={`${item.titleAr} — ${item.actionLabelAr}`}
                    onClick={() => triggerPermissionAction(item.id)}
                    className="w-full text-start px-3.5 py-3 hover:bg-violet-500/[0.06] dark:hover:bg-white/[0.04] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#A78BFA]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-violet-500/12 dark:bg-[#8B5CF6]/18 border-violet-500/32 dark:border-[#A78BFA]/35 text-violet-700 dark:text-[#C4B5FD] mt-0.5">
                          {renderIcon(item.id)}
                        </span>

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white">
                              {item.titleAr}
                            </span>
                            <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                              ·
                            </span>
                            <span
                              className={`text-[11px] font-extrabold ${
                                item.required
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {statusText}
                            </span>
                          </div>
                          <p className="text-[11px] sm:text-xs text-slate-600 dark:text-[#9CA8C7] leading-snug">
                            {item.descriptionAr}
                          </p>
                        </div>
                      </div>

                      <span
                        data-testid={`perm-action-${item.id}`}
                        className="shrink-0 min-h-[36px] px-2.5 py-1 rounded-xl bg-violet-500/12 dark:bg-[#8B5CF6]/18 text-violet-700 dark:text-[#C4B5FD] text-[11px] font-black inline-flex items-center gap-1"
                      >
                        <span>تفعيل</span>
                        <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                      </span>
                    </div>
                  </button>
                );
              }

              return (
                <div
                  key={item.id}
                  data-testid={`perm-row-${item.id}`}
                  className="bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] px-3.5 py-3 transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-emerald-500/16 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white">
                          {item.titleAr}
                        </span>
                        <span aria-hidden="true" className="text-emerald-500/60">
                          ·
                        </span>
                        <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                          {statusText}
                        </span>
                      </div>
                      <p className="text-[11px] sm:text-xs text-slate-600 dark:text-[#9CA8C7] leading-snug">
                        {item.descriptionAr}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {helperNotice && (
            <div
              data-testid="first-launch-permissions-helper-notice"
              className="rounded-xl border border-violet-500/35 bg-violet-500/10 px-3 py-2 text-xs font-bold text-violet-900 dark:text-violet-200 leading-relaxed"
            >
              {helperNotice}
            </div>
          )}

          {/* OEM-specific walkthrough for Xiaomi / Infinix / Tecno / Samsung / Android 13+ */}
          <div className="rounded-2xl nn-surface-midnight border border-slate-200/70 dark:border-white/[0.08] overflow-hidden">
            <button
              type="button"
              data-testid="first-launch-oem-guide-toggle"
              aria-expanded={showOemGuide}
              onClick={() => {
                AndroidBridge.haptic('light');
                setShowOemGuide((prev) => !prev);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-start text-xs font-extrabold text-amber-800 dark:text-[#EAD2A2] cursor-pointer"
            >
              <span>لم يفتح الإذن أو ظهر رمادياً؟ دليل حسب نوع هاتفك</span>
              <span className="text-[11px] font-bold shrink-0">
                {showOemGuide ? 'إخفاء' : 'عرض'}
              </span>
            </button>
            {showOemGuide && (
              <div className="px-3.5 pb-3.5 space-y-2 border-t border-slate-200/60 dark:border-white/[0.07] pt-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {PERMISSION_OEM_GUIDES.map((guide) => {
                    const active = guide.id === selectedOem;
                    return (
                      <button
                        key={guide.id}
                        type="button"
                        data-testid={`perm-oem-tab-${guide.id}`}
                        onClick={() => setSelectedOem(guide.id)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-violet-700 text-white border-violet-600 dark:bg-[#8B5CF6]/22 dark:text-[#DDD6FE] dark:border-[#A78BFA]/50'
                            : 'bg-white/60 dark:bg-white/[0.04] text-slate-600 dark:text-[#9CA8C7] border-slate-200 dark:border-white/[0.08]'
                        }`}
                      >
                        {guide.labelAr}
                      </button>
                    );
                  })}
                </div>
                <ol className="space-y-1 text-[11px] text-slate-700 dark:text-[#CBD5E1] list-decimal list-inside leading-relaxed">
                  {(
                    PERMISSION_OEM_GUIDES.find((g) => g.id === selectedOem) ??
                    PERMISSION_OEM_GUIDES[0]
                  ).stepsAr.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer CTAs */}
        <div className="shrink-0 px-4 pt-3 pb-4 border-t border-slate-200/70 dark:border-[#9CA7B8]/14 bg-white/30 dark:bg-black/25 flex flex-col gap-2">
          {nextPendingId && (mandatoryLocked || !mandatoryPostSignup) ? (
            <button
              type="button"
              data-testid="first-launch-permissions-next-btn"
              onClick={() => triggerPermissionAction(nextPendingId)}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl nn-btn-primary text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {criticalPendingCount > 0
                  ? 'الانتقال لتفعيل الإذن الإلزامي التالي'
                  : 'تفعيل الإذن المتبقي'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="first-launch-permissions-complete-btn"
              onClick={handleDismissAndContinue}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {mandatoryPostSignup
                  ? 'تم تفعيل الأذونات الإلزامية — الدخول للتطبيق'
                  : 'جميع الأذونات مفعّلة — ابدأ الآن'}
              </span>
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
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 shrink-0" />
              <span>إعدادات التطبيق</span>
            </button>

            <button
              type="button"
              data-testid="first-launch-permissions-continue-btn"
              disabled={mandatoryLocked}
              onClick={handleDismissAndContinue}
              className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mandatoryLocked
                  ? 'bg-slate-100/70 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/[0.06] text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 cursor-pointer'
              }`}
            >
              {mandatoryLocked && <Lock className="w-3.5 h-3.5 shrink-0" />}
              <span>{mandatoryLocked ? 'فعّل الإلزامي أولاً' : 'المتابعة للتطبيق'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

