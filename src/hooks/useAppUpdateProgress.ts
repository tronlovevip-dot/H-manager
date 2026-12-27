import { useCallback, useEffect, useRef, useState } from 'react';
import { AndroidBridge } from '../utils/androidBridge';
import {
  buildWebManifestUrls,
  normalizeOtaProgressPayload,
  OTA_PROGRESS_EVENT_NAME,
  parseRemoteVersionManifest,
  resolveUpdateStageLabelAr,
  shouldShowUpdateProgressBanner,
  WEB_LAST_SEEN_OTA_VERSION_KEY,
  type AppUpdateProgressState,
  type RemoteOtaManifest,
} from '../utils/appUpdateProgressLogic';

export interface UseAppUpdateProgressResult {
  updateState: AppUpdateProgressState | null;
  isBannerVisible: boolean;
  isMinimized: boolean;
  isCheckingManually: boolean;
  manualCheckFeedback: string | null;
  setMinimized: (minimized: boolean) => void;
  dismissUpdateBanner: () => void;
  checkForUpdatesNow: () => Promise<void>;
  startInstallNow: () => Promise<void>;
  applyUpdateNow: () => void;
}

function readStoredWebVersion(): number {
  try {
    const raw = window.localStorage.getItem(WEB_LAST_SEEN_OTA_VERSION_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
  } catch {
    return 0;
  }
}

function writeStoredWebVersion(version: number): void {
  try {
    if (version > 0) {
      window.localStorage.setItem(WEB_LAST_SEEN_OTA_VERSION_KEY, String(Math.round(version)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchLatestWebManifest(): Promise<RemoteOtaManifest | null> {
  const envRepo =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_GITHUB_REPO
      ? String(import.meta.env.VITE_GITHUB_REPO)
      : '';
  const urls = buildWebManifestUrls(envRepo);
  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const json: unknown = await res.json();
      const parsed = parseRemoteVersionManifest(json);
      if (parsed) return parsed;
    } catch {
      // Try next fallback URL
    }
  }
  return null;
}

export function useAppUpdateProgress(): UseAppUpdateProgressResult {
  const [updateState, setUpdateState] = useState<AppUpdateProgressState | null>(() => {
    const initial = AndroidBridge.getOtaProgressState?.();
    return initial ? normalizeOtaProgressPayload(initial) : null;
  });
  const [dismissedVersion, setDismissedVersion] = useState<number | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isCheckingManually, setIsCheckingManually] = useState(false);
  const [manualCheckFeedback, setManualCheckFeedback] = useState<string | null>(null);
  const installTimersRef = useRef<number[]>([]);
  const swWaitingRef = useRef<ServiceWorker | null>(null);

  const clearInstallTimers = useCallback(() => {
    for (const id of installTimersRef.current) {
      window.clearTimeout(id);
    }
    installTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearInstallTimers();
  }, [clearInstallTimers]);

  // Listen to real-time Android OTA progress events (also supports browser event testing)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOtaEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const normalized = normalizeOtaProgressPayload(detail);
      if (!normalized) return;
      setUpdateState(normalized);
      if (
        normalized.stage === 'DOWNLOADING' ||
        normalized.stage === 'EXTRACTING' ||
        normalized.stage === 'READY'
      ) {
        setManualCheckFeedback(null);
      }
      if (normalized.stage === 'IDLE') {
        setIsCheckingManually(false);
      }
    };

    window.addEventListener(OTA_PROGRESS_EVENT_NAME, handleOtaEvent as EventListener);

    // Hydrate current Android OTA snapshot if native bridge is present
    const snapshot = AndroidBridge.getOtaProgressState?.();
    if (snapshot) {
      const normalized = normalizeOtaProgressPayload(snapshot);
      if (normalized && normalized.stage !== 'IDLE') {
        setUpdateState(normalized);
      }
    }

    return () => {
      window.removeEventListener(
        OTA_PROGRESS_EVENT_NAME,
        handleOtaEvent as EventListener
      );
    };
  }, []);

  // Service Worker update listener on Web / PWA (when not inside Android WebView)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      AndroidBridge.hasNativeInterface() ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    let cancelled = false;
    let attachedReg: ServiceWorkerRegistration | null = null;

    const reportSwInstalling = (worker: ServiceWorker) => {
      const versionStamp = Math.floor(Date.now() / 1000);
      setUpdateState({
        stage: 'DOWNLOADING',
        percent: 38,
        version: versionStamp,
        buildNumber: null,
        title: 'تحديث جديد لواجهة نيترو',
        summary: 'تحديث تلقائي لملفات الواجهة وتحسينات الأداء والأمان.',
        changelog: [
          'تنزيل أحدث ملفات الواجهة السريعة.',
          'تحديث المكونات وتحسين استقرار الجلسة.',
        ],
        stageLabelAr: resolveUpdateStageLabelAr('DOWNLOADING', 38),
        downloadedBytes: 0,
        totalBytes: 0,
        updatedAt: new Date().toISOString(),
        source: 'service-worker',
        errorMessage: null,
        timestampMillis: Date.now(),
      });

      worker.addEventListener('statechange', () => {
        if (cancelled) return;
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          swWaitingRef.current = worker;
          setUpdateState((prev) => ({
            stage: 'READY',
            percent: 100,
            version: prev?.version ?? versionStamp,
            buildNumber: prev?.buildNumber ?? null,
            title: prev?.title ?? 'تحديث جديد لواجهة نيترو',
            summary:
              prev?.summary ||
              'اكتمل تنزيل وتجهيز الإصدار الجديد للواجهة بنجاح.',
            changelog: prev?.changelog?.length
              ? prev.changelog
              : [
                  'تحسينات في سرعة الاستجابة وتجربة الاستخدام.',
                  'تحديثات الأمان والاستقرار لحساب العميل والإدارة.',
                ],
            stageLabelAr: resolveUpdateStageLabelAr('READY', 100),
            downloadedBytes: prev?.downloadedBytes ?? 0,
            totalBytes: prev?.totalBytes ?? 0,
            updatedAt: prev?.updatedAt ?? new Date().toISOString(),
            source: 'service-worker',
            errorMessage: null,
            timestampMillis: Date.now(),
          }));
        }
      });
    };

    const onUpdateFound = () => {
      const installing = attachedReg?.installing;
      if (installing) {
        reportSwInstalling(installing);
      }
    };

    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (cancelled || !reg) return;
        attachedReg = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          swWaitingRef.current = reg.waiting;
          setUpdateState({
            stage: 'READY',
            percent: 100,
            version: Math.floor(Date.now() / 1000),
            buildNumber: null,
            title: 'تحديث جديد لواجهة نيترو',
            summary: 'التحديث جاهز للتطبيق الفوري.',
            changelog: [
              'تحديث شامل للواجهة وإصلاحات الأداء.',
              'جاهز للتشغيل فور إعادة تحميل الصفحة.',
            ],
            stageLabelAr: resolveUpdateStageLabelAr('READY', 100),
            downloadedBytes: 0,
            totalBytes: 0,
            updatedAt: new Date().toISOString(),
            source: 'service-worker',
            errorMessage: null,
            timestampMillis: Date.now(),
          });
        }
        reg.addEventListener('updatefound', onUpdateFound);
      })
      .catch(() => {
        // No active SW
      });

    return () => {
      cancelled = true;
      attachedReg?.removeEventListener('updatefound', onUpdateFound);
    };
  }, []);

  const checkForUpdatesNow = useCallback(async () => {
    setIsCheckingManually(true);
    setManualCheckFeedback(null);
    setDismissedVersion(null);
    setIsMinimized(false);

    if (AndroidBridge.hasNativeInterface()) {
      const triggered = AndroidBridge.triggerOtaCheckNow();
      if (!triggered) {
        setIsCheckingManually(false);
        setManualCheckFeedback('تعذر بدء فحص التحديثات حالياً.');
        return;
      }
      // Wait briefly to see if Android reports an active update; otherwise confirm up-to-date
      const timer = window.setTimeout(() => {
        setIsCheckingManually(false);
        setUpdateState((curr) => {
          if (!curr || curr.stage === 'IDLE' || curr.stage === 'CHECKING') {
            setManualCheckFeedback('التطبيق محدّث حالياً إلى آخر إصدار متاح.');
          }
          return curr;
        });
      }, 3600);
      installTimersRef.current.push(timer);
      return;
    }

    try {
      // Trigger SW check if available
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update().catch(() => undefined);
      }

      const manifest = await fetchLatestWebManifest();
      const storedVersion = readStoredWebVersion();

      if (manifest && (storedVersion === 0 || manifest.version > storedVersion)) {
        if (storedVersion === 0) {
          // Record baseline only if user wasn't explicitly checking for newer release
          writeStoredWebVersion(manifest.version);
          setManualCheckFeedback('التطبيق محدّث حالياً إلى آخر إصدار متاح.');
        } else {
          setUpdateState({
            stage: 'AVAILABLE',
            percent: 10,
            version: manifest.version,
            buildNumber: manifest.buildNumber,
            title: manifest.title,
            summary: manifest.summary,
            changelog: manifest.changelog,
            stageLabelAr: resolveUpdateStageLabelAr('AVAILABLE', 10),
            downloadedBytes: 0,
            totalBytes: 0,
            updatedAt: manifest.updatedAt,
            source: 'web-manifest',
            errorMessage: null,
            timestampMillis: Date.now(),
          });
        }
      } else {
        setManualCheckFeedback('التطبيق محدّث حالياً إلى آخر إصدار متاح.');
      }
    } catch {
      setManualCheckFeedback('تعذر الاتصال بخادم التحديثات — تأكد من توفر الإنترنت.');
    } finally {
      setIsCheckingManually(false);
    }
  }, []);

  const startInstallNow = useCallback(async () => {
    clearInstallTimers();
    setIsMinimized(false);

    if (AndroidBridge.hasNativeInterface()) {
      AndroidBridge.triggerOtaCheckNow();
      return;
    }

    // Web manifest / SW staged installation with smooth progress feedback
    const current = updateState;
    if (!current) return;

    const steps: Array<{
      delayMs: number;
      stage: AppUpdateProgressState['stage'];
      percent: number;
    }> = [
      { delayMs: 80, stage: 'DOWNLOADING', percent: 28 },
      { delayMs: 360, stage: 'DOWNLOADING', percent: 64 },
      { delayMs: 680, stage: 'EXTRACTING', percent: 84 },
      { delayMs: 960, stage: 'VERIFYING', percent: 94 },
      { delayMs: 1220, stage: 'READY', percent: 100 },
    ];

    for (const step of steps) {
      const id = window.setTimeout(() => {
        setUpdateState((prev) => {
          if (!prev) return prev;
          if (step.stage === 'READY' && prev.version) {
            writeStoredWebVersion(prev.version);
          }
          return {
            ...prev,
            stage: step.stage,
            percent: step.percent,
            stageLabelAr: resolveUpdateStageLabelAr(step.stage, step.percent),
            timestampMillis: Date.now(),
          };
        });
      }, step.delayMs);
      installTimersRef.current.push(id);
    }
  }, [clearInstallTimers, updateState]);

  const applyUpdateNow = useCallback(() => {
    AndroidBridge.haptic('success');
    if (updateState?.version) {
      writeStoredWebVersion(updateState.version);
    }
    if (AndroidBridge.hasNativeInterface()) {
      const reloaded = AndroidBridge.applyReadyOtaUpdateNow();
      if (reloaded) return;
    }
    if (swWaitingRef.current) {
      try {
        swWaitingRef.current.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // Fallback to direct reload
      }
    }
    window.location.reload();
  }, [updateState?.version]);

  const dismissUpdateBanner = useCallback(() => {
    if (updateState?.version) {
      setDismissedVersion(updateState.version);
    } else {
      setUpdateState(null);
    }
    setIsMinimized(false);
  }, [updateState?.version]);

  const isBannerVisible = shouldShowUpdateProgressBanner(
    updateState,
    dismissedVersion
  );

  return {
    updateState,
    isBannerVisible,
    isMinimized,
    isCheckingManually,
    manualCheckFeedback,
    setMinimized: setIsMinimized,
    dismissUpdateBanner,
    checkForUpdatesNow,
    startInstallNow,
    applyUpdateNow,
  };
}
