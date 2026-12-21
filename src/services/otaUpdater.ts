import { Capacitor, WebView, type PluginListenerHandle } from '@capacitor/core';
import {
  Directory,
  Filesystem,
  type ProgressStatus,
} from '@capacitor/filesystem';
import JSZip from 'jszip';
import type { ActiveOtaUpdateConfig, OtaUpdateRecord } from '../types/ota';
import {
  buildIsolatedUpdateDir,
  buildTempZipPath,
  computeSha256Hex,
  createDefaultOtaInstalledState,
  evaluateBootStateOnStartup,
  inspectZipArchiveEntries,
  OTA_BOOT_HEALTH_TIMEOUT_MS,
  OTA_MAX_EXTRACTED_BYTES,
  OTA_MAX_ZIP_BYTES,
  stripFileUriScheme,
  transitionToConfirmedBoot,
  transitionToPendingBoot,
  transitionToWatchdogRollback,
  validateCompressedZipSize,
  validateExtractedCumulativeSize,
  validateExtractedIndexHtml,
  validateZipEntryPath,
  verifySha256Digest,
  type OtaInstalledState,
  type OtaProgressEvent,
  type ZipEntryDescriptor,
} from '../utils/otaEngineLogic';
import { OTA_HTTPS_URL_REGEX, OTA_SHA256_REGEX } from '../utils/otaLogic';

export type OtaApplicableUpdate = Pick<
  OtaUpdateRecord | ActiveOtaUpdateConfig,
  | 'deploymentVersion'
  | 'versionName'
  | 'zipUrl'
  | 'sha256'
  | 'minNativeVersionCode'
  | 'mandatory'
> & {
  apkUrl?: string;
  comment?: string;
};

export interface OtaApplyResult {
  applied: boolean;
  deploymentVersion: number;
  versionName: string;
  serverBasePath: string;
  bundleDir: string;
  usedNativeBridge: boolean;
  simulated: boolean;
  requiresReload: boolean;
}

export interface OtaBootCheckResult {
  status: 'stable' | 'pending_boot_armed' | 'auto_rolled_back';
  currentDeploymentVersion: number;
  rolledBackFromVersion?: number;
}

export interface NativeUpdaterBridge {
  /**
   * Starts native download, SHA-256 check, Zip Slip protection, and unzip.
   * Accepts JSON payload: `{ zipUrl, sha256, deploymentVersion, versionName, maxZipBytes, maxExtractedBytes }`.
   */
  downloadAndApply?: (payloadJson: string) => void;
  /** Confirms healthy boot to native SharedPreferences and deletes previous bundle dir. */
  confirmBootHealth?: (deploymentVersion: number) => void;
  /** Restores previous bundle basePath (or empty string for bundled assets) natively. */
  rollbackToPrevious?: (
    previousBasePath: string,
    previousDeploymentVersion: number
  ) => boolean;
  /** Returns Android APK BuildConfig.VERSION_CODE / PackageInfo versionCode. */
  getNativeVersionCode?: () => number;
  /** Returns currently active base path from native prefs if available. */
  getCurrentBasePath?: () => string;
}

interface NativeUpdaterProgressPayload {
  stage?: OtaProgressEvent['stage'];
  percent?: number;
  messageAr?: string;
  bytesDownloaded?: number;
  totalBytes?: number;
  filesExtracted?: number;
  totalFiles?: number;
}

interface NativeUpdaterCompletePayload {
  deploymentVersion: number;
  serverBasePath: string;
  bundleDir: string;
  requiresReload?: boolean;
}

interface NativeUpdaterErrorPayload {
  message: string;
}

declare global {
  interface Window {
    NativeUpdater?: NativeUpdaterBridge;
    __onNativeUpdaterProgress?: (payloadJson: string) => void;
    __onNativeUpdaterComplete?: (payloadJson: string) => void;
    __onNativeUpdaterError?: (payloadJson: string) => void;
  }
}

export const OTA_INSTALLED_STATE_STORAGE_KEY = 'nitro_ota_boot_state_v1';
export const OTA_INSTALLED_VERSION_STORAGE_KEY = 'nitro_ota_installed_deployment_version_v1';

let activeBootWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
let updateInFlight = false;

function isProductionBuild(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: { PROD?: boolean } })?.env;
    return Boolean(metaEnv?.PROD);
  } catch {
    return false;
  }
}

