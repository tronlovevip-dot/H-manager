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
          className={`glass-tier-1 glass-specular-edge glass-interactive min-w-0 max-w-full min-h-[44px] rounded-2xl px-3 sm:px-3.5 py-2 inline-flex items-center justify-center gap-2.5 sm:gap-3 cursor-pointer select-none text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F3FF] ${
            enabled ? 'glass-accent-cyan shadow-[0_8px_22px_-10px_rgba(0,243,255,0.38)]' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className={`relative w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-200 ${
              enabled
                ? 'bg-[#00F3FF]/12 border-[#00F3FF]/30 text-sky-700 dark:text-[#00F3FF]'
                : 'bg-slate-100/75 dark:bg-white/[0.035] border-slate-300/40 dark:border-white/[0.08] text-slate-500 dark:text-[#9AA3B5]'
            }`}
          >
            {enabled ? (
              <ShieldCheck className="w-4 h-4" strokeWidth={1.85} />
            ) : (
              <Shield className="w-4 h-4" strokeWidth={1.65} />
            )}
          </span>

          <div className="min-w-0 flex flex-col justify-center">
            <span className="text-[11px] font-extrabold leading-tight truncate text-slate-900 dark:text-[#F6F8FC]">
              {updatesCopy.titleAr}
            </span>
            <span
              data-testid="data-saver-state-label"
              className={`text-[9.5px] font-bold leading-tight truncate mt-0.5 ${
                enabled
                  ? 'text-emerald-700 dark:text-[#2FE3A7]'
                  : 'text-slate-500 dark:text-[#9AA3B5]'
              }`}
            >
              {updatesCopy.stateLabelAr}
            </span>
          </div>

          {/* Precision Obsidian Liquid Glass Toggle Switch */}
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
          className="w-10 h-10 rounded-xl nn-header-chip inline-flex items-center justify-center text-slate-500 dark:text-[#9AA3B5] hover:text-sky-600 dark:hover:text-[#00D9F5] shrink-0 cursor-pointer"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>

      {showInfo && (
        <div
          data-testid="data-saver-info-panel"
          className="max-w-sm w-full rounded-xl nn-surface-midnight border border-sky-500/25 dark:border-[#00D9F5]/20 px-3 py-2 text-[10.5px] text-slate-700 dark:text-[#CBD5E1] leading-relaxed text-center"
        >
          {enforcementDetailAr}
        </div>
      )}
    </div>
  );
}
