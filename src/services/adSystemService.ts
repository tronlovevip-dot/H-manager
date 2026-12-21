import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import type {
  AdCampaign,
  AdCampaignInput,
  AdDailyCapRecord,
  AdDailyStatRecord,
  AdPlacement,
  AdRequirementMode,
  AdRewardClaimResult,
  AdType,
  AdWatchSessionStartResponse,
} from '../types/nitroFeatures';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
  AD_VIDEO_CHUNK_RAW_BYTES,
  buildAdCardDailyCapId,
  buildAdDailyStatId,
  buildAdRewardClaimId,
  clampAdDurationSeconds,
  clampMaxDailyClaims,
  clampRewardAttempts,
  computeVoucherHashHex,
  estimateBase64DecodedBytes,
  formatAdPlaybackErrorMessage,
  formatAdenYmd,
  maskVoucherForAdRecord,
  MAX_AD_MEDIA_BYTES,
  MAX_FIRESTORE_CHUNKED_VIDEO_BYTES,
  resolveAdMediaMimeType,
} from '../utils/adSystemLogic';
import { resolveNitroApiUrl } from '../utils/apiBaseUrl';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebaseClient';

const AD_MEDIA_CACHE_NAME = 'nitro-ad-media-v1';

function timestampToMillis(value: unknown, fallback: number = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

function mapAdDoc(id: string, data: Record<string, unknown>): AdCampaign {
  const requirementMode: AdRequirementMode =
    (data.requirement_mode as AdRequirementMode) === 'MANDATORY'
      ? 'MANDATORY'
      : 'OPTIONAL';
  const rawMaxDaily = Number(data.max_daily_claims_per_user);
  return {
    id,
    title: typeof data.title === 'string' ? data.title : 'إعلان بدون عنوان',
    adType: (data.ad_type as AdType) || 'TEXT',
    textContent: typeof data.text_content === 'string' ? data.text_content : '',
    mediaUrl: typeof data.media_url === 'string' ? data.media_url : '',
    storagePath: typeof data.storage_path === 'string' ? data.storage_path : '',
    mimeType: typeof data.mime_type === 'string' ? data.mime_type : '',
    fileSizeBytes: Math.max(0, Number(data.file_size_bytes) || 0),
    isEnabled: Boolean(data.is_enabled),
    isArchived: Boolean(data.is_archived),
    requirementMode,
    rewardAttempts: clampRewardAttempts(Number(data.reward_attempts) || 0),
    maxDailyClaimsPerUser:
      requirementMode === 'MANDATORY'
        ? clampMaxDailyClaims(
            Number.isFinite(rawMaxDaily) && rawMaxDaily >= 1 ? rawMaxDaily : 1,
            true
          )
        : 0,
    showInWheel: Boolean(data.show_in_wheel),
    showInOverlay: Boolean(data.show_in_overlay),
    wheelDurationSeconds: clampAdDurationSeconds(
      Number(data.wheel_duration_seconds) || 10
    ),
    overlayDurationSeconds: clampAdDurationSeconds(
      Number(data.overlay_duration_seconds) || 15
    ),
    priorityOrder: Math.max(0, Math.round(Number(data.priority_order) || 1)),
    createdByUid:
      typeof data.created_by_uid === 'string' ? data.created_by_uid : '',
    createdAtMillis: timestampToMillis(data.created_at),
    updatedAtMillis: timestampToMillis(data.updated_at),
  };
}

function mapStatDoc(id: string, data: Record<string, unknown>): AdDailyStatRecord {
  return {
    statId: typeof data.stat_id === 'string' ? data.stat_id : id,
    dateYmd: typeof data.date_ymd === 'string' ? data.date_ymd : formatAdenYmd(),
    adId: typeof data.ad_id === 'string' ? data.ad_id : '',
    adTitle: typeof data.ad_title === 'string' ? data.ad_title : 'إعلان',
    adType: (data.ad_type as AdType) || 'TEXT',
    viewsCount: Math.max(0, Number(data.views_count) || 0),
    completedViews: Math.max(0, Number(data.completed_views) || 0),
    skippedViews: Math.max(0, Number(data.skipped_views) || 0),
    actualDownloadCount: Math.max(0, Number(data.actual_download_count) || 0),
    downloadedBytes: Math.max(0, Number(data.downloaded_bytes) || 0),
    attemptsGranted: Math.max(0, Number(data.attempts_granted) || 0),
    updatedAtMillis: timestampToMillis(data.updated_at),
  };
}

export function subscribeAdminAds(
  onUpdate: (ads: AdCampaign[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'ads'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapAdDoc(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
          if (a.priorityOrder !== b.priorityOrder) {
            return a.priorityOrder - b.priorityOrder;
          }
          return b.updatedAtMillis - a.updatedAtMillis;
        });
      onUpdate(list);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'ads');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export function subscribeClientEligibleAds(
  onUpdate: (ads: AdCampaign[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ads'),
    where('is_enabled', '==', true),
    where('is_archived', '==', false)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapAdDoc(docSnap.id, docSnap.data()))
        .sort((a, b) => a.priorityOrder - b.priorityOrder);
      onUpdate(list);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'ads');
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeAdDailyStats(
  onUpdate: (stats: AdDailyStatRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'ad_daily_stats'));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((docSnap) =>
        mapStatDoc(docSnap.id, docSnap.data())
      );
      onUpdate(rows);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'ad_daily_stats');
      } catch {
        // Logged
      }
    }
  );
}

