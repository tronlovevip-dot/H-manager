import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  LocateFixed,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AndroidBridge } from '../utils/androidBridge';
import {
  getNetworkGuardPresentation,
  NETWORK_GUARD_STATE_EVENT_NAME,
  type NetworkGuardSnapshot,
} from '../utils/networkGuardLogic';
import type { ThemeMode } from '../utils/themeMode';

interface NitroNetworkGuardGateProps {
  children: ReactNode;
  themeMode: ThemeMode;
}

function readInitialGuardSnapshot(): NetworkGuardSnapshot {
  return AndroidBridge.getNetworkGuardState();
}

export function NitroNetworkGuardGate({
  children,
  themeMode,
}: NitroNetworkGuardGateProps) {
  const [snapshot, setSnapshot] = useState<NetworkGuardSnapshot>(
    readInitialGuardSnapshot
  );
  const [isRechecking, setIsRechecking] = useState(false);
  const [recheckFeedbackAr, setRecheckFeedbackAr] = useState<string | null>(null);
  const [isUnlockTransition, setIsUnlockTransition] = useState(false);

  const wasBlockedRef = useRef<boolean>(!snapshot.authorized);
  const unlockTimerRef = useRef<number | null>(null);
  const recheckTimerRef = useRef<number | null>(null);

  const applyIncomingSnapshot = useCallback((next: NetworkGuardSnapshot) => {
    setSnapshot(next);
    if (next.authorized) {
      setRecheckFeedbackAr(null);
      if (wasBlockedRef.current) {
        wasBlockedRef.current = false;
        setIsUnlockTransition(true);
        if (unlockTimerRef.current !== null) {
          window.clearTimeout(unlockTimerRef.current);
        }
        AndroidBridge.haptic('success');
        unlockTimerRef.current = window.setTimeout(() => {
          setIsUnlockTransition(false);
          unlockTimerRef.current = null;
        }, 340);
      }
    } else {
      wasBlockedRef.current = true;
      setIsUnlockTransition(false);
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleNativeGuardEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail;
      if (detail && typeof detail === 'object') {
        const parsed = AndroidBridge.parseNetworkGuardSnapshotJson(
          JSON.stringify(detail)
        );
        applyIncomingSnapshot(parsed);
      } else {
        applyIncomingSnapshot(AndroidBridge.getNetworkGuardState());
      }
    };

    const handleSystemRefreshEvent = () => {
      applyIncomingSnapshot(AndroidBridge.getNetworkGuardState());
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        applyIncomingSnapshot(AndroidBridge.getNetworkGuardState());
      }
    };

    window.addEventListener(NETWORK_GUARD_STATE_EVENT_NAME, handleNativeGuardEvent);
    window.addEventListener('nitro:app-resume', handleSystemRefreshEvent);
    window.addEventListener('nitro:wifi-change', handleSystemRefreshEvent);
    window.addEventListener('online', handleSystemRefreshEvent);
    window.addEventListener('offline', handleSystemRefreshEvent);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Sync once immediately after mount to catch any bridge update before listener attached
    applyIncomingSnapshot(AndroidBridge.getNetworkGuardState());

    return () => {
      window.removeEventListener(
        NETWORK_GUARD_STATE_EVENT_NAME,
        handleNativeGuardEvent
      );
      window.removeEventListener('nitro:app-resume', handleSystemRefreshEvent);
      window.removeEventListener('nitro:wifi-change', handleSystemRefreshEvent);
      window.removeEventListener('online', handleSystemRefreshEvent);
      window.removeEventListener('offline', handleSystemRefreshEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
      }
      if (recheckTimerRef.current !== null) {
        window.clearTimeout(recheckTimerRef.current);
      }
    };
  }, [applyIncomingSnapshot]);

  // Block hardware back bypass via custom event when locked
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (snapshot.authorized && !isUnlockTransition) return;

    const handleAndroidBack = (ev: Event) => {
      ev.preventDefault();
    };
    window.addEventListener('nitro:android-back', handleAndroidBack);
    return () => window.removeEventListener('nitro:android-back', handleAndroidBack);
  }, [snapshot.authorized, isUnlockTransition]);

  const handlePrimaryAction = useCallback(() => {
    const presentation = getNetworkGuardPresentation(snapshot);
    AndroidBridge.haptic('medium');
    setRecheckFeedbackAr(null);

    if (presentation.primaryAction === 'OPEN_WIFI_SETTINGS') {
      const opened = AndroidBridge.openWifiSettings();
      if (!opened) {
        setRecheckFeedbackAr(
          'يرجى فتح إعدادات Wi-Fi من شريط النظام والاتصال بشبكة NITRO ثم الضغط على إعادة التحقق.'
        );
      }
      return;
    }

    if (presentation.primaryAction === 'REQUEST_LOCATION_PERMISSION') {
      const triggered = AndroidBridge.requestWifiLocationPermission();
      if (!triggered) {
        AndroidBridge.openAppSystemSettings();
      }
      return;
    }

    if (presentation.primaryAction === 'OPEN_LOCATION_SETTINGS') {
      const opened = AndroidBridge.openLocationSettings();
      if (!opened) {
        setRecheckFeedbackAr(
          'يرجى تفعيل زر الموقع (Location) من شريط الاختصارات ثم العودة للتطبيق.'
        );
      }
    }
  }, [snapshot]);

  const handleRecheck = useCallback(() => {
    AndroidBridge.haptic('light');
    setIsRechecking(true);
    setRecheckFeedbackAr(null);

    const refreshed = AndroidBridge.recheckNetworkGuard();
    applyIncomingSnapshot(refreshed);

    if (recheckTimerRef.current !== null) {
      window.clearTimeout(recheckTimerRef.current);
    }

    recheckTimerRef.current = window.setTimeout(() => {
      setIsRechecking(false);
      if (!refreshed.authorized) {
        AndroidBridge.haptic('error');
        if (refreshed.status === 'UNSUPPORTED_BROWSER') {
          setRecheckFeedbackAr(
            'ما زلت داخل متصفح ويب — افتح تطبيق NITRO على Android للتحقق الفعلي من شبكة Wi-Fi.'
          );
        } else if (refreshed.status === 'LOCATION_PERMISSION_REQUIRED') {
          setRecheckFeedbackAr(
            'لم تُمنح صلاحية الموقع الدقيق بعد — اضغط على «منح صلاحية قراءة الشبكة».'
          );
        } else if (refreshed.status === 'LOCATION_SERVICES_DISABLED') {
          setRecheckFeedbackAr(
            'خدمة الموقع في النظام ما زالت متوقفة — يرجى تفعيلها أولاً.'
          );
        } else if (refreshed.status === 'UNAUTHORIZED_NETWORK' && refreshed.ssid) {
          setRecheckFeedbackAr(
            `ما زال الهاتف متصلاً بشبكة أخرى (${refreshed.ssid}) — انتقل إلى شبكة NITRO Wi-Fi.`
          );
        } else {
          setRecheckFeedbackAr(
            'لم يتم رصد اتصال بشبكة NITRO Wi-Fi بعد — يرجى الاتصال بالشبكة ثم المحاولة مجدداً.'
          );
        }
      }
      recheckTimerRef.current = null;
    }, 320);
  }, [applyIncomingSnapshot]);

  // Fail-closed root enforcement: ONLY mount children when genuinely authorized
  if (snapshot.authorized && !isUnlockTransition) {
    return <>{children}</>;
  }

  const presentation = getNetworkGuardPresentation(snapshot);
  const isDark = themeMode === 'dark';

  const tonePalette = {
    rose: {
      dot: 'bg-rose-500',
      text: isDark ? 'text-rose-300' : 'text-rose-700',
      ringStroke: isDark ? 'rgba(244, 63, 94, 0.34)' : 'rgba(225, 29, 72, 0.28)',
      glow: isDark
        ? 'radial-gradient(circle, rgba(244, 63, 94, 0.22) 0%, rgba(124, 58, 237, 0.14) 48%, transparent 74%)'
        : 'radial-gradient(circle, rgba(225, 29, 72, 0.14) 0%, rgba(109, 40, 217, 0.08) 50%, transparent 74%)',
      emblemBg: isDark
        ? 'bg-rose-500/12 border-rose-400/30 text-rose-300'
        : 'bg-rose-50 border-rose-200 text-rose-600',
    },
    amber: {
      dot: 'bg-amber-500',
      text: isDark ? 'text-amber-300' : 'text-amber-700',
      ringStroke: isDark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(217, 119, 6, 0.28)',
      glow: isDark
        ? 'radial-gradient(circle, rgba(251, 191, 36, 0.20) 0%, rgba(0, 229, 255, 0.10) 50%, transparent 74%)'
        : 'radial-gradient(circle, rgba(217, 119, 6, 0.14) 0%, rgba(2, 132, 199, 0.08) 50%, transparent 74%)',
      emblemBg: isDark
        ? 'bg-amber-500/12 border-amber-400/30 text-amber-300'
        : 'bg-amber-50 border-amber-200 text-amber-700',
    },
    cyan: {
      dot: 'bg-cyan-400',
      text: isDark ? 'text-cyan-300' : 'text-sky-700',
      ringStroke: isDark ? 'rgba(0, 229, 255, 0.36)' : 'rgba(2, 132, 199, 0.28)',
      glow: isDark
        ? 'radial-gradient(circle, rgba(0, 229, 255, 0.22) 0%, rgba(167, 139, 250, 0.14) 50%, transparent 74%)'
        : 'radial-gradient(circle, rgba(2, 132, 199, 0.15) 0%, rgba(109, 40, 217, 0.08) 50%, transparent 74%)',
      emblemBg: isDark
        ? 'bg-cyan-500/12 border-cyan-400/30 text-cyan-300'
        : 'bg-sky-50 border-sky-200 text-sky-700',
    },
    emerald: {
      dot: 'bg-emerald-500',
      text: isDark ? 'text-emerald-300' : 'text-emerald-700',
      ringStroke: isDark ? 'rgba(52, 211, 153, 0.42)' : 'rgba(5, 150, 105, 0.30)',
      glow: isDark
        ? 'radial-gradient(circle, rgba(52, 211, 153, 0.26) 0%, rgba(0, 229, 255, 0.14) 52%, transparent 74%)'
        : 'radial-gradient(circle, rgba(5, 150, 105, 0.16) 0%, rgba(2, 132, 199, 0.08) 52%, transparent 74%)',
      emblemBg: isDark
        ? 'bg-emerald-500/14 border-emerald-400/35 text-emerald-300'
        : 'bg-emerald-50 border-emerald-200 text-emerald-700',
    },
  }[presentation.tone];

  const renderEmblemIcon = () => {
    if (snapshot.status === 'AUTHORIZED') {
      return <ShieldCheck className="w-9 h-9" strokeWidth={1.85} />;
    }
    if (snapshot.status === 'LOCATION_PERMISSION_REQUIRED' || snapshot.status === 'LOCATION_SERVICES_DISABLED') {
      return <LocateFixed className="w-9 h-9" strokeWidth={1.85} />;
    }
    if (snapshot.status === 'UNSUPPORTED_BROWSER') {
      return <Smartphone className="w-9 h-9" strokeWidth={1.85} />;
    }
    if (snapshot.status === 'VERIFYING') {
      return <Wifi className="w-9 h-9" strokeWidth={1.85} />;
    }
    return <WifiOff className="w-9 h-9" strokeWidth={1.85} />;
  };

  return (
    <div
      data-testid="nitro-network-guard-gate"
      data-guard-status={snapshot.status}
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nitro-network-guard-title"
      className={`fixed inset-0 z-[110] min-h-dvh w-full overflow-y-auto flex flex-col justify-between transition-opacity duration-300 ${
        isDark
          ? 'bg-[#050712] text-slate-50'
          : 'bg-[#F3F5FC] text-[#0F1326]'
      } ${isUnlockTransition ? 'opacity-95' : 'opacity-100'}`}
      style={{
        paddingTop: 'max(var(--nitro-safe-top, 0px), 20px)',
        paddingBottom: 'max(var(--nitro-safe-bottom, 0px), 24px)',
        paddingLeft: 'max(var(--nitro-safe-left, 0px), 16px)',
        paddingRight: 'max(var(--nitro-safe-right, 0px), 16px)',
      }}
    >
      {/* Ambient architectural lighting (GPU-lightweight radial washes) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-28 left-1/2 -translate-x-1/2 w-[36rem] h-[22rem] rounded-full opacity-90"
          style={{
            background: isDark
              ? 'radial-gradient(ellipse at center, rgba(109, 40, 217, 0.24) 0%, rgba(0, 229, 255, 0.10) 45%, transparent 74%)'
              : 'radial-gradient(ellipse at center, rgba(109, 40, 217, 0.13) 0%, rgba(2, 132, 199, 0.08) 48%, transparent 74%)',
          }}
        />
        <div
          className="absolute bottom-[-8rem] right-[-6rem] w-[26rem] h-[20rem] rounded-full opacity-75"
          style={{
            background: isDark
              ? 'radial-gradient(ellipse at center, rgba(0, 229, 255, 0.12) 0%, transparent 72%)'
              : 'radial-gradient(ellipse at center, rgba(79, 70, 229, 0.09) 0%, transparent 72%)',
          }}
        />
      </div>

      {/* Top Brand Header */}
      <header className="relative z-10 w-full max-w-md mx-auto flex items-center justify-between pt-1 pb-4">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
              isDark
                ? 'bg-white/[0.04] border-white/10'
                : 'bg-white/90 border-indigo-200/70 shadow-sm'
            }`}
          >
            <img
              src="./assets/aistudio/Picsart_26-12-13_08-52-25-789_8c3758ef.png"
              alt="NITRO"
              className="w-7 h-7 object-contain"
              loading="eager"
              decoding="async"
            />
          </div>
          <div className="flex flex-col items-start leading-tight text-right">
            <span
              dir="ltr"
              className="text-sm font-extrabold tracking-wide"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              NITRO Hotspot
            </span>
            <span
              dir="ltr"
              className={`text-[11px] font-medium tracking-wider uppercase ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              Network Guard
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold">
          <span
            className={`w-2 h-2 rounded-full ${tonePalette.dot} ${
              snapshot.status !== 'AUTHORIZED' ? 'animate-pulse' : ''
            }`}
          />
          <span className={tonePalette.text}>
            {snapshot.authorized ? 'متصل بشبكة NITRO' : 'الوصول مقيد'}
          </span>
        </div>
      </header>

      {/* Center Stage */}
      <main className="relative z-10 w-full max-w-md mx-auto my-auto py-3">
        <section
          className={`rounded-3xl p-6 sm:p-7 border transition-colors ${
            isDark
              ? 'bg-[#0C1021]/88 border-white/10 shadow-[0_24px_64px_-22px_rgba(0,0,0,0.88)]'
              : 'bg-white/92 border-indigo-200/70 shadow-[0_22px_50px_-22px_rgba(15,23,42,0.16)]'
          }`}
          style={{
            WebkitBackdropFilter: 'blur(18px)',
            backdropFilter: 'blur(18px)',
          }}
        >
          {/* Bespoke Vector Signal & Guard Emblem */}
          <div className="relative mx-auto mb-6 w-32 h-32 flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full nitro-guard-pulse"
              style={{ background: tonePalette.glow }}
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 128 128"
              className="absolute inset-0 w-full h-full nitro-guard-orbit"
              fill="none"
            >
              <circle
                cx="64"
                cy="64"
                r="58"
                stroke={tonePalette.ringStroke}
                strokeWidth="1.25"
                strokeDasharray="10 8 4 8"
              />
              <circle
                cx="64"
                cy="6"
                r="2.75"
                fill={
                  presentation.tone === 'emerald'
                    ? '#34D399'
                    : presentation.tone === 'amber'
                      ? '#FBBF24'
                      : presentation.tone === 'cyan'
                        ? '#00E5FF'
                        : '#F43F5E'
                }
              />
            </svg>
            <svg
              aria-hidden="true"
              viewBox="0 0 128 128"
              className="absolute inset-0 w-full h-full"
              fill="none"
            >
              <circle
                cx="64"
                cy="64"
                r="45"
                stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(99,102,241,0.14)'}
                strokeWidth="1"
              />
            </svg>
            <div
              className={`relative z-10 w-[4.75rem] h-[4.75rem] rounded-2xl border flex items-center justify-center ${tonePalette.emblemBg}`}
            >
              {renderEmblemIcon()}
            </div>
          </div>

          {/* Unboxed status kicker */}
          <div className="flex items-center justify-center gap-2 text-xs font-semibold mb-2.5">
            <span className={`w-1.5 h-1.5 rounded-full ${tonePalette.dot}`} />
            <span className={tonePalette.text}>{presentation.statusLabelAr}</span>
          </div>

          {/* Primary Headline */}
          <h1
            id="nitro-network-guard-title"
            className="text-center text-2xl sm:text-[1.65rem] font-extrabold leading-snug mb-3"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {presentation.titleAr}
          </h1>

          {/* Exact Clear User Message */}
          <p
            className={`text-center text-[0.95rem] leading-relaxed mb-6 ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            {presentation.messageAr}
          </p>

          {/* Live Network Telemetry Readout (clean hairline surface, zero pill clutter) */}
          <div
            className={`rounded-2xl px-4 py-3.5 mb-6 border ${
              isDark
                ? 'bg-white/[0.03] border-white/[0.08]'
                : 'bg-slate-50/90 border-indigo-100'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className={`text-xs font-medium shrink-0 ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {presentation.networkReadoutLabelAr}
              </span>
              <span
                data-testid="network-guard-ssid-readout"
                dir={presentation.networkReadoutIsLtr ? 'ltr' : 'rtl'}
                className={`text-sm font-bold truncate max-w-[62%] ${
                  isDark ? 'text-slate-100' : 'text-slate-900'
                }`}
                style={
                  presentation.networkReadoutIsLtr
                    ? { fontFamily: 'var(--font-mono)' }
                    : undefined
                }
              >
                {presentation.networkReadoutValue}
              </span>
            </div>

            {snapshot.status === 'UNAUTHORIZED_NETWORK' && (
              <div
                className={`mt-2.5 pt-2.5 border-t flex items-center justify-between gap-3 text-xs ${
                  isDark
                    ? 'border-white/[0.06] text-slate-400'
                    : 'border-indigo-100/80 text-slate-500'
                }`}
              >
                <span>الشبكات المعتمدة</span>
                <span
                  className={`font-semibold ${
                    isDark ? 'text-cyan-300' : 'text-indigo-700'
                  }`}
                >
                  NITRO · نيترو
                </span>
              </div>
            )}

            {snapshot.status === 'AUTHORIZED' && snapshot.gatewayIp && (
              <div
                className={`mt-2.5 pt-2.5 border-t flex items-center justify-between gap-3 text-xs ${
                  isDark
                    ? 'border-white/[0.06] text-slate-400'
                    : 'border-indigo-100/80 text-slate-500'
                }`}
              >
                <span>بوابة الشبكة</span>
                <span
                  dir="ltr"
                  className="font-semibold tabular-nums text-emerald-400"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {snapshot.gatewayIp}
                </span>
              </div>
            )}
          </div>

          {/* Recheck feedback message */}
          {recheckFeedbackAr && (
            <div
              role="status"
              aria-live="polite"
              className={`mb-4 rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start gap-2.5 border ${
                isDark
                  ? 'bg-rose-500/10 border-rose-400/25 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{recheckFeedbackAr}</span>
            </div>
          )}

          {/* Contextual Action Stack (touch targets >= 48px) */}
          <div className="flex flex-col gap-3">
            {presentation.primaryAction !== 'NONE' &&
              presentation.primaryActionLabelAr && (
                <button
                  type="button"
                  data-testid="network-guard-primary-action"
                  onClick={handlePrimaryAction}
                  className="arch-cta w-full min-h-[52px] px-5 py-3 rounded-2xl font-bold text-[0.95rem] flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  {presentation.primaryAction === 'OPEN_WIFI_SETTINGS' && (
                    <Wifi className="w-5 h-5" />
                  )}
                  {(presentation.primaryAction === 'REQUEST_LOCATION_PERMISSION' ||
                    presentation.primaryAction === 'OPEN_LOCATION_SETTINGS') && (
                    <LocateFixed className="w-5 h-5" />
                  )}
                  <span>{presentation.primaryActionLabelAr}</span>
                </button>
              )}

            {presentation.showRecheckButton && (
              <button
                type="button"
                data-testid="network-guard-recheck-btn"
                onClick={handleRecheck}
                disabled={isRechecking}
                className={`w-full min-h-[48px] px-5 py-3 rounded-2xl font-bold text-sm border flex items-center justify-center gap-2.5 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-70 ${
                  presentation.primaryAction === 'NONE'
                    ? 'arch-cta border-transparent'
                    : isDark
                      ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/12 text-slate-100'
                      : 'bg-white hover:bg-slate-50 border-indigo-200/80 text-slate-800'
                }`}
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRechecking ? 'animate-spin' : ''}`}
                />
                <span>
                  {isRechecking ? 'جاري التحقق من الشبكة...' : 'إعادة التحقق'}
                </span>
              </button>
            )}

            {snapshot.status === 'AUTHORIZED' && (
              <div
                className={`w-full min-h-[48px] px-4 py-3 rounded-2xl border flex items-center justify-center gap-2 text-sm font-bold ${
                  isDark
                    ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>تم فتح التطبيق تلقائياً</span>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Bottom Reassurance Note */}
      <footer className="relative z-10 w-full max-w-md mx-auto pt-4 pb-1 text-center">
        <p
          className={`text-xs leading-relaxed ${
            isDark ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          {presentation.helperNoteAr}
        </p>
      </footer>
    </div>
  );
}
