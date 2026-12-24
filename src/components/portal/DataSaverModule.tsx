import { motion } from 'motion/react';
import { Shield, ShieldCheck } from 'lucide-react';
import { getGoogleUpdatesDisplayCopy } from '../../config/hotspotConfig';
import { AndroidBridge } from '../../utils/androidBridge';

interface DataSaverModuleProps {
  enabled: boolean;
  onToggle: (nextEnabled: boolean) => void;
}

export function DataSaverModule({ enabled, onToggle }: DataSaverModuleProps) {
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
    <div data-testid="data-saver-module" className="pt-1.5 flex justify-center">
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
        className={`hud-control-unit w-fit max-w-full min-h-[42px] rounded-2xl px-3 py-1.5 inline-flex items-center justify-center gap-2.5 cursor-pointer select-none text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
          enabled ? 'hud-control-unit-armed' : ''
        }`}
      >
        <span
          aria-hidden="true"
          className={`relative w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-200 ${
            enabled
              ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-500/70 dark:border-cyan-400/55 text-white dark:text-cyan-300'
              : 'bg-slate-100/90 dark:bg-white/[0.04] border-slate-300/70 dark:border-white/[0.10] text-slate-500 dark:text-slate-400'
          }`}
        >
          {enabled ? (
            <ShieldCheck className="w-4 h-4" strokeWidth={2} />
          ) : (
            <Shield className="w-4 h-4" strokeWidth={1.75} />
          )}
        </span>

        <div className="min-w-0 flex flex-col justify-center">
          <span
            className={`text-[11px] font-extrabold leading-tight whitespace-nowrap ${
              enabled
                ? 'text-violet-800 dark:text-white'
                : 'text-slate-800 dark:text-slate-100'
            }`}
          >
            {updatesCopy.titleAr}
          </span>
          <span
            data-testid="data-saver-state-label"
            className={`text-[9.5px] font-bold leading-tight whitespace-nowrap mt-0.5 ${
              enabled
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 dark:text-[#94A3B8]'
            }`}
          >
            {updatesCopy.stateLabelAr}
          </span>
        </div>

        {/* Compact Tactile Hardware Toggle Track */}
        <span
          aria-hidden="true"
          dir="ltr"
          className={`relative w-9 h-5 rounded-full border p-0.5 flex items-center shrink-0 transition-colors duration-200 ${
            enabled
              ? 'bg-violet-600 dark:bg-[#8B5CF6] border-violet-400/70 justify-end'
              : 'bg-slate-200/90 dark:bg-white/[0.08] border-slate-300/80 dark:border-white/[0.14] justify-start'
          }`}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className={`w-3.5 h-3.5 rounded-full shadow-sm ${
              enabled
                ? 'bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]'
                : 'bg-white dark:bg-slate-300'
            }`}
          />
        </span>
      </motion.button>
    </div>
  );
}