export async function fetchAdDailyStatsOnce(): Promise<AdDailyStatRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'ad_daily_stats'));
    return snap.docs.map((d) => mapStatDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ad_daily_stats');
  }
}

export function subscribeUserDailyAdCaps(
  uid: string,
  onUpdate: (caps: AdDailyCapRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ad_reward_daily_caps'),
    where('uid', '==', uid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const caps: AdDailyCapRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          capId: typeof d.cap_id === 'string' ? d.cap_id : docSnap.id,
          uid: typeof d.uid === 'string' ? d.uid : uid,
          adId: typeof d.ad_id === 'string' ? d.ad_id : '',
          dateYmd: typeof d.date_ymd === 'string' ? d.date_ymd : '',
          voucherHash:
            typeof d.voucher_hash === 'string' ? d.voucher_hash : undefined,
          maskedVoucher:
            typeof d.masked_voucher === 'string' ? d.masked_voucher : undefined,
          claimsCount: Math.max(0, Number(d.claims_count) || 0),
          maxDailyClaims: Math.max(1, Number(d.max_daily_claims) || 1),
          lastClaimId: typeof d.last_claim_id === 'string' ? d.last_claim_id : '',
          updatedAtMillis: timestampToMillis(d.updated_at),
        };
      });
      onUpdate(caps);
    },
    (error) => {
      onError?.(error);
    }
  );
}

const MAX_INLINE_IMAGE_DATA_URL_CHARS = 680_000;
const STORAGE_UPLOAD_INACTIVITY_TIMEOUT_MS = 20_000;
const STORAGE_UPLOAD_MAX_TIMEOUT_MS = 300_000;
const FIRESTORE_CHUNKS_URL_PREFIX = 'firestore-chunks://ads/';

