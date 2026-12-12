/**
 * Pure OTA Engine Security, Archive Validation & Boot Health Handshake Logic.
 *
 * Decoupled from Capacitor/WebView/DOM runtimes so every security boundary
 * (size caps, SHA-256 verification, Zip Slip prevention, index.html validation,
 * and 10-second Boot Health Handshake recovery) is unit-tested deterministically.
 */

export const OTA_MAX_ZIP_BYTES = 50 * 1024 * 1024; // 50 MB compressed limit
export const OTA_MAX_EXTRACTED_BYTES = 150 * 1024 * 1024; // 150 MB uncompressed limit
export const OTA_MAX_ARCHIVE_ENTRIES = 5_000;
export const OTA_MAX_INDEX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB sanity cap for index.html
export const OTA_MIN_INDEX_HTML_BYTES = 32;
export const OTA_BOOT_HEALTH_TIMEOUT_MS = 10_000; // 10 seconds handshake window
export const OTA_UPDATES_ROOT_DIR = 'updates';

const BLOCKED_DANGEROUS_EXTENSIONS = new Set([
  'apk',
  'dex',
  'so',
  'sh',
  'bash',
  'zsh',
  'bat',
  'cmd',
  'exe',
  'dll',
  'msi',
  'jar',
  'class',
  'php',
  'py',
  'rb',
  'pl',
  'ps1',
  'vbs',
  'elf',
  'com',
  'scr',
  'pif',
  'sys',
]);

const ALLOWED_WEB_BUNDLE_EXTENSIONS = new Set([
  'html',
  'htm',
  'js',
  'mjs',
  'cjs',
  'css',
  'map',
  'json',
  'webmanifest',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'ico',
  'avif',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'mp4',
  'webm',
  'txt',
  'xml',
  'wasm',
  'lottie',
]);

export type OtaBootStatus = 'stable' | 'pending_boot';

export type OtaUpdateStage =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'validating'
  | 'switching'
  | 'ready'
  | 'rolling_back'
  | 'error';

export interface OtaProgressEvent {
  stage: OtaUpdateStage;
  /** Overall normalized percentage in [0, 100]. */
  percent: number;
  /** Human-readable Arabic status message. */
  messageAr: string;
  bytesDownloaded?: number;
  totalBytes?: number;
  filesExtracted?: number;
  totalFiles?: number;
  simulated?: boolean;
}

export interface OtaInstalledState {
  currentDeploymentVersion: number;
  currentBundleDir: string | null;
  currentServerBasePath: string | null;
  bootStatus: OtaBootStatus;
  previousDeploymentVersion: number;
  previousBundleDir: string | null;
  previousServerBasePath: string | null;
  switchedAtMillis: number | null;
  bootAttemptCount: number;
  lastFailedDeploymentVersion: number | null;
  lastConfirmedAtMillis: number | null;
}

export interface ZipEntryDescriptor {
  name: string;
  isDirectory: boolean;
  /** Uncompressed size in bytes if known from header (actual bytes are also checked). */
  uncompressedSize?: number;
  /** Optional Unix mode bits from ZIP central directory (used to block symlinks). */
  unixPermissions?: number | null;
}

export interface ZipEntryValidationResult {
  safe: boolean;
  normalizedPath?: string;
  reason?: string;
}

export interface ZipArchiveInspectionResult {
  valid: boolean;
  fileCount: number;
  estimatedTotalBytes: number;
  hasRootIndexHtml: boolean;
  errors: string[];
}

export function createDefaultOtaInstalledState(): OtaInstalledState {
  return {
    currentDeploymentVersion: 0,
    currentBundleDir: null,
    currentServerBasePath: null,
    bootStatus: 'stable',
    previousDeploymentVersion: 0,
    previousBundleDir: null,
    previousServerBasePath: null,
    switchedAtMillis: null,
    bootAttemptCount: 0,
    lastFailedDeploymentVersion: null,
    lastConfirmedAtMillis: null,
  };
}

