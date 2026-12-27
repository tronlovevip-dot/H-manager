export type AppUpdateStage =
  | 'IDLE'
  | 'CHECKING'
  | 'AVAILABLE'
  | 'DOWNLOADING'
  | 'EXTRACTING'
  | 'VERIFYING'
  | 'ACTIVATING'
  | 'READY'
  | 'ERROR';

export type AppUpdateSource = 'android-ota' | 'web-manifest' | 'service-worker';

export interface AppUpdateProgressState {
  stage: AppUpdateStage;
  percent: number;
  version: number | null;
  buildNumber: number | null;
  title: string;
  summary: string;
  changelog: string[];
  stageLabelAr: string;
  downloadedBytes: number;
  totalBytes: number;
  updatedAt: string;
  source: AppUpdateSource;
  errorMessage: string | null;
  timestampMillis: number;
}

export interface RemoteOtaManifest {
  version: number;
  buildNumber: number | null;
  zipUrl: string;
  updatedAt: string;
  title: string;
  summary: string;
  changelog: string[];
}

export const OTA_PROGRESS_EVENT_NAME = 'nitro:ota-progress';
export const WEB_LAST_SEEN_OTA_VERSION_KEY = 'nitro_web_last_seen_ota_version_v1';

const VALID_STAGES = new Set<AppUpdateStage>([
  'IDLE',
  'CHECKING',
  'AVAILABLE',
  'DOWNLOADING',
  'EXTRACTING',
  'VERIFYING',
  'ACTIVATING',
  'READY',
  'ERROR',
]);