function isManagedNonStoragePath(path: string): boolean {
  return (
    !path ||
    path.startsWith('firestore_inline/') ||
    path.startsWith('firestore_chunks/') ||
    path.startsWith('external_https/')
  );
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const sliceSize = 0x8000;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const sub = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deleteAdMediaChunks(adId: string): Promise<void> {
  try {
    const chunksSnap = await getDocs(collection(db, 'ads', adId, 'media_chunks'));
    if (chunksSnap.empty) return;
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((chunkDoc) => batch.delete(chunkDoc.ref));
    await batch.commit();
  } catch {
    // Best-effort chunk cleanup
  }
}

async function uploadVideoChunksToFirestore(
  adId: string,
  file: File,
  mimeType: string,
  onUploadProgress?: (percent: number) => void
): Promise<{
  mediaUrl: string;
  storagePath: string;
  fileSizeBytes: number;
}> {
  if (file.size > MAX_FIRESTORE_CHUNKED_VIDEO_BYTES) {
    throw new Error(
      'خدمة التخزين السحابي غير مفعّلة للفيديوهات الكبيرة حالياً. يرجى اختيار فيديو بحجم أقل من 12 ميجابايت ليتم حفظه تلقائياً، أو لصق رابط فيديو HTTPS مباشر.'
    );
  }

  onUploadProgress?.(12);
  const buffer = await file.arrayBuffer();
  const allBytes = new Uint8Array(buffer);
  const totalChunks = Math.max(1, Math.ceil(allBytes.length / AD_VIDEO_CHUNK_RAW_BYTES));

  await deleteAdMediaChunks(adId);

  for (let i = 0; i < totalChunks; i += 1) {
    const start = i * AD_VIDEO_CHUNK_RAW_BYTES;
    const end = Math.min(start + AD_VIDEO_CHUNK_RAW_BYTES, allBytes.length);
    const slice = allBytes.subarray(start, end);
    const chunkId = `chunk_${String(i).padStart(3, '0')}`;
    await setDoc(doc(db, 'ads', adId, 'media_chunks', chunkId), {
      chunk_index: i,
      total_chunks: totalChunks,
      mime_type: mimeType.slice(0, 128),
      data_b64: uint8ArrayToBase64(slice),
      updated_at: serverTimestamp(),
    });
    const pct = Math.min(94, 15 + Math.round(((i + 1) / totalChunks) * 79));
    onUploadProgress?.(pct);
  }

  return {
    mediaUrl: `${FIRESTORE_CHUNKS_URL_PREFIX}${adId}`,
    storagePath: `firestore_chunks/${adId}`,
    fileSizeBytes: allBytes.length,
  };
}

async function compressImageFileToDataUrl(
  file: File,
  maxChars: number = MAX_INLINE_IMAGE_DATA_URL_CHARS
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('تعذر معالجة الصورة في هذه البيئة.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ملف الصورة غير صالح أو تالف.'));
      el.src = objectUrl;
    });

    const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 1);
    const maxDimensions = [1280, 960, 720, 540, 400];
    const qualities = [0.84, 0.72, 0.58, 0.45, 0.34];

    for (const maxDim of maxDimensions) {
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('تعذر تهيئة محرك ضغط الصورة.');
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (
          dataUrl.length <= maxChars &&
          /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)
        ) {
          return dataUrl;
        }
      }
    }

    throw new Error('حجم الصورة كبير جداً بعد الضغط. يرجى اختيار صورة أصغر.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function saveAdCampaign(
  input: AdCampaignInput,
  existingAd: AdCampaign | null,
  onUploadProgress?: (percent: number) => void
): Promise<AdCampaign> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب الإدارة أولاً.');
  }

  const trimmedTitle = input.title.trim().slice(0, 120);
  if (trimmedTitle.length < 2) {
    throw new Error('أدخل اسم إعلان لا يقل عن حرفين.');
  }

  if (input.adType === 'TEXT' && !input.textContent.trim()) {
    throw new Error('يرجى إدخال نص الإعلان.');
  }

  const adId = (
    input.id ||
    existingAd?.id ||
    `ad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  )
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 72);

  let mediaUrl = existingAd?.mediaUrl || input.mediaUrl || '';
  let storagePath = existingAd?.storagePath || input.storagePath || '';
  let mimeType = existingAd?.mimeType || input.mimeType || 'text/plain';
  let fileSizeBytes = existingAd?.fileSizeBytes ?? input.fileSizeBytes ?? 0;

  const previousStoragePath = existingAd?.storagePath || '';

  const directHttpsUrl =
    !input.mediaFile &&
    typeof input.mediaUrl === 'string' &&
    /^https:\/\/\S+$/i.test(input.mediaUrl.trim())
      ? input.mediaUrl.trim().slice(0, 2048)
      : '';

  if (input.adType === 'TEXT') {
    mediaUrl = '';
    storagePath = '';
    mimeType = 'text/plain';
    fileSizeBytes = new TextEncoder().encode(input.textContent.trim()).length;
  } else if (input.mediaFile) {
    const file = input.mediaFile;
    if (file.size > MAX_AD_MEDIA_BYTES) {
      throw new Error('حجم الملف يتجاوز الحد الأقصى المسموح به (150 ميجابايت).');
    }

    const resolvedMime = resolveAdMediaMimeType(
      file.name,
      file.type,
      input.adType
    );
    if (!resolvedMime) {
      throw new Error(
        input.adType === 'IMAGE'
          ? 'يرجى اختيار ملف صورة صالح (PNG / JPG / WEBP).'
          : 'يرجى اختيار ملف فيديو صالح (MP4 / WEBM).'
      );
    }

    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const nextPath = `ads/${adId}/${Date.now()}_${cleanName}`;
    const fileRef = storageRef(storage, nextPath);

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let lastBytesTransferred = -1;
        const task = uploadBytesResumable(fileRef, file, {
          contentType: resolvedMime,
          cacheControl: 'public, max-age=604800',
        });

        const clearAllTimers = () => {
          globalThis.clearTimeout(inactivityTimer);
          globalThis.clearTimeout(maxTimer);
        };

        const failWithTimeout = () => {
          if (settled) return;
          settled = true;
          clearAllTimers();
          try {
            task.cancel();
          } catch {
            // Ignore cancel errors
          }
          reject(new Error('STORAGE_UPLOAD_TIMEOUT'));
        };

        let inactivityTimer = globalThis.setTimeout(
          failWithTimeout,
          STORAGE_UPLOAD_INACTIVITY_TIMEOUT_MS
        );
        const maxTimer = globalThis.setTimeout(
          failWithTimeout,
          STORAGE_UPLOAD_MAX_TIMEOUT_MS
        );

        task.on(
          'state_changed',
          (snap) => {
            if (snap.bytesTransferred > lastBytesTransferred) {
              lastBytesTransferred = snap.bytesTransferred;
              globalThis.clearTimeout(inactivityTimer);
              inactivityTimer = globalThis.setTimeout(
                failWithTimeout,
                STORAGE_UPLOAD_INACTIVITY_TIMEOUT_MS
              );
            }
            if (snap.totalBytes > 0) {
              onUploadProgress?.(
                Math.round((snap.bytesTransferred / snap.totalBytes) * 90)
              );
            }
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearAllTimers();
            reject(err);
          },
          () => {
            if (settled) return;
            settled = true;
            clearAllTimers();
            resolve();
          }
        );
      });

      mediaUrl = await getDownloadURL(fileRef);
      storagePath = nextPath;
      mimeType = resolvedMime;
      fileSizeBytes = file.size;
      onUploadProgress?.(95);
    } catch {
      if (input.adType === 'IMAGE') {
        onUploadProgress?.(65);
        const compressedDataUrl = await compressImageFileToDataUrl(file);
        mediaUrl = compressedDataUrl;
        storagePath = `firestore_inline/${adId}`;
        mimeType = 'image/jpeg';
        fileSizeBytes = estimateBase64DecodedBytes(compressedDataUrl);
        onUploadProgress?.(95);
      } else {
        const chunked = await uploadVideoChunksToFirestore(
          adId,
          file,
          resolvedMime,
          onUploadProgress
        );
        mediaUrl = chunked.mediaUrl;
        storagePath = chunked.storagePath;
        mimeType = resolvedMime;
        fileSizeBytes = chunked.fileSizeBytes;
        onUploadProgress?.(96);
      }
    }
  } else if (directHttpsUrl && directHttpsUrl !== existingAd?.mediaUrl) {
    mediaUrl = directHttpsUrl;
    storagePath = `external_https/${adId}`;
    mimeType = input.adType === 'VIDEO' ? 'video/mp4' : 'image/jpeg';
    fileSizeBytes = 0;
  } else if (!mediaUrl || !storagePath) {
    throw new Error(
      input.adType === 'IMAGE'
        ? 'يرجى رفع صورة الإعلان أو لصق رابط HTTPS مباشر أولاً.'
        : 'يرجى رفع فيديو الإعلان أو لصق رابط فيديو HTTPS مباشر أولاً.'
    );
  }

  const now = Date.now();
  const docRef = doc(db, 'ads', adId);
  const wheelDuration = clampAdDurationSeconds(input.wheelDurationSeconds);
  const overlayDuration = clampAdDurationSeconds(input.overlayDurationSeconds);
  const rewardAttempts = clampRewardAttempts(input.rewardAttempts);
  const maxDailyClaimsPerUser =
    input.requirementMode === 'MANDATORY'
      ? clampMaxDailyClaims(input.maxDailyClaimsPerUser ?? 1, true)
      : 0;
  const priorityOrder = Math.max(
    0,
    Math.min(10000, Math.round(input.priorityOrder || 1))
  );

  const basePayload = {
    id: adId,
    title: trimmedTitle,
    ad_type: input.adType,
    text_content:
      input.adType === 'TEXT'
        ? input.textContent.trim().slice(0, 4000)
        : input.textContent.trim().slice(0, 1000),
    media_url: mediaUrl,
    storage_path: storagePath,
    mime_type: mimeType,
    file_size_bytes: Math.max(0, Math.round(fileSizeBytes)),
    is_enabled: input.isArchived ? false : Boolean(input.isEnabled),
    is_archived: Boolean(input.isArchived),
    requirement_mode: input.requirementMode,
    reward_attempts: rewardAttempts,
    max_daily_claims_per_user: maxDailyClaimsPerUser,
    show_in_wheel: Boolean(input.showInWheel),
    show_in_overlay: Boolean(input.showInOverlay),
    wheel_duration_seconds: wheelDuration,
    overlay_duration_seconds: overlayDuration,
    priority_order: priorityOrder,
    updated_at: serverTimestamp(),
  };

  try {
    if (existingAd) {
      await setDoc(docRef, basePayload, { merge: true });
    } else {
      await setDoc(docRef, {
        ...basePayload,
        created_by_uid: currentUser.uid,
        created_at: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ads/${adId}`);
  }

  if (
    previousStoragePath &&
    previousStoragePath !== storagePath
  ) {
    if (previousStoragePath.startsWith('firestore_chunks/')) {
      await deleteAdMediaChunks(adId);
    } else if (!isManagedNonStoragePath(previousStoragePath)) {
      try {
        await deleteObject(storageRef(storage, previousStoragePath));
      } catch {
        // Ignore if old file was already removed
      }
    }
  }

  return {
    id: adId,
    title: trimmedTitle,
    adType: input.adType,
    textContent: basePayload.text_content,
    mediaUrl,
    storagePath,
    mimeType,
    fileSizeBytes: basePayload.file_size_bytes,
    isEnabled: basePayload.is_enabled,
    isArchived: basePayload.is_archived,
    requirementMode: basePayload.requirement_mode,
    rewardAttempts,
    maxDailyClaimsPerUser,
    showInWheel: basePayload.show_in_wheel,
    showInOverlay: basePayload.show_in_overlay,
    wheelDurationSeconds: wheelDuration,
    overlayDurationSeconds: overlayDuration,
    priorityOrder,
    createdByUid: existingAd?.createdByUid || currentUser.uid,
    createdAtMillis: existingAd?.createdAtMillis || now,
    updatedAtMillis: now,
  };
}