function getLocalStorageSafe(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getInstalledOtaState(): OtaInstalledState {
  const storage = getLocalStorageSafe();
  if (!storage) return createDefaultOtaInstalledState();
  try {
    const raw = storage.getItem(OTA_INSTALLED_STATE_STORAGE_KEY);
    if (!raw) return createDefaultOtaInstalledState();
    const parsed = JSON.parse(raw) as Partial<OtaInstalledState>;
    const defaults = createDefaultOtaInstalledState();
    return {
      currentDeploymentVersion:
        typeof parsed.currentDeploymentVersion === 'number' &&
        Number.isInteger(parsed.currentDeploymentVersion) &&
        parsed.currentDeploymentVersion >= 0
          ? parsed.currentDeploymentVersion
          : defaults.currentDeploymentVersion,
      currentBundleDir:
        typeof parsed.currentBundleDir === 'string' ? parsed.currentBundleDir : null,
      currentServerBasePath:
        typeof parsed.currentServerBasePath === 'string'
          ? parsed.currentServerBasePath
          : null,
      bootStatus: parsed.bootStatus === 'pending_boot' ? 'pending_boot' : 'stable',
      previousDeploymentVersion:
        typeof parsed.previousDeploymentVersion === 'number' &&
        Number.isInteger(parsed.previousDeploymentVersion) &&
        parsed.previousDeploymentVersion >= 0
          ? parsed.previousDeploymentVersion
          : 0,
      previousBundleDir:
        typeof parsed.previousBundleDir === 'string' ? parsed.previousBundleDir : null,
      previousServerBasePath:
        typeof parsed.previousServerBasePath === 'string'
          ? parsed.previousServerBasePath
          : null,
      switchedAtMillis:
        typeof parsed.switchedAtMillis === 'number' ? parsed.switchedAtMillis : null,
      bootAttemptCount:
        typeof parsed.bootAttemptCount === 'number' &&
        Number.isInteger(parsed.bootAttemptCount) &&
        parsed.bootAttemptCount >= 0
          ? parsed.bootAttemptCount
          : 0,
      lastFailedDeploymentVersion:
        typeof parsed.lastFailedDeploymentVersion === 'number'
          ? parsed.lastFailedDeploymentVersion
          : null,
      lastConfirmedAtMillis:
        typeof parsed.lastConfirmedAtMillis === 'number'
          ? parsed.lastConfirmedAtMillis
          : null,
    };
  } catch {
    return createDefaultOtaInstalledState();
  }
}

function persistInstalledOtaState(state: OtaInstalledState): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(OTA_INSTALLED_STATE_STORAGE_KEY, JSON.stringify(state));
    storage.setItem(
      OTA_INSTALLED_VERSION_STORAGE_KEY,
      String(state.currentDeploymentVersion)
    );
  } catch {
    // Ignore storage quota issues in restricted preview frames
  }
}

export function getCurrentInstalledDeploymentVersion(): number {
  return getInstalledOtaState().currentDeploymentVersion;
}

export function getNativeAndroidVersionCode(): number {
  if (typeof window !== 'undefined' && window.NativeUpdater?.getNativeVersionCode) {
    try {
      const code = Number(window.NativeUpdater.getNativeVersionCode());
      if (Number.isInteger(code) && code >= 1) {
        return code;
      }
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined' && window.AndroidBridge?.getNativeAppInfoJson) {
    try {
      const raw = window.AndroidBridge.getNativeAppInfoJson();
      if (raw) {
        const parsed = JSON.parse(raw) as { versionCode?: unknown };
        const code = Number(parsed?.versionCode);
        if (Number.isInteger(code) && code >= 1) {
          return code;
        }
      }
    } catch {
      // Fallback below
    }
  }
  return 1;
}

function isNativeCapacitorRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() !== 'web';
  } catch {
    return false;
  }
}

function hasNativeUpdaterBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.NativeUpdater?.downloadAndApply === 'function'
  );
}

export function isNativeOtaRuntime(): boolean {
  return hasNativeUpdaterBridge() || isNativeCapacitorRuntime();
}

export function hasNativeAndroidHostBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.AndroidBridge;
  if (!bridge || typeof bridge.getNativeAppInfoJson !== 'function') {
    return false;
  }
  try {
    const raw = bridge.getNativeAppInfoJson();
    if (!raw || typeof raw !== 'string') return false;
    const parsed = JSON.parse(raw) as { packageName?: unknown; versionCode?: unknown };
    return (
      typeof parsed?.packageName === 'string' &&
      parsed.packageName.trim().length > 0
    );
  } catch {
    return false;
  }
}

