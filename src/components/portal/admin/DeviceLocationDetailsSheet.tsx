import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  Clock,
  Crosshair,
  Search,
  User,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { AdminCustomerRecord } from '../../../types/nitroFeatures';
import type { AggregatedWifiDeviceLocation } from '../../../services/deviceLocationsService';
import {
  filterDeviceClientsByQuery,
  formatAdenTimestampAr,
  getDeviceDisplayLabel,
} from '../../../utils/deviceLocationsMapLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface DeviceLocationDetailsSheetProps {
  device: AggregatedWifiDeviceLocation | null;
  customersByUid: Map<string, AdminCustomerRecord>;
  onClose: () => void;
  onRecenterOnDevice: (device: AggregatedWifiDeviceLocation) => void;
  onSelectCustomer: (customerId: string) => void;
}

export function DeviceLocationDetailsSheet({
  device,
  customersByUid,
  onClose,
  onRecenterOnDevice,
  onSelectCustomer,
}: DeviceLocationDetailsSheetProps) {
  const [clientSearch, setClientSearch] = useState('');

  useEffect(() => {
    setClientSearch('');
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
        className="w-full sm:max-w-lg max-h-[84dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[#0B1024]/96 dark:bg-[#0B1024]/96 border border-[#00E5FF]/30 shadow-[0_-12px_48px_-12px_rgba(0,0,0,0.85),0_0_32px_-12px_rgba(0,229,255,0.28)] overflow-hidden text-white"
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
        <div className="px-4 pt-3 pb-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#00E5FF]/14 border border-[#00E5FF]/40 flex items-center justify-center text-[#00E5FF] shrink-0">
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
                <span className="inline-flex items-center gap-1 text-[#00E5FF] font-bold">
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

        {/* Actions Bar (Recenter on Map + Optional Search for >5 clients) */}
        <div className="px-4 py-2.5 border-b border-white/[0.06] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#9CA8C7]">
              العملاء المتصلون بهذا الجهاز (من الأحدث للأقدم)
            </span>
            {device.isMapped && (
              <button
                type="button"
                data-testid="device-sheet-recenter-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onRecenterOnDevice(device);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#00E5FF]/14 hover:bg-[#00E5FF]/22 border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>إعادة التمركز على الجهاز</span>
              </button>
            )}
          </div>

          {showClientSearch && (
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 focus-within:border-[#00E5FF]/60 transition-colors">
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
                : 'لا توجد بيانات عملاء مسجّلة لهذا الجهاز حالياً.'}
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
                className="w-full min-h-[56px] rounded-2xl bg-white/[0.045] hover:bg-[#00E5FF]/[0.1] active:bg-[#00E5FF]/[0.14] border border-white/[0.08] hover:border-[#00E5FF]/45 px-3.5 py-2.5 flex items-center justify-between gap-3 text-right cursor-pointer transition-colors"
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
                  className="w-4 h-4 text-[#00E5FF] shrink-0"
                />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
