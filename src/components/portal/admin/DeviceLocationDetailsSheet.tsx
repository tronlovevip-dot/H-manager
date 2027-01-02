import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  MapPin,
  RotateCcw,
  Search,
  User,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { AdminCustomerRecord } from '../../../types/nitroFeatures';
import type { AggregatedWifiDeviceLocation } from '../../../services/deviceLocationsService';
import {
  buildGoogleMapsUrl,
  filterDeviceClientsByQuery,
  formatAdenTimestampAr,
  formatCoordinatesLabel,
  getCoordinateSourceMeta,
  getDeviceDisplayLabel,
} from '../../../utils/deviceLocationsMapLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface DeviceLocationDetailsSheetProps {
  device: AggregatedWifiDeviceLocation | null;
  customersByUid: Map<string, AdminCustomerRecord>;
  onClose: () => void;
  onRecenterOnDevice: (device: AggregatedWifiDeviceLocation) => void;
  onSelectCustomer: (customerId: string) => void;
  onStartPinLocation?: (device: AggregatedWifiDeviceLocation) => void;
  onClearManualPin?: (device: AggregatedWifiDeviceLocation) => void;
  isUpdatingPin?: boolean;
}

export function DeviceLocationDetailsSheet({
  device,
  customersByUid,
  onClose,
  onRecenterOnDevice,
  onSelectCustomer,
  onStartPinLocation,
  onClearManualPin,
  isUpdatingPin = false,
}: DeviceLocationDetailsSheetProps) {
  const [clientSearch, setClientSearch] = useState('');
  const [copiedBssid, setCopiedBssid] = useState(false);

  useEffect(() => {
    setClientSearch('');
    setCopiedBssid(false);
  }, [device?.deviceId]);

  useEffect(() => {
    if (!device) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [device, onClose]);

  const enrichedClients = useMemo(() => {
    if (!device) return [];
    const base = device.connectedClients.map((client) => {
      const liveCustomer = customersByUid.get(client.customerId);
      const displayName =
        liveCustomer?.fullName?.trim() ||
        client.displayName.trim() ||
        `عميل (${client.customerId.slice(0, 8)})`;
      const accountRef =
        liveCustomer?.phone?.trim() ||
        liveCustomer?.email?.trim() ||
        client.usernameOrAccountRef.trim() ||
        client.customerId.slice(0, 12);

      let statusLabel: string | null = null;
      let statusTone: 'active' | 'disabled' | 'muted' = 'muted';
      if (liveCustomer) {
        if (liveCustomer.isDeleted) {
          statusLabel = 'محذوف';
          statusTone = 'disabled';
        } else if (liveCustomer.isDisabled) {
          statusLabel = 'معطّل';
          statusTone = 'disabled';
        } else {
          statusLabel = 'نشط';
          statusTone = 'active';
        }
      }

      return {
        ...client,
        displayName,
        usernameOrAccountRef: accountRef,
        statusLabel,
        statusTone,
      };
    });

    const filtered = filterDeviceClientsByQuery(base, clientSearch);
    const filteredIds = new Set(filtered.map((c) => c.customerId));
    return base.filter((c) => filteredIds.has(c.customerId));
  }, [device, customersByUid, clientSearch]);

  if (!device) return null;

  const deviceTitle = getDeviceDisplayLabel(device);
  const showClientSearch = device.connectedClients.length > 5;
  const sourceMeta = getCoordinateSourceMeta(
    device.coordinateSource,
    device.accurateReadingCount
  );

  const sourceToneClass =
    sourceMeta.tone === 'manual'
      ? 'text-amber-300 bg-amber-500/15 border-amber-400/35'
      : sourceMeta.tone === 'accurate'
        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
        : sourceMeta.tone === 'approx'
          ? 'text-purple-300 bg-purple-500/15 border-purple-400/35'
          : 'text-rose-300 bg-rose-500/15 border-rose-400/35';

  const handleCopyBssid = async () => {
    if (!device.bssid) return;
    try {
      await navigator.clipboard?.writeText(device.bssid);
      setCopiedBssid(true);
      AndroidBridge.haptic('light');
      window.setTimeout(() => setCopiedBssid(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div
      data-testid="device-location-details-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل جهاز ${deviceTitle}`}
      className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-[#030510]/72 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className="w-full sm:max-w-lg max-h-[86dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[#0B1024]/96 dark:bg-[#0B1024]/96 border border-[#C084FC]/30 shadow-[0_-12px_48px_-12px_rgba(0,0,0,0.85),0_0_32px_-12px_rgba(192,132,252,0.28)] overflow-hidden text-white"
        style={{
          paddingBottom: 'calc(0.75rem + var(--nitro-safe-bottom, 0px))',
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* Sheet Handle */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span
            aria-hidden="true"
            className="w-11 h-1 rounded-full bg-white/20"
          />
        </div>

        {/* Sheet Header */}
        <div className="px-4 pt-2.5 pb-3 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#C084FC]/14 border border-[#C084FC]/40 flex items-center justify-center text-[#C084FC] shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h3
                dir="auto"
                data-testid="device-sheet-title"
                className="text-base font-black text-white truncate"
              >
                {deviceTitle}
              </h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#9CA8C7] tabular-nums">
                <span className="inline-flex items-center gap-1 text-[#C084FC] font-bold">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>{device.clientCount} عميل</span>
                </span>
                <span aria-hidden="true" className="text-white/25">
                  ·
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0 text-[#F59E0B]" />
                  <span>آخر اتصال: {formatAdenTimestampAr(device.lastSeenAt)}</span>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="device-sheet-close-btn"
            aria-label="إغلاق نافذة تفاصيل الجهاز"
            onClick={() => {
              AndroidBridge.haptic('light');
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Location & Technical Metadata Strip */}
        <div className="px-4 py-2.5 border-b border-white/[0.06] bg-white/[0.02] space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold ${sourceToneClass}`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>{sourceMeta.labelAr}</span>
            </span>

            {device.bssid && (
              <button
                type="button"
                onClick={() => void handleCopyBssid()}
                aria-label="نسخ عنوان BSSID"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] px-2.5 py-1 text-[11px] font-mono text-slate-200 cursor-pointer transition-colors"
              >
                <span dir="ltr">{device.bssid.toUpperCase()}</span>
                {copiedBssid ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-400" />
                )}
              </button>
            )}
          </div>

          {device.isMapped && device.lat !== null && device.lng !== null && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#B4C0DC]">
              <span dir="ltr" className="font-mono tabular-nums text-slate-200">
                {formatCoordinatesLabel(device.lat, device.lng)}
                {device.accuracy !== null && device.coordinateSource !== 'manual_admin'
                  ? ` (±${Math.round(device.accuracy)}م)`
                  : ''}
              </span>

              <a
                href={buildGoogleMapsUrl(device.lat, device.lng)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (AndroidBridge.hasNativeInterface()) {
                    e.preventDefault();
                    AndroidBridge.openExternalUrl(
                      buildGoogleMapsUrl(device.lat as number, device.lng as number)
                    );
                  }
                }}
                className="inline-flex items-center gap-1 text-[#C084FC] hover:text-purple-200 font-bold"
              >
                <span>فتح في خرائط Google</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {/* Location Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {onStartPinLocation && (
              <button
                type="button"
                data-testid="device-sheet-pin-location-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onStartPinLocation(device);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/45 text-amber-200 text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {device.isMapped
                    ? 'تعديل الموقع على الخريطة'
                    : 'تحديد الموقع على الخريطة'}
                </span>
              </button>
            )}

            {device.isMapped && (
              <button
                type="button"
                data-testid="device-sheet-recenter-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onRecenterOnDevice(device);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#C084FC]/14 hover:bg-[#C084FC]/22 border border-[#C084FC]/40 text-[#C084FC] text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>إعادة التمركز</span>
              </button>
            )}

            {device.coordinateSource === 'manual_admin' && onClearManualPin && (
              <button
                type="button"
                disabled={isUpdatingPin}
                data-testid="device-sheet-clear-pin-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onClearManualPin(device);
                }}
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-rose-500/14 hover:bg-rose-500/24 border border-rose-400/40 text-rose-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {device.clientCount === 0
                    ? 'حذف الجهاز اليدوي'
                    : 'إعادة للموقع التلقائي'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Clients Section Header + Optional Search */}
        <div className="px-4 py-2 border-b border-white/[0.06] space-y-2 shrink-0">
          <div className="text-[11px] font-bold text-[#9CA8C7]">
            العملاء المتصلون بهذا الجهاز (من الأحدث للأقدم)
          </div>

          {showClientSearch && (
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 focus-within:border-[#C084FC]/60 transition-colors">
              <Search className="w-4 h-4 text-[#9CA8C7] shrink-0" />
              <input
                type="search"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="بحث سريع باسم العميل أو رقم الهاتف..."
                aria-label="بحث في عملاء الجهاز"
                data-testid="device-sheet-client-search"
                className="w-full min-h-[40px] bg-transparent text-xs text-white placeholder:text-[#7F8DAE] focus:outline-none"
              />
              {clientSearch && (
                <button
                  type="button"
                  onClick={() => setClientSearch('')}
                  aria-label="مسح البحث"
                  className="text-[#9CA8C7] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Connected Clients List (isolated from Leaflet gestures) */}
        <div
          data-testid="device-sheet-clients-list"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-2"
          style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {enrichedClients.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-6 text-center text-xs text-[#9CA8C7]">
              {clientSearch.trim()
                ? 'لا يوجد عميل مطابق لعبارة البحث داخل هذا الجهاز.'
                : 'لا توجد بيانات عملاء متصلين بهذا الجهاز حالياً.'}
            </div>
          ) : (
            enrichedClients.map((client) => (
              <button
                key={client.customerId}
                type="button"
                data-testid={`device-sheet-client-${client.customerId}`}
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onClose();
                  onSelectCustomer(client.customerId);
                }}
                className="w-full min-h-[56px] rounded-2xl bg-white/[0.045] hover:bg-[#C084FC]/[0.1] active:bg-[#C084FC]/[0.14] border border-white/[0.08] hover:border-[#C084FC]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 text-right cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC] flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-sm font-black text-white truncate">
                      {client.displayName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#9CA8C7] tabular-nums">
                      <span dir="ltr" className="font-mono truncate max-w-[150px]">
                        {client.usernameOrAccountRef}
                      </span>
                      {client.statusLabel && (
                        <>
                          <span aria-hidden="true" className="text-white/25">
                            ·
                          </span>
                          <span
                            className={
                              client.statusTone === 'active'
                                ? 'text-emerald-300 font-bold'
                                : client.statusTone === 'disabled'
                                  ? 'text-rose-300 font-bold'
                                  : 'text-[#9CA8C7]'
                            }
                          >
                            {client.statusLabel}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-white/25">
                        ·
                      </span>
                      <span className="text-[#CBD5E1]">
                        {formatAdenTimestampAr(client.lastSeenAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <ChevronLeft
                  aria-hidden="true"
                  className="w-4 h-4 text-[#C084FC] shrink-0"
                />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
