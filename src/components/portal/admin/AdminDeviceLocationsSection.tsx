import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Clock,
  Crown,
  LocateFixed,
  MapPin,
  MapPinOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { AdminCustomerRecord } from '../../../types/nitroFeatures';
import {
  loadAdminWifiDevicesIndex,
  rebuildAdminWifiDevicesIndexFromCustomers,
  type AggregatedWifiDeviceLocation,
  type DeviceLocationsAggregationResult,
} from '../../../services/deviceLocationsService';
import {
  ADEN_DEFAULT_CENTER,
  CARTO_DARK_MATTER_ATTRIBUTION,
  CARTO_DARK_MATTER_TILE_URL,
  computeNonOverlappingMarkerPositions,
  escapeHtmlForLeafletLabel,
  filterDeviceLocationsByQuery,
  formatAdenTimestampAr,
  getDeviceDisplayLabel,
} from '../../../utils/deviceLocationsMapLogic';
import { isAdminAccountRecord } from '../../../utils/adminHubLogic';
import {
  applyCanonicalCustomerNamesToDeviceLocations,
  buildCustomerNameMap,
} from '../../../utils/customerNameSyncLogic';
import { AndroidBridge } from '../../../utils/androidBridge';
import { DeviceLocationDetailsSheet } from './DeviceLocationDetailsSheet';

interface AdminDeviceLocationsSectionProps {
  isCloudAdmin: boolean;
  customers: AdminCustomerRecord[];
  onNavigateToCustomer: (customerId: string) => void;
  onIndexSummaryChange?: (summary: {
    totalDevices: number;
    mappedDevices: number;
  }) => void;
}