export async function toggleAdEnabled(ad: AdCampaign, isEnabled: boolean): Promise<void> {
  if (ad.isArchived && isEnabled) {
    throw new Error('قم بإلغاء أرشفة الإعلان أولاً قبل تفعيله للعرض.');
  }
  try {
    await setDoc(
      doc(db, 'ads', ad.id),
      {
        is_enabled: isEnabled,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ads/${ad.id}`);
  }
}

export async function setAdArchived(ad: AdCampaign, isArchived: boolean): Promise<void> {
  try {
    await setDoc(
      doc(db, 'ads', ad.id),
      {
        is_archived: isArchived,
        is_enabled: isArchived ? false : ad.isEnabled,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ads/${ad.id}`);
  }
}

export async function deleteAdCampaign(ad: AdCampaign): Promise<void> {
  if (ad.storagePath.startsWith('firestore_chunks/')) {
    await deleteAdMediaChunks(ad.id);
  } else if (ad.storagePath && !isManagedNonStoragePath(ad.storagePath)) {
    try {
      await deleteObject(storageRef(storage, ad.storagePath));
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (!code.includes('object-not-found')) {
        console.warn('Storage delete warning:', err);
      }
    }
  }
  try {
    await deleteDoc(doc(db, 'ads', ad.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ads/${ad.id}`);
  }
}

export async function fetchCachedAdMedia(
  mediaUrl: string,
  declaredBytes: number
): Promise<{
  playableUrl: string;
  revokeAfterUse: boolean;
  cacheHit: boolean;
  bytesTransferred: number;
}> {
  if (!mediaUrl || mediaUrl.startsWith('data:')) {
    return {
      playableUrl: mediaUrl,
      revokeAfterUse: false,
      cacheHit: true,
      bytesTransferred: 0,
    };
  }

  if (mediaUrl.startsWith(FIRESTORE_CHUNKS_URL_PREFIX)) {
    const adId = sanitizeAdDocId(
      mediaUrl.slice(FIRESTORE_CHUNKS_URL_PREFIX.length),
      128
    );
    const cacheKeyUrl = `https://nitro-local-cache.invalid/ad-chunks/${adId}`;

    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cache = await window.caches.open(AD_MEDIA_CACHE_NAME);
        const cachedRes = await cache.match(cacheKeyUrl);
        if (cachedRes) {
          const blob = await cachedRes.blob();
          return {
            playableUrl: URL.createObjectURL(blob),
            revokeAfterUse: true,
            cacheHit: true,
            bytesTransferred: 0,
          };
        }
      }
    } catch {
      // Continue to Firestore chunks fetch
    }

    const chunksSnap = await getDocs(collection(db, 'ads', adId, 'media_chunks'));
    if (chunksSnap.empty) {
      throw new Error('تعذر العثور على أجزاء فيديو الإعلان في السحابة.');
    }

    const sortedDocs = chunksSnap.docs
      .map((d) => d.data())
      .sort((a, b) => Number(a.chunk_index || 0) - Number(b.chunk_index || 0));

    let mimeType = 'video/mp4';
    const parts: BlobPart[] = [];
    for (const chunk of sortedDocs) {
      if (typeof chunk.mime_type === 'string' && chunk.mime_type) {
        mimeType = chunk.mime_type;
      }
      if (typeof chunk.data_b64 === 'string' && chunk.data_b64) {
        const bytes = base64ToUint8Array(chunk.data_b64);
        parts.push(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        );
      }
    }

    if (parts.length === 0) {
      throw new Error('بيانات فيديو الإعلان غير مكتملة.');
    }

    const blob = new Blob(parts, { type: mimeType });
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cache = await window.caches.open(AD_MEDIA_CACHE_NAME);
        await cache.put(
          cacheKeyUrl,
          new Response(blob, { headers: { 'Content-Type': mimeType } })
        );
      }
    } catch {
      // Ignore cache write errors
    }

    return {
      playableUrl: URL.createObjectURL(blob),
      revokeAfterUse: true,
      cacheHit: false,
      bytesTransferred: blob.size > 0 ? blob.size : Math.max(0, declaredBytes),
    };
  }

  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const cache = await window.caches.open(AD_MEDIA_CACHE_NAME);
      const cachedRes = await cache.match(mediaUrl);
      if (cachedRes) {
        const blob = await cachedRes.blob();
        return {
          playableUrl: URL.createObjectURL(blob),
          revokeAfterUse: true,
          cacheHit: true,
          bytesTransferred: 0,
        };
      }

      const networkRes = await fetch(mediaUrl, { mode: 'cors' });
      if (networkRes.ok) {
        const clone = networkRes.clone();
        await cache.put(mediaUrl, clone);
        const blob = await networkRes.blob();
        return {
          playableUrl: URL.createObjectURL(blob),
          revokeAfterUse: true,
          cacheHit: false,
          bytesTransferred: blob.size > 0 ? blob.size : Math.max(0, declaredBytes),
        };
      }
    }
  } catch {
    // Fallback below if Cache API or CORS fetch fails while <img/video src> still works
  }

  const sessionKey = `nitro_ad_dl_${mediaUrl.slice(-48)}`;
  const seenBefore =
    typeof window !== 'undefined' && window.localStorage.getItem(sessionKey) === '1';
  if (!seenBefore && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(sessionKey, '1');
    } catch {
      // Ignore storage quota errors
    }
  }
  return {
    playableUrl: mediaUrl,
    revokeAfterUse: false,
    cacheHit: seenBefore,
    bytesTransferred: seenBefore ? 0 : Math.max(0, declaredBytes),
  };
}

