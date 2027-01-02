import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Check,
  Clock,
  Crown,
  Layers,
  LocateFixed,
  MapPin,
  MapPinOff,
  Maximize2,
  Minimize2,
  Navigation,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { AdminCustomerRecord } from '../../../types/nitroFeatures';
import {
  clearManualAdminDeviceLocation,
  loadAdminWifiDevicesIndex,
  rebuildAdminWifiDevicesIndexFromCustomers,
  saveManualAdminDeviceLocation,
  type AggregatedWifiDeviceLocation,
  type DeviceLocationsAggregationResult,
} from '../../../services/deviceLocationsService';
import { captureForegroundGeolocationSafe } from '../../../services/customerWifiDevicesService';
import {
  ADEN_DEFAULT_CENTER,
  AP_CROWDED_THRESHOLD,
  MAP_LAYER_OPTIONS,
  MAP_TILE_LAYERS,
  classifyApLoadTier,
  computeNonOverlappingMarkerPositions,
  escapeHtmlForLeafletLabel,
  filterDeviceLocationsByQuery,
  filterDeviceLocationsByStatus,
  formatAdenTimestampAr,
  formatCoordinatesLabel,
  getCoordinateSourceMeta,
  getDeviceDisplayLabel,
  getMapTileProvider,
  type DeviceLocationFilterMode,
  type MapLayerStyleId,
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
    crowdedDevicesCount?: number;
  }) => void;
}

type PinningTarget =
  | {
      mode: 'existing';
      device: AggregatedWifiDeviceLocation;
      label: string;
    }
  | {
      mode: 'new';
      ssid: string;
      bssid: string | null;
      label: string;
    };

const MAP_LAYER_STORAGE_KEY = 'nitro_admin_map_layer_v1';

