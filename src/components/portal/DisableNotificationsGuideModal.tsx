import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  BellOff,
  Clock,
  ExternalLink,
  Settings2,
  X,
} from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  NITRO_NOTIFICATION_BRAND_TITLE_AR,
  NOTIFICATION_DISABLE_WARNING_BODY_AR,
  NOTIFICATION_DISABLE_WARNING_TITLE_AR,
} from '../../utils/notificationSnoozeLogic';

interface DisableNotificationsGuideModalProps {
  open: boolean;
  onClose: () => void;
  onSnooze12h: () => void;
}

export function DisableNotificationsGuideModal({
  open,
  onClose,
  onSnooze12h,
}: DisableNotificationsGuideModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const [webFallbackNotice, setWebFallbackNotice] = useState(false);

  useEffect(() => {
    if (!open) {
      setWebFallbackNotice(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleOpenSettings = () => {
    AndroidBridge.haptic('medium');
    const openedNotifSettings = AndroidBridge.openAppNotificationSettings();
    if (openedNotifSettings) {
      return;
    }
    const openedAppSettings = AndroidBridge.openAppSystemSettings();
    if (openedAppSettings) {
      return;
    }
    setWebFallbackNotice(true);
  };

  return createPortal(
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="disable-notifications-guide-title"
      data-testid="disable-notifications-guide-modal"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="w-full max-w-[440px] max-h-[92vh] overflow-y-auto rounded-[26px] bg-white dark:bg-[#0B1020] border border-slate-200 dark:border-white/[0.12] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.55)] dark:shadow-[0_28px_72px_-16px_rgba(0,0,0,0.92)] p-5 space-y-4 text-right"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl bg-rose-500/12 dark:bg-rose-500/18 border border-rose-500/35 dark:border-rose-400/40 flex items-center justify-center text-rose-600 dark:text-rose-300 shrink-0">
              <BellOff className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="disable-notifications-guide-title"
                className="text-base sm:text-[17px] font-black text-slate-900 dark:text-white leading-snug"
              >
                إيقاف إشعارات {NITRO_NOTIFICATION_BRAND_TITLE_AR}
              </h2>
              <p className="text-[11.5px] text-slate-600 dark:text-[#9CA8C7] mt-0.5">
                إرشاد سريع لموقع زر الإيقاف داخل أذونات الإشعارات
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق نافذة إيقاف الإشعارات"
            data-testid="guide-close-btn"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.10] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Pointer Illustration Showing Where the Toggle Is */}
        <div
          data-testid="disable-guide-arrow-illustration"
          className="rounded-2xl bg-slate-50 dark:bg-[#11182D] border border-slate-200 dark:border-white/[0.10] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-[#9CA8C7]">
            <span className="inline-flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5 text-sky-600 dark:text-[#00E5FF]" />
              <span>أذونات الإشعارات في الهاتف</span>
            </span>
            <span className="font-black text-slate-700 dark:text-slate-200">
              {NITRO_NOTIFICATION_BRAND_TITLE_AR}
            </span>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#0B1020] border border-rose-500/35 dark:border-rose-400/35 px-3.5 py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs sm:text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                السماح بالإشعارات
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
                إظهار إشعارات {NITRO_NOTIFICATION_BRAND_TITLE_AR}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Animated Arrow Pointing Directly at the Disable Switch */}
              <motion.div
                aria-hidden="true"
                data-testid="disable-guide-pointer-arrow"
                animate={prefersReducedMotion ? undefined : { x: [0, -6, 0] }}
                transition={{
                  duration: 1.15,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/14 dark:bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-[10.5px] font-black"
              >
                <span>أوقف هنا</span>
                <ArrowLeft className="w-3.5 h-3.5 stroke-[2.6]" />
              </motion.div>

              {/* Simulated System Switch in ON position */}
              <div
                aria-hidden="true"
                dir="ltr"
                className="relative inline-flex items-center justify-end w-12 h-7 p-0.5 rounded-full bg-sky-600 dark:bg-[#00B8D4] border-2 border-rose-500/75 shadow-sm"
              >
                <span className="inline-block w-5 h-5 rounded-full bg-white shadow" />
              </div>
            </div>
          </div>

          <p className="text-[11px] font-bold text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
            عند فتح شاشة أذونات الإشعارات، اضغط على زر التبديل المقابل لخيار{' '}
            <strong className="text-slate-900 dark:text-white">«السماح بالإشعارات»</strong>{' '}
            لإيقافها بالكامل.
          </p>
        </div>

        {/* Explicit High-Contrast Warning Box */}
        <div
          role="alert"
          data-testid="disable-guide-warning-box"
          className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-500/40 dark:border-amber-400/35 p-3.5 flex items-start gap-3"
        >
          <span className="w-9 h-9 rounded-xl bg-amber-500/18 dark:bg-amber-500/22 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="text-xs sm:text-[13px] font-black text-amber-950 dark:text-amber-200 leading-snug">
              {NOTIFICATION_DISABLE_WARNING_TITLE_AR}
            </div>
            <p className="text-[11px] text-amber-900/90 dark:text-amber-100/85 leading-relaxed">
              {NOTIFICATION_DISABLE_WARNING_BODY_AR}
            </p>
          </div>
        </div>

        {webFallbackNotice && (
          <div
            role="status"
            data-testid="disable-guide-web-fallback-note"
            className="rounded-xl bg-sky-50 dark:bg-sky-500/12 border border-sky-500/35 px-3.5 py-2.5 text-[11px] font-bold text-sky-900 dark:text-sky-200 leading-relaxed"
          >
            لإيقاف إشعارات المتصفح: اضغط على أيقونة القفل أو الإعدادات بجانب رابط الموقع بالأعلى، ثم اختر «الإشعارات» وحوّلها إلى «حظر».
          </div>
        )}

        {/* Primary & Secondary Actions */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            data-testid="guide-open-notification-settings-btn"
            onClick={handleOpenSettings}
            className="w-full min-h-[48px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white text-xs sm:text-[13px] font-black flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>الانتقال إلى أذونات الإشعارات</span>
          </button>

          <button
            type="button"
            data-testid="guide-snooze-12h-instead-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onSnooze12h();
              onClose();
            }}
            className="w-full min-h-[46px] px-4 rounded-xl bg-sky-600/12 hover:bg-sky-600/18 dark:bg-[#00E5FF]/14 dark:hover:bg-[#00E5FF]/22 border border-sky-500/35 dark:border-[#00E5FF]/40 text-sky-800 dark:text-[#00E5FF] text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>إيقاف مؤقت لمدة 12 ساعة بدلاً من ذلك</span>
          </button>

          <button
            type="button"
            data-testid="guide-keep-notifications-btn"
            onClick={onClose}
            className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/[0.10] border border-slate-200 dark:border-white/[0.10] text-slate-700 dark:text-[#CBD5E1] text-xs font-extrabold cursor-pointer transition-colors"
          >
            إلغاء والاحتفاظ بالإشعارات
          </button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}
