import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpLeft, BellRing, X } from 'lucide-react';
import type { AdminTabSection } from '../../../types/nitroFeatures';
import type { AdminSectionNotificationItem } from '../../../utils/adminSectionAlertsLogic';
import { ADMIN_CONTROL_ICON_MAP } from './AdminControlHub';
import { AndroidBridge } from '../../../utils/androidBridge';

interface AdminSectionNotificationBannerProps {
  notification: AdminSectionNotificationItem | null;
  onOpenSection: (sectionId: AdminTabSection) => void;
  onDismiss: () => void;
}

export function AdminSectionNotificationBanner({
  notification,
  onOpenSection,
  onDismiss,
}: AdminSectionNotificationBannerProps) {
  const Icon = notification
    ? ADMIN_CONTROL_ICON_MAP[notification.sectionId] ?? BellRing
    : BellRing;

  return (
    <div
      data-noir-scope="true"
      className="fixed nitro-safe-fixed-top inset-x-0 z-[65] px-3 pointer-events-none flex justify-center"
    >
      <AnimatePresence>
        {notification && (
          <motion.div
            key={notification.id}
            initial={{ opacity: 0, y: -16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            aria-live="polite"
            data-testid="admin-screen-notification-banner"
            className="pointer-events-auto relative mx-auto w-full max-w-[540px] rounded-[18px] hud-glass-panel nn-surface-floating border-amber-500/35 dark:border-[#D4B274]/35 px-3 py-2.5 flex items-center gap-2 sm:gap-2.5 overflow-hidden"
          >
            <span aria-hidden="true" className="nn-hairline-top-gold" />

            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/12 dark:bg-[#D4B274]/14 border border-amber-500/35 dark:border-[#D4B274]/40 text-amber-700 dark:text-[#E8CFA0] flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4" strokeWidth={2.2} />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[11.5px] sm:text-xs font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                  {notification.headline}
                </span>
                {notification.deltaCount > 1 && (
                  <span className="text-[10.5px] font-black font-mono text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                    +{notification.deltaCount}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] sm:text-[11px] text-slate-600 dark:text-[#9AA5BC] truncate">
                {notification.summary}
              </p>
            </div>

            <button
              type="button"
              data-testid="admin-screen-notification-open-btn"
              onClick={() => {
                AndroidBridge.haptic('success');
                onOpenSection(notification.sectionId);
              }}
              className="min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl nn-btn-primary text-[10.5px] sm:text-[11px] font-black inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D9F5]"
            >
              <span>فتح {notification.sectionTitle}</span>
              <ArrowUpLeft className="w-3.5 h-3.5 ltr:rotate-90" />
            </button>

            <button
              type="button"
              aria-label="إغلاق الإشعار"
              data-testid="admin-screen-notification-dismiss-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                onDismiss();
              }}
              className="min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-[#94A3B8] dark:hover:text-white dark:hover:bg-white/[0.08] shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