function readInitialMapLayer(): MapLayerStyleId {
  try {
    const saved = window.localStorage.getItem(MAP_LAYER_STORAGE_KEY);
    if (saved === 'dark' || saved === 'satellite' || saved === 'streets') {
      return saved;
    }
  } catch {
    // ignore storage restriction
  }
  return 'dark';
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
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<DeviceLocationFilterMode>('all');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  // Map visual layer + automatic tile failover state
  const [mapLayerStyle, setMapLayerStyle] =
    useState<MapLayerStyleId>(readInitialMapLayer);
  const [providerFallbackIndex, setProviderFallbackIndex] = useState(0);
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [hasLoadedTile, setHasLoadedTile] = useState(false);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isLocatingAdmin, setIsLocatingAdmin] = useState(false);

  // Interactive pin-placement & manual device creation state
  const [pinningTarget, setPinningTarget] = useState<PinningTarget | null>(null);
  const [pinDraftCoords, setPinDraftCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isSavingPin, setIsSavingPin] = useState(false);
  const [showAddDeviceForm, setShowAddDeviceForm] = useState(false);
  const [newDeviceSsid, setNewDeviceSsid] = useState('');
  const [newDeviceBssid, setNewDeviceBssid] = useState('');

  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const draftMarkerRef = useRef<L.Marker | null>(null);
  const userGpsMarkerRef = useRef<L.Marker | null>(null);
  const hasAutoFittedRef = useRef(false);
  const pinningActiveRef = useRef(false);
  pinningActiveRef.current = Boolean(pinningTarget);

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

  const activeProvider = useMemo(
    () => getMapTileProvider(mapLayerStyle, providerFallbackIndex),
    [mapLayerStyle, providerFallbackIndex]
  );

  const publishSummary = useCallback(
    (data: DeviceLocationsAggregationResult | null) => {
      if (!onIndexSummaryChange) return;
      const crowdedDevicesCount = (data?.devices ?? []).filter(
        (d) => d.clientCount >= AP_CROWDED_THRESHOLD
      ).length;
      onIndexSummaryChange({
        totalDevices: data?.summary.totalDevices ?? 0,
        mappedDevices: data?.summary.mappedDevices ?? 0,
        crowdedDevicesCount,
      });
    },
    [onIndexSummaryChange]
  );

  const showTransientNotice = useCallback((message: string) => {
    setStatusNotice(message);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === message ? null : prev));
    }, 4500);
  }, []);

  const handleRebuildIndex = useCallback(
    async (manual = false) => {
      if (!isCloudAdmin) return;
      setIsRefreshing(true);
      setErrorMessage(null);
      try {
        const rebuilt = await rebuildAdminWifiDevicesIndexFromCustomers(
          activeCustomerRefs,
          { persistToCache: true, fromServer: manual }
        );
        setIndexData(rebuilt.result);
        publishSummary(rebuilt.result);
        hasAutoFittedRef.current = false;
        if (rebuilt.errorMessage) {
          setErrorMessage(rebuilt.errorMessage);
        } else if (manual) {
          const failedSuffix =
            rebuilt.failedCustomerCount > 0
              ? ` · تعذّر فحص ${rebuilt.failedCustomerCount} حساب`
              : '';
          showTransientNotice(
            `تم فحص ${rebuilt.customerCountScanned} عميل · ${rebuilt.result.summary.totalDevices} جهاز (${rebuilt.result.summary.mappedDevices} على الخريطة)${failedSuffix}`
          );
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
    },
    [isCloudAdmin, activeCustomerRefs, publishSummary, showTransientNotice]
  );

  const lastAutoRebuildMsRef = useRef<number>(0);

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
          Date.now() - generatedAtMs > 30_000;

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

  // Automatic background sync when customer records hydrate/update or Admin returns to app
  useEffect(() => {
    if (!isCloudAdmin || activeCustomerRefs.length === 0) return;

    const triggerSilentAutoRebuild = () => {
      if (Date.now() - lastAutoRebuildMsRef.current < 15_000) return;
      lastAutoRebuildMsRef.current = Date.now();
      void handleRebuildIndex(false);
    };

    const debounceTimer = window.setTimeout(triggerSilentAutoRebuild, 800);
    const onAppResume = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentAutoRebuild();
      }
    };
    const onOnline = () => {
      triggerSilentAutoRebuild();
    };
    const onNetworkChange = (event: Event) => {
      const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
      if (online !== false) {
        triggerSilentAutoRebuild();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('nitro:network-change', onNetworkChange);
    window.addEventListener('nitro:app-resume', onAppResume);
    document.addEventListener('visibilitychange', onAppResume);
    return () => {
      window.clearTimeout(debounceTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('nitro:network-change', onNetworkChange);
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

  const queryMatchedDevices = useMemo(
    () => filterDeviceLocationsByQuery(allDevices, searchQuery),
    [allDevices, searchQuery]
  );

  const visibleDevices = useMemo(
    () => filterDeviceLocationsByStatus(queryMatchedDevices, filterMode),
    [queryMatchedDevices, filterMode]
  );

  const positionedMarkers = useMemo(
    () => computeNonOverlappingMarkerPositions(visibleDevices),
    [visibleDevices]
  );

  const unmappedDevices = useMemo(
    () => visibleDevices.filter((d) => !d.isMapped),
    [visibleDevices]
  );

  const mappedDevicesList = useMemo(
    () => visibleDevices.filter((d) => d.isMapped),
    [visibleDevices]
  );

  const selectedDevice = useMemo(
    () =>
      selectedDeviceId
        ? allDevices.find((d) => d.deviceId === selectedDeviceId) ?? null
        : null,
    [allDevices, selectedDeviceId]
  );

  const topDeviceRecord = useMemo(() => {
    const topId = resolvedIndexData?.summary.topDevice?.deviceId;
    if (!topId) return null;
    return allDevices.find((d) => d.deviceId === topId) ?? null;
  }, [resolvedIndexData, allDevices]);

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
        map.setView([only.markerLat, only.markerLng], 16, { animate });
        return;
      }
      const bounds = L.latLngBounds(
        positionedMarkers.map(
          (m) => [m.markerLat, m.markerLng] as [number, number]
        )
      );
      map.fitBounds(bounds, {
        padding: [56, 56],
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
      map.flyTo([targetLat, targetLng], 16, { duration: 0.7 });
    },
    [positionedMarkers]
  );

  const handleSwitchMapLayer = useCallback((nextStyle: MapLayerStyleId) => {
    AndroidBridge.haptic('light');
    setMapLayerStyle(nextStyle);
    setProviderFallbackIndex(0);
    setTileErrorCount(0);
    setHasLoadedTile(false);
    try {
      window.localStorage.setItem(MAP_LAYER_STORAGE_KEY, nextStyle);
    } catch {
      // ignore storage restriction
    }
  }, []);

  const handleRetryTiles = useCallback(() => {
    setProviderFallbackIndex(0);
    setTileErrorCount(0);
    setHasLoadedTile(false);
    tileLayerRef.current?.redraw();
    mapInstanceRef.current?.invalidateSize();
  }, []);

  const handleLocateAdminGps = useCallback(
    async (applyToDraftPin = false) => {
      setIsLocatingAdmin(true);
      setErrorMessage(null);
      try {
        const fix = await captureForegroundGeolocationSafe(8000);
        const map = mapInstanceRef.current;
        if (!fix) {
          setErrorMessage(
            'تعذّر الحصول على موقعك الحالي. تأكد من تفعيل GPS وصلاحية الموقع.'
          );
          return;
        }
        if (map) {
          if (userGpsMarkerRef.current) {
            userGpsMarkerRef.current.remove();
          }
          userGpsMarkerRef.current = L.marker([fix.lat, fix.lng], {
            icon: L.divIcon({
              className: 'nitro-device-marker-wrapper',
              html: '<div class="nitro-user-gps-dot" aria-label="موقعي الحالي"></div>',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            }),
            interactive: false,
            zIndexOffset: 800,
          }).addTo(map);
          map.flyTo([fix.lat, fix.lng], 16, { duration: 0.75 });
        }
        if (applyToDraftPin) {
          setPinDraftCoords({ lat: fix.lat, lng: fix.lng });
          showTransientNotice('تم ضبط الدبوس على موقعك الحالي — اضغط «حفظ الموقع».');
        }
      } finally {
        setIsLocatingAdmin(false);
      }
    },
    [showTransientNotice]
  );

  const startPinningExistingDevice = useCallback(
    (device: AggregatedWifiDeviceLocation) => {
      AndroidBridge.haptic('light');
      setSelectedDeviceId(null);
      setShowAddDeviceForm(false);
      setErrorMessage(null);
      setPinningTarget({
        mode: 'existing',
        device,
        label: getDeviceDisplayLabel(device),
      });
      if (device.isMapped && device.lat !== null && device.lng !== null) {
        setPinDraftCoords({ lat: device.lat, lng: device.lng });
        mapInstanceRef.current?.flyTo([device.lat, device.lng], 16, {
          duration: 0.6,
        });
      } else {
        setPinDraftCoords(null);
      }
      mapSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    },
    []
  );

  const handleStartPinNewDevice = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const cleanSsid = newDeviceSsid.trim();
      const cleanBssid = newDeviceBssid.trim();
      if (!cleanSsid && !cleanBssid) {
        setErrorMessage('أدخل اسم الشبكة (SSID) لتحديد موقع الجهاز على الخريطة.');
        return;
      }
      AndroidBridge.haptic('light');
      setErrorMessage(null);
      setShowAddDeviceForm(false);
      setSelectedDeviceId(null);
      setPinningTarget({
        mode: 'new',
        ssid: cleanSsid,
        bssid: cleanBssid || null,
        label: cleanSsid || cleanBssid,
      });
      const center = mapInstanceRef.current?.getCenter();
      setPinDraftCoords(
        center
          ? { lat: center.lat, lng: center.lng }
          : { lat: ADEN_DEFAULT_CENTER.lat, lng: ADEN_DEFAULT_CENTER.lng }
      );
      mapSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    },
    [newDeviceSsid, newDeviceBssid]
  );

  const handleSavePinnedLocation = useCallback(async () => {
    if (!pinningTarget || !pinDraftCoords) return;
    setIsSavingPin(true);
    setErrorMessage(null);
    try {
      const outcome = await saveManualAdminDeviceLocation({
        currentIndex: indexData,
        device: pinningTarget.mode === 'existing' ? pinningTarget.device : null,
        ssid: pinningTarget.mode === 'new' ? pinningTarget.ssid : undefined,
        bssid: pinningTarget.mode === 'new' ? pinningTarget.bssid : undefined,
        lat: pinDraftCoords.lat,
        lng: pinDraftCoords.lng,
      });
      setIndexData(outcome.updatedIndex);
      publishSummary(outcome.updatedIndex);
      setPinningTarget(null);
      setPinDraftCoords(null);
      setNewDeviceSsid('');
      setNewDeviceBssid('');
      setSelectedDeviceId(outcome.pinnedDeviceId);
      mapInstanceRef.current?.flyTo(
        [pinDraftCoords.lat, pinDraftCoords.lng],
        16,
        { duration: 0.6 }
      );
      AndroidBridge.haptic('success');
      showTransientNotice(`تم تثبيت موقع «${pinningTarget.label}» على الخريطة بنجاح.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'تعذّر حفظ موقع الجهاز. تحقق من الاتصال وصلاحية الإدارة.'
      );
    } finally {
      setIsSavingPin(false);
    }
  }, [pinningTarget, pinDraftCoords, indexData, publishSummary, showTransientNotice]);

  const handleClearManualPin = useCallback(
    async (device: AggregatedWifiDeviceLocation) => {
      if (!indexData) return;
      setIsSavingPin(true);
      setErrorMessage(null);
      try {
        const nextIndex = await clearManualAdminDeviceLocation({
          currentIndex: indexData,
          device,
        });
        setIndexData(nextIndex);
        publishSummary(nextIndex);
        if (!nextIndex.devices.some((d) => d.deviceId === device.deviceId)) {
          setSelectedDeviceId(null);
        }
        AndroidBridge.haptic('light');
        showTransientNotice(
          device.clientCount === 0
            ? 'تم حذف الجهاز اليدوي من الخريطة.'
            : 'تمت إزالة التثبيت اليدوي والعودة لنظام GPS التلقائي.'
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'تعذّر إزالة التثبيت اليدوي حالياً.'
        );
      } finally {
        setIsSavingPin(false);
      }
    },
    [indexData, publishSummary, showTransientNotice]
  );

  // Initialize Leaflet map once per Admin mount (React 19 + StrictMode safe)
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

    const overlayLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!pinningActiveRef.current) return;
      AndroidBridge.haptic('light');
      setPinDraftCoords({
        lat: Math.round(e.latlng.lat * 1e6) / 1e6,
        lng: Math.round(e.latlng.lng * 1e6) / 1e6,
      });
    });

    mapInstanceRef.current = map;
    overlayLayerRef.current = overlayLayer;
    markersLayerRef.current = markersLayer;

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
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      userGpsMarkerRef.current?.remove();
      userGpsMarkerRef.current = null;
      markersLayer.clearLayers();
      overlayLayer.clearLayers();
      tileLayerRef.current?.remove();
      tileLayerRef.current = null;
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      overlayLayerRef.current = null;
      hasAutoFittedRef.current = false;
    };
  }, [isCloudAdmin]);

  // Swap tile layer cleanly whenever layer style or automatic failover index changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
      tileLayerRef.current = null;
    }

    let localLoaded = false;
    let localErrors = 0;

    const tileLayer = L.tileLayer(activeProvider.url, {
      maxZoom: activeProvider.maxZoom,
      maxNativeZoom: activeProvider.maxNativeZoom,
      attribution: activeProvider.attribution,
    });

    tileLayer.on('tileload', () => {
      localLoaded = true;
      setHasLoadedTile(true);
      setTileErrorCount(0);
    });

    tileLayer.on('tileerror', () => {
      localErrors += 1;
      setTileErrorCount((prev) => prev + 1);
      const maxFallbackIndex = MAP_TILE_LAYERS[mapLayerStyle].providers.length - 1;
      if (!localLoaded && localErrors >= 3 && providerFallbackIndex < maxFallbackIndex) {
        setProviderFallbackIndex((prev) => Math.min(maxFallbackIndex, prev + 1));
      }
    });

    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;

    return () => {
      tileLayer.remove();
      tileLayer.off();
    };
  }, [activeProvider, mapLayerStyle, providerFallbackIndex]);

  // Invalidate Leaflet size smoothly after expand/collapse toggle
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const t = window.setTimeout(() => map.invalidateSize(), 160);
    return () => window.clearTimeout(t);
  }, [isMapExpanded]);

  // Render glowing neon device markers + Wi-Fi coverage ring for selected device
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    const overlay = overlayLayerRef.current;
    if (!map || !layer || !overlay) return;

    layer.clearLayers();
    overlay.clearLayers();

    for (const item of positionedMarkers) {
      const isSelected = item.device.deviceId === selectedDeviceId;
      const isManual = item.device.coordinateSource === 'manual_admin';
      const safeLabel = escapeHtmlForLeafletLabel(item.label);
      const countBadge =
        item.device.clientCount > 0
          ? `<span class="nitro-device-marker-count">${item.device.clientCount}</span>`
          : '';

      const icon = L.divIcon({
        className: 'nitro-device-marker-wrapper',
        html: `<button type="button" class="nitro-device-marker-tag${
          isSelected ? ' is-selected' : ''
        }${isManual ? ' is-manual' : ''}" aria-label="${safeLabel}"><span class="nitro-device-marker-name" dir="auto">${safeLabel}</span>${countBadge}<span class="nitro-device-marker-stem" aria-hidden="true"></span></button>`,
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
        if (pinningActiveRef.current) return;
        AndroidBridge.haptic('light');
        setSelectedDeviceId(item.device.deviceId);
        map.flyTo([item.markerLat, item.markerLng], Math.max(map.getZoom(), 16), {
          duration: 0.55,
        });
      });

      marker.addTo(layer);

      if (isSelected) {
        L.circle([item.markerLat, item.markerLng], {
          radius: 55,
          color: isManual ? '#F59E0B' : '#C084FC',
          weight: 1.5,
          dashArray: '5 5',
          fillColor: isManual ? '#F59E0B' : '#C084FC',
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(overlay);
      }
    }

    if (!hasAutoFittedRef.current && positionedMarkers.length > 0) {
      hasAutoFittedRef.current = true;
      fitMapToMarkers(false);
    }
  }, [positionedMarkers, selectedDeviceId, fitMapToMarkers]);

  // Render draggable pin target while in Interactive Pin-Placement Mode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!pinningTarget || !pinDraftCoords) {
      if (draftMarkerRef.current) {
        draftMarkerRef.current.remove();
        draftMarkerRef.current = null;
      }
      return;
    }

    if (draftMarkerRef.current) {
      draftMarkerRef.current.setLatLng([pinDraftCoords.lat, pinDraftCoords.lng]);
      return;
    }

    const draftMarker = L.marker([pinDraftCoords.lat, pinDraftCoords.lng], {
      draggable: true,
      zIndexOffset: 1500,
      icon: L.divIcon({
        className: 'nitro-device-marker-wrapper',
        html: '<div class="nitro-pin-draft-marker" aria-label="دبوس تحديد الموقع"><span class="nitro-pin-draft-pulse"></span><span class="nitro-pin-draft-core"></span></div>',
        iconSize: [34, 34],
        iconAnchor: [0, 0],
      }),
    });

    draftMarker.on('dragend', () => {
      const pos = draftMarker.getLatLng();
      setPinDraftCoords({
        lat: Math.round(pos.lat * 1e6) / 1e6,
        lng: Math.round(pos.lng * 1e6) / 1e6,
      });
    });

    draftMarker.addTo(map);
    draftMarkerRef.current = draftMarker;
  }, [pinningTarget, pinDraftCoords]);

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

  const summary = resolvedIndexData?.summary ?? {
    totalDevices: 0,
    mappedDevices: 0,
    unmappedDevicesCount: 0,
    topDevice: null,
  };

  const maxFallbackIndex = MAP_TILE_LAYERS[mapLayerStyle].providers.length - 1;
  const showTileFallback =
    tileErrorCount >= 3 &&
    !hasLoadedTile &&
    providerFallbackIndex >= maxFallbackIndex;
  const hasMappedDevices = summary.mappedDevices > 0;
  const firstUnmappedDevice = allDevices.find((d) => !d.isMapped) ?? null;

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
          className="relative rounded-[20px] hud-glass-panel border border-purple-500/25 dark:border-[#C084FC]/25 p-4 overflow-hidden"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#C084FC]/60 to-transparent"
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
                    <span className="text-purple-700 dark:text-[#C084FC]">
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
            <span className="w-10 h-10 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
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
            setFilterMode('all');
            if (topDeviceRecord.isMapped) {
              flyToDevice(topDeviceRecord);
            }
            setSelectedDeviceId(topDeviceRecord.deviceId);
          }}
          className={`relative rounded-[20px] hud-glass-panel border p-4 text-right overflow-hidden transition-all ${
            topDeviceRecord
              ? 'border-[#A9833C]/35 dark:border-[#D4B274]/35 hover:border-[#A9833C]/60 dark:hover:border-[#D4B274]/60 cursor-pointer hover:-translate-y-0.5'
              : 'border-slate-200 dark:border-white/[0.08] opacity-85 cursor-default'
          }`}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#D4B274]/65 to-transparent"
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
                    <span className="text-purple-700 dark:text-[#C084FC]">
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

      {/* Search + Filters + Add Device + Refresh Toolbar */}
      <div className="rounded-[20px] hud-glass-panel p-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] border border-indigo-500/15 dark:border-white/[0.1] px-3 focus-within:border-purple-500 dark:focus-within:border-[#C084FC]/60 transition-colors">
            <Search className="w-4 h-4 text-slate-500 dark:text-[#9CA8C7] shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث سريع باسم الجهاز (SSID) أو BSSID..."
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
            <button
              type="button"
              data-testid="device-locations-add-btn"
              onClick={() => {
                AndroidBridge.haptic('light');
                setShowAddDeviceForm((prev) => !prev);
                setPinningTarget(null);
              }}
              className="min-h-[42px] px-3 rounded-xl hud-action-tile border border-amber-500/35 text-xs font-extrabold text-amber-700 dark:text-[#FBBF24] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إضافة جهاز</span>
            </button>

            <button
              type="button"
              data-testid="device-locations-refresh-btn"
              disabled={isRefreshing}
              onClick={() => {
                AndroidBridge.haptic('light');
                void handleRebuildIndex(true);
              }}
              className="min-h-[42px] px-3.5 rounded-xl hud-cta-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 transition-opacity"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshing ? 'جاري التحديث...' : 'تحديث'}</span>
            </button>
          </div>
        </div>

        {/* Status Filter Segmented Bar + Last Updated */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="تصفية الأجهزة حسب حالة الموقع"
            className="inline-flex items-center rounded-xl bg-slate-200/70 dark:bg-white/[0.04] border border-indigo-500/15 dark:border-white/[0.08] p-1 gap-1"
          >
            {(
              [
                { id: 'all', label: `الكل (${summary.totalDevices})` },
                { id: 'mapped', label: `على الخريطة (${summary.mappedDevices})` },
                {
                  id: 'unmapped',
                  label: `بدون موقع (${summary.unmappedDevicesCount})`,
                },
                {
                  id: 'crowded',
                  label: `مزدحمة (${
                    (resolvedIndexData?.devices ?? []).filter(
                      (d) => d.clientCount >= AP_CROWDED_THRESHOLD
                    ).length
                  })`,
                },
              ] as const
            ).map((tab) => {
              const active = filterMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`device-filter-${tab.id}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setFilterMode(tab.id);
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold tabular-nums cursor-pointer transition-colors ${
                    active
                      ? 'bg-purple-600 text-white dark:bg-[#C084FC]/22 dark:text-[#C084FC] dark:border dark:border-[#C084FC]/40'
                      : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-[#FBBF24] shrink-0" />
            <span>
              آخر تحديث:{' '}
              <strong className="text-slate-900 dark:text-white font-bold">
                {resolvedIndexData?.generatedAt
                  ? formatAdenTimestampAr(resolvedIndexData.generatedAt)
                  : 'لم يُحدّث بعد'}
              </strong>
            </span>
          </span>
        </div>

        {/* Add Manual Router / AP Inline Panel */}
        {showAddDeviceForm && (
          <form
            data-testid="add-manual-device-form"
            onSubmit={handleStartPinNewDevice}
            className="rounded-2xl bg-slate-100/90 dark:bg-white/[0.04] border border-amber-500/35 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
                <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
                <span>إضافة جهاز / نقطة بث جديدة على الخريطة</span>
              </div>
              <button
                type="button"
                aria-label="إغلاق نموذج الإضافة"
                onClick={() => setShowAddDeviceForm(false)}
                className="text-slate-500 dark:text-[#9CA8C7] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newDeviceSsid}
                onChange={(e) => setNewDeviceSsid(e.target.value)}
                placeholder="اسم الشبكة (مثال: 5G NITRO 300)"
                aria-label="اسم الشبكة SSID"
                data-testid="new-device-ssid-input"
                required
                className="min-h-[40px] rounded-xl bg-white dark:bg-[#090E21] border border-indigo-500/20 dark:border-white/[0.12] px-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#C084FC]"
              />
              <input
                type="text"
                dir="ltr"
                value={newDeviceBssid}
                onChange={(e) => setNewDeviceBssid(e.target.value)}
                placeholder="BSSID اختياري (aa:bb:cc:dd:ee:ff)"
                aria-label="عنوان BSSID الاختياري"
                data-testid="new-device-bssid-input"
                className="min-h-[40px] rounded-xl bg-white dark:bg-[#090E21] border border-indigo-500/20 dark:border-white/[0.12] px-3 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#C084FC]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddDeviceForm(false)}
                className="min-h-[36px] px-3 rounded-xl text-xs font-bold text-slate-600 dark:text-[#9CA8C7] hover:text-white cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                data-testid="new-device-pick-on-map-btn"
                className="min-h-[36px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090E21] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>تحديد الموقع على الخريطة</span>
              </button>
            </div>
          </form>
        )}

        {statusNotice && (
          <div
            role="status"
            data-testid="device-locations-status-notice"
            className="rounded-xl bg-emerald-500/14 border border-emerald-400/35 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-200 flex items-center gap-2"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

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

      {/* Multi-Layer Interactive Leaflet Map Container */}
      <div
        ref={mapSectionRef}
        className="relative rounded-[22px] hud-glass-panel border border-purple-500/25 dark:border-[#C084FC]/25 overflow-hidden"
      >
        <div
          ref={mapContainerRef}
          data-testid="device-locations-leaflet-map"
          data-map-layer={mapLayerStyle}
          data-map-provider={activeProvider.id}
          className={`nitro-leaflet-map w-full bg-[#070B19] transition-[height] duration-200 ${
            isMapExpanded ? 'h-[68dvh] min-h-[460px]' : 'h-[390px] sm:h-[470px]'
          } ${activeProvider.applyDarkFilter ? 'is-dark-tiles' : ''} ${
            pinningTarget ? 'is-pinning' : ''
          }`}
        />

        {/* Floating Map Layer Switcher & Quick Controls (Top-Right) */}
        <div className="pointer-events-none absolute top-3 right-3 z-[460] flex flex-col items-end gap-2">
          <div
            data-testid="map-layer-switcher"
            role="group"
            aria-label="تبديل طبقة الخريطة"
            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-xl bg-[#090E21]/92 backdrop-blur-md border border-[#C084FC]/30 p-1 shadow-lg"
          >
            <span className="px-1.5 text-[#C084FC]" aria-hidden="true">
              <Layers className="w-3.5 h-3.5" />
            </span>
            {MAP_LAYER_OPTIONS.map((layer) => {
              const isActive = mapLayerStyle === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  data-testid={`map-layer-${layer.id}`}
                  aria-pressed={isActive}
                  onClick={() => handleSwitchMapLayer(layer.id)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#C084FC]/22 text-[#C084FC] border border-[#C084FC]/45'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {layer.labelAr}
                </button>
              );
            })}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              data-testid="map-my-location-btn"
              disabled={isLocatingAdmin}
              aria-label="الانتقال إلى موقعي الحالي"
              title="موقعي الحالي"
              onClick={() => void handleLocateAdminGps(Boolean(pinningTarget))}
              className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-[#090E21]/92 backdrop-blur-md border border-[#C084FC]/30 text-[#C084FC] hover:bg-[#C084FC]/20 text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Navigation
                className={`w-3.5 h-3.5 shrink-0 ${
                  isLocatingAdmin ? 'animate-pulse' : ''
                }`}
              />
              <span className="hidden sm:inline">موقعي</span>
            </button>

            {positionedMarkers.length > 0 && (
              <button
                type="button"
                data-testid="device-locations-fit-bounds-btn"
                aria-label="عرض جميع الأجهزة على الخريطة"
                title="عرض الكل"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  fitMapToMarkers(true);
                }}
                className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-[#090E21]/92 backdrop-blur-md border border-[#C084FC]/30 text-slate-200 hover:text-[#C084FC] text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">عرض الكل</span>
              </button>
            )}

            <button
              type="button"
              data-testid="map-expand-toggle-btn"
              aria-label={isMapExpanded ? 'تصغير الخريطة' : 'توسيع الخريطة'}
              title={isMapExpanded ? 'تصغير' : 'توسيع'}
              onClick={() => {
                AndroidBridge.haptic('light');
                setIsMapExpanded((prev) => !prev);
              }}
              className="min-w-[38px] min-h-[38px] rounded-xl bg-[#090E21]/92 backdrop-blur-md border border-[#C084FC]/30 text-slate-200 hover:text-[#C084FC] flex items-center justify-center shadow-lg cursor-pointer transition-colors"
            >
              {isMapExpanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Interactive Pin-Placement HUD Overlay */}
        {pinningTarget && (
          <div
            data-testid="map-pinning-hud"
            className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex justify-center"
          >
            <div className="pointer-events-auto w-full max-w-lg rounded-2xl bg-[#090E21]/95 backdrop-blur-md border border-amber-400/55 p-3.5 text-white shadow-[0_14px_40px_-10px_rgba(0,0,0,0.92)] space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span className="truncate" dir="auto">
                      تثبيت موقع: {pinningTarget.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#B4C0DC]">
                    {pinDraftCoords ? (
                      <>
                        الإحداثيات المختارة:{' '}
                        <span
                          dir="ltr"
                          className="inline-block font-mono font-bold text-amber-200 tabular-nums"
                        >
                          {formatCoordinatesLabel(
                            pinDraftCoords.lat,
                            pinDraftCoords.lng
                          )}
                        </span>{' '}
                        — اسحب الدبوس أو اضغط على الخريطة للتعديل
                      </>
                    ) : (
                      'اضغط على موقع الجهاز على الخريطة أو استخدم موقعك الحالي (GPS)'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="إلغاء تحديد الموقع"
                  onClick={() => {
                    setPinningTarget(null);
                    setPinDraftCoords(null);
                  }}
                  className="text-slate-400 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isLocatingAdmin}
                  data-testid="map-pin-use-gps-btn"
                  onClick={() => void handleLocateAdminGps(true)}
                  className="min-h-[38px] px-3 rounded-xl bg-[#C084FC]/16 hover:bg-[#C084FC]/24 border border-[#C084FC]/40 text-[#C084FC] text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{isLocatingAdmin ? 'جاري التحديد...' : 'موقعي الحالي'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="map-pin-cancel-btn"
                    onClick={() => {
                      setPinningTarget(null);
                      setPinDraftCoords(null);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-slate-200 cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={!pinDraftCoords || isSavingPin}
                    data-testid="map-pin-save-btn"
                    onClick={() => void handleSavePinnedLocation()}
                    className="min-h-[38px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090E21] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isSavingPin ? 'جاري الحفظ...' : 'حفظ الموقع'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tile Offline / Weak Network Fallback Banner (only after all failover providers fail) */}
        {showTileFallback && (
          <div
            data-testid="device-locations-tile-fallback"
            className="pointer-events-auto absolute top-16 inset-x-3 z-[500] rounded-2xl bg-[#0B1024]/92 border border-amber-400/40 px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-white shadow-lg"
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

        {/* Honest Actionable Empty State when zero mapped devices exist (never covers the map tiles) */}
        {!isLoading && !hasMappedDevices && !pinningTarget && (
          <div
            data-testid="device-locations-empty-map-state"
            className="pointer-events-none absolute inset-x-3 bottom-3 z-[450] flex justify-center"
          >
            <div className="pointer-events-auto max-w-md w-full rounded-2xl bg-[#090E21]/92 backdrop-blur-md border border-[#C084FC]/35 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-2.5 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.85)]">
              <div className="text-center sm:text-right space-y-0.5 min-w-0">
                <h4 className="text-xs font-black text-white">
                  لا توجد أجهزة مثبّتة على الخريطة بعد
                </h4>
                <p className="text-[11px] text-[#B4C0DC] leading-snug">
                  تُجمع الإحداثيات تلقائياً من أجهزة العملاء، أو يمكنك تثبيتها يدوياً الآن.
                </p>
              </div>
              <button
                type="button"
                data-testid="empty-map-pin-first-btn"
                onClick={() => {
                  if (firstUnmappedDevice) {
                    startPinningExistingDevice(firstUnmappedDevice);
                  } else {
                    setShowAddDeviceForm(true);
                  }
                }}
                className="min-h-[36px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {firstUnmappedDevice ? 'تثبيت أول جهاز' : 'إضافة جهاز'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {isLoading && (
          <div className="absolute inset-0 z-[550] bg-[#070B19]/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white">
            <RefreshCw className="w-6 h-6 text-[#C084FC] animate-spin" />
            <span className="text-xs font-bold text-[#CBD5E1]">
              جاري تحميل خريطة أماكن الأجهزة...
            </span>
          </div>
        )}
      </div>

      {/* Unmapped Devices Panel with 1-Tap Pin Action */}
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
                  أجهزة بدون موقع جغرافي ({unmappedDevices.length})
                </h4>
                <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] truncate">
                  ثبّت موقع أي جهاز على الخريطة بضغطة واحدة أو استعرض عملاءه
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unmappedDevices.map((device) => (
              <div
                key={device.deviceId}
                data-testid={`unmapped-device-${device.docId}`}
                className="rounded-xl hud-subpanel hover:border-amber-500/45 p-2.5 flex items-center justify-between gap-2 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setSelectedDeviceId(device.deviceId);
                  }}
                  className="flex-1 min-w-0 text-right cursor-pointer"
                >
                  <div
                    dir="auto"
                    className="text-xs font-black text-slate-900 dark:text-white truncate"
                  >
                    {getDeviceDisplayLabel(device)}
                  </div>
                  <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] tabular-nums truncate">
                    {device.clientCount} عميل ·{' '}
                    <span className={`font-extrabold ${classifyApLoadTier(device.clientCount).colorClass}`}>
                      {classifyApLoadTier(device.clientCount).labelAr}
                    </span>{' '}
                    · {formatAdenTimestampAr(device.lastSeenAt)}
                  </div>
                </button>
                <button
                  type="button"
                  data-testid={`pin-unmapped-${device.docId}`}
                  onClick={() => startPinningExistingDevice(device)}
                  className="min-h-[36px] px-2.5 rounded-xl bg-amber-500/16 hover:bg-amber-500/26 border border-amber-500/40 text-amber-700 dark:text-amber-200 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>تثبيت</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mapped Devices Quick Directory (for instant jump / management) */}
      {mappedDevicesList.length > 0 && (
        <div
          data-testid="device-locations-mapped-list"
          className="rounded-[20px] hud-glass-panel border border-purple-500/20 dark:border-[#C084FC]/20 p-3.5 space-y-2.5"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                الأجهزة المثبّتة على الخريطة ({mappedDevicesList.length})
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] truncate">
                اضغط للانتقال إلى موقع الجهاز وعرض قائمة عملائه
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {mappedDevicesList.map((device) => {
              const sourceMeta = getCoordinateSourceMeta(
                device.coordinateSource,
                device.accurateReadingCount
              );
              const isSelected = device.deviceId === selectedDeviceId;
              return (
                <button
                  key={device.deviceId}
                  type="button"
                  data-testid={`mapped-device-${device.docId}`}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    setSelectedDeviceId(device.deviceId);
                    flyToDevice(device);
                    mapSectionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }}
                  className={`min-h-[52px] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-right cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#C084FC]/14 border border-[#C084FC]/55'
                      : 'hud-subpanel hover:border-[#C084FC]/45'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div
                      dir="auto"
                      className="text-xs font-black text-slate-900 dark:text-white truncate"
                    >
                      {getDeviceDisplayLabel(device)}
                    </div>
                    <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] tabular-nums truncate">
                      {device.clientCount} عميل ·{' '}
                      <span className={`font-extrabold ${classifyApLoadTier(device.clientCount).colorClass}`}>
                        {classifyApLoadTier(device.clientCount).labelAr}
                      </span>{' '}
                      ·{' '}
                      <span
                        className={
                          sourceMeta.tone === 'manual'
                            ? 'text-amber-600 dark:text-amber-300 font-bold'
                            : 'text-purple-700 dark:text-[#C084FC] font-bold'
                        }
                      >
                        {sourceMeta.labelAr}
                      </span>
                    </div>
                  </div>
                  <Wifi
                    className={`w-4 h-4 shrink-0 ${
                      sourceMeta.tone === 'manual'
                        ? 'text-amber-500'
                        : 'text-purple-600 dark:text-[#C084FC]'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Device Details Bottom Sheet / Modal */}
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
        onStartPinLocation={startPinningExistingDevice}
        onClearManualPin={(dev) => void handleClearManualPin(dev)}
        isUpdatingPin={isSavingPin}
      />
    </div>
  );
}
