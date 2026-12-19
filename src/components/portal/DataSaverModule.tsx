import { motion } from 'motion/react';
import { getGoogleUpdatesDisplayCopy } from '../../config/hotspotConfig';
import { AndroidBridge } from '../../utils/androidBridge';

interface DataSaverModuleProps {
  enabled: boolean;
  onToggle: (nextEnabled: boolean) => void;
}

export function DataSaverModule({ enabled, onToggle }: DataSaverModuleProps) {
  const updatesCopy = getGoogleUpdatesDisplayCopy(enabled);

  function handleToggle() {
    const next = !enabled;
    AndroidBridge.haptic(next ? 'success' : 'light');
    AndroidBridge.toggleDataSaverVpn(next);
    onToggle(next);
  }

  return (
    <div data-testid="data-saver-module" className="pt-2">
      <motion.button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={updatesCopy.titleAr}
        title={`${updatesCopy.titleAr} (${updatesCopy.stateLabelAr})`}
        whileTap={{ scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
        onClick={handleToggle}
        data-testid="data-saver-toggle"
        className={`hud-control-unit w-full min-h-[56px] rounded-[20px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer select-none text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
          enabled ? 'hud-control-unit-armed' : ''
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            aria-hidden="true"
            className={`relative w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-200 ${
              enabled
                ? 'bg-gradient-to-br from-[#6D28D9] via-[#7C3AED] to-[#4F46E5] border-violet-300/80 dark:border-[#E9D5FF]/65 shadow-[0_8px_20px_-6px_rgba(109,40,217,0.5)]'
                : 'bg-slate-100/90 dark:bg-white/[0.04] border-indigo-500/18 dark:border-white/[0.10]'
            }`}
          >
            <svg viewBox="0 0 40 40" className="w-6 h-6 overflow-visible">
              <path
                d="M 20 5 A 15 15 0 0 1 33.8 14.2"
                fill="none"
                stroke={enabled ? '#E9D5FF' : '#64748B'}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <polyline
                points="30.5,14.8 34.2,14.8 34.5,11.1"
                fill="none"
                stroke={enabled ? '#E9D5FF' : '#64748B'}
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 20 35 A 15 15 0 0 1 6.2 25.8"
                fill="none"
                stroke={enabled ? '#93C5FD' : '#64748B'}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <polyline
                points="9.5,25.2 5.8,25.2 5.5,28.9"
                fill="none"
                stroke={enabled ? '#93C5FD' : '#64748B'}
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 25.6 16.2 A 6.8 6.8 0 1 0 26.5 22.4 L 26.8 20.1 L 20.4 20.1"
                fill="none"
                stroke={enabled ? '#FFFFFF' : '#64748B'}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <line
                x1="8.5"
                y1="31.5"
                x2="31.5"
                y2="8.5"
                stroke={enabled ? '#FB7185' : '#64748B'}
                strokeWidth={enabled ? '2.8' : '2'}
                strokeLinecap="round"
                opacity={enabled ? '1' : '0.6'}
              />
            </svg>
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-extrabold leading-snug flex-wrap">
              <span
                className={
                  enabled
                    ? 'text-violet-800 dark:text-white'
                    : 'text-slate-800 dark:text-slate-100'
                }
              >
                {updatesCopy.titleAr}
              </span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                ·
              </span>
              <span
                data-testid="data-saver-state-label"
                className={`text-[11px] font-bold ${
                  enabled
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 dark:text-[#94A3B8]'
                }`}
              >
                {updatesCopy.stateLabelAr}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-slate-600 dark:text-[#9CA8C7] line-clamp-2 sm:truncate mt-0.5">
              {updatesCopy.detailAr}
            </p>
          </div>
        </div>

        {/* Tactile Hardware Toggle Track */}
        <span
          aria-hidden="true"
          dir="ltr"
          className={`relative w-11 h-6 rounded-full border p-0.5 flex items-center shrink-0 transition-colors duration-200 ${
            enabled
              ? 'bg-violet-600 dark:bg-[#8B5CF6] border-violet-400/70 justify-end'
              : 'bg-slate-200/90 dark:bg-white/[0.08] border-slate-300/80 dark:border-white/[0.14] justify-start'
          }`}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className={`w-4.5 h-4.5 rounded-full shadow-sm ${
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