export function buildIsolatedUpdateDir(deploymentVersion: number): string {
  if (!Number.isInteger(deploymentVersion) || deploymentVersion < 1) {
    throw new Error('رقم نشر التحديث (deploymentVersion) يجب أن يكون عدداً صحيحاً موجباً.');
  }
  return `${OTA_UPDATES_ROOT_DIR}/v_${deploymentVersion}`;
}

export function buildTempZipPath(deploymentVersion: number): string {
  if (!Number.isInteger(deploymentVersion) || deploymentVersion < 1) {
    throw new Error('رقم نشر التحديث (deploymentVersion) يجب أن يكون عدداً صحيحاً موجباً.');
  }
  return `${OTA_UPDATES_ROOT_DIR}/tmp_v_${deploymentVersion}.zip`;
}

export function stripFileUriScheme(rawUri: string): string {
  const trimmed = rawUri.trim();
  const withoutScheme = trimmed.startsWith('file://')
    ? trimmed.slice('file://'.length)
    : trimmed;
  // Remove trailing slashes except for root "/"
  return withoutScheme.length > 1 ? withoutScheme.replace(/\/+$/, '') : withoutScheme;
}

export function validateCompressedZipSize(byteLength: number): {
  valid: boolean;
  reason?: string;
} {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return { valid: false, reason: 'حجم حزمة التحديث المحمّلة غير صالح أو فارغ.' };
  }
  if (byteLength > OTA_MAX_ZIP_BYTES) {
    const sizeMb = (byteLength / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      reason: `حجم الملف المضغوط (${sizeMb}MB) يتجاوز الحد الأقصى المسموح (50MB).`,
    };
  }
  return { valid: true };
}

export function validateExtractedCumulativeSize(totalBytes: number): {
  valid: boolean;
  reason?: string;
} {
  if (!Number.isFinite(totalBytes) || totalBytes < 0) {
    return { valid: false, reason: 'حجم الملفات المفكوكة غير صالح.' };
  }
  if (totalBytes > OTA_MAX_EXTRACTED_BYTES) {
    const sizeMb = (totalBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      reason: `حجم الملفات بعد فك الضغط (${sizeMb}MB) يتجاوز الحد الأقصى المسموح لحماية الذاكرة (150MB).`,
    };
  }
  return { valid: true };
}

/**
 * Constant-time SHA-256 hex digest comparison (case-insensitive normalized to lowercase).
 */
