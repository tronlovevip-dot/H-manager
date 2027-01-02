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
      data-noir-scope="true"
      className="relative w-full rounded-2xl hud-glass-panel nn-surface-smoked px-2.5 py-2 flex items-center gap-2 overflow-hidden"
    >
      {/* Frosted Pearl Alert Badge */}
      <div className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300/70 dark:border-white/20 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-[#E2E8F0]">
        <Megaphone className="w-3.5 h-3.5 shrink-0 text-purple-700 dark:text-[#D8B4FE]" strokeWidth={1.85} />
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
        className="flex-1 min-w-0 text-right cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC] rounded-lg"
        title={fullText}
      >
        <div className="nitro-broadcast-marquee-viewport py-0.5">
          <div
            className="nitro-broadcast-marquee-track text-xs font-extrabold text-slate-900 dark:text-[#F6F8FC] gap-4"
            style={
              {
                '--ticker-duration': `${tickerDurationSeconds}s`,
              } as CSSProperties
            }
          >
            <span className="text-purple-700 dark:text-[#D8B4FE] font-black">
              {alert.title}:
            </span>
            <span className="text-slate-800 dark:text-[#D5DCE8] font-bold">
              {alert.body}
            </span>
          </div>
        </div>
      </button>

      {/* Remaining Duration Countdown */}
      <div
        data-testid="broadcast-ticker-countdown"
        className="shrink-0 inline-flex items-center gap-1 rounded-xl nn-header-chip px-2 py-1 text-[10px] font-extrabold text-slate-700 dark:text-[#D5DCE8] tabular-nums"
      >
        <Clock className="w-3 h-3 text-purple-600 dark:text-[#C084FC] shrink-0" />
        <span>{remainingLabel}</span>
      </div>

      {/* Dismiss Button */}
      {!previewMode && onDismiss && (
        <button
          type="button"
          data-testid="broadcast-ticker-dismiss-btn"
          aria-label="إخفاء الشريط المتحرك"
          onClick={() => onDismiss(alert.id)}
          className="shrink-0 w-7 h-7 rounded-xl nn-header-chip text-slate-600 dark:text-[#9AA3B5] inline-flex items-center justify-center cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
