import { Loader2, Lock, RefreshCw, ShieldAlert, Wifi } from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import type { NitroSectionLockPolicy } from '../../utils/networkGuardLogic';

interface NitroNetworkSectionLockCardProps {
  sectionLabelAr: string;
  lockPolicy: NitroSectionLockPolicy;
  isRechecking: boolean;
  onRecheck: () => void;
  onOpenWifiSettings: () => void;
  compact?: boolean;
  testId?: string;
}

/**
 * Reusable Arabic RTL lock panel shown when a customer tries to open or use
 * any of the 4 NITRO-network-only sections while disconnected from NITRO Wi-Fi.
 */
export function NitroNetworkSectionLockCard({
  sectionLabelAr,
  lockPolicy,
  isRechecking,
  onRecheck,
  onOpenWifiSettings,
  compact = false,
  testId = 'nitro-network-section-lock',
}: NitroNetworkSectionLockCardProps) {
  const isVerifying = lockPolicy.isVerifying || isRechecking;

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid={testId}
      dir="rtl"
      className={`relative overflow-hidden rounded-[24px] nn-surface-floating border border-amber-500/35 dark:border-[#D4B274]/30 ${
        compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-4'
      }`}
    >
      <div className="nn-hairline-top-gold" />
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`rounded-2xl flex items-center justify-center shrink-0 border ${
            compact ? 'w-10 h-10' : 'w-12 h-12'
          } ${
            isVerifying
              ? 'bg-purple-500/12 dark:bg-[#C084FC]/14 border-purple-500/35 dark:border-[#C084FC]/35 text-purple-700 dark:text-[#C084FC]'
              : 'bg-amber-500/12 dark:bg-[#D4B274]/14 border-amber-500/35 dark:border-[#D4B274]/35 text-amber-700 dark:text-[#EAD2A2]'
          }`}
        >
          {isVerifying ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Lock className="w-5 h-5" />
          )}
        </span>

        <div className="min-w-0 space-y-1 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              className={`font-black text-slate-900 dark:text-[#F4F7FB] leading-snug ${
                compact ? 'text-sm' : 'text-base sm:text-lg'
              }`}
            >
              {lockPolicy.titleAr}
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-[#EAD2A2]">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{sectionLabelAr}</span>
            </span>
          </div>

          <p className="text-xs sm:text-[13px] text-slate-700 dark:text-[#B8C4D8] leading-relaxed">
            {lockPolicy.messageAr}
          </p>

          {lockPolicy.helperAr && (
            <p className="text-[11px] text-slate-500 dark:text-[#8E9BB0] leading-relaxed">
              {lockPolicy.helperAr}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        {lockPolicy.showRecheckButton && (
          <button
            type="button"
            disabled={isRechecking}
            data-testid={`${testId}-recheck-btn`}
            onClick={() => {
              AndroidBridge.haptic('light');
              onRecheck();
            }}
            className="w-full min-h-[48px] px-4 rounded-xl nn-btn-primary disabled:opacity-70 text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC]"
          >
            {isRechecking ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-4 h-4 shrink-0" />
            )}
            <span>{isRechecking ? 'جاري الفحص...' : 'إعادة الفحص الآن'}</span>
          </button>
        )}

        {lockPolicy.showWifiSettingsButton && (
          <button
            type="button"
            data-testid={`${testId}-wifi-btn`}
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenWifiSettings();
            }}
            className="w-full min-h-[48px] px-4 rounded-xl nn-btn-secondary text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-[#D4B274]"
          >
            <Wifi className="w-4 h-4 shrink-0" />
            <span>فتح إعدادات Wi-Fi</span>
          </button>
        )}
      </div>
    </section>
  );
}