export function verifySha256Digest(
  actualHex: string,
  expectedHex: string
): boolean {
  const a = actualHex.trim().toLowerCase();
  const b = expectedHex.trim().toLowerCase();
  if (a.length !== 64 || b.length !== 64) {
    return false;
  }
  if (!/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < 64; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes lowercase 64-char SHA-256 hex digest using Web Crypto SubtleCrypto.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('واجهة التشفير Web Crypto غير متوفرة لحساب SHA-256.');
  }
  // Ensure a clean ArrayBuffer slice (handles views with non-zero byteOffset)
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digestBuffer = await subtle.digest('SHA-256', copy.buffer);
  const digestBytes = new Uint8Array(digestBuffer);
  let hex = '';
  for (let i = 0; i < digestBytes.length; i += 1) {
    hex += digestBytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Validates a single ZIP entry path against Zip Slip, absolute paths,
 * symlinks, dotfiles, and unexpected/executable file extensions.
 */
export function validateZipEntryPath(
  rawPath: string,
  isDirectory: boolean,
  unixPermissions?: number | null
): ZipEntryValidationResult {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    return { safe: false, reason: 'مسار فارغ داخل حزمة التحديث.' };
  }

  // Block Unix symlinks (S_IFLNK = 0o120000)
  if (
    typeof unixPermissions === 'number' &&
    (unixPermissions & 0o170000) === 0o120000
  ) {
    return {
      safe: false,
      reason: `تم رفض رابط رمزي (symlink) غير مسموح داخل الحزمة: ${rawPath}`,
    };
  }

  // Block null bytes and ASCII control characters
  if (/[\x00-\x1f\x7f]/.test(rawPath)) {
    return {
      safe: false,
      reason: `تم رفض مسار يحتوي على محارف تحكم غير صالحة: ${rawPath}`,
    };
  }

  // Block backslashes (Windows-style traversal smuggling)
  if (rawPath.includes('\\')) {
    return {
      safe: false,
      reason: `تم رفض مسار يحتوي على شرطة مائلة عكسية (Zip Slip): ${rawPath}`,
    };
  }

  // Block absolute paths (leading `/` or drive letter `C:`)
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    return {
      safe: false,
      reason: `تم رفض مسار مطلق داخل حزمة التحديث (Zip Slip): ${rawPath}`,
    };
  }

  const trimmed = isDirectory ? rawPath.replace(/\/+$/, '') : rawPath;
  if (trimmed.length === 0) {
    return { safe: false, reason: 'مسار مجلد فارغ داخل الحزمة.' };
  }

  if (trimmed.includes('//')) {
    return {
      safe: false,
      reason: `تم رفض مسار غير منتظم يحتوي على شرطات مكررة: ${rawPath}`,
    };
  }

  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      return {
        safe: false,
        reason: `تم اكتشاف محاولة اجتياز مسار (Zip Slip): ${rawPath}`,
      };
    }
    if (segment.startsWith('.')) {
      return {
        safe: false,
        reason: `تم رفض ملف أو مجلد مخفي غير متوقع داخل الحزمة: ${rawPath}`,
      };
    }
    if (segment === '__MACOSX') {
      return {
        safe: false,
        reason: `تم رفض ملف نظام غير متوقع (__MACOSX) داخل الحزمة: ${rawPath}`,
      };
    }
  }

  if (!isDirectory) {
    const fileName = segments[segments.length - 1];
    const dotIndex = fileName.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex === fileName.length - 1) {
      return {
        safe: false,
        reason: `تم رفض ملف بدون امتداد معروف داخل الحزمة: ${rawPath}`,
      };
    }
    const ext = fileName.slice(dotIndex + 1).toLowerCase();
    if (BLOCKED_DANGEROUS_EXTENSIONS.has(ext) || !ALLOWED_WEB_BUNDLE_EXTENSIONS.has(ext)) {
      return {
        safe: false,
        reason: `تم رفض نوع ملف غير متوقع أو محظور (.${ext}) داخل الحزمة: ${rawPath}`,
      };
    }
  }

  return {
    safe: true,
    normalizedPath: trimmed,
  };
}

/**
 * Pre-inspects all ZIP archive entries BEFORE writing a single byte to disk.
 * Rejects Zip Slip paths, symlinks, unexpected files, entry-count floods,
 * oversized declared uncompressed sizes, and missing root `index.html`.
 */
export function inspectZipArchiveEntries(
  entries: ReadonlyArray<ZipEntryDescriptor>
): ZipArchiveInspectionResult {
  const errors: string[] = [];
  let fileCount = 0;
  let estimatedTotalBytes = 0;
  let hasRootIndexHtml = false;

  if (entries.length === 0) {
    return {
      valid: false,
      fileCount: 0,
      estimatedTotalBytes: 0,
      hasRootIndexHtml: false,
      errors: ['حزمة التحديث فارغة تماماً.'],
    };
  }

  if (entries.length > OTA_MAX_ARCHIVE_ENTRIES) {
    return {
      valid: false,
      fileCount: entries.length,
      estimatedTotalBytes: 0,
      hasRootIndexHtml: false,
      errors: [`عدد الملفات داخل الحزمة يتجاوز الحد الأقصى المسموح (${OTA_MAX_ARCHIVE_ENTRIES}).`],
    };
  }

  for (const entry of entries) {
    const check = validateZipEntryPath(
      entry.name,
      entry.isDirectory,
      entry.unixPermissions
    );
    if (!check.safe) {
      errors.push(check.reason ?? `مسار غير آمن: ${entry.name}`);
      continue;
    }

    if (!entry.isDirectory) {
      fileCount += 1;
      if (check.normalizedPath === 'index.html') {
        hasRootIndexHtml = true;
      }
      if (typeof entry.uncompressedSize === 'number' && entry.uncompressedSize > 0) {
        estimatedTotalBytes += entry.uncompressedSize;
        if (estimatedTotalBytes > OTA_MAX_EXTRACTED_BYTES) {
          errors.push(
            'الحجم الإجمالي المعلن للملفات داخل الحزمة يتجاوز الحد الأقصى المسموح (150MB).'
          );
          break;
        }
      }
    }
  }

  if (!hasRootIndexHtml) {
    errors.push('ملف index.html الرئيسي مفقود من جذر حزمة التحديث.');
  }

  return {
    valid: errors.length === 0,
    fileCount,
    estimatedTotalBytes,
    hasRootIndexHtml,
    errors,
  };
}