export async function recordAdDailyStatEvent(params: {
  ad: AdCampaign;
  viewsDelta?: number;
  completedDelta?: number;
  skippedDelta?: number;
  actualDownloadDelta?: number;
  downloadedBytesDelta?: number;
  attemptsGrantedDelta?: number;
}): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const dateYmd = formatAdenYmd();
  const statId = buildAdDailyStatId(dateYmd, params.ad.id);
  const statRef = doc(db, 'ad_daily_stats', statId);

  try {
    await setDoc(
      statRef,
      {
        stat_id: statId,
        date_ymd: dateYmd,
        ad_id: params.ad.id,
        ad_title: params.ad.title.slice(0, 120),
        ad_type: params.ad.adType,
        views_count: increment(Math.max(0, Math.min(1, params.viewsDelta || 0))),
        completed_views: increment(
          Math.max(0, Math.min(1, params.completedDelta || 0))
        ),
        skipped_views: increment(
          Math.max(0, Math.min(1, params.skippedDelta || 0))
        ),
        actual_download_count: increment(
          Math.max(0, Math.min(1, params.actualDownloadDelta || 0))
        ),
        downloaded_bytes: increment(
          Math.max(0, Math.min(MAX_AD_MEDIA_BYTES, Math.round(params.downloadedBytesDelta || 0)))
        ),
        attempts_granted: increment(
          Math.max(0, Math.min(50, Math.round(params.attemptsGrantedDelta || 0)))
        ),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    console.warn('recordAdDailyStatEvent skipped:', error);
  }
}

function sanitizeAdDocId(raw: string, maxLen: number): string {
  return (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
}

async function startDirectFirestoreAdWatchSession(params: {
  ad: AdCampaign;
  sessionId: string;
  placement: AdPlacement;
  voucherCode?: string;
}): Promise<AdWatchSessionStartResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يجب تسجيل الدخول لحسابك أولاً لمشاهدة الإعلان.');
  }

  const uid = currentUser.uid;
  const adId = sanitizeAdDocId(params.ad.id, 128);
  const sessionId = sanitizeAdDocId(params.sessionId, 64);
  const dateYmd = formatAdenYmd(Date.now());
  const voucherHash = await computeVoucherHashHex(params.voucherCode || '');
  const maskedVoucher = maskVoucherForAdRecord(params.voucherCode || '');
  const capId = buildAdCardDailyCapId(uid, dateYmd, voucherHash, adId);
  const sessionDocId = buildAdRewardClaimId(uid, sessionId);

  try {
    const [adSnap, capSnap] = await Promise.all([
      getDoc(doc(db, 'ads', adId)),
      getDoc(doc(db, 'ad_reward_daily_caps', capId)).catch(() => null),
    ]);

    if (!adSnap.exists()) {
      return {
        ok: false,
        messageAr: 'لم يعد هذا الإعلان متاحاً.',
      };
    }
    const adData = adSnap.data();
    if (adData.is_enabled !== true || adData.is_archived === true) {
      return {
        ok: false,
        messageAr: 'هذا الإعلان متوقف أو مؤرشف حالياً.',
      };
    }
    if (
      (params.placement === 'WHEEL' && adData.show_in_wheel !== true) ||
      (params.placement === 'OVERLAY' && adData.show_in_overlay !== true)
    ) {
      return {
        ok: false,
        messageAr: 'هذا الإعلان غير مخصص للعرض في هذا الموضع.',
      };
    }

    const isMandatory = adData.requirement_mode === 'MANDATORY';
    const effectiveDailyCap = clampMaxDailyClaims(
      Number(adData.max_daily_claims_per_user) || 1,
      true
    );
    const currentClaims = capSnap?.exists()
      ? Math.max(0, Number(capSnap.data()?.claims_count) || 0)
      : 0;

    if (isMandatory && currentClaims >= effectiveDailyCap) {
      return {
        ok: false,
        dailyLimitReached: true,
        dateYmd,
        voucherHash,
        remainingTodayForCard: 0,
        messageAr: AD_DAILY_LIMIT_EXHAUSTED_AR,
      };
    }

    const requiredSeconds = clampAdDurationSeconds(
      params.placement === 'WHEEL'
        ? Number(adData.wheel_duration_seconds) || 10
        : Number(adData.overlay_duration_seconds) || 15
    );
    const minVerifySeconds =
      adData.ad_type === 'VIDEO'
        ? Math.min(requiredSeconds, Math.max(3, Math.ceil(requiredSeconds * 0.4)))
        : Math.max(2, requiredSeconds - 1);

    await setDoc(doc(db, 'ad_watch_sessions', sessionDocId), {
      session_doc_id: sessionDocId,
      uid,
      ad_id: adId,
      session_id: sessionId,
      placement: params.placement,
      voucher_hash: voucherHash,
      masked_voucher: maskedVoucher,
      date_ymd: dateYmd,
      required_seconds: requiredSeconds,
      min_verify_seconds: minVerifySeconds,
      status: 'STARTED',
      started_at: serverTimestamp(),
    });

    return {
      ok: true,
      sessionId,
      requiredSeconds,
      dateYmd,
      voucherHash,
      dailyLimitReached: false,
      remainingTodayForCard: Math.max(0, effectiveDailyCap - currentClaims),
    };
  } catch (err) {
    throw new Error(
      formatAdPlaybackErrorMessage(
        err,
        'تعذر بدء جلسة التحقق من الإعلان حالياً، يرجى المحاولة مجدداً.'
      )
    );
  }
}

