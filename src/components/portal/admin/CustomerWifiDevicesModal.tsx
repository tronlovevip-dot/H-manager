import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Hash,
  Loader2,
  RefreshCw,
  Router,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AdminCustomerRecord,
  CustomerWifiDeviceRecord,
} from '../../../types/nitroFeatures';
import { fetchCustomerWifiDevices } from '../../../services/customerWifiDevicesService';
import { formatWifiFieldOrUnavailable } from '../../../utils/customerWifiDevicesLogic';

interface CustomerWifiDevicesModalProps {
  customer: AdminCustomerRecord | null;
  onClose: () => void;
}

function formatDateTimeAr(millis?: number | null): string {
  if (!millis) return '—';
  try {
    return new Date(millis).toLocaleString('ar-YE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function CustomerWifiDevicesModal({
  customer,
  onClose,
}: CustomerWifiDevicesModalProps) {
  const [records, setRecords] = useState<CustomerWifiDeviceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fromCacheOnly, setFromCacheOnly] = useState(false);

  const loadDevices = useCallback(async (uid: string) => {
    setLoading(true);
    setErrorMessage(null);
    setFromCacheOnly(false);
    try {
      const res = await fetchCustomerWifiDevices(uid);
      setRecords(res.records);
      setFromCacheOnly(res.fromCacheOnly);
      setErrorMessage(res.errorMessage);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'تعذر جلب سجل أجهزة وشبكات Wi-Fi حالياً.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!customer?.uid) {
      setRecords([]);
      setErrorMessage(null);
      setLoading(false);
      return;
    }
    void loadDevices(customer.uid);
  }, [customer?.uid, loadDevices]);

  if (!customer || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-wifi-devices-modal-title"
      data-testid="customer-wifi-devices-modal"
      dir="rtl"
      className="fixed inset-0 z-[90] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 nitro-safe-modal"
    >
      <div className="w-full max-w-lg rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-3.5 max-h-[88dvh] overflow-hidden flex flex-col shadow-[0_24px_64px_-12px_rgba(2,6,23,0.72)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-indigo-500/14 dark:bg-[#C084FC]/16 border border-indigo-500/35 dark:border-[#C084FC]/45 flex items-center justify-center text-indigo-700 dark:text-[#C084FC] shrink-0 mt-0.5">
              <Router className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-indigo-700 dark:text-[#C084FC]">
                الأجهزة وشبكات Wi-Fi
              </div>
              <h4
                id="customer-wifi-devices-modal-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug line-clamp-2"
              >
                {customer.fullName || 'مشترك نيترو'}
              </h4>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                <span
                  data-testid="customer-wifi-devices-count"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 text-purple-700 dark:text-[#C084FC] font-black tabular-nums"
                >
                  <Wifi className="w-3 h-3" />
                  <span>{records.length} شبكة Wi-Fi مسجلة</span>
                </span>
                <span dir="ltr" className="font-mono">
                  {customer.phone || '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadDevices(customer.uid)}
              disabled={loading}
              aria-label="تحديث سجل الأجهزة"
              data-testid="refresh-customer-wifi-devices-btn"
              className="w-8 h-8 rounded-lg hud-action-tile text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق نافذة الأجهزة"
              data-testid="close-customer-wifi-devices-modal-btn"
              className="w-8 h-8 rounded-lg hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sync/Connection Error Alert */}
        {errorMessage && (
          <div
            data-testid="customer-wifi-devices-error"
            className="rounded-xl border border-amber-500/40 bg-amber-500/12 dark:bg-amber-500/14 p-3 flex items-start justify-between gap-2.5 text-xs"
          >
            <div className="flex items-start gap-2 min-w-0 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-black">
                  {fromCacheOnly
                    ? 'تعذر جلب أحدث البيانات من السحابة — يتم عرض السجل المحفوظ محلياً'
                    : 'حدث خطأ أثناء جلب سجل الأجهزة'}
                </div>
                <p className="text-[11px] opacity-90 break-words">{errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadDevices(customer.uid)}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Body */}
        <div className="overflow-y-auto space-y-2.5 pe-1 flex-1 min-h-0">
          {loading && records.length === 0 ? (
            <div
              data-testid="customer-wifi-devices-loading"
              className="rounded-2xl hud-subpanel p-8 flex flex-col items-center justify-center gap-2.5 text-center"
            >
              <Loader2 className="w-6 h-6 animate-spin text-purple-600 dark:text-[#C084FC]" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                جاري جلب سجل أجهزة وشبكات Wi-Fi للعميل...
              </p>
            </div>
          ) : records.length === 0 ? (
            <div
              data-testid="customer-wifi-devices-empty"
              className="rounded-2xl hud-subpanel p-7 flex flex-col items-center justify-center gap-2.5 text-center"
            >
              <span className="w-12 h-12 rounded-2xl bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/70 dark:border-white/[0.1] flex items-center justify-center text-slate-500 dark:text-[#9CA8C7]">
                <WifiOff className="w-6 h-6" />
              </span>
              <div className="space-y-1">
                <p className="text-xs font-black text-slate-800 dark:text-white">
                  لا توجد شبكات Wi-Fi مسجلة لهذا العميل حتى الآن
                </p>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] max-w-xs mx-auto leading-relaxed">
                  يتم تسجيل اسم الشبكة (SSID) وعنوان نقطة الوصول (BSSID) تلقائياً عند اتصال العميل من تطبيق أندرويد.
                </p>
              </div>
            </div>
          ) : (
            records.map((rec) => {
              const ssidLabel = formatWifiFieldOrUnavailable(rec.ssid);
              const bssidLabel = formatWifiFieldOrUnavailable(rec.bssid);
              const hasSsid = Boolean(rec.ssid && rec.ssid.trim());
              const hasBssid = Boolean(rec.bssid && rec.bssid.trim());

              return (
                <div
                  key={rec.id}
                  data-testid={`customer-wifi-device-item-${rec.id}`}
                  className="rounded-2xl hud-subpanel p-3.5 space-y-2.5 border border-slate-200/80 dark:border-white/[0.08]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          hasSsid
                            ? 'bg-emerald-500/14 dark:bg-emerald-500/16 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200/80 dark:bg-white/[0.06] border-slate-300/80 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
                        }`}
                      >
                        <Wifi className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-slate-500 dark:text-[#7E8BB0]">
                          اسم شبكة Wi-Fi (SSID)
                        </div>
                        <div
                          dir={hasSsid ? 'auto' : 'rtl'}
                          className={`text-sm font-black truncate ${
                            hasSsid
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-[#9CA8C7]'
                          }`}
                        >
                          {ssidLabel}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/35 dark:border-[#C084FC]/40 text-purple-700 dark:text-[#D8B4FE] text-[10.5px] font-black tabular-nums">
                        <Hash className="w-3 h-3" />
                        <span>{rec.connectionCount} مرة اتصال</span>
                      </span>
                      {rec.syncState === 'PENDING_SYNC' && (
                        <span className="text-[9.5px] font-bold text-amber-600 dark:text-amber-300">
                          بانتظار المزامنة
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 px-2.5 py-1.5 flex items-center justify-between gap-2 sm:col-span-2">
                      <span className="text-slate-600 dark:text-[#9CA8C7] font-bold">
                        عنوان نقطة الوصول (BSSID):
                      </span>
                      <span
                        dir={hasBssid ? 'ltr' : 'rtl'}
                        className={`font-mono font-bold ${
                          hasBssid
                            ? 'text-purple-700 dark:text-[#C084FC]'
                            : 'text-slate-500 dark:text-[#9CA8C7]'
                        }`}
                      >
                        {bssidLabel}
                      </span>
                    </div>

                    <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 px-2.5 py-1.5 space-y-0.5">
                      <div className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-[#7E8BB0] font-bold">
                        <CalendarClock className="w-3 h-3" />
                        <span>أول اتصال</span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatDateTimeAr(rec.firstConnectedAtMillis)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 px-2.5 py-1.5 space-y-0.5">
                      <div className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-[#7E8BB0] font-bold">
                        <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        <span>آخر اتصال</span>
                      </div>
                      <div className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {formatDateTimeAr(rec.lastConnectedAtMillis)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
          <span className="text-[10.5px] text-slate-500 dark:text-[#7E8BB0]">
            مرتبة من الأحدث اتصالاً إلى الأقدم
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