/**
 * Validates that extracted `index.html` is intact, non-empty, and structurally valid HTML.
 */
export function validateExtractedIndexHtml(htmlContent: string): {
  valid: boolean;
  reason?: string;
} {
  if (typeof htmlContent !== 'string') {
    return { valid: false, reason: 'تعذر قراءة محتوى index.html.' };
  }
  const byteLength = new TextEncoder().encode(htmlContent).byteLength;
  if (byteLength < OTA_MIN_INDEX_HTML_BYTES) {
    return { valid: false, reason: 'ملف index.html فارغ أو تالف (حجمه أصغر من المتوقع).' };
  }
  if (byteLength > OTA_MAX_INDEX_HTML_BYTES) {
    return { valid: false, reason: 'حجم ملف index.html يتجاوز الحد المنطقي المسموح (2MB).' };
  }
  const lower = htmlContent.toLowerCase();
  const hasHtmlOpen = lower.includes('<!doctype html') || lower.includes('<html');
  const hasHtmlClose = lower.includes('</html>');
  const hasBodyOrRoot = lower.includes('<body') || lower.includes('id="root"') || lower.includes("id='root'");
  if (!hasHtmlOpen || !hasHtmlClose || !hasBodyOrRoot) {
    return {
      valid: false,
      reason: 'بنية ملف index.html غير مكتملة أو تالفة؛ تم إلغاء التبديل لحماية التطبيق.',
    };
  }
  return { valid: true };
}

/**
 * Transitions state to `pending_boot` right before switching WebView serverBasePath.
 * Preserves the last known-good (`stable`) version's directory & basePath untouched
 * so rollback is guaranteed if boot fails.
 */
export function transitionToPendingBoot(
  current: OtaInstalledState,
  next: {
    deploymentVersion: number;
    bundleDir: string;
    serverBasePath: string;
    nowMillis: number;
  }
): OtaInstalledState {
  // Never overwrite the preserved known-good fallback with an unconfirmed pending version
  const preserveFromCurrent = current.bootStatus === 'stable';

  return {
    currentDeploymentVersion: next.deploymentVersion,
    currentBundleDir: next.bundleDir,
    currentServerBasePath: next.serverBasePath,
    bootStatus: 'pending_boot',
    previousDeploymentVersion: preserveFromCurrent
      ? current.currentDeploymentVersion
      : current.previousDeploymentVersion,
    previousBundleDir: preserveFromCurrent
      ? current.currentBundleDir
      : current.previousBundleDir,
    previousServerBasePath: preserveFromCurrent
      ? current.currentServerBasePath
      : current.previousServerBasePath,
    switchedAtMillis: next.nowMillis,
    bootAttemptCount: 0,
    lastFailedDeploymentVersion: current.lastFailedDeploymentVersion,
    lastConfirmedAtMillis: current.lastConfirmedAtMillis,
  };
}

export type BootStartupAction =
  | {
      type: 'ALREADY_STABLE';
      nextState: OtaInstalledState;
    }
  | {
      type: 'START_HEALTH_WINDOW';
      nextState: OtaInstalledState;
      timeoutMs: number;
    }
  | {
      type: 'AUTO_ROLLBACK_REQUIRED';
      nextState: OtaInstalledState;
      restoreServerBasePath: string | null;
      failedBundleDir: string | null;
      failedDeploymentVersion: number;
    };

/**
 * Evaluates persisted boot state on app startup:
 * - `stable` => no action needed.
 * - `pending_boot` with `bootAttemptCount === 0` => arms 10-second health handshake window
 *   and increments `bootAttemptCount` to 1 immediately so a crash before confirmation
 *   triggers automatic rollback on the next launch!
 * - `pending_boot` with `bootAttemptCount >= 1` => previous launch failed to confirm!
 *   Immediately orders rollback to `previousServerBasePath` (or built-in assets if null).
 */