function emitProgress(
  onProgress: ((progress: OtaProgressEvent) => void) | undefined,
  event: OtaProgressEvent
): void {
  if (!onProgress) return;
  try {
    onProgress({
      ...event,
      percent: Math.max(0, Math.min(100, Math.round(event.percent))),
    });
  } catch {
    // Never let UI progress callback break critical OTA state transitions
  }
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + CHUNK_SIZE);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function safeDeleteFile(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    // File may not exist; ignore cleanup miss
  }
}

async function safeRemoveDirectory(path: string): Promise<void> {
  try {
    await Filesystem.rmdir({
      path,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // Directory may not exist; ignore cleanup miss
  }
}

async function readCurrentWebViewBasePath(): Promise<string | null> {
  if (typeof window !== 'undefined' && window.NativeUpdater?.getCurrentBasePath) {
    try {
      const path = window.NativeUpdater.getCurrentBasePath();
      if (path && path.trim().length > 0) {
        return stripFileUriScheme(path);
      }
    } catch {
      // Fallback to Capacitor WebView
    }
  }
  if (!isNativeCapacitorRuntime()) {
    return getInstalledOtaState().currentServerBasePath;
  }
  try {
    const result = await WebView.getServerBasePath();
    if (result?.path && result.path.trim().length > 0) {
      return stripFileUriScheme(result.path);
    }
  } catch {
    // Built-in bundled assets when no custom basePath has been set yet
  }
  return null;
}

async function restoreWebViewBasePath(
  restoreServerBasePath: string | null,
  previousDeploymentVersion: number
): Promise<void> {
  if (typeof window !== 'undefined' && window.NativeUpdater?.rollbackToPrevious) {
    try {
      window.NativeUpdater.rollbackToPrevious(
        restoreServerBasePath ?? '',
        previousDeploymentVersion
      );
      return;
    } catch {
      // Fallback to Capacitor WebView below
    }
  }

  if (!isNativeCapacitorRuntime()) {
    return;
  }

  if (restoreServerBasePath && restoreServerBasePath.trim().length > 0) {
    await WebView.setServerBasePath({ path: restoreServerBasePath });
    await WebView.persistServerBasePath();
  } else {
    await WebView.setServerAssetPath({ path: 'public' });
    await WebView.persistServerBasePath();
  }
}

function validateUpdateInput(update: OtaApplicableUpdate): void {
  if (
    !Number.isInteger(update.deploymentVersion) ||
    update.deploymentVersion < 1
  ) {
    throw new Error('رقم نشر التحديث (deploymentVersion) غير صالح.');
  }
  if (
    typeof update.zipUrl !== 'string' ||
    !OTA_HTTPS_URL_REGEX.test(update.zipUrl.trim())
  ) {
    throw new Error('رابط حزمة التحديث (zipUrl) يجب أن يكون رابط HTTPS صالحاً.');
  }
  const normalizedHash =
    typeof update.sha256 === 'string' ? update.sha256.trim().toLowerCase() : '';
  if (!OTA_SHA256_REGEX.test(normalizedHash)) {
    throw new Error('بصمة SHA-256 المطلوبة للتحقق من الحزمة غير صالحة.');
  }
}

async function runNativeBridgeUpdate(
  update: OtaApplicableUpdate,
  onProgress?: (progress: OtaProgressEvent) => void
): Promise<OtaApplyResult> {
  const bridge = window.NativeUpdater;
  if (!bridge?.downloadAndApply) {
    throw new Error('جسر التحديث الأصلي (window.NativeUpdater) غير متاح.');
  }

  const previousState = getInstalledOtaState();
  const previousBasePath =
    previousState.currentServerBasePath ?? (await readCurrentWebViewBasePath());
  const normalizedPreviousState: OtaInstalledState = {
    ...previousState,
    currentServerBasePath: previousBasePath,
  };

  const payload = JSON.stringify({
    zipUrl: update.zipUrl.trim(),
    sha256: update.sha256.trim().toLowerCase(),
    deploymentVersion: update.deploymentVersion,
    versionName: update.versionName,
    maxZipBytes: OTA_MAX_ZIP_BYTES,
    maxExtractedBytes: OTA_MAX_EXTRACTED_BYTES,
  });

  emitProgress(onProgress, {
    stage: 'downloading',
    percent: 5,
    messageAr: 'جاري تنزيل التحديث عبر محرك الأندرويد الأصلي...',
  });

  const result = await new Promise<NativeUpdaterCompletePayload>((resolve, reject) => {
    const cleanup = () => {
      delete window.__onNativeUpdaterProgress;
      delete window.__onNativeUpdaterComplete;
      delete window.__onNativeUpdaterError;
    };

    window.__onNativeUpdaterProgress = (rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson) as NativeUpdaterProgressPayload;
        emitProgress(onProgress, {
          stage: parsed.stage ?? 'downloading',
          percent: typeof parsed.percent === 'number' ? parsed.percent : 0,
          messageAr: parsed.messageAr ?? 'جاري معالجة التحديث...',
          bytesDownloaded: parsed.bytesDownloaded,
          totalBytes: parsed.totalBytes,
          filesExtracted: parsed.filesExtracted,
          totalFiles: parsed.totalFiles,
        });
      } catch {
        // Ignore malformed native progress frame
      }
    };

    window.__onNativeUpdaterComplete = (rawJson: string) => {
      cleanup();
      try {
        const parsed = JSON.parse(rawJson) as NativeUpdaterCompletePayload;
        resolve(parsed);
      } catch {
        reject(new Error('تعذر قراءة استجابة اكتمال التحديث من جسر الأندرويد.'));
      }
    };

    window.__onNativeUpdaterError = (rawJson: string) => {
      cleanup();
      try {
        const parsed = JSON.parse(rawJson) as NativeUpdaterErrorPayload;
        reject(new Error(parsed.message || 'فشل تطبيق التحديث عبر جسر الأندرويد.'));
      } catch {
        reject(new Error(rawJson || 'فشل تطبيق التحديث عبر جسر الأندرويد.'));
      }
    };

    try {
      bridge.downloadAndApply?.(payload);
    } catch (err) {
      cleanup();
      reject(
        err instanceof Error
          ? err
          : new Error('تعذر استدعاء جسر التحديث الأصلي للأندرويد.')
      );
    }
  });

  const nextState = transitionToPendingBoot(normalizedPreviousState, {
    deploymentVersion: update.deploymentVersion,
    bundleDir: result.bundleDir || buildIsolatedUpdateDir(update.deploymentVersion),
    serverBasePath: stripFileUriScheme(result.serverBasePath),
    nowMillis: Date.now(),
  });
  persistInstalledOtaState(nextState);

  emitProgress(onProgress, {
    stage: 'ready',
    percent: 100,
    messageAr: 'تم تجهيز النسخة الجديدة بنجاح — جاري إعادة تشغيل الواجهة...',
  });

  return {
    applied: true,
    deploymentVersion: update.deploymentVersion,
    versionName: update.versionName,
    serverBasePath: nextState.currentServerBasePath ?? '',
    bundleDir: nextState.currentBundleDir ?? buildIsolatedUpdateDir(update.deploymentVersion),
    usedNativeBridge: true,
    simulated: false,
    requiresReload: result.requiresReload ?? true,
  };
}