export function clampUpdatePercent(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/**
 * Maps raw download progress into the 12%..74% window reserved for ZIP transfer
 * so extraction (75%..90%), verification (93%), activation (97%), and ready (100%)
 * move smoothly without jumping backward.
 */
export function computeDownloadStagePercent(
  downloadedBytes: number,
  totalBytes: number
): number {
  const safeDownloaded = Math.max(0, downloadedBytes);
  const safeTotal = Math.max(0, totalBytes);
  if (safeTotal <= 0) {
    // Smooth asymptotic estimate when Content-Length is omitted by CDN/proxy
    const mb = safeDownloaded / (1024 * 1024);
    const ratio = 1 - Math.exp(-mb / 1.5);
    return clampUpdatePercent(12 + ratio * 58);
  }
  const ratio = Math.max(0, Math.min(1, safeDownloaded / safeTotal));
  return clampUpdatePercent(12 + ratio * 62);
}

/**
 * Maps archive entry extraction progress into the 75%..90% window.
 */
export function computeExtractionStagePercent(
  extractedEntries: number,
  estimatedTotalEntries = 45
): number {
  const safeEntries = Math.max(0, extractedEntries);
  const safeCap = Math.max(1, estimatedTotalEntries);
  const ratio = Math.min(1, safeEntries / safeCap);
  return clampUpdatePercent(75 + ratio * 15);
}

export function resolveUpdateStageLabelAr(
  stage: AppUpdateStage,
  percent?: number
): string {
  const safePct = clampUpdatePercent(percent ?? 0);
  switch (stage) {
    case 'CHECKING':
      return 'جاري التحقق من توفر تحديثات جديدة...';
    case 'AVAILABLE':
      return 'يتوفر تحديث جديد جاهز للتنزيل والتثبيت';
    case 'DOWNLOADING':
      return safePct > 0
        ? `جاري تنزيل ملفات التحديث (${safePct}%)...`
        : 'جاري تنزيل ملفات التحديث...';
    case 'EXTRACTING':
      return 'جاري فك حزمة التحديث وتجهيز الملفات...';
    case 'VERIFYING':
      return 'جاري التحقق من سلامة ملفات التحديث...';
    case 'ACTIVATING':
      return 'جاري تثبيت وتفعيل الإصدار الجديد...';
    case 'READY':
      return 'اكتمل التثبيت بنجاح — التحديث جاهز للتطبيق الآن';
    case 'ERROR':
      return 'تعذّر إكمال التحديث مؤقتاً — يمكنك إعادة المحاولة';
    default:
      return 'التطبيق محدّث إلى آخر إصدار';
  }
}

export function formatUpdateTransferBytes(
  downloadedBytes?: number,
  totalBytes?: number
): string | null {
  const dl = Math.max(0, Number(downloadedBytes) || 0);
  const total = Math.max(0, Number(totalBytes) || 0);
  if (dl <= 0 && total <= 0) return null;

  const fmt = (bytes: number): string => {
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  if (total > 0) {
    return `${fmt(Math.min(dl, total))} / ${fmt(total)}`;
  }
  return fmt(dl);
}

function sanitizeChangelogList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export function resolveUpdateChangelogItems(
  state: Pick<AppUpdateProgressState, 'summary' | 'changelog' | 'title'>
): string[] {
  const cleaned = sanitizeChangelogList(state.changelog);
  if (cleaned.length > 0) return cleaned;

  const summary = (state.summary || '').trim();
  if (summary) {
    const split = summary
      .split(/\r?\n|[•·]|(?:\s+-\s+)/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3);
    if (split.length > 0) return split.slice(0, 5);
    return [summary];
  }

  return [
    'تحسينات في سرعة استجابة التطبيق وثبات الاتصال بالشبكة.',
    'تحديث واجهة المشترك ولوحة الإدارة وإصلاحات أمنية ومظهرية.',
  ];
}

export function isActiveInstallStage(stage: AppUpdateStage): boolean {
  return (
    stage === 'CHECKING' ||
    stage === 'DOWNLOADING' ||
    stage === 'EXTRACTING' ||
    stage === 'VERIFYING' ||
    stage === 'ACTIVATING'
  );
}

export function shouldShowUpdateProgressBanner(
  state: AppUpdateProgressState | null,
  dismissedVersion: number | null
): boolean {
  if (!state) return false;
  if (state.stage === 'IDLE') return false;
  if (state.stage === 'CHECKING') return false;
  if (
    dismissedVersion !== null &&
    state.version !== null &&
    dismissedVersion === state.version &&
    (state.stage === 'AVAILABLE' || state.stage === 'READY' || state.stage === 'ERROR')
  ) {
    return false;
  }
  return true;
}

export function normalizeOtaProgressPayload(
  raw: unknown
): AppUpdateProgressState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawStage = String(obj.stage ?? 'IDLE').trim().toUpperCase() as AppUpdateStage;
  const stage: AppUpdateStage = VALID_STAGES.has(rawStage) ? rawStage : 'IDLE';

  const versionNum = Number(obj.version);
  const version = Number.isFinite(versionNum) && versionNum > 0 ? Math.round(versionNum) : null;

  const buildNum = Number(obj.buildNumber);
  const buildNumber =
    Number.isFinite(buildNum) && buildNum > 0 ? Math.round(buildNum) : null;

  const percent =
    stage === 'READY'
      ? 100
      : stage === 'IDLE'
      ? 0
      : clampUpdatePercent(obj.percent ?? (stage === 'CHECKING' ? 5 : stage === 'AVAILABLE' ? 10 : 0));

  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : buildNumber
      ? `تحديث نيترو #${buildNumber}`
      : 'تحديث جديد لتطبيق نيترو';

  const summary =
    typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 320) : '';
  const changelog = sanitizeChangelogList(obj.changelog);

  const stageLabelAr =
    typeof obj.stageLabelAr === 'string' && obj.stageLabelAr.trim()
      ? obj.stageLabelAr.trim()
      : resolveUpdateStageLabelAr(stage, percent);

  const rawSource = String(obj.source ?? 'android-ota');
  const source: AppUpdateSource =
    rawSource === 'web-manifest' || rawSource === 'service-worker'
      ? rawSource
      : 'android-ota';

  const errorMessage =
    typeof obj.errorMessage === 'string' && obj.errorMessage.trim()
      ? obj.errorMessage.trim().slice(0, 200)
      : null;

  return {
    stage,
    percent,
    version,
    buildNumber,
    title,
    summary,
    changelog,
    stageLabelAr,
    downloadedBytes: Math.max(0, Number(obj.downloadedBytes) || 0),
    totalBytes: Math.max(0, Number(obj.totalBytes) || 0),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.trim() : '',
    source,
    errorMessage,
    timestampMillis:
      Number.isFinite(Number(obj.timestampMillis)) && Number(obj.timestampMillis) > 0
        ? Number(obj.timestampMillis)
        : Date.now(),
  };
}

export function parseRemoteVersionManifest(raw: unknown): RemoteOtaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version = Number(obj.version);
  const zipUrl = typeof obj.zipUrl === 'string' ? obj.zipUrl.trim() : '';
  if (!Number.isFinite(version) || version <= 0) return null;
  if (!zipUrl.startsWith('https://')) return null;

  const buildNum = Number(obj.buildNumber);
  const buildNumber =
    Number.isFinite(buildNum) && buildNum > 0 ? Math.round(buildNum) : null;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt.trim() : '';
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : buildNumber
      ? `تحديث نيترو #${buildNumber}`
      : 'تحديث جديد لتطبيق نيترو';
  const summary =
    typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 320) : '';
  const changelog = sanitizeChangelogList(obj.changelog);

  return {
    version: Math.round(version),
    buildNumber,
    zipUrl,
    updatedAt,
    title,
    summary,
    changelog,
  };
}

export function buildWebManifestUrls(githubRepo?: string): string[] {
  const urls: string[] = [];
  const cleanRepo = (githubRepo || '').trim().replace(/^\/+|\/+$/g, '');
  const bust = Date.now();
  if (cleanRepo && cleanRepo.includes('/')) {
    urls.push(
      `https://cdn.jsdelivr.net/gh/${cleanRepo}@main/public/ota/version.json?t=${bust}`
    );
  }
  urls.push(`./ota/version.json?t=${bust}`);
  return urls;
}
