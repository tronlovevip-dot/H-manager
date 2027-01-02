import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import {
  clearActiveBroadcastBanner,
  deleteBroadcastNotificationRecord,
  getPushRegistrationSnapshot,
  initializePushNotifications,
  queueBroadcastPushNotification,
  subscribeActiveBroadcastBanner,
  subscribeBroadcastNotifications,
  subscribePushRegistrationSnapshot,
  subscribeRegisteredDeviceTokensCount,
} from '../services/pushNotifications';
import {
  BROADCAST_DURATION_PRESETS,
  DEFAULT_BROADCAST_DURATION_MINUTES,
  MAX_BROADCAST_DURATION_MINUTES,
  MAX_PUSH_BODY_LENGTH,
  MAX_PUSH_TITLE_LENGTH,
  MIN_BROADCAST_DURATION_MINUTES,
  PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
  computeBroadcastExpiresAtMillis,
  formatBroadcastDurationAr,
  formatBroadcastRemainingTimeAr,
  isBroadcastAlertActive,
  maskFcmToken,
  type ActiveBroadcastBannerRecord,
  type BroadcastNotificationRecord,
  type PushDeliveryStatus,
  type PushRegistrationSnapshot,
  type PushTargetAudience,
} from '../utils/pushNotificationsLogic';
import type { PortalSubRoute } from '../types/nitroFeatures';
import { AndroidBridge } from '../utils/androidBridge';
import { BroadcastTickerBar } from './portal/BroadcastTickerBar';

function formatArabicTime(millis: number): string {
  if (!millis || !Number.isFinite(millis)) return 'الآن';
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

function getPermissionLabel(snapshot: PushRegistrationSnapshot): {
  label: string;
  toneClass: string;
} {
  if (!snapshot.isNativePlatform) {
    return {
      label: 'وضع المعاينة على الويب (يعمل FCM الكامل على Android)',
      toneClass: 'text-purple-700 dark:text-[#C084FC]',
    };
  }
  switch (snapshot.permissionState) {
    case 'granted':
      return {
        label: 'مسموح ومفعّل (Android 13+)',
        toneClass: 'text-emerald-700 dark:text-emerald-300',
      };
    case 'denied':
      return {
        label: 'مرفوض من إعدادات النظام',
        toneClass: 'text-rose-700 dark:text-rose-300',
      };
    case 'error':
      return {
        label: 'خطأ في التسجيل',
        toneClass: 'text-rose-700 dark:text-rose-300',
      };
    default:
      return {
        label: 'بانتظار موافقة الإذن',
        toneClass: 'text-amber-700 dark:text-amber-300',
      };
  }
}

function getAudienceLabel(audience: PushTargetAudience): string {
  if (audience === 'client') return 'العملاء فقط';
  if (audience === 'admin') return 'الإدارة فقط';
  return 'جميع الأجهزة';
}

function getDeliveryMeta(status: PushDeliveryStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'sent':
      return {
        label: 'تم الإرسال عبر FCM',
        toneClass: 'text-emerald-700 dark:text-emerald-300',
      };
    case 'partial':
      return {
        label: 'إرسال جزئي',
        toneClass: 'text-amber-700 dark:text-amber-300',
      };
    case 'failed':
      return {
        label: 'فشل الإرسال',
        toneClass: 'text-rose-700 dark:text-rose-300',
      };
    default:
      return {
        label: 'بانتظار الدالة السحابية',
        toneClass: 'text-purple-700 dark:text-[#C084FC]',
      };
  }
}

function formatPushErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lowered = raw.toLowerCase();
  if (lowered.includes('missing or insufficient permissions') || lowered.includes('permission-denied')) {
    return 'تتطلب هذه العملية تسجيل الدخول بحساب الإدارة المعتمد.';
  }
  return raw || fallback;
}