async function runCapacitorOtaUpdate(
  update: OtaApplicableUpdate,
  onProgress?: (progress: OtaProgressEvent) => void
): Promise<OtaApplyResult> {
  const isolatedDir = buildIsolatedUpdateDir(update.deploymentVersion);
  const tempZipPath = buildTempZipPath(update.deploymentVersion);
  const previousState = getInstalledOtaState();
  const previousBasePath =
    previousState.currentServerBasePath ?? (await readCurrentWebViewBasePath());
  const normalizedPreviousState: OtaInstalledState = {
    ...previousState,
    currentServerBasePath: previousBasePath,
  };

  let progressListener: PluginListenerHandle | null = null;
  let createdIsolatedDir = false;

  try {
    // 1. Download natively via Capacitor Filesystem.downloadFile (bypasses WebView CORS)
    emitProgress(onProgress, {
      stage: 'downloading',
      percent: 2,
      messageAr: 'جاري تنزيل حزمة التحديث بشكل آمن...',
    });

    await safeDeleteFile(tempZipPath);

    let exceededDuringStream = false;
    progressListener = await Filesystem.addListener(
      'progress',
      (status: ProgressStatus) => {
        if (status.url !== update.zipUrl.trim()) return;
        if (
          status.bytes > OTA_MAX_ZIP_BYTES ||
          (status.contentLength > 0 && status.contentLength > OTA_MAX_ZIP_BYTES)
        ) {
          exceededDuringStream = true;
        }
        const ratio =
          status.contentLength > 0
            ? Math.min(1, status.bytes / status.contentLength)
            : 0.25;
        emitProgress(onProgress, {
          stage: 'downloading',
          percent: 5 + ratio * 45, // 5% -> 50%
          messageAr: 'جاري تنزيل حزمة التحديث...',
          bytesDownloaded: status.bytes,
          totalBytes: status.contentLength > 0 ? status.contentLength : undefined,
        });
      }
    );

    const downloadResult = await Filesystem.downloadFile({
      url: update.zipUrl.trim(),
      path: tempZipPath,
      directory: Directory.Data,
      progress: true,
      recursive: true,
    });

    if (progressListener) {
      await progressListener.remove();
      progressListener = null;
    }

    if (exceededDuringStream) {
      throw new Error('حجم الملف المضغوط يتجاوز الحد الأقصى المسموح (50MB).');
    }

    // 2. Enforce compressed size ceiling (50MB) BEFORE loading into JS memory
    const fileStat = await Filesystem.stat({
      path: tempZipPath,
      directory: Directory.Data,
    });
    const statSizeCheck = validateCompressedZipSize(fileStat.size);
    if (!statSizeCheck.valid) {
      throw new Error(statSizeCheck.reason);
    }

    // 3. Read ZIP bytes and verify SHA-256 against Firestore hash
    emitProgress(onProgress, {
      stage: 'verifying',
      percent: 55,
      messageAr: 'جاري التحقق من سلامة وبصمة SHA-256 للحزمة...',
    });

    let zipBytes: Uint8Array;
    if (downloadResult.blob instanceof Blob) {
      zipBytes = new Uint8Array(await downloadResult.blob.arrayBuffer());
    } else {
      const readRes = await Filesystem.readFile({
        path: tempZipPath,
        directory: Directory.Data,
      });
      zipBytes =
        typeof readRes.data === 'string'
          ? decodeBase64ToBytes(readRes.data)
          : new Uint8Array(await readRes.data.arrayBuffer());
    }

    const byteSizeCheck = validateCompressedZipSize(zipBytes.byteLength);
    if (!byteSizeCheck.valid) {
      throw new Error(byteSizeCheck.reason);
    }

    const actualSha256 = await computeSha256Hex(zipBytes);
    if (!verifySha256Digest(actualSha256, update.sha256)) {
      throw new Error(
        'فشل التحقق الأمني: بصمة SHA-256 للحزمة المحمّلة لا تطابق البصمة المعتمدة من الخادم.'
      );
    }

    // 4. Inspect ZIP entries for Zip Slip, symlinks, dangerous extensions, and root index.html
    emitProgress(onProgress, {
      stage: 'extracting',
      percent: 62,
      messageAr: 'جاري فحص بنية الأرشيف ومنع المسارات غير الآمنة...',
    });

    const archive = await JSZip.loadAsync(zipBytes);
    const descriptors: ZipEntryDescriptor[] = [];
    const safeFileEntries: Array<{
      normalizedPath: string;
      zipObj: JSZip.JSZipObject;
    }> = [];

    archive.forEach((relativePath, zipObj) => {
      const internalMeta = zipObj as unknown as {
        _data?: { uncompressedSize?: number };
        unixPermissions?: number | null;
      };
      descriptors.push({
        name: relativePath,
        isDirectory: zipObj.dir,
        uncompressedSize: internalMeta._data?.uncompressedSize,
        unixPermissions: internalMeta.unixPermissions,
      });
      if (!zipObj.dir) {
        const entryCheck = validateZipEntryPath(
          relativePath,
          false,
          internalMeta.unixPermissions
        );
        if (entryCheck.safe && entryCheck.normalizedPath) {
          safeFileEntries.push({
            normalizedPath: entryCheck.normalizedPath,
            zipObj,
          });
        }
      }
    });

    const inspection = inspectZipArchiveEntries(descriptors);
    if (!inspection.valid) {
      throw new Error(inspection.errors[0]);
    }

    // 5. Prepare isolated extraction directory `updates/v_${deploymentVersion}`
    if (isolatedDir !== normalizedPreviousState.currentBundleDir) {
      await safeRemoveDirectory(isolatedDir);
    }
    await Filesystem.mkdir({
      path: isolatedDir,
      directory: Directory.Data,
      recursive: true,
    });
    createdIsolatedDir = true;

    // 6. Extract every validated file while enforcing 150MB actual uncompressed ceiling
    let cumulativeExtractedBytes = 0;
    let extractedIndexHtmlContent: string | null = null;
    const totalFiles = safeFileEntries.length;

    for (let i = 0; i < totalFiles; i += 1) {
      const { normalizedPath, zipObj } = safeFileEntries[i];
      const fileBytes = await zipObj.async('uint8array');

      cumulativeExtractedBytes += fileBytes.byteLength;
      const cumulativeCheck = validateExtractedCumulativeSize(
        cumulativeExtractedBytes
      );
      if (!cumulativeCheck.valid) {
        throw new Error(cumulativeCheck.reason);
      }

      if (normalizedPath === 'index.html') {
        extractedIndexHtmlContent = new TextDecoder('utf-8', {
          fatal: false,
        }).decode(fileBytes);
      }

      await Filesystem.writeFile({
        path: `${isolatedDir}/${normalizedPath}`,
        data: encodeBytesToBase64(fileBytes),
        directory: Directory.Data,
        recursive: true,
      });

      const extractRatio = (i + 1) / Math.max(1, totalFiles);
      emitProgress(onProgress, {
        stage: 'extracting',
        percent: 65 + extractRatio * 25, // 65% -> 90%
        messageAr: `جاري فك ضغط الملفات (${i + 1}/${totalFiles})...`,
        filesExtracted: i + 1,
        totalFiles,
      });
    }

    // 7. Verify extracted index.html exists and is structurally valid BEFORE any WebView switch
    emitProgress(onProgress, {
      stage: 'validating',
      percent: 93,
      messageAr: 'جاري التحقق من سلامة ملف التشغيل index.html...',
    });

    const indexCheck = validateExtractedIndexHtml(extractedIndexHtmlContent ?? '');
    if (!indexCheck.valid) {
      throw new Error(indexCheck.reason);
    }

    // Double-check index.html physically exists on disk inside the isolated folder
    const indexStat = await Filesystem.stat({
      path: `${isolatedDir}/index.html`,
      directory: Directory.Data,
    });
    if (!indexStat || indexStat.size <= 0) {
      throw new Error('تعذر التحقق من وجود ملف index.html بعد الاستخراج.');
    }

    // Temp ZIP is no longer needed once extraction & integrity passed
    await safeDeleteFile(tempZipPath);

    // 8. Resolve absolute path, persist pending_boot (keeping previous version intact!), and switch WebView
    emitProgress(onProgress, {
      stage: 'switching',
      percent: 97,
      messageAr: 'جاري تفعيل النسخة الجديدة وتأمين مسار الاستعادة...',
    });

    const uriResult = await Filesystem.getUri({
      path: isolatedDir,
      directory: Directory.Data,
    });
    const resolvedBasePath = stripFileUriScheme(uriResult.uri);

    const nextState = transitionToPendingBoot(normalizedPreviousState, {
      deploymentVersion: update.deploymentVersion,
      bundleDir: isolatedDir,
      serverBasePath: resolvedBasePath,
      nowMillis: Date.now(),
    });
    persistInstalledOtaState(nextState);

    await WebView.setServerBasePath({ path: resolvedBasePath });
    await WebView.persistServerBasePath();

    emitProgress(onProgress, {
      stage: 'ready',
      percent: 100,
      messageAr: 'اكتمل تثبيت التحديث بنجاح.',
    });

    return {
      applied: true,
      deploymentVersion: update.deploymentVersion,
      versionName: update.versionName,
      serverBasePath: resolvedBasePath,
      bundleDir: isolatedDir,
      usedNativeBridge: false,
      simulated: false,
      requiresReload: true,
    };
  } catch (error) {
    if (progressListener) {
      try {
        await progressListener.remove();
      } catch {
        // Ignore listener removal error
      }
    }
    // Always remove temporary ZIP immediately on failure (including SHA-256 mismatch)
    await safeDeleteFile(tempZipPath);
    // Clean up failed isolated directory if it is not the currently active version
    if (
      createdIsolatedDir &&
      isolatedDir !== normalizedPreviousState.currentBundleDir
    ) {
      await safeRemoveDirectory(isolatedDir);
    }

    const message =
      error instanceof Error
        ? error.message
        : 'حدث خطأ غير متوقع أثناء تنزيل أو تطبيق التحديث.';
    emitProgress(onProgress, {
      stage: 'error',
      percent: 0,
      messageAr: message,
    });
    throw new Error(message);
  }
}

