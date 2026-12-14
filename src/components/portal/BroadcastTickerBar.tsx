import { useEffect, useState, type CSSProperties } from 'react';
import { Clock, Megaphone, X } from 'lucide-react';
import {
  formatBroadcastRemainingTimeAr,
  isBroadcastAlertActive,
  type ActiveBroadcastBannerRecord,
} from '../../utils/pushNotificationsLogic';
import type { PortalSubRoute } from '../../types/nitroFeatures';

interface BroadcastTickerBarProps {
  alert: ActiveBroadcastBannerRecord | null;
  onNavigateRoute?: (route: PortalSubRoute) => void;
  onDismiss?: (broadcastId: string) => void;
  previewMode?: boolean;
}

export function BroadcastTickerBar({
  alert,
  onNavigateRoute,
  onDismiss,
  previewMode = false,
}: BroadcastTickerBarProps) {
  const [nowMillis, setNowMillis] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!alert) return;
    setNowMillis(Date.now());
    const interval = window.setInterval(() => {
      setNowMillis(Date.now());
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [alert?.id, alert?.expiresAtMillis]);

  if (!alert) return null;
  if (!previewMode && !isBroadcastAlertActive(alert, nowMillis)) {
    return null;
  }

  const remainingLabel = formatBroadcastRemainingTimeAr(
    alert.expiresAtMillis,
    nowMillis
  );
  const fullText = `${alert.title} — ${alert.body}`;
  const tickerDurationSeconds = Math.max(
    14,
    Math.min(34, Math.round(fullText.length * 0.24))
  );

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={previewMode ? 'broadcast-ticker-preview' : 'broadcast-marquee-ticker'}
      className="w-full rounded-2xl border border-amber-500/45 dark:border-[#00E5FF]/40 bg-gradient-to-l from-amber-500/14 via-sky-500/10 to-violet-500/12 dark:from-[#0E1832]/92 dark:via-[#121D3D]/90 dark:to-[#18153B]/92 backdrop-blur-xl px-2.5 py-2 shadow-[0_10px_28px_-14px_rgba(14,165,233,0.45)] flex items-center gap-2 overflow-hidden"
    >
      {/* Badge */}
      <div className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 dark:bg-[#00E5FF]/18 border border-amber-500/45 dark:border-[#00E5FF]/45 px-2.5 py-1 text-[10.5px] font-black text-amber-800 dark:text-[#00E5FF]">
        <Megaphone className="w-3.5 h-3.5 shrink-0 animate-pulse" />
        <span>تنبيه</span>
      </div>

      {/* Animated Marquee Viewport */}
      <button
        type="button"
        onClick={() => {
          if (!previewMode && onNavigateRoute && alert.targetRoute) {
            onNavigateRoute(alert.targetRoute);
          }
        }}
        className="flex-1 min-w-0 text-right cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF] rounded-lg"
        title={fullText}
      >
        <div className="nitro-broadcast-marquee-viewport py-0.5">
          <div
            className="nitro-broadcast-marquee-track text-xs font-extrabold text-slate-900 dark:text-white gap-4"
            style={
              {
                '--ticker-duration': `${tickerDurationSeconds}s`,
              } as CSSProperties
            }
          >
            <span className="text-amber-800 dark:text-[#00E5FF] font-black">
              {alert.title}:
            </span>
            <span className="text-slate-800 dark:text-slate-100 font-bold">
              {alert.body}
            </span>
          </div>
        </div>
      </button>

      {/* Remaining Duration Countdown */}
      <div
        data-testid="broadcast-ticker-countdown"
        className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-white/80 dark:bg-white/[0.07] border border-slate-200/80 dark:border-white/[0.12] px-2 py-1 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums"
      >
        <Clock className="w-3 h-3 text-sky-600 dark:text-[#00E5FF] shrink-0" />
        <span>{remainingLabel}</span>
      </div>

      {/* Dismiss Button */}
      {!previewMode && onDismiss && (
        <button
          type="button"
          data-testid="broadcast-ticker-dismiss-btn"
          aria-label="إخفاء الشريط المتحرك"
          onClick={() => onDismiss(alert.id)}
          className="shrink-0 w-7 h-7 rounded-xl bg-slate-200/70 hover:bg-slate-300/80 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
