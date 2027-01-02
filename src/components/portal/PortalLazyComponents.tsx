import { Loader2 } from 'lucide-react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

export const AdminDashboardView = lazyWithRetry(() =>
  import('./AdminDashboardView').then((m) => ({
    default: m.AdminDashboardView,
  }))
);

export const AdminSectionNotificationBanner = lazyWithRetry(() =>
  import('./admin/AdminSectionNotificationBanner').then((m) => ({
    default: m.AdminSectionNotificationBanner,
  }))
);

export const ConsumptionHubView = lazyWithRetry(() =>
  import('./ConsumptionHubView').then((m) => ({
    default: m.ConsumptionHubView,
  }))
);

export const LuckGamesView = lazyWithRetry(() =>
  import('./LuckGamesView').then((m) => ({ default: m.LuckGamesView }))
);

export const RewardsHubView = lazyWithRetry(() =>
  import('./RewardsHubView').then((m) => ({ default: m.RewardsHubView }))
);

export const SupportChatView = lazyWithRetry(() =>
  import('./SupportChatView').then((m) => ({
    default: m.SupportChatView,
  }))
);

export const SubscriberMoreView = lazyWithRetry(() =>
  import('./SubscriberMoreAndSettings').then((m) => ({
    default: m.SubscriberMoreView,
  }))
);

export const SubscriberSettingsView = lazyWithRetry(() =>
  import('./SubscriberMoreAndSettings').then((m) => ({
    default: m.SubscriberSettingsView,
  }))
);

export const VoucherProtectionPage = lazyWithRetry(() =>
  import('./VoucherProtectionPage').then((m) => ({
    default: m.VoucherProtectionPage,
  }))
);

export const ProfileAuthView = lazyWithRetry(() =>
  import('./ProfileAuthView').then((m) => ({
    default: m.ProfileAuthView,
  }))
);

export const QRScannerModal = lazyWithRetry(() =>
  import('./QRScannerModal').then((m) => ({ default: m.QRScannerModal }))
);

export const InfoBottomSheets = lazyWithRetry(() =>
  import('./InfoBottomSheets').then((m) => ({
    default: m.InfoBottomSheets,
  }))
);

export const GiftBoxModal = lazyWithRetry(() =>
  import('./GiftBoxModal').then((m) => ({ default: m.GiftBoxModal }))
);

export const AdDisplayOverlay = lazyWithRetry(() =>
  import('./AdDisplayOverlay').then((m) => ({
    default: m.AdDisplayOverlay,
  }))
);

export const OnboardingGuideModal = lazyWithRetry(() =>
  import('./OnboardingGuideModal').then((m) => ({
    default: m.OnboardingGuideModal,
  }))
);

export const FirstLaunchPermissionsModal = lazyWithRetry(() =>
  import('./FirstLaunchPermissionsModal').then((m) => ({
    default: m.FirstLaunchPermissionsModal,
  }))
);

export const DisableNotificationsGuideModal = lazyWithRetry(() =>
  import('./DisableNotificationsGuideModal').then((m) => ({
    default: m.DisableNotificationsGuideModal,
  }))
);

export const ConnectionDiagnosticsModal = lazyWithRetry(() =>
  import('./ConnectionDiagnosticsModal').then((m) => ({
    default: m.ConnectionDiagnosticsModal,
  }))
);

export function SectionLoadingFallback({ label = 'جاري التحميل...' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="my-4 rounded-[24px] glass-tier-1 glass-specular-edge p-5 sm:p-6 space-y-4 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl glass-skeleton shrink-0" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-32 rounded-md glass-skeleton" />
            <div className="h-2.5 w-24 rounded-md glass-skeleton" />
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600 dark:text-[#C084FC]" strokeWidth={1.85} />
          <span>{label}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="h-20 rounded-2xl glass-skeleton" />
        <div className="h-20 rounded-2xl glass-skeleton" />
      </div>

      <div className="space-y-2.5">
        <div className="h-12 w-full rounded-xl glass-skeleton" />
        <div className="h-12 w-4/5 rounded-xl glass-skeleton" />
      </div>
    </div>
  );
}