async function runDevBrowserSimulation(
  update: OtaApplicableUpdate,
  onProgress?: (progress: OtaProgressEvent) => void
): Promise<OtaApplyResult> {
  if (isProductionBuild()) {
    throw new Error(
      'تطبيق التحديث الهوائي لملفات WebView يتطلب بيئة تطبيق أندرويد/Capacitor ولا تتوفر المحاكاة في وضع الإنتاج.'
    );
  }

  const steps: Array<{
    stage: OtaProgressEvent['stage'];
    percent: number;
    messageAr: string;
    delayMs: number;
  }> = [
    {
      stage: 'downloading',
      percent: 12,
      messageAr: 'محاكاة (تطوير): بدء تنزيل حزمة التحديث...',
      delayMs: 180,
    },
    {
      stage: 'downloading',
      percent: 34,
      messageAr: 'محاكاة (تطوير): جاري تنزيل حزمة التحديث...',
      delayMs: 220,
    },
    {
      stage: 'downloading',
      percent: 54,
      messageAr: 'محاكاة (تطوير): اكتمل تنزيل الحزمة...',
      delayMs: 180,
    },
    {
      stage: 'verifying',
      percent: 68,
      messageAr: 'محاكاة (تطوير): التحقق من بصمة SHA-256...',
      delayMs: 200,
    },
    {
      stage: 'extracting',
      percent: 82,
      messageAr: 'محاكاة (تطوير): فك الضغط في مجلد معزول وفحص Zip Slip...',
      delayMs: 220,
    },
    {
      stage: 'validating',
      percent: 92,
      messageAr: 'محاكاة (تطوير): التحقق من سلامة index.html...',
      delayMs: 160,
    },
    {
      stage: 'switching',
      percent: 98,
      messageAr: 'محاكاة (تطوير): تفعيل النسخة كـ pending_boot...',
      delayMs: 160,
    },
  ];

  for (const step of steps) {
    emitProgress(onProgress, {
      stage: step.stage,
      percent: step.percent,
      messageAr: step.messageAr,
      simulated: true,
    });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, step.delayMs);
    });
  }

  const isolatedDir = buildIsolatedUpdateDir(update.deploymentVersion);
  const simulatedBasePath = `/dev-simulated/${isolatedDir}`;
  const currentState = getInstalledOtaState();
  const nextState = transitionToPendingBoot(currentState, {
    deploymentVersion: update.deploymentVersion,
    bundleDir: isolatedDir,
    serverBasePath: simulatedBasePath,
    nowMillis: Date.now(),
  });
  persistInstalledOtaState(nextState);

  emitProgress(onProgress, {
    stage: 'ready',
    percent: 100,
    messageAr: 'محاكاة (تطوير): اكتمل تثبيت التحديث بنجاح.',
    simulated: true,
  });

  return {
    applied: true,
    deploymentVersion: update.deploymentVersion,
    versionName: update.versionName,
    serverBasePath: simulatedBasePath,
    bundleDir: isolatedDir,
    usedNativeBridge: false,
    simulated: true,
    requiresReload: false,
  };
}

