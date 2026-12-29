import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Headphones,
  Loader2,
  RefreshCw,
  Shield,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  evaluateConnectionDiagnostics,
  type ConnectionDiagnosticReport,
  type DiagnosticActionType,
} from '../../utils/connectionDiagnosticsLogic';

interface ConnectionDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isVoucherLoggedIn: boolean;
  onOpenFirewall?: () => void;
  onOpenSupport?: () => void;
  onRecheckPortal?: () => void;
}

async function probeUrlWithTimeout(
  url: string,
  timeoutMs: number
): Promise<{ ok: boolean; latencyMs?: number }> {
  const start = Date.now();
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    await fetch(url, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    return { ok: true, latencyMs: Math.max(1, Date.now() - start) };
  } catch {
    return { ok: false };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function ConnectionDiagnosticsModal({
  isOpen,
  onClose,
  isVoucherLoggedIn,
  onOpenFirewall,
  onOpenSupport,
  onRecheckPortal,
}: ConnectionDiagnosticsModalProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [report, setReport] = useState<ConnectionDiagnosticReport | null>(null);

  const runDiagnostics = useCallback(async () => {
    setIsRunning(true);
    try {
      const isNativeAndroid = AndroidBridge.isNativeAndroid();
      const guard = AndroidBridge.getNetworkGuardState();
      const wifiInfo = AndroidBridge.getConnectedWifiInfo();
      const firewall = AndroidBridge.getFirewallState();

      const wifiConnected = isNativeAndroid
        ? Boolean(guard.wifiConnected || wifiInfo?.wifiConnected)
        : typeof navigator === 'undefined' || navigator.onLine !== false;

      const ssid = wifiInfo?.ssid || guard.ssid || null;
      const isNitroNetwork = isNativeAndroid ? Boolean(guard.authorized) : true;

      // Gateway check: on Android inside Nitro Wi-Fi, probe 10.0.0.1/status; on web preview mark ok if logged in
      let gatewayReachable = false;
      let gatewayLatencyMs: number | undefined;
      if (wifiConnected && isNativeAndroid) {
        const gw = await probeUrlWithTimeout('http://10.0.0.1/status', 2600);
        gatewayReachable = gw.ok || isVoucherLoggedIn;
        gatewayLatencyMs = gw.latencyMs;
      } else if (wifiConnected && isVoucherLoggedIn) {
        gatewayReachable = true;
      }

      // External internet / Firestore check
      let internetReachable =
        typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      let internetLatencyMs: number | undefined;
      if (internetReachable) {
        const netProbe = await probeUrlWithTimeout(
          'https://www.gstatic.com/generate_204',
          3000
        );
        if (netProbe.ok) {
          internetReachable = true;
          internetLatencyMs = netProbe.latencyMs;
        }
      }

      const nextReport = evaluateConnectionDiagnostics({
        wifiConnected,
        ssid,
        isNitroNetwork,
        isNativeAndroid,
        gatewayReachable,
        gatewayLatencyMs,
        internetReachable,
        internetLatencyMs,
        firewallActive: Boolean(firewall.vpnActive),
        firewallBlockedCount: Array.isArray(firewall.blockedPackages)
          ? firewall.blockedPackages.length
          : 0,
        isVoucherLoggedIn,
      });
      setReport(nextReport);
    } finally {
      setIsRunning(false);
    }
  }, [isVoucherLoggedIn]);

  useEffect(() => {
    if (isOpen) {
      void runDiagnostics();
    }
  }, [isOpen, runDiagnostics]);

  function handleAction(actionType: DiagnosticActionType) {
    AndroidBridge.haptic('medium');
    switch (actionType) {
      case 'open_wifi':
        AndroidBridge.openWifiSettings();
        return;
      case 'recheck_portal':
        onRecheckPortal?.();
        void runDiagnostics();
        return;
      case 'open_firewall':
        onClose();
        onOpenFirewall?.();
        return;
      case 'open_support':
        onClose();
        onOpenSupport?.();
        return;
      case 'retry':
        void runDiagnostics();
        return;
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connection-diagnostics-title"
          data-testid="connection-diagnostics-modal"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md rounded-[26px] hud-glass-panel nn-surface-smoked border border-[#00D9F5]/25 p-4 sm:p-5 space-y-3.5 overflow-hidden shadow-2xl"
          >
            <span aria-hidden="true" className="nn-hairline-top-cyan" />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#00D9F5]/14 border border-[#00D9F5]/35 flex items-center justify-center text-sky-700 dark:text-[#00D9F5] shrink-0">
                  <Activity className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="connection-diagnostics-title"
                    className="text-sm font-black text-slate-900 dark:text-[#F6F8FC] truncate"
                  >
                    فحص الاتصال الذكي
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-[#9AA3B5] truncate">
                    تشخيص فوري للشبكة والراوتر والإنترنت
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="إغلاق فحص الاتصال"
                data-testid="connection-diagnostics-close"
                onClick={onClose}
                className="w-9 h-9 rounded-xl nn-header-chip flex items-center justify-center text-slate-600 dark:text-[#D5DCE8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {report && (
              <div
                data-testid="connection-diagnostics-summary"
                data-overall-tone={report.overallTone}
                className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold leading-relaxed ${
                  report.overallTone === 'healthy'
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-[#2FE3A7]'
                    : report.overallTone === 'blocked'
                      ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
                }`}
              >
                {report.summaryAr}
              </div>
            )}

            <div className="space-y-2" data-testid="connection-diagnostics-steps">
              {isRunning && !report ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs font-bold text-slate-500 dark:text-[#9AA3B5]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#00D9F5]" />
                  <span>جاري فحص مراحل الاتصال...</span>
                </div>
              ) : (
                (report?.steps ?? []).map((step) => {
                  const Icon =
                    step.status === 'ok'
                      ? CheckCircle2
                      : step.status === 'fail'
                        ? XCircle
                        : AlertTriangle;
                  const iconColor =
                    step.status === 'ok'
                      ? 'text-emerald-600 dark:text-[#2FE3A7]'
                      : step.status === 'fail'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-300';
                  return (
                    <div
                      key={step.id}
                      data-testid={`diagnostic-step-${step.id}`}
                      data-step-status={step.status}
                      className="rounded-xl nn-surface-midnight px-3 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                          <span className="text-xs font-extrabold text-slate-900 dark:text-[#F6F8FC] truncate">
                            {step.titleAr}
                          </span>
                        </div>
                        {typeof step.latencyMs === 'number' && (
                          <span
                            dir="ltr"
                            className="text-[10.5px] font-mono font-bold text-sky-700 dark:text-[#00D9F5] tabular-nums shrink-0"
                          >
                            {step.latencyMs} ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[#9AA3B5] leading-relaxed">
                        {step.detailAr}
                      </p>
                      {step.actionType && step.actionLabelAr && (
                        <button
                          type="button"
                          onClick={() => handleAction(step.actionType!)}
                          className="min-h-[34px] px-3 rounded-lg bg-[#00D9F5]/12 hover:bg-[#00D9F5]/20 border border-[#00D9F5]/35 text-[11px] font-black text-sky-700 dark:text-[#00D9F5] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {step.actionType === 'open_wifi' ? (
                            <Wifi className="w-3.5 h-3.5" />
                          ) : step.actionType === 'open_firewall' ? (
                            <Shield className="w-3.5 h-3.5" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>{step.actionLabelAr}</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isRunning}
                data-testid="connection-diagnostics-rerun"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  void runDiagnostics();
                }}
                className="flex-1 min-h-[44px] rounded-xl nn-btn-primary text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
                <span>{isRunning ? 'جاري الفحص...' : 'إعادة الفحص'}</span>
              </button>

              {onOpenSupport && (
                <button
                  type="button"
                  data-testid="connection-diagnostics-support-btn"
                  onClick={() => handleAction('open_support')}
                  className="min-h-[44px] px-3.5 rounded-xl nn-header-chip text-xs font-extrabold text-slate-700 dark:text-[#D5DCE8] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Headphones className="w-3.5 h-3.5 text-[#00D9F5]" />
                  <span>الدعم</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