async function verifyAndClaimDirectFirestoreAdReward(params: {
  ad: AdCampaign;
  sessionId: string;
  placement: AdPlacement;
  voucherCode?: string;
  watchedSeconds: number;
  requiredSeconds: number;
  videoDurationSeconds?: number;
  mediaCompleted: boolean;
  playbackSpeedValid: boolean;
}): Promise<AdRewardClaimResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يجب تسجيل الدخول لحسابك لاستلام نقاط نيترو.');
  }

  const uid = currentUser.uid;
  const adId = sanitizeAdDocId(params.ad.id, 128);
  const sessionId = sanitizeAdDocId(params.sessionId, 64);
  const voucherHash = await computeVoucherHashHex(params.voucherCode || '');
  const maskedVoucher = maskVoucherForAdRecord(params.voucherCode || '');
  const sessionDocId = buildAdRewardClaimId(uid, sessionId);
  const claimId = sessionDocId;

  try {
    return await runTransaction(db, async (tx) => {
      const sessionRef = doc(db, 'ad_watch_sessions', sessionDocId);
      const adRef = doc(db, 'ads', adId);
      const userRef = doc(db, 'users', uid);
      const claimRef = doc(db, 'ad_reward_claims', claimId);

      const [sessionSnap, adSnap, userSnap, claimSnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(adRef),
        tx.get(userRef),
        tx.get(claimRef),
      ]);

      const userData = userSnap.exists() ? userSnap.data() : {};
      const currentAttempts = Math.max(
        0,
        typeof userData.remaining_game_attempts === 'number'
          ? userData.remaining_game_attempts
          : 3
      );

      if (claimSnap.exists()) {
        return {
          claimed: false,
          alreadyClaimed: true,
          dailyLimitReached: false,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'تم استلام مكافأة هذه الجلسة مسبقاً.',
        };
      }

      if (!adSnap.exists()) {
        throw new Error('لم يعد هذا الإعلان متاحاً.');
      }
      const adData = adSnap.data();
      const rewardAttempts = clampRewardAttempts(Number(adData.reward_attempts) || 0);
      if (
        adData.is_enabled !== true ||
        adData.is_archived === true ||
        adData.requirement_mode !== 'MANDATORY' ||
        rewardAttempts <= 0
      ) {
        return {
          claimed: false,
          alreadyClaimed: false,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'هذا الإعلان غير مؤهل لمنح نقاط نيترو.',
        };
      }

      if (!sessionSnap.exists()) {
        throw new Error('لم يتم العثور على جلسة مشاهدة موثقة لهذا الإعلان.');
      }
      const sessionData = sessionSnap.data();
      if (sessionData.status === 'COMPLETED') {
        return {
          claimed: false,
          alreadyClaimed: true,
          dailyLimitReached: false,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'تم استخدام جلسة المشاهدة هذه مسبقاً.',
        };
      }

      const rawSessionDateYmd =
        typeof sessionData.date_ymd === 'string' ? sessionData.date_ymd.trim() : '';
      const dateYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawSessionDateYmd)
        ? rawSessionDateYmd
        : formatAdenYmd(Date.now());
      const capId = buildAdCardDailyCapId(uid, dateYmd, voucherHash, adId);
      const statId = buildAdDailyStatId(dateYmd, adId);
      const capRef = doc(db, 'ad_reward_daily_caps', capId);
      const statRef = doc(db, 'ad_daily_stats', statId);

      const [capSnap, statSnap] = await Promise.all([
        tx.get(capRef),
        tx.get(statRef),
      ]);

      const effectiveDailyCap = clampMaxDailyClaims(
        Number(adData.max_daily_claims_per_user) || 1,
        true
      );
      const existingClaimsCount = capSnap.exists()
        ? Math.max(0, Number(capSnap.data()?.claims_count) || 0)
        : 0;
      if (existingClaimsCount >= effectiveDailyCap) {
        return {
          claimed: false,
          alreadyClaimed: false,
          dailyLimitReached: true,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: AD_DAILY_LIMIT_EXHAUSTED_AR,
        };
      }

      const expectedRequiredSeconds = clampAdDurationSeconds(
        params.placement === 'WHEEL'
          ? Number(adData.wheel_duration_seconds) || 10
          : Number(adData.overlay_duration_seconds) || 15
      );
      const safeWatchedSeconds = Math.max(
        expectedRequiredSeconds,
        Math.round(params.watchedSeconds || 0)
      );
      const nextRemainingAttempts = Math.min(1_000_000, currentAttempts + rewardAttempts);
      const nextClaimsCount = existingClaimsCount + 1;

      tx.set(claimRef, {
        claim_id: claimId,
        uid,
        ad_id: adId,
        date_ymd: dateYmd,
        daily_cap_id: capId,
        voucher_hash: voucherHash,
        masked_voucher: maskedVoucher,
        session_id: sessionId,
        placement: params.placement,
        granted_attempts: rewardAttempts,
        status: 'CLAIMED',
        watched_seconds: safeWatchedSeconds,
        required_seconds: expectedRequiredSeconds,
        media_completed: true,
        claimed_at: serverTimestamp(),
      });

      tx.set(
        capRef,
        {
          cap_id: capId,
          uid,
          ad_id: adId,
          date_ymd: dateYmd,
          voucher_hash: voucherHash,
          masked_voucher: maskedVoucher,
          claims_count: nextClaimsCount,
          max_daily_claims: effectiveDailyCap,
          last_claim_id: claimId,
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(
        sessionRef,
        {
          status: 'COMPLETED',
          completed_at: serverTimestamp(),
        },
        { merge: true }
      );

      if (userSnap.exists()) {
        tx.update(userRef, {
          remaining_game_attempts: nextRemainingAttempts,
          last_reward_claim_id: claimId,
          updated_at: serverTimestamp(),
        });
      }

      if (statSnap.exists()) {
        tx.update(statRef, {
          ad_title: String(adData.title || params.ad.title).slice(0, 120),
          completed_views: increment(1),
          attempts_granted: increment(rewardAttempts),
          updated_at: serverTimestamp(),
        });
      } else {
        tx.set(statRef, {
          stat_id: statId,
          date_ymd: dateYmd,
          ad_id: adId,
          ad_title: String(adData.title || params.ad.title).slice(0, 120),
          ad_type: String(adData.ad_type || params.ad.adType),
          views_count: 1,
          completed_views: 1,
          skipped_views: 0,
          actual_download_count: 0,
          downloaded_bytes: 0,
          attempts_granted: rewardAttempts,
          updated_at: serverTimestamp(),
        });
      }

      return {
        claimed: true,
        alreadyClaimed: false,
        dailyLimitReached: false,
        grantedAttempts: rewardAttempts,
        nextRemainingAttempts,
        messageAr: `تمت إضافة +${rewardAttempts} ${rewardAttempts === 1 ? 'نقطة نيترو' : 'نقاط نيترو'} إلى رصيدك بنجاح.`,
      };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'لم يعد هذا الإعلان متاحاً.' ||
        err.message === 'لم يتم العثور على جلسة مشاهدة موثقة لهذا الإعلان.')
    ) {
      throw err;
    }
    throw new Error(
      formatAdPlaybackErrorMessage(
        err,
        'تعذر حفظ مكافأة الإعلان حالياً، يرجى المحاولة مجدداً.'
      )
    );
  }
}