/**
 * Downloads, verifies (50MB/150MB caps, SHA-256, Zip Slip, index.html), extracts into
 * an isolated `updates/v_${deploymentVersion}` folder in `Directory.Data`, and switches
 * WebView base path with Boot Health Handshake (`pending_boot`).
 */
export async function downloadAndApplyUpdate(
  update: OtaApplicableUpdate,
  onProgress?: (progress: OtaProgressEvent) => void
): Promise<OtaApplyResult> {
  if (updateInFlight) {
    throw new Error('توجد عملية تحديث هوائي قيد التنفيذ بالفعل.');
  }

  validateUpdateInput(update);
  updateInFlight = true;

  try {
    if (hasNativeUpdaterBridge()) {
      return await runNativeBridgeUpdate(update, onProgress);
    }

    if (isNativeCapacitorRuntime()) {
      return await runCapacitorOtaUpdate(update, onProgress);
    }

    return await runDevBrowserSimulation(update, onProgress);
  } finally {
    updateInFlight = false;
  }
}

/**
 * Boot Health Handshake confirmation.
 * Must be called by the app during startup (within 10 seconds) once the UI has
 * mounted cleanly. Marks the active update `stable` and ONLY THEN deletes the
 * preserved previous version's directory.
 */
export async function confirmBootHealth(): Promise<boolean> {
  if (activeBootWatchdogTimer !== null) {
    clearTimeout(activeBootWatchdogTimer);
    activeBootWatchdogTimer = null;
  }

  const current = getInstalledOtaState();
  const { nextState, obsoleteBundleDirToDelete, wasPending } =
    transitionToConfirmedBoot(current, Date.now());

  if (!wasPending) {
    return false;
  }

  persistInstalledOtaState(nextState);

  if (typeof window !== 'undefined' && window.NativeUpdater?.confirmBootHealth) {
    try {
      window.NativeUpdater.confirmBootHealth(nextState.currentDeploymentVersion);
    } catch {
      // Ignore native bridge confirmation error after JS state persisted
    }
  }

  // Delete previous version directory ONLY AFTER boot health is confirmed!
  if (obsoleteBundleDirToDelete && isNativeCapacitorRuntime()) {
    await safeRemoveDirectory(obsoleteBundleDirToDelete);
  }

  return true;
}

