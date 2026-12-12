import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  DEFAULT_PORTAL_MEDIA_CONFIG,
  parsePortalMediaDoc,
  serializePortalMediaDoc,
  type PortalMediaConfig,
} from '../utils/portalMediaLogic';
import { auth, db, storage } from './firebaseClient';

const PORTAL_MEDIA_COLLECTION = 'app_settings';
const PORTAL_MEDIA_DOC_ID = 'portal_media';

const MAX_SLIDER_INLINE_CHARS = 180_000;
const UPLOAD_TIMEOUT_MS = 60_000;

function timestampToMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

async function compressSliderImageToDataUrl(
  file: File,
  maxChars: number = MAX_SLIDER_INLINE_CHARS
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('تعذر ضغط الصورة في هذه البيئة.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ملف الصورة غير صالح.'));
      el.src = objectUrl;
    });
    const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 1);
    const maxDimensions = [1200, 900, 680, 480];
    const qualities = [0.82, 0.7, 0.56, 0.42];

    for (const maxDim of maxDimensions) {
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('تعذر تهيئة ضغط الصورة.');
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
    throw new Error('حجم الصورة كبير جداً، يرجى اختيار صورة أصغر.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function subscribePortalMedia(
  onUpdate: (media: PortalMediaConfig) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, PORTAL_MEDIA_COLLECTION, PORTAL_MEDIA_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_PORTAL_MEDIA_CONFIG);
        return;
      }
      const data = snap.data();
      const parsed = parsePortalMediaDoc(data);
      onUpdate({
        ...parsed,
        updatedAtMillis: timestampToMillis(data.updated_at, parsed.updatedAtMillis),
      });
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function fetchPortalMediaOnce(): Promise<PortalMediaConfig> {
  try {
    const snap = await getDoc(
      doc(db, PORTAL_MEDIA_COLLECTION, PORTAL_MEDIA_DOC_ID)
    );
    if (!snap.exists()) return DEFAULT_PORTAL_MEDIA_CONFIG;
    return parsePortalMediaDoc(snap.data());
  } catch {
    return DEFAULT_PORTAL_MEDIA_CONFIG;
  }
}

export async function savePortalMediaConfig(
  media: Pick<PortalMediaConfig, 'apps' | 'sliderImages' | 'sliderVisible'>,
  adminUid?: string
): Promise<void> {
  const uid = adminUid || auth.currentUser?.uid || '';
  if (!uid) {
    throw new Error('يجب تسجيل الدخول بحساب الإدارة لحفظ إعدادات السحابة.');
  }
  const serialized = serializePortalMediaDoc(media);
  await setDoc(doc(db, PORTAL_MEDIA_COLLECTION, PORTAL_MEDIA_DOC_ID), {
    ...serialized,
    updated_by_uid: uid,
    updated_at: serverTimestamp(),
  });
}

export async function uploadPortalMediaFile(
  file: File,
  kind: 'slider' | 'apk',
  onProgress?: (percent: number) => void
): Promise<string> {
  if (!auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب الإدارة لرفع الملفات.');
  }
  if (file.size <= 0 || file.size > 150 * 1024 * 1024) {
    throw new Error('حجم الملف يجب أن يكون بين 1 بايت و 150 ميجابايت.');
  }

  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const assetId = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `portal_media/${assetId}/${cleanName}`;
  const fileRef = storageRef(storage, path);
  const contentType =
    kind === 'apk'
      ? file.type || 'application/vnd.android.package-archive'
      : file.type || 'image/jpeg';

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const task = uploadBytesResumable(fileRef, file, {
        contentType,
        cacheControl: 'public, max-age=604800',
      });
      const timer = globalThis.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          task.cancel();
        } catch {
          // ignore
        }
        reject(new Error('STORAGE_UPLOAD_TIMEOUT'));
      }, UPLOAD_TIMEOUT_MS);

      task.on(
        'state_changed',
        (snap) => {
          if (snap.totalBytes > 0) {
            onProgress?.(Math.round((snap.bytesTransferred / snap.totalBytes) * 95));
          }
        },
        (err) => {
          if (settled) return;
          settled = true;
          globalThis.clearTimeout(timer);
          reject(err);
        },
        () => {
          if (settled) return;
          settled = true;
          globalThis.clearTimeout(timer);
          resolve();
        }
      );
    });
    const url = await getDownloadURL(fileRef);
    onProgress?.(100);
    return url;
  } catch (err) {
    if (kind === 'slider') {
      onProgress?.(70);
      const compressed = await compressSliderImageToDataUrl(file);
      onProgress?.(100);
      return compressed;
    }
    throw err instanceof Error
      ? err
      : new Error('تعذر رفع ملف APK إلى التخزين السحابي.');
  }
}
