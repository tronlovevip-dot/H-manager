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
      className={`rounded-[24px] border border-amber-500/40 dark:border-amber-400/35 bg-white/95 dark:bg-[#0E1629]/95 shadow-sm ${
        compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-4'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`rounded-2xl flex items-center justify-center shrink-0 border ${
            compact ? 'w-10 h-10' : 'w-12 h-12'
          } ${
            isVerifying
              ? 'bg-sky-500/12 dark:bg-[#00E5FF]/15 border-sky-500/35 dark:border-[#00E5FF]/40 text-sky-700 dark:text-[#00E5FF]'
              : 'bg-amber-500/12 dark:bg-amber-500/18 border-amber-500/35 dark:border-amber-400/40 text-amber-700 dark:text-amber-300'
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
              className={`font-black text-slate-900 dark:text-white leading-snug ${
                compact ? 'text-sm' : 'text-base sm:text-lg'
              }`}
            >
              {lockPolicy.titleAr}
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-200">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{sectionLabelAr}</span>
            </span>
          </div>

          <p className="text-xs sm:text-[13px] text-slate-700 dark:text-[#B9C5DF] leading-relaxed">
            {lockPolicy.messageAr}
          </p>

          {lockPolicy.helperAr && (
            <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] leading-relaxed">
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
            className="w-full min-h-[48px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-[#00B8D4] dark:hover:bg-[#00E5FF] disabled:opacity-70 text-white dark:text-slate-950 text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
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
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] border border-slate-300/80 dark:border-white/[0.16] text-slate-900 dark:text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-amber-400"
          >
            <Wifi className="w-4 h-4 shrink-0" />
            <span>فتح إعدادات Wi-Fi</span>
          </button>
        )}
      </div>
    </section>
  );
}