/**
 * Startup Boot Guard (Boot Health Handshake Watchdog).
 * Call as early as possible when the app initializes:
 * - If a previous `pending_boot` crashed before `confirmBootHealth()` ran,
 *   immediately restores the previous WebView basePath and cleans up the broken folder.
 * - If this is the first launch of a `pending_boot` version, arms a 10-second
 *   watchdog that automatically rolls back if `confirmBootHealth()` is not called in time.
 */
export async function initializeOtaBootGuard(
  onAutoRollback?: (failedDeploymentVersion: number) => void
): Promise<OtaBootCheckResult> {
  const current = getInstalledOtaState();
  const decision = evaluateBootStateOnStartup(current);

  if (decision.type === 'ALREADY_STABLE') {
    return {
      status: 'stable',
      currentDeploymentVersion: decision.nextState.currentDeploymentVersion,
    };
  }

  if (decision.type === 'AUTO_ROLLBACK_REQUIRED') {
    persistInstalledOtaState(decision.nextState);
    await restoreWebViewBasePath(
      decision.restoreServerBasePath,
      decision.nextState.currentDeploymentVersion
    );
    if (decision.failedBundleDir && isNativeCapacitorRuntime()) {
      await safeRemoveDirectory(decision.failedBundleDir);
    }
    onAutoRollback?.(decision.failedDeploymentVersion);
    return {
      status: 'auto_rolled_back',
      currentDeploymentVersion: decision.nextState.currentDeploymentVersion,
      rolledBackFromVersion: decision.failedDeploymentVersion,
    };
  }

  // START_HEALTH_WINDOW: persist incremented bootAttemptCount immediately so any
  // unhandled crash before confirmBootHealth() triggers rollback on next launch.
  persistInstalledOtaState(decision.nextState);

  if (activeBootWatchdogTimer !== null) {
    clearTimeout(activeBootWatchdogTimer);
  }
  activeBootWatchdogTimer = setTimeout(() => {
    activeBootWatchdogTimer = null;
    void (async () => {
      const latest = getInstalledOtaState();
      if (latest.bootStatus !== 'pending_boot') return;
      const rollback = transitionToWatchdogRollback(latest);
      persistInstalledOtaState(rollback.nextState);
      await restoreWebViewBasePath(
        rollback.restoreServerBasePath,
        rollback.nextState.currentDeploymentVersion
      );
      if (rollback.failedBundleDir && isNativeCapacitorRuntime()) {
        await safeRemoveDirectory(rollback.failedBundleDir);
      }
      onAutoRollback?.(rollback.failedDeploymentVersion);
    })();
  }, OTA_BOOT_HEALTH_TIMEOUT_MS);

  return {
    status: 'pending_boot_armed',
    currentDeploymentVersion: decision.nextState.currentDeploymentVersion,
  };
}
