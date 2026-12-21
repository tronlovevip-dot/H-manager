import type {
  AdAnalyticsPeriod,
  AdAnalyticsSummary,
  AdCampaign,
  AdDailyStatRecord,
  AdPlacement,
  PerAdAnalyticsRow,
} from '../types/nitroFeatures';

export const MAX_AD_MEDIA_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_FIRESTORE_CHUNKED_VIDEO_BYTES = 12 * 1024 * 1024; // 12 MB safe chunked fallback
export const AD_VIDEO_CHUNK_RAW_BYTES = 450 * 1024; // ~600 KB base64 per chunk (< 1 MB doc limit)
export const MIN_AD_DURATION_SECONDS = 3;
export const MAX_AD_DURATION_SECONDS = 300;
export const MAX_AD_REWARD_ATTEMPTS = 50;
export const MAX_AD_DAILY_CLAIMS = 50;
export const ADEN_TIMEZONE = 'Asia/Aden';
export const ADEN_UTC_OFFSET_MS = 3 * 3600_000;
export const WHEEL_AD_CTA_LABEL_AR = 'للحصول على نقاط نيترو إضافية اضغط على الإعلان';
export const AD_DAILY_LIMIT_EXHAUSTED_AR =
  'لقد وصلت إلى الحد المسموح لمشاهدة إعلانات اليوم. يمكنك العودة غداً للحصول على نقاط نيترو إضافية';

export function formatAdBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function clampAdDurationSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 10;
  return Math.min(
    MAX_AD_DURATION_SECONDS,
    Math.max(MIN_AD_DURATION_SECONDS, Math.round(seconds))
  );
}

export function clampRewardAttempts(attempts: number): number {
  if (!Number.isFinite(attempts)) return 0;
  return Math.min(MAX_AD_REWARD_ATTEMPTS, Math.max(0, Math.round(attempts)));
}

export function clampMaxDailyClaims(
  count: number,
  isMandatory: boolean = true
): number {
  if (!isMandatory) return 0;
  if (!Number.isFinite(count) || count < 1) return 1;
  return Math.min(MAX_AD_DAILY_CLAIMS, Math.max(1, Math.round(count)));
}

export function getAdPlacementDurationSeconds(
  ad: Pick<AdCampaign, 'wheelDurationSeconds' | 'overlayDurationSeconds'>,
  placement: AdPlacement
): number {
  return placement === 'WHEEL'
    ? clampAdDurationSeconds(ad.wheelDurationSeconds)
    : clampAdDurationSeconds(ad.overlayDurationSeconds);
}

export function isAdEligibleForPlacement(
  ad: AdCampaign,
  placement: AdPlacement,
  todayClaimCounts?: ReadonlyMap<string, number>
): boolean {
  if (!ad.isEnabled || ad.isArchived) return false;
  if (ad.adType === 'TEXT' && !ad.textContent.trim()) return false;
  if ((ad.adType === 'IMAGE' || ad.adType === 'VIDEO') && !ad.mediaUrl.trim()) {
    return false;
  }
  const placementMatches = placement === 'WHEEL' ? ad.showInWheel : ad.showInOverlay;
  if (!placementMatches) return false;

  if (ad.requirementMode === 'MANDATORY' && todayClaimCounts) {
    const cap = clampMaxDailyClaims(ad.maxDailyClaimsPerUser ?? 1, true);
    const usedToday = Math.max(0, todayClaimCounts.get(ad.id) ?? 0);
    if (usedToday >= cap) return false;
  }
  return true;
}

export function getEligibleAdsForPlacement(
  ads: AdCampaign[],
  placement: AdPlacement,
  todayClaimCounts?: ReadonlyMap<string, number>
): AdCampaign[] {
  return ads
    .filter((ad) => isAdEligibleForPlacement(ad, placement, todayClaimCounts))
    .sort((a, b) => {
      if (a.priorityOrder !== b.priorityOrder) {
        return a.priorityOrder - b.priorityOrder;
      }
      if (b.updatedAtMillis !== a.updatedAtMillis) {
        return b.updatedAtMillis - a.updatedAtMillis;
      }
      return a.id.localeCompare(b.id);
    });
}

export function pickNextRotatedAd(
  eligibleAds: AdCampaign[],
  rotationIndex: number
): { ad: AdCampaign | null; nextRotationIndex: number } {
  if (!eligibleAds.length) {
    return { ad: null, nextRotationIndex: 0 };
  }
  const normalized =
    ((Math.trunc(rotationIndex) % eligibleAds.length) + eligibleAds.length) %
    eligibleAds.length;
  return {
    ad: eligibleAds[normalized],
    nextRotationIndex: (normalized + 1) % eligibleAds.length,
  };
}