export function AdminDeviceLocationsSection({
  isCloudAdmin,
  customers,
  onNavigateToCustomer,
  onIndexSummaryChange,
}: AdminDeviceLocationsSectionProps) {
  const [indexData, setIndexData] =
    useState<DeviceLocationsAggregationResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [hasLoadedTile, setHasLoadedTile] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasAutoFittedRef = useRef(false);

  const customersByUid = useMemo(() => {
    const map = new Map<string, AdminCustomerRecord>();
    for (const c of customers) {
      if (c.uid) map.set(c.uid, c);
    }
    return map;
  }, [customers]);

  const activeCustomerRefs = useMemo(
    () =>
      customers
        .filter((c) => !c.isDeleted && !isAdminAccountRecord(c))
        .map((c) => ({
          uid: c.uid,
          displayName: c.fullName || '',
          usernameOrAccountRef: c.phone || c.email || '',
        })),
    [customers]
  );

  const publishSummary = useCallback(
    (data: DeviceLocationsAggregationResult | null) => {
      if (!onIndexSummaryChange) return;
      onIndexSummaryChange({
        totalDevices: data?.summary.totalDevices ?? 0,
        mappedDevices: data?.summary.mappedDevices ?? 0,
      });
    },
    [onIndexSummaryChange]
  );

  const handleRebuildIndex = useCallback(async () => {
    if (!isCloudAdmin) return;
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const rebuilt = await rebuildAdminWifiDevicesIndexFromCustomers(
        activeCustomerRefs,
        { persistToCache: true }
      );
      setIndexData(rebuilt.result);
      publishSummary(rebuilt.result);
      hasAutoFittedRef.current = false;
      if (rebuilt.errorMessage) {
        setErrorMessage(rebuilt.errorMessage);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'تعذّر تحديث فهرس أماكن الأجهزة حالياً.'
      );
    } finally {
      setIsRefreshing(false);
    }
  }, [isCloudAdmin, activeCustomerRefs, publishSummary]);

  const lastAutoRebuildMsRef = useRef<number>(0);
  const activeCustomerCountRef = useRef<number>(activeCustomerRefs.length);
  activeCustomerCountRef.current = activeCustomerRefs.length;

  // Initial low-read load: single getDoc on admin_cache/wifi_devices_index;
  // automatically rebuilds in background if missing or older than 2 minutes.
  useEffect(() => {
    if (!isCloudAdmin) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    void loadAdminWifiDevicesIndex()
      .then(async ({ data, errorMessage: loadErr }) => {
        if (cancelled) return;
        if (loadErr) {
          setErrorMessage(loadErr);
        }
        const generatedAtMs = data?.generatedAt ? Date.parse(data.generatedAt) : NaN;
        const isStale =
          !data ||
          !Number.isFinite(generatedAtMs) ||
          Date.now() - generatedAtMs > 2 * 60_000;

        if (data) {
          setIndexData(data);
          publishSummary(data);
          setIsLoading(false);
        }
        if (isStale && activeCustomerRefs.length > 0 && !loadErr) {
          lastAutoRebuildMsRef.current = Date.now();
          const rebuilt = await rebuildAdminWifiDevicesIndexFromCustomers(
            activeCustomerRefs,
            { persistToCache: true }
          );
          if (cancelled) return;
          setIndexData(rebuilt.result);
          publishSummary(rebuilt.result);
          if (rebuilt.errorMessage) {
            setErrorMessage(rebuilt.errorMessage);
          }
        } else if (!data) {
          publishSummary(null);
        }
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'تعذّر تحميل بيانات أماكن الأجهزة.'
        );
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCloudAdmin]);

  // Automatic background sync when customer records update or when Admin returns to the app
  useEffect(() => {
    if (!isCloudAdmin || activeCustomerRefs.length === 0) return;

    const triggerSilentAutoRebuild = () => {
      if (Date.now() - lastAutoRebuildMsRef.current < 30_000) return;
      lastAutoRebuildMsRef.current = Date.now();
      void handleRebuildIndex();
    };

    const debounceTimer = window.setTimeout(triggerSilentAutoRebuild, 2500);
    const onAppResume = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentAutoRebuild();
      }
    };
    window.addEventListener('nitro:app-resume', onAppResume);
    document.addEventListener('visibilitychange', onAppResume);
    return () => {
      window.clearTimeout(debounceTimer);
      window.removeEventListener('nitro:app-resume', onAppResume);
      document.removeEventListener('visibilitychange', onAppResume);
    };
  }, [isCloudAdmin, activeCustomerRefs.length, handleRebuildIndex]);

  const customerNameByUid = useMemo(
    () => buildCustomerNameMap(customers),
    [customers]
  );

  const resolvedIndexData = useMemo(
    () =>
      applyCanonicalCustomerNamesToDeviceLocations(indexData, customerNameByUid),
    [indexData, customerNameByUid]
  );

  const allDevices = useMemo(
    () => resolvedIndexData?.devices ?? [],
    [resolvedIndexData]
  );

  const filteredDevices = useMemo(
    () => filterDeviceLocationsByQuery(allDevices, searchQuery),
    [allDevices, searchQuery]
  );

  const positionedMarkers = useMemo(
    () => computeNonOverlappingMarkerPositions(filteredDevices),
    [filteredDevices]
  );

  const unmappedDevices = useMemo(
    () => filteredDevices.filter((d) => !d.isMapped),
    [filteredDevices]
  );

  const selectedDevice = useMemo(
    () =>
      selectedDeviceId
        ? allDevices.find((d) => d.deviceId === selectedDeviceId) ?? null
        : null,
    [allDevices, selectedDeviceId]
  );

  const topDeviceRecord = useMemo(() => {
    const topId = indexData?.summary.topDevice?.deviceId;
    if (!topId) return null;
    return allDevices.find((d) => d.deviceId === topId) ?? null;
  }, [indexData, allDevices]);

  const fitMapToMarkers = useCallback(
    (animate = true) => {
      const map = mapInstanceRef.current;
      if (!map) return;
      if (positionedMarkers.length === 0) {
        map.setView(
          [ADEN_DEFAULT_CENTER.lat, ADEN_DEFAULT_CENTER.lng],
          ADEN_DEFAULT_CENTER.zoom,
          { animate }
        );
        return;
      }
      if (positionedMarkers.length === 1) {
        const only = positionedMarkers[0];
        map.setView([only.markerLat, only.markerLng], 15, { animate });
        return;
      }
      const bounds = L.latLngBounds(
        positionedMarkers.map(
          (m) => [m.markerLat, m.markerLng] as [number, number]
        )
      );
      map.fitBounds(bounds, {
        padding: [52, 52],
        maxZoom: 16,
        animate,
      });
    },
    [positionedMarkers]
  );

  const flyToDevice = useCallback(
    (device: AggregatedWifiDeviceLocation) => {
      const map = mapInstanceRef.current;
      if (!map || !device.isMapped || device.lat === null || device.lng === null) {
        return;
      }
      const matchedMarker = positionedMarkers.find(
        (m) => m.device.deviceId === device.deviceId
      );
      const targetLat = matchedMarker?.markerLat ?? device.lat;
      const targetLng = matchedMarker?.markerLng ?? device.lng;
      map.flyTo([targetLat, targetLng], 16, { duration: 0.75 });
    },
    [positionedMarkers]
  );

  const handleRetryTiles = useCallback(() => {
    setTileErrorCount(0);
    setHasLoadedTile(false);
    tileLayerRef.current?.redraw();
    mapInstanceRef.current?.invalidateSize();
  }, []);

  // Initialize Leaflet map directly via useRef/useEffect (React 19 + StrictMode safe)
  useEffect(() => {
    if (!isCloudAdmin) return;
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [ADEN_DEFAULT_CENTER.lat, ADEN_DEFAULT_CENTER.lng],
      zoom: ADEN_DEFAULT_CENTER.zoom,
      minZoom: 3,
      maxZoom: 19,
      zoomControl: true,
      attributionControl: true,
    });

    const tileLayer = L.tileLayer(CARTO_DARK_MATTER_TILE_URL, {
      subdomains: 'abcd',
      maxZoom: 19,
      attribution: CARTO_DARK_MATTER_ATTRIBUTION,
    });

    tileLayer.on('tileload', () => {
      setHasLoadedTile(true);
      setTileErrorCount(0);
    });
    tileLayer.on('tileerror', () => {
      setTileErrorCount((prev) => prev + 1);
    });

    tileLayer.addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    tileLayerRef.current = tileLayer;
    markersLayerRef.current = markersLayer;

    // Ensure accurate sizing inside Admin tabs / transitions
    const rafId = window.requestAnimationFrame(() => map.invalidateSize());
    const t1 = window.setTimeout(() => map.invalidateSize(), 180);
    const t2 = window.setTimeout(() => map.invalidateSize(), 420);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      resizeObserver?.disconnect();
      markersLayer.clearLayers();
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      hasAutoFittedRef.current = false;
    };
  }, [isCloudAdmin]);

  // Render pure SSID-only neon markers whenever filtered devices or selection change
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    for (const item of positionedMarkers) {
      const isSelected = item.device.deviceId === selectedDeviceId;
      const safeLabel = escapeHtmlForLeafletLabel(item.label);
      const icon = L.divIcon({
        className: 'nitro-device-marker-wrapper',
        html: `<button type="button" class="nitro-device-marker-tag${
          isSelected ? ' is-selected' : ''
        }" aria-label="${safeLabel}"><span class="nitro-device-marker-name" dir="auto">${safeLabel}</span><span class="nitro-device-marker-stem" aria-hidden="true"></span></button>`,
        iconSize: undefined,
        iconAnchor: [0, 44],
      });

      const marker = L.marker([item.markerLat, item.markerLng], {
        icon,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: isSelected ? 1000 : 0,
      });

      marker.on('click', () => {
        AndroidBridge.haptic('light');
        setSelectedDeviceId(item.device.deviceId);
        map.flyTo([item.markerLat, item.markerLng], Math.max(map.getZoom(), 15), {
          duration: 0.55,
        });
      });

      marker.addTo(layer);
    }

    if (!hasAutoFittedRef.current && positionedMarkers.length > 0) {
      hasAutoFittedRef.current = true;
      fitMapToMarkers(false);
    }
  }, [positionedMarkers, selectedDeviceId, fitMapToMarkers]);

  // When searching narrows mapped markers, smoothly re-frame visible markers
  useEffect(() => {
    if (!searchQuery.trim()) return;
    if (positionedMarkers.length > 0) {
      fitMapToMarkers(true);
    }
  }, [searchQuery, positionedMarkers, fitMapToMarkers]);

  if (!isCloudAdmin) {
    return (
      <div
        data-testid="device-locations-unauthorized"
        className="rounded-[22px] hud-glass-panel p-6 text-center space-y-2"
      >
        <ShieldCheck className="w-7 h-7 mx-auto text-rose-400" />
        <p className="text-xs font-bold text-slate-900 dark:text-white">
          قسم «أماكن الأجهزة» مخصص حصرياً لصلاحية الإدارة (Admin).
        </p>
      </div>
    );
  }

  const summary = indexData?.summary ?? {
    totalDevices: 0,
    mappedDevices: 0,
    unmappedDevicesCount: 0,
    topDevice: null,
  };

  const showTileFallback = tileErrorCount >= 3 && !hasLoadedTile;
  const hasMappedDevices = summary.mappedDevices > 0;

  return (
    <div
      data-testid="admin-device-locations-section"
      className="space-y-3.5"
    >
      {/* Top 2 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* KPI 1: Available Devices Count */}
        <div
          data-testid="kpi-total-devices"
          className="relative rounded-[20px] hud-glass-panel border border-sky-500/25 dark:border-[#00E5FF]/25 p-4 overflow-hidden"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#00E5FF]/60 to-transparent"
          />
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="text-[11.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                عدد الأجهزة المتوفرة
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {isLoading ? '—' : summary.totalDevices}
              </div>
              <div className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                {isLoading ? (
                  'جاري التحميل...'
                ) : summary.totalDevices === 0 ? (
                  'لم تُجمع أجهزة بعد'
                ) : (
                  <>
                    <span className="text-sky-700 dark:text-[#00E5FF]">
                      {summary.mappedDevices} على الخريطة
                    </span>
                    <span aria-hidden="true" className="mx-1.5 opacity-50">
                      •
                    </span>
                    <span className="text-amber-700 dark:text-[#F59E0B]">
                      {summary.unmappedDevicesCount} بدون موقع
                    </span>
                  </>
                )}
              </div>
            </div>
            <span className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#00E5FF]/14 border border-sky-500/30 dark:border-[#00E5FF]/35 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
              <Wifi className="w-5 h-5" />
            </span>
          </div>
        </div>

        {/* KPI 2: Most Connected Device (Interactive flyTo + open sheet) */}
        <button
          type="button"
          data-testid="kpi-top-device"
          disabled={!topDeviceRecord}
          onClick={() => {
            if (!topDeviceRecord) return;
            AndroidBridge.haptic('light');
            setSearchQuery('');
            if (topDeviceRecord.isMapped) {
              flyToDevice(topDeviceRecord);
            }
            setSelectedDeviceId(topDeviceRecord.deviceId);
          }}
          className={`relative rounded-[20px] hud-glass-panel border p-4 text-right overflow-hidden transition-all ${
            topDeviceRecord
              ? 'border-fuchsia-500/30 dark:border-[#D946EF]/35 hover:border-amber-400/60 dark:hover:border-[#F59E0B]/60 cursor-pointer hover:-translate-y-0.5'
              : 'border-indigo-500/15 dark:border-white/[0.08] opacity-85 cursor-default'
          }`}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#D946EF]/65 to-transparent"
          />
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="text-[11.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                الأكثر اتصالاً بالعملاء
              </div>
              <div
                dir="auto"
                className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate"
              >
                {isLoading
                  ? '—'
                  : topDeviceRecord
                    ? getDeviceDisplayLabel(topDeviceRecord)
                    : 'لا توجد بيانات بعد'}
              </div>
              <div className="text-[11px] font-extrabold tabular-nums">
                {topDeviceRecord ? (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-[#FBBF24]">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>{topDeviceRecord.clientCount} عميل متصل</span>
                    <span aria-hidden="true" className="opacity-45">
                      ·
                    </span>
                    <span className="text-fuchsia-700 dark:text-[#F0ABFC]">
                      اضغط للانتقال
                    </span>
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-[#7F8DAE]">
                    يظهر تلقائياً عند توفر سجلات أجهزة
                  </span>
                )}
              </div>
            </div>
            <span className="w-10 h-10 rounded-xl bg-amber-500/12 dark:bg-[#F59E0B]/16 border border-amber-500/35 dark:border-[#F59E0B]/40 flex items-center justify-center text-amber-600 dark:text-[#FBBF24] shrink-0">
              <Crown className="w-5 h-5" />
            </span>
          </div>
        </button>
      </div>

      {/* Search + Refresh + Aden Last Updated Toolbar */}
      <div className="rounded-[20px] hud-glass-panel p-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] border border-indigo-500/15 dark:border-white/[0.1] px-3 focus-within:border-sky-500 dark:focus-within:border-[#00E5FF]/60 transition-colors">
            <Search className="w-4 h-4 text-slate-500 dark:text-[#9CA8C7] shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث سريع باسم الجهاز (SSID)..."
              aria-label="بحث باسم الجهاز"
              data-testid="device-locations-search-input"
              className="w-full min-h-[42px] bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7F8DAE] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="text-slate-500 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {positionedMarkers.length > 0 && (
              <button
                type="button"
                data-testid="device-locations-fit-bounds-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  fitMapToMarkers(true);
                }}
                className="min-h-[42px] px-3 rounded-xl hud-action-tile text-xs font-extrabold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <LocateFixed className="w-4 h-4 shrink-0" />
                <span>عرض الكل</span>
              </button>
            )}

            <button
              type="button"
              data-testid="device-locations-refresh-btn"
              disabled={isRefreshing}
              onClick={() => {
                AndroidBridge.haptic('light');
                void handleRebuildIndex();
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-gradient-to-r from-sky-600 to-violet-600 dark:from-[#00E5FF]/22 dark:to-[#D946EF]/25 border border-sky-400/50 dark:border-[#00E5FF]/45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 transition-opacity"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshing ? 'جاري التحديث...' : 'تحديث'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-[#FBBF24] shrink-0" />
            <span>
              آخر تحديث (توقيت عدن UTC+3):{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {indexData?.generatedAt
                  ? formatAdenTimestampAr(indexData.generatedAt)
                  : 'لم يُحدّث بعد'}
              </strong>
            </span>
          </span>

          {searchQuery.trim() && (
            <span className="text-sky-700 dark:text-[#00E5FF] font-bold">
              النتائج المطابقة: {filteredDevices.length}
            </span>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Real Dark Map Container (Leaflet) */}
      <div className="relative rounded-[22px] hud-glass-panel border border-sky-500/25 dark:border-[#00E5FF]/25 overflow-hidden">
        <div
          ref={mapContainerRef}
          data-testid="device-locations-leaflet-map"
          className="nitro-leaflet-map w-full h-[380px] sm:h-[460px] bg-[#070B19]"
        />

        {/* Tile Offline / Weak Network Fallback Banner */}
        {showTileFallback && (
          <div
            data-testid="device-locations-tile-fallback"
            className="pointer-events-auto absolute top-3 inset-x-3 z-[500] rounded-2xl bg-[#0B1024]/92 border border-amber-400/40 px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-white shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="leading-snug">
                تعذّر تحميل مربعات الخريطة بسبب ضعف الإنترنت.
              </span>
            </div>
            <button
              type="button"
              onClick={handleRetryTiles}
              className="min-h-[34px] px-2.5 py-1 rounded-xl bg-amber-400/20 border border-amber-400/45 text-amber-200 text-[11px] font-extrabold cursor-pointer whitespace-nowrap shrink-0"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Honest Empty State when zero mapped devices exist (NO mock data) */}
        {!isLoading && !hasMappedDevices && (
          <div
            data-testid="device-locations-empty-map-state"
            className="pointer-events-none absolute inset-x-3 bottom-3 z-[450] flex justify-center"
          >
            <div className="pointer-events-auto max-w-md w-full rounded-2xl bg-[#090E21]/92 backdrop-blur-md border border-[#00E5FF]/35 px-4 py-3.5 text-center space-y-1.5 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.85)]">
              <div className="w-9 h-9 mx-auto rounded-xl bg-[#00E5FF]/14 border border-[#00E5FF]/40 flex items-center justify-center text-[#00E5FF]">
                <MapPin className="w-4.5 h-4.5" />
              </div>
              <h4 className="text-xs sm:text-sm font-black text-white">
                لا توجد أجهزة بإحداثيات جغرافية صالحة بعد
              </h4>
              <p className="text-[11px] text-[#B4C0DC] leading-relaxed">
                تُجمع الإحداثيات تلقائياً في الواجهة الأمامية عند جلب بيانات واي فاي العملاء، وتُعرض هنا فور توفرها.
              </p>
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {isLoading && (
          <div className="absolute inset-0 z-[550] bg-[#070B19]/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white">
            <RefreshCw className="w-6 h-6 text-[#00E5FF] animate-spin" />
            <span className="text-xs font-bold text-[#CBD5E1]">
              جاري تحميل خريطة أماكن الأجهزة...
            </span>
          </div>
        )}
      </div>

      {/* Compact List for Unmapped Devices (so zero devices are lost from Admin view) */}
      {unmappedDevices.length > 0 && (
        <div
          data-testid="device-locations-unmapped-list"
          className="rounded-[20px] hud-glass-panel border border-amber-500/25 dark:border-[#F59E0B]/25 p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-amber-500/12 dark:bg-[#F59E0B]/16 border border-amber-500/35 dark:border-[#F59E0B]/35 flex items-center justify-center text-amber-600 dark:text-[#FBBF24] shrink-0">
                <MapPinOff className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                  أجهزة بدون موقع جغرافي بعد ({unmappedDevices.length})
                </h4>
                <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] truncate">
                  اضغط على أي جهاز لاستعراض عملائه المتصلين به
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unmappedDevices.map((device) => (
              <button
                key={device.deviceId}
                type="button"
                data-testid={`unmapped-device-${device.docId}`}
                onClick={() => {
                  AndroidBridge.haptic('light');
                  setSelectedDeviceId(device.deviceId);
                }}
                className="min-h-[46px] rounded-xl hud-subpanel hover:border-amber-500/50 dark:hover:border-[#F59E0B]/55 px-3 py-2 flex items-center justify-between gap-2 text-right cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div
                    dir="auto"
                    className="text-xs font-black text-slate-900 dark:text-white truncate"
                  >
                    {getDeviceDisplayLabel(device)}
                  </div>
                  <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                    {device.clientCount} عميل · {formatAdenTimestampAr(device.lastSeenAt)}
                  </div>
                </div>
                <Wifi className="w-4 h-4 text-amber-600 dark:text-[#FBBF24] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Phase 3: Device Details Bottom Sheet / Modal */}
      <DeviceLocationDetailsSheet
        device={selectedDevice}
        customersByUid={customersByUid}
        onClose={() => setSelectedDeviceId(null)}
        onRecenterOnDevice={(dev) => {
          flyToDevice(dev);
          setSelectedDeviceId(null);
        }}
        onSelectCustomer={(customerId) => {
          setSelectedDeviceId(null);
          onNavigateToCustomer(customerId);
        }}
      />
    </div>
  );
}