export function evaluateBootStateOnStartup(
  state: OtaInstalledState
): BootStartupAction {
  if (state.bootStatus !== 'pending_boot') {
    return { type: 'ALREADY_STABLE', nextState: state };
  }

  if (state.bootAttemptCount === 0) {
    return {
      type: 'START_HEALTH_WINDOW',
      nextState: {
        ...state,
        bootAttemptCount: 1,
      },
      timeoutMs: OTA_BOOT_HEALTH_TIMEOUT_MS,
    };
  }

  const failedBundleDir =
    state.currentBundleDir && state.currentBundleDir !== state.previousBundleDir
      ? state.currentBundleDir
      : null;

  return {
    type: 'AUTO_ROLLBACK_REQUIRED',
    nextState: {
      currentDeploymentVersion: state.previousDeploymentVersion,
      currentBundleDir: state.previousBundleDir,
      currentServerBasePath: state.previousServerBasePath,
      bootStatus: 'stable',
      previousDeploymentVersion: 0,
      previousBundleDir: null,
      previousServerBasePath: null,
      switchedAtMillis: null,
      bootAttemptCount: 0,
      lastFailedDeploymentVersion: state.currentDeploymentVersion,
      lastConfirmedAtMillis: state.lastConfirmedAtMillis,
    },
    restoreServerBasePath: state.previousServerBasePath,
    failedBundleDir,
    failedDeploymentVersion: state.currentDeploymentVersion,
  };
}

/**
 * Called by `confirmBootHealth()` when the newly loaded app renders cleanly
 * within the 10-second boot window. Marks the release `stable` and returns the
 * previous bundle directory that can now be safely deleted.
 */
export function transitionToConfirmedBoot(
  state: OtaInstalledState,
  nowMillis: number
): {
  nextState: OtaInstalledState;
  obsoleteBundleDirToDelete: string | null;
  wasPending: boolean;
} {
  if (state.bootStatus !== 'pending_boot') {
    return {
      nextState: state,
      obsoleteBundleDirToDelete: null,
      wasPending: false,
    };
  }

  const obsoleteBundleDirToDelete =
    state.previousBundleDir && state.previousBundleDir !== state.currentBundleDir
      ? state.previousBundleDir
      : null;

  return {
    nextState: {
      ...state,
      bootStatus: 'stable',
      previousDeploymentVersion: state.currentDeploymentVersion,
      previousBundleDir: null,
      previousServerBasePath: null,
      bootAttemptCount: 0,
      lastConfirmedAtMillis: nowMillis,
    },
    obsoleteBundleDirToDelete,
    wasPending: true,
  };
}

/**
 * Transitions a `pending_boot` state back to the previous stable version when
 * the 10-second watchdog expires without `confirmBootHealth()`.
 */
export function transitionToWatchdogRollback(
  state: OtaInstalledState
): {
  nextState: OtaInstalledState;
  restoreServerBasePath: string | null;
  failedBundleDir: string | null;
  failedDeploymentVersion: number;
} {
  const failedBundleDir =
    state.currentBundleDir && state.currentBundleDir !== state.previousBundleDir
      ? state.currentBundleDir
      : null;

  return {
    nextState: {
      currentDeploymentVersion: state.previousDeploymentVersion,
      currentBundleDir: state.previousBundleDir,
      currentServerBasePath: state.previousServerBasePath,
      bootStatus: 'stable',
      previousDeploymentVersion: 0,
      previousBundleDir: null,
      previousServerBasePath: null,
      switchedAtMillis: null,
      bootAttemptCount: 0,
      lastFailedDeploymentVersion: state.currentDeploymentVersion,
      lastConfirmedAtMillis: state.lastConfirmedAtMillis,
    },
    restoreServerBasePath: state.previousServerBasePath,
    failedBundleDir,
    failedDeploymentVersion: state.currentDeploymentVersion,
  };
}