export function pickSmartRotatedAd(
  eligibleAds: AdCampaign[],
  rotationIndex: number,
  options?: {
    lastShownAdId?: string | null;
    viewCountsByAdId?: ReadonlyMap<string, number>;
  }
): { ad: AdCampaign | null; nextRotationIndex: number } {
  if (!eligibleAds.length) {
    return { ad: null, nextRotationIndex: 0 };
  }
  if (eligibleAds.length === 1) {
    return { ad: eligibleAds[0], nextRotationIndex: 0 };
  }
  const viewMap = options?.viewCountsByAdId;
  const lastId = options?.lastShownAdId;
  if (viewMap && viewMap.size > 0) {
    // Fair rotation: prefer eligible ads not shown last time and with lowest view/completion count,
    // breaking ties by admin priorityOrder & rotationIndex.
    const scored = eligibleAds.map((ad, idx) => ({
      ad,
      idx,
      views: Math.max(0, viewMap.get(ad.id) ?? 0),
      isSameAsLast: lastId ? ad.id === lastId : false,
    }));
    scored.sort((a, b) => {
      if (a.isSameAsLast !== b.isSameAsLast) return a.isSameAsLast ? 1 : -1;
      if (a.views !== b.views) return a.views - b.views;
      if (a.ad.priorityOrder !== b.ad.priorityOrder) {
        return a.ad.priorityOrder - b.ad.priorityOrder;
      }
      return a.idx - b.idx;
    });
    const chosen = scored[0];
    return {
      ad: chosen.ad,
      nextRotationIndex: (chosen.idx + 1) % eligibleAds.length,
    };
  }

  let pick = pickNextRotatedAd(eligibleAds, rotationIndex);
  if (lastId && pick.ad?.id === lastId && eligibleAds.length > 1) {
    pick = pickNextRotatedAd(eligibleAds, pick.nextRotationIndex);
  }
  return pick;
}

export function formatUtcYmd(timestampMillis: number = Date.now()): string {
  const d = new Date(timestampMillis);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatAdenYmd(timestampMillis: number = Date.now()): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: ADEN_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(timestampMillis));
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback below uses Yemen's permanent UTC+3 offset
  }
  return formatUtcYmd(timestampMillis + ADEN_UTC_OFFSET_MS);
}

export function normalizeVoucherCardKey(rawVoucher?: string | null): string {
  const trimmed = (rawVoucher || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!trimmed || trimmed === '—') {
    return 'ACCOUNT_DEFAULT';
  }
  return trimmed.slice(0, 64);
}

export function maskVoucherForAdRecord(rawVoucher?: string | null): string {
  const key = normalizeVoucherCardKey(rawVoucher);
  if (key === 'ACCOUNT_DEFAULT') return 'DEFAULT';
  if (key.length <= 4) return '****';
  return `${key.slice(0, 2)}***${key.slice(-2)}`;
}

export async function computeVoucherHashHex(rawVoucher?: string | null): Promise<string> {
  const key = normalizeVoucherCardKey(rawVoucher);
  const encoded = new TextEncoder().encode(key);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export function buildAdDailyStatId(dateYmd: string, adId: string): string {
  const compactDate = dateYmd.replace(/-/g, '');
  const sanitizedAdId = adId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  return `${compactDate}_${sanitizedAdId}`;
}

export function buildAdRewardClaimId(uid: string, sessionId: string): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanSession = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanUid}_${cleanSession}`.slice(0, 128);
}

export function buildAdDailyCapId(
  uid: string,
  dateYmd: string,
  adId: string
): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanAdId = adId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanUid}_${dateYmd}_${cleanAdId}`.slice(0, 128);
}