export async function startServerAdWatchSession(params: {
  ad: AdCampaign;
  sessionId: string;
  placement: AdPlacement;
  voucherCode?: string;
}): Promise<AdWatchSessionStartResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يجب تسجيل الدخول لحسابك أولاً لمشاهدة الإعلان.');
  }

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch(resolveNitroApiUrl('/api/ads/start-session'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        adId: params.ad.id,
        sessionId: params.sessionId,
        placement: params.placement,
        voucherCode: params.voucherCode || '',
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await res.json()) as AdWatchSessionStartResponse;
      if (res.ok || payload.dailyLimitReached) {
        return payload;
      }
      // If backend returned a 400/404 validation response specifically for ad state, surface it
      if (res.status === 400 || res.status === 404) {
        throw new Error(
          payload.messageAr || 'تعذر بدء جلسة التحقق من الإعلان على الخادم.'
        );
      }
    }
  } catch (serverErr) {
    // Fall through to direct Firestore session start when Express backend is unreachable or returned transient 403/5xx
    void serverErr;
  }

  return startDirectFirestoreAdWatchSession(params);
}

export async function verifyAndClaimServerAdReward(params: {
  ad: AdCampaign;
  sessionId: string;
  placement: AdPlacement;
  voucherCode?: string;
  watchedSeconds: number;
  requiredSeconds: number;
  videoDurationSeconds?: number;
  mediaCompleted: boolean;
  playbackSpeedValid: boolean;
}): Promise<AdRewardClaimResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يجب تسجيل الدخول لحسابك لاستلام نقاط نيترو.');
  }
  if (params.ad.requirementMode !== 'MANDATORY' || params.ad.rewardAttempts <= 0) {
    return {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'هذا الإعلان اختياري ولا يمنح نقاط نيترو.',
    };
  }
  if (!params.mediaCompleted || !params.playbackSpeedValid) {
    return {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'لم تكتمل المشاهدة الفعلية للإعلان.',
    };
  }

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch(resolveNitroApiUrl('/api/ads/verify-reward'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        adId: params.ad.id,
        sessionId: params.sessionId,
        placement: params.placement,
        voucherCode: params.voucherCode || '',
        watchedSeconds: Math.max(0, Math.round(params.watchedSeconds)),
        requiredSeconds: Math.max(0, Math.round(params.requiredSeconds)),
        videoDurationSeconds: Math.max(
          0,
          Math.round(params.videoDurationSeconds || 0)
        ),
        mediaCompleted: params.mediaCompleted,
        playbackSpeedValid: params.playbackSpeedValid,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await res.json()) as AdRewardClaimResult;
      if (res.ok || payload.dailyLimitReached || payload.alreadyClaimed) {
        return payload;
      }
    }
  } catch {
    // Fall through to direct Firestore transaction validated by firestore.rules
  }

  return verifyAndClaimDirectFirestoreAdReward(params);
}

export async function claimMandatoryAdReward(params: {
  ad: AdCampaign;
  sessionId: string;
  placement: AdPlacement;
  voucherCode?: string;
  watchedSeconds: number;
  requiredSeconds: number;
  videoDurationSeconds?: number;
  mediaCompleted: boolean;
  playbackSpeedValid?: boolean;
}): Promise<AdRewardClaimResult> {
  return verifyAndClaimServerAdReward({
    ...params,
    playbackSpeedValid: params.playbackSpeedValid !== false,
  });
}
