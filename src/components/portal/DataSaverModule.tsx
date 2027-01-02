import { useState } from 'react';
import { motion } from 'motion/react';
import { Info, Shield, ShieldCheck } from 'lucide-react';
import { getGoogleUpdatesDisplayCopy } from '../../config/hotspotConfig';
import { AndroidBridge } from '../../utils/androidBridge';

interface DataSaverModuleProps {
  enabled: boolean;
  onToggle: (nextEnabled: boolean) => void;
}

export function DataSaverModule({ enabled, onToggle }: DataSaverModuleProps) {
  const [showInfo, setShowInfo] = useState(false);
  const updatesCopy = getGoogleUpdatesDisplayCopy(enabled);
  const localFirewallEnforced = enabled && AndroidBridge.isDataSaverVpnEnforced();
  const enforcementDetailAr = localFirewallEnforced
    ? `${updatesCopy.detailAr} (مُطبق عبر راوتر مايكروتك + حظر متجر Google Play بالجدار الناري المحلي)`
    : updatesCopy.detailAr;

  function handleToggle() {
    const next = !enabled;
    AndroidBridge.haptic(next ? 'success' : 'light');
    AndroidBridge.toggleDataSaverVpn(next);
    onToggle(next);
  }

  return (
    <div data-testid="data-saver-module" className="pt-2 flex flex-col items-center gap-2">
      <div className="flex items-center justify-center gap-1.5 max-w-full">
        <motion.button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={updatesCopy.titleAr}
          title={`${updatesCopy.titleAr} (${updatesCopy.stateLabelAr}) — ${enforcementDetailAr}`}
          whileTap={{ scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 460, damping: 28 }}
          onClick={handleToggle}
          data-testid="data-saver-toggle"
          className={`min-w-0 max-w-full min-h-[48px] rounded-2xl px-3.5 sm:px-4 py-2 inline-flex items-center justify-center gap-2.5 sm:gap-3 cursor-pointer select-none text-right transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
            enabled
              ? 'bg-[linear-gradient(145deg,#F3EFFF_0%,#E6DFF9_100%)] dark:bg-[linear-gradient(145deg,rgba(49,33,89,0.88)_0%,rgba(28,24,48,0.96)_100%)] border border-violet-500/45 dark:border-[#A855F7]/68 shadow-[-5px_-5px_12px_rgba(255,255,255,0.90),5px_6px_14px_rgba(124,58,237,0.20)] dark:shadow-[0_0_20px_-6px_rgba(139,92,246,0.52),inset_0_1px_0_rgba(255,255,255,0.16)]'
              : 'bg-[linear-gradient(145deg,#F6F9FD_0%,#E8EEF6_100%)] dark:bg-[linear-gradient(145deg,#252A38_0%,#1D212E_100%)] border border-white/75 dark:border-white/[0.055] shadow-[-5px_-5px_12px_rgba(255,255,255,0.94),5px_6px_14px_rgba(163,177,198,0.40)] dark:shadow-[-4px_-4px_10px_rgba(255,255,255,0.03),5px_6px_14px_rgba(6,8,14,0.82)]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`relative w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-all duration-200 ${
              enabled
                ? 'bg-[#7C3AED]/14 dark:bg-[#8B5CF6]/24 text-[#6D28D9] dark:text-[#C4B5FD] shadow-[inset_2px_2px_4px_rgba(109,40,217,0.14),inset_-2px_-2px_4px_rgba(255,255,255,0.65)] dark:shadow-[inset_2px_2px_5px_rgba(10,6,22,0.55)]'
                : 'bg-[#E6ECF4] dark:bg-[#151822] text-[#64748B] dark:text-[#9AA3B5] shadow-[inset_2px_2px_4px_rgba(163,177,198,0.45),inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(5,7,13,0.8)]'
            }`}
          >
            {enabled ? (
              <ShieldCheck className="w-4 h-4" strokeWidth={1.9} />
            ) : (
              <Shield className="w-4 h-4" strokeWidth={1.7} />
            )}
          </span>

          <div className="min-w-0 flex flex-col justify-center">
            <span className="text-xs font-extrabold leading-tight truncate text-[#1E2433] dark:text-[#F6F8FC]">
              {updatesCopy.titleAr}
            </span>
            <span
              data-testid="data-saver-state-label"
              className={`text-[11px] font-bold leading-tight truncate mt-0.5 ${
                enabled
                  ? 'text-[#6D28D9] dark:text-[#C4B5FD]'
                  : 'text-[#64748B] dark:text-[#9AA3B5]'
              }`}
            >
              {updatesCopy.stateLabelAr}
            </span>
          </div>

          {/* Tactile Ceramic / Obsidian Neumorphic Toggle Switch */}
          <span
            aria-hidden="true"
            dir="ltr"
            className={`glass-switch-track scale-90 shrink-0 ${
              enabled ? 'glass-switch-track-on' : ''
            }`}
          >
            <span className="glass-switch-thumb" />
          </span>
        </motion.button>

        <button
          type="button"
          data-testid="data-saver-info-btn"
          aria-expanded={showInfo}
          aria-label="تفاصيل حظر تحديثات جوجل"
          onClick={() => {
            AndroidBridge.haptic('light');
            setShowInfo((prev) => !prev);
          }}
          className="min-w-[46px] min-h-[46px] rounded-2xl nn-header-chip inline-flex items-center justify-center text-[#64748B] dark:text-[#9AA3B5] hover:text-[#7C3AED] dark:hover:text-[#C4B5FD] shrink-0 cursor-pointer"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>

      {showInfo && (
        <div
          data-testid="data-saver-info-panel"
          className="max-w-sm w-full rounded-2xl bg-[#E6ECF4] dark:bg-[#151822] shadow-[var(--neu-inset-sm)] border border-white/55 dark:border-white/[0.04] px-4 py-3 text-xs text-[#334155] dark:text-[#CBD5E1] leading-relaxed text-center"
        >
          {enforcementDetailAr}
        </div>
      )}
    </div>
  );
}