export function buildAdCardDailyCapId(
  uid: string,
  dateYmd: string,
  voucherHash: string,
  adId: string
): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanHash = voucherHash.replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 16) || '0000000000000000';
  const cleanAdId = adId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanUid}_${dateYmd}_${cleanHash}_${cleanAdId}`.slice(0, 128);
}

export function isPlaybackRateValid(rate: number): boolean {
  return Number.isFinite(rate) && Math.abs(rate - 1) <= 0.05;
}

export function isDateYmdInPeriod(
  dateYmd: string,
  period: AdAnalyticsPeriod,
  nowMillis: number = Date.now()
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return false;
  if (period === 'all') return true;
  const todayYmd = formatAdenYmd(nowMillis);
  if (period === 'today') return dateYmd === todayYmd;
  if (period === 'month') {
    return dateYmd.slice(0, 7) === todayYmd.slice(0, 7);
  }
  const days = period === '7d' ? 7 : 30;
  const startDate = new Date(nowMillis - (days - 1) * 86_400_000);
  const startYmd = formatAdenYmd(startDate.getTime());
  return dateYmd >= startYmd && dateYmd <= todayYmd;
}

export interface ForegroundWatchTrackerState {
  accumulatedMs: number;
  lastTickAtMs: number | null;
  isForegroundVisible: boolean;
  isPaused: boolean;
}

export function createForegroundWatchTracker(
  initialVisible: boolean = true
): ForegroundWatchTrackerState {
  return {
    accumulatedMs: 0,
    lastTickAtMs: initialVisible ? Date.now() : null,
    isForegroundVisible: initialVisible,
    isPaused: false,
  };
}

export function stepForegroundWatchTracker(
  state: ForegroundWatchTrackerState,
  nowMs: number,
  isForegroundVisible: boolean,
  isPaused: boolean = false
): ForegroundWatchTrackerState {
  let nextAccumulated = state.accumulatedMs;
  if (
    state.isForegroundVisible &&
    !state.isPaused &&
    state.lastTickAtMs !== null &&
    nowMs > state.lastTickAtMs
  ) {
    // Clamp per-tick jump to avoid background sleep clock-skew spikes
    const delta = Math.min(nowMs - state.lastTickAtMs, 2500);
    nextAccumulated += delta;
  }
  const activeNow = isForegroundVisible && !isPaused;
  return {
    accumulatedMs: nextAccumulated,
    lastTickAtMs: activeNow ? nowMs : null,
    isForegroundVisible,
    isPaused,
  };
}

export function computeRemainingAdSeconds(
  accumulatedMs: number,
  requiredDurationSeconds: number
): { watchedSeconds: number; remainingSeconds: number; isTimerComplete: boolean } {
  const safeReq = Math.max(1, Math.round(requiredDurationSeconds));
  const watchedSeconds = Math.floor(Math.max(0, accumulatedMs) / 1000);
  const remainingSeconds = Math.max(0, safeReq - watchedSeconds);
  return {
    watchedSeconds,
    remainingSeconds,
    isTimerComplete: remainingSeconds === 0,
  };
}

export function aggregateAdAnalytics(
  ads: AdCampaign[],
  stats: AdDailyStatRecord[],
  period: AdAnalyticsPeriod,
  nowMillis: number = Date.now()
): AdAnalyticsSummary {
  const adMap = new Map<string, AdCampaign>();
  let storageUsedBytes = 0;
  let imageStorageBytes = 0;
  let videoStorageBytes = 0;
  let activeAdsCount = 0;
  let archivedAdsCount = 0;

  for (const ad of ads) {
    adMap.set(ad.id, ad);
    const bytes = Math.max(0, Number(ad.fileSizeBytes) || 0);
    storageUsedBytes += bytes;
    if (ad.adType === 'IMAGE') imageStorageBytes += bytes;
    if (ad.adType === 'VIDEO') videoStorageBytes += bytes;
    if (ad.isArchived) {
      archivedAdsCount += 1;
    } else if (ad.isEnabled) {
      activeAdsCount += 1;
    }
  }

  const rowMap = new Map<string, PerAdAnalyticsRow>();
  for (const ad of ads) {
    rowMap.set(ad.id, {
      adId: ad.id,
      adTitle: ad.title,
      adType: ad.adType,
      fileSizeBytes: ad.fileSizeBytes,
      viewsCount: 0,
      downloadedBytes: 0,
      actualDownloadCount: 0,
      completedViews: 0,
      skippedViews: 0,
      attemptsGranted: 0,
      isEnabled: ad.isEnabled,
      isArchived: ad.isArchived,
    });
  }

  let downloadedTransferBytes = 0;
  let totalViews = 0;
  let totalCompletedViews = 0;
  let totalSkippedViews = 0;
  let totalAttemptsGranted = 0;
  let latestUpdate = 0;

  for (const stat of stats) {
    if (stat.updatedAtMillis > latestUpdate) {
      latestUpdate = stat.updatedAtMillis;
    }
    if (!isDateYmdInPeriod(stat.dateYmd, period, nowMillis)) continue;

    const existingAd = adMap.get(stat.adId);
    const currentRow =
      rowMap.get(stat.adId) ?? {
        adId: stat.adId,
        adTitle: existingAd?.title || stat.adTitle,
        adType: existingAd?.adType || stat.adType,
        fileSizeBytes: existingAd?.fileSizeBytes ?? 0,
        viewsCount: 0,
        downloadedBytes: 0,
        actualDownloadCount: 0,
        completedViews: 0,
        skippedViews: 0,
        attemptsGranted: 0,
        isEnabled: existingAd?.isEnabled ?? false,
        isArchived: existingAd?.isArchived ?? true,
      };

    currentRow.viewsCount += Math.max(0, stat.viewsCount);
    currentRow.completedViews += Math.max(0, stat.completedViews);
    currentRow.skippedViews += Math.max(0, stat.skippedViews);
    currentRow.actualDownloadCount += Math.max(0, stat.actualDownloadCount);
    currentRow.downloadedBytes += Math.max(0, stat.downloadedBytes);
    currentRow.attemptsGranted += Math.max(0, stat.attemptsGranted);
    rowMap.set(stat.adId, currentRow);

    downloadedTransferBytes += Math.max(0, stat.downloadedBytes);
    totalViews += Math.max(0, stat.viewsCount);
    totalCompletedViews += Math.max(0, stat.completedViews);
    totalSkippedViews += Math.max(0, stat.skippedViews);
    totalAttemptsGranted += Math.max(0, stat.attemptsGranted);
  }

  const perAdRows = Array.from(rowMap.values()).sort((a, b) => {
    if (b.viewsCount !== a.viewsCount) return b.viewsCount - a.viewsCount;
    return b.downloadedBytes - a.downloadedBytes;
  });

  return {
    period,
    storageUsedBytes,
    imageStorageBytes,
    videoStorageBytes,
    downloadedTransferBytes,
    totalViews,
    activeAdsCount,
    archivedAdsCount,
    totalCompletedViews,
    totalSkippedViews,
    totalAttemptsGranted,
    perAdRows,
    lastUpdatedMillis: latestUpdate || nowMillis,
    transferTrackingNoteAr:
      'يُحتسب حجم التخزين السحابي من ملفات Firebase Storage الحالية، بينما يُسجَّل استهلاك النقل الفعلي فقط عند التحميل غير المخزن مؤقتاً (Cache Miss) على أجهزة التطبيق والويب.',
  };
}

const IMAGE_EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const VIDEO_EXT_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  mkv: 'video/x-matroska',
};

export function resolveAdMediaMimeType(
  fileName: string,
  rawMimeType: string,
  expectedType: AdCampaign['adType']
): string {
  const normalizedRaw = (rawMimeType || '').trim().toLowerCase();
  const extMatch = (fileName || '').trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (expectedType === 'IMAGE') {
    if (normalizedRaw.startsWith('image/') && !normalizedRaw.includes('svg')) {
      return normalizedRaw;
    }
    return IMAGE_EXT_MIME[ext] ?? '';
  }

  if (expectedType === 'VIDEO') {
    if (normalizedRaw.startsWith('video/')) {
      return normalizedRaw;
    }
    return VIDEO_EXT_MIME[ext] ?? '';
  }

  return 'text/plain';
}

export function estimateBase64DecodedBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1).trim();
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function formatAdSaveErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // Plain error string
  }

  const lower = inner.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'لا توجد صلاحية كتابة على قاعدة البيانات. تأكد من تسجيل الدخول بحساب الإدارة الموثق MT.';
  }
  if (
    lower.includes('storage/unknown') ||
    lower.includes('storage/bucket-not-found') ||
    lower.includes('storage/project-not-found') ||
    lower.includes('storage/unauthorized') ||
    lower.includes('storage_upload_timeout') ||
    lower.includes('cors')
  ) {
    return 'تعذر الرفع إلى خدمة التخزين السحابي حالياً. اختر فيديو بحجم أقل من 12 ميجابايت ليُحفظ تلقائياً في قاعدة البيانات، أو الصق رابط فيديو HTTPS مباشر.';
  }
  if (lower.includes('quota') || lower.includes('exceeds the maximum')) {
    return 'حجم الملف كبير جداً. اختر ملفاً أصغر حجمًا.';
  }
  return inner || 'تعذر حفظ الإعلان، حاول مرة أخرى.';
}

export function formatAdPlaybackErrorMessage(
  err: unknown,
  fallback: string = 'تعذر تجهيز الإعلان حالياً، يرجى المحاولة لاحقاً.'
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // Plain error string
  }

  const lower = inner.toLowerCase();
  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    return 'تعذر التحقق من جلسة الإعلان حالياً. تأكد من تسجيل الدخول بحسابك ثم حاول مجدداً.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('offline')
  ) {
    return 'تعذر الاتصال بخادم الإعلانات حالياً. تحقق من اتصال الإنترنت وحاول مرة أخرى.';
  }
  if (inner && /[\u0600-\u06FF]/.test(inner)) {
    return inner;
  }
  return fallback;
}