export function AdminNotificationsPanel() {
  const [pushSnapshot, setPushSnapshot] = useState<PushRegistrationSnapshot>(() =>
    getPushRegistrationSnapshot()
  );
  const [deviceCounts, setDeviceCounts] = useState({
    total: 0,
    clients: 0,
    admins: 0,
  });
  const [history, setHistory] = useState<BroadcastNotificationRecord[]>([]);
  const [activeTicker, setActiveTicker] = useState<ActiveBroadcastBannerRecord | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetAudience, setTargetAudience] = useState<PushTargetAudience>('all');
  const [targetRoute, setTargetRoute] = useState<PortalSubRoute>('home');
  const [durationMinutes, setDurationMinutes] = useState<number>(
    DEFAULT_BROADCAST_DURATION_MINUTES
  );

  const [isSending, setIsSending] = useState(false);
  const [isStoppingTicker, setIsStoppingTicker] = useState(false);
  const [isReRegistering, setIsReRegistering] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    return subscribePushRegistrationSnapshot(setPushSnapshot);
  }, []);

  useEffect(() => {
    setIsLoadingHistory(true);
    const unsubHistory = subscribeBroadcastNotifications(
      (items) => {
        setHistory(items);
        setIsLoadingHistory(false);
      },
      (err) => {
        setIsLoadingHistory(false);
        setErrorMessage(formatPushErrorMessage(err, 'تعذر تحميل سجل إشعارات الدفع.'));
      }
    );

    const unsubCounts = subscribeRegisteredDeviceTokensCount(
      (counts) => {
        setDeviceCounts(counts);
      },
      () => {
        // Ignore transient device count errors
      }
    );

    const unsubActiveTicker = subscribeActiveBroadcastBanner(
      (banner) => {
        setActiveTicker(banner);
      },
      () => {
        // Ignore transient banner read errors
      }
    );

    return () => {
      unsubHistory();
      unsubCounts();
      unsubActiveTicker();
    };
  }, []);

  async function handleRefreshRegistration() {
    setIsReRegistering(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const next = await initializePushNotifications({ isAdmin: true });
      setPushSnapshot(next);
      AndroidBridge.haptic('light');
      setFeedback(
        next.isNativePlatform
          ? 'تم فحص إذن الإشعارات وتحديث رمز الجهاز في Firestore.'
          : 'التطبيق يعمل حالياً في المتصفح؛ التسجيل الفعلي لرمز FCM يعمل تلقائياً عند التشغيل على أندرويد.'
      );
    } catch (err) {
      setErrorMessage(formatPushErrorMessage(err, 'تعذر تحديث تسجيل إشعارات الجهاز.'));
    } finally {
      setIsReRegistering(false);
    }
  }

  async function handleSendBroadcast(event: React.FormEvent) {
    event.preventDefault();
    if (isSending) return;

    setIsSending(true);
    setErrorMessage(null);
    setFeedback(null);

    try {
      const queued = await queueBroadcastPushNotification({
        title,
        body,
        targetAudience,
        targetRoute,
        durationMinutes,
      });
      AndroidBridge.haptic('medium');
      setTitle('');
      setBody('');
      setFeedback(
        `تم نشر التنبيه الجماعي «${queued.title}» لمدة ${formatBroadcastDurationAr(
          queued.durationMinutes
        )} في الشريط المتحرك للعملاء وإرساله إلى إشعارات أندرويد لـ ${getAudienceLabel(
          queued.targetAudience
        )}.`
      );
    } catch (err) {
      setErrorMessage(formatPushErrorMessage(err, 'تعذر إرسال الإشعار العام.'));
    } finally {
      setIsSending(false);
    }
  }

  async function handleStopActiveTicker() {
    if (isStoppingTicker) return;
    setIsStoppingTicker(true);
    setErrorMessage(null);
    try {
      await clearActiveBroadcastBanner();
      AndroidBridge.haptic('light');
      setFeedback('تم إيقاف الشريط المتحرك الحالي وإخفاؤه من شاشات العملاء.');
    } catch (err) {
      setErrorMessage(formatPushErrorMessage(err, 'تعذر إيقاف الشريط المتحرك حالياً.'));
    } finally {
      setIsStoppingTicker(false);
    }
  }

  async function handleDeleteRecord(notificationId: string) {
    if (deletingId) return;
    setDeletingId(notificationId);
    setErrorMessage(null);
    try {
      await deleteBroadcastNotificationRecord(notificationId);
      AndroidBridge.haptic('light');
    } catch (err) {
      setErrorMessage(formatPushErrorMessage(err, 'تعذر حذف سجل الإشعار.'));
    } finally {
      setDeletingId(null);
    }
  }

  const permissionMeta = getPermissionLabel(pushSnapshot);

  return (
    <section
      aria-label="إرسال وإدارة إشعارات الدفع (FCM)"
      data-testid="admin-push-notifications-panel"
      className="space-y-4"
    >
      {/* 1. Device FCM Token & Channel Status Card */}
      <div className="rounded-2xl hud-glass-panel border border-indigo-500/18 dark:border-white/[0.09] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-purple-500/14 dark:bg-[#C084FC]/16 border border-purple-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
                إشعارات الدفع الفورية لأندرويد (FCM)
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                إرسال إشعارات عالية الأولوية توقظ التطبيق حتى في الخلفية أو عند الإغلاق التام
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="push-refresh-registration-btn"
            disabled={isReRegistering}
            onClick={() => void handleRefreshRegistration()}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-indigo-500/18 dark:border-white/[0.12] text-slate-800 dark:text-slate-100 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${isReRegistering ? 'animate-spin' : ''}`}
            />
            <span>فحص تسجيل الجهاز</span>
          </button>
        </div>

        {/* Clean inline registration status grid */}
        <div
          data-testid="push-device-token-status"
          className="pt-3 border-t border-slate-200/70 dark:border-white/[0.07] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
        >
          <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07] p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7]">
              <Smartphone className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
              <span>حالة تسجيل الجهاز الحالي</span>
            </div>
            <div className={`font-extrabold ${permissionMeta.toneClass}`}>
              {permissionMeta.label}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>
                التوكن:{' '}
                <span
                  dir={pushSnapshot.token ? 'ltr' : undefined}
                  className={
                    pushSnapshot.token
                      ? 'font-mono text-slate-900 dark:text-white inline-block'
                      : 'font-bold text-slate-900 dark:text-white'
                  }
                >
                  {maskFcmToken(pushSnapshot.token)}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                الحفظ السحابي:{' '}
                <strong
                  className={
                    pushSnapshot.syncedToFirestore
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {pushSnapshot.syncedToFirestore ? 'متزامن في device_tokens' : 'غير مسجل بعد'}
                </strong>
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07] p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7]">
              <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
              <span>الأجهزة المسجّلة في قاعدة البيانات</span>
            </div>
            <div className="text-slate-900 dark:text-white font-black text-sm tabular-nums">
              <span className="font-mono">{deviceCounts.total}</span> جهاز مسجّل
            </div>
            <div className="text-[11px] text-slate-600 dark:text-[#9CA8C7] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>
                العملاء: <span className="font-mono">{deviceCounts.clients}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                الإدارة: <span className="font-mono">{deviceCounts.admins}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                القناة:{' '}
                <span className="font-mono">{PUSH_HIGH_IMPORTANCE_CHANNEL_ID}</span>
              </span>
            </div>
          </div>
        </div>

        {pushSnapshot.errorMessage && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-700 dark:text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{pushSnapshot.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Feedback / Error banners */}
      {feedback && (
        <div
          data-testid="push-admin-feedback"
          className="rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-3.5 py-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMessage && (
        <div
          data-testid="push-admin-error"
          className="rounded-2xl border border-rose-500/45 bg-rose-500/12 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-300" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* 2. Compose & Send Broadcast Push Form */}
      <form
        onSubmit={(e) => void handleSendBroadcast(e)}
        data-testid="push-broadcast-form"
        className="rounded-2xl hud-glass-panel border border-indigo-500/18 dark:border-white/[0.09] p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            إرسال إشعار عام جديد
          </h4>
          <span className="text-[11px] text-slate-500 dark:text-[#9CA8C7]">
            أولوية عالية + صوت واهتزاز
          </span>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="push-broadcast-title"
            className="block text-xs font-bold text-slate-800 dark:text-slate-200"
          >
            عنوان الإشعار:
          </label>
          <input
            id="push-broadcast-title"
            data-testid="push-broadcast-title-input"
            type="text"
            required
            maxLength={MAX_PUSH_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: عرض خاص لمشتركي شبكة نيترو اليوم!"
            className="w-full rounded-xl bg-white/90 dark:bg-[#0D1323] border border-slate-300/80 dark:border-white/[0.12] px-3 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:focus:ring-[#C084FC]"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="push-broadcast-body"
            className="block text-xs font-bold text-slate-800 dark:text-slate-200"
          >
            نص الإشعار:
          </label>
          <textarea
            id="push-broadcast-body"
            data-testid="push-broadcast-body-input"
            required
            rows={3}
            maxLength={MAX_PUSH_BODY_LENGTH}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="اكتب الرسالة التي ستظهر في شريط إشعارات هاتف العميل..."
            className="w-full rounded-xl bg-white/90 dark:bg-[#0D1323] border border-slate-300/80 dark:border-white/[0.12] px-3 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:focus:ring-[#C084FC]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
              الجمهور المستهدف:
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'الجميع' },
                  { id: 'client', label: 'العملاء' },
                  { id: 'admin', label: 'الإدارة' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`push-audience-${opt.id}`}
                  aria-pressed={targetAudience === opt.id}
                  onClick={() => setTargetAudience(opt.id)}
                  className={`min-h-[36px] px-2 py-1.5 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-colors ${
                    targetAudience === opt.id
                      ? 'bg-purple-600/18 dark:bg-[#C084FC]/18 border-purple-500/50 dark:border-[#C084FC]/55 text-purple-800 dark:text-[#C084FC]'
                      : 'bg-slate-100/80 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="push-broadcast-route"
              className="block text-xs font-bold text-slate-800 dark:text-slate-200"
            >
              صفحة الوجهة عند الضغط على الإشعار:
            </label>
            <select
              id="push-broadcast-route"
              data-testid="push-broadcast-route-select"
              value={targetRoute}
              onChange={(e) => setTargetRoute(e.target.value as PortalSubRoute)}
              className="w-full min-h-[38px] rounded-xl bg-white/90 dark:bg-[#0D1323] border border-slate-300/80 dark:border-white/[0.12] px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500 dark:focus:ring-[#C084FC]"
            >
              <option value="home">الصفحة الرئيسية</option>
              <option value="games">بطائق نيترو والجوائز</option>
              <option value="chat">الدعم الفني والمحادثة</option>
              <option value="app-usage">استهلاك التطبيقات والبيانات</option>
              <option value="profile">حسابي الشخصي</option>
            </select>
          </div>
        </div>

        {/* Broadcast Marquee Duration Selector */}
        <div className="space-y-2 rounded-2xl bg-slate-50/90 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.08] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="push-broadcast-duration"
              className="text-xs font-black text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-[#C084FC]" />
              <span>مدة عرض التنبيه في الشريط المتحرك:</span>
            </label>
            <span className="text-[11px] font-extrabold text-amber-700 dark:text-[#C084FC] tabular-nums">
              {formatBroadcastDurationAr(durationMinutes)}
            </span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {BROADCAST_DURATION_PRESETS.map((preset) => (
              <button
                key={preset.minutes}
                type="button"
                data-testid={`push-duration-preset-${preset.minutes}`}
                aria-pressed={durationMinutes === preset.minutes}
                onClick={() => setDurationMinutes(preset.minutes)}
                className={`min-h-[34px] px-2 py-1 rounded-xl border text-[10.5px] font-extrabold cursor-pointer transition-colors ${
                  durationMinutes === preset.minutes
                    ? 'bg-amber-500/18 dark:bg-[#C084FC]/18 border-amber-500/55 dark:border-[#C084FC]/55 text-amber-800 dark:text-[#C084FC]'
                    : 'bg-white/80 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7] shrink-0">
              أو مدة مخصصة (بالدقائق):
            </span>
            <input
              id="push-broadcast-duration"
              data-testid="push-broadcast-duration-input"
              type="number"
              min={MIN_BROADCAST_DURATION_MINUTES}
              max={MAX_BROADCAST_DURATION_MINUTES}
              value={durationMinutes}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed)) {
                  setDurationMinutes(
                    Math.max(
                      MIN_BROADCAST_DURATION_MINUTES,
                      Math.min(MAX_BROADCAST_DURATION_MINUTES, Math.round(parsed))
                    )
                  );
                }
              }}
              className="w-28 min-h-[34px] rounded-xl bg-white dark:bg-[#0D1323] border border-slate-300/80 dark:border-white/[0.12] px-2.5 py-1 text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-purple-500 dark:focus:ring-[#C084FC]"
            />
            <span className="text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
              دقيقة (حتى 7 أيام)
            </span>
          </div>
        </div>

        {/* Live Marquee Ticker Preview */}
        {(title.trim().length > 0 || body.trim().length > 0) && (
          <div className="space-y-1.5">
            <span className="block text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7]">
              معاينة الشريط المتحرك كما سيظهر للعملاء:
            </span>
            <BroadcastTickerBar
              previewMode
              alert={{
                id: 'preview',
                isActive: true,
                title: title.trim() || 'عنوان التنبيه الجماعي',
                body: body.trim() || 'نص التنبيه الذي سيتحرك على شاشة العميل...',
                targetAudience: targetAudience === 'client' ? 'client' : 'all',
                targetRoute: targetRoute === 'admin' ? 'home' : targetRoute,
                durationMinutes,
                createdAtMillis: Date.now(),
                expiresAtMillis: computeBroadcastExpiresAtMillis(
                  Date.now(),
                  durationMinutes
                ),
              }}
            />
          </div>
        )}

        <button
          type="submit"
          data-testid="push-broadcast-submit-btn"
          disabled={isSending || title.trim().length < 2 || body.trim().length < 2}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-55 disabled:cursor-not-allowed shadow-[0_6px_18px_rgba(16,185,129,0.28)]"
        >
          {isSending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span>إرسال تنبيه جماعي + إشعار فوري للعملاء</span>
        </button>
      </form>

      {/* Currently Active Marquee Banner Control */}
      {activeTicker && isBroadcastAlertActive(activeTicker) && (
        <div
          data-testid="admin-active-ticker-status"
          className="rounded-2xl hud-glass-panel border border-amber-500/35 dark:border-[#C084FC]/35 p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-amber-800 dark:text-[#C084FC]">
              الشريط المتحرك النشط حالياً لدى العملاء:
            </span>
            <button
              type="button"
              data-testid="admin-stop-active-ticker-btn"
              disabled={isStoppingTicker}
              onClick={() => void handleStopActiveTicker()}
              className="min-h-[32px] px-3 py-1 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
            >
              {isStoppingTicker ? 'جاري الإيقاف...' : 'إيقاف الشريط الآن'}
            </button>
          </div>
          <BroadcastTickerBar previewMode alert={activeTicker} />
        </div>
      )}

      {/* 3. Sent Broadcasts History */}
      <div
        data-testid="push-broadcast-history"
        className="rounded-2xl hud-glass-panel border border-indigo-500/18 dark:border-white/[0.09] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              سجل إشعارات الدفع المرسلة
            </h4>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-[#9CA8C7] tabular-nums">
            <span className="font-mono">{history.length}</span> إشعار
          </span>
        </div>

        {isLoadingHistory ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#9CA8C7]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جاري تحميل سجل الإشعارات...</span>
          </div>
        ) : history.length === 0 ? (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-[#9CA8C7]">
            لم يتم إرسال أي إشعار دفع عام بعد.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
            {history.map((item) => {
              const delivery = getDeliveryMeta(item.deliveryStatus);
              return (
                <div
                  key={item.id}
                  data-testid={`push-history-row-${item.id}`}
                  className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-black text-slate-900 dark:text-white">
                        {item.title}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className={`font-extrabold ${delivery.toneClass}`}>
                        {delivery.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
                      {item.body}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-[#9CA8C7] tabular-nums">
                      <span>{getAudienceLabel(item.targetAudience)}</span>
                      <span aria-hidden="true">·</span>
                      <span>المدة: {formatBroadcastDurationAr(item.durationMinutes)}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isBroadcastAlertActive(item)
                            ? 'text-emerald-700 dark:text-emerald-300 font-bold'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {isBroadcastAlertActive(item)
                          ? `نشط (${formatBroadcastRemainingTimeAr(item.expiresAtMillis)})`
                          : 'منتهي الوقت'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatArabicTime(item.createdAtMillis)}</span>
                      {(item.sentCount > 0 || item.failureCount > 0) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            نجح: <span className="font-mono">{item.sentCount}</span> / فشل:{' '}
                            <span className="font-mono">{item.failureCount}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label="حذف سجل الإشعار"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDeleteRecord(item.id)}
                    className="min-w-[34px] min-h-[34px] rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 inline-flex items-center justify-center cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                  >
                    {deletingId === item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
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
