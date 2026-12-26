import type { SupportMessageMediaType } from '../types/nitroFeatures';

export const MAX_SUPPORT_IMAGE_DATA_URL_CHARS = 350_000;
export const MAX_SUPPORT_AUDIO_DATA_URL_CHARS = 350_000;
export const MAX_SUPPORT_AUDIO_DURATION_SECONDS = 180;
export const RECOMMENDED_MAX_RECORD_SECONDS = 60;
// Base64 expands raw bytes by ~4/3; reserve margin for the data URL header.
export const MAX_SUPPORT_AUDIO_RAW_BYTES = Math.floor(
  ((MAX_SUPPORT_AUDIO_DATA_URL_CHARS - 128) * 3) / 4
);
export const WARN_SUPPORT_AUDIO_RAW_BYTES = Math.floor(
  MAX_SUPPORT_AUDIO_RAW_BYTES * 0.8
);
export const MAX_SUPPORT_MEDIA_MIME_LENGTH = 80;
export const MAX_SUPPORT_MEDIA_FILE_NAME_LENGTH = 120;
export const TRIPLE_TAP_WINDOW_MS = 900;

export function evaluateRecordingByteBudget(rawBytes: number): {
  ratio: number;
  nearLimit: boolean;
  exceeded: boolean;
  rawKb: number;
  maxKb: number;
} {
  const safeBytes = Math.max(0, Math.floor(Number(rawBytes) || 0));
  const ratio = Math.min(1, safeBytes / MAX_SUPPORT_AUDIO_RAW_BYTES);
  return {
    ratio,
    nearLimit: safeBytes >= WARN_SUPPORT_AUDIO_RAW_BYTES,
    exceeded: safeBytes >= MAX_SUPPORT_AUDIO_RAW_BYTES,
    rawKb: Math.round(safeBytes / 1024),
    maxKb: Math.round(MAX_SUPPORT_AUDIO_RAW_BYTES / 1024),
  };
}

export const SUPPORT_IMAGE_DATA_URL_REGEX =
  /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
export const SUPPORT_AUDIO_DATA_URL_REGEX =
  /^data:audio\/(webm|ogg|mp4|mpeg|wav|aac|x-m4a|3gpp)(;\s*codecs=[a-zA-Z0-9._-]+)?;base64,[A-Za-z0-9+/=]+$/;

export interface SupportMediaAttachment {
  mediaType: SupportMessageMediaType;
  mediaDataUrl: string;
  mediaMimeType: string;
  mediaDurationSeconds?: number;
  mediaFileName?: string;
}

export function formatAudioDuration(seconds?: number | null): string {
  const safe = Math.max(0, Math.floor(Number(seconds ?? 0) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function buildSupportMessagePreviewText(params: {
  text?: string;
  mediaType?: SupportMessageMediaType;
  mediaDurationSeconds?: number;
}): string {
  const clean = (params.text ?? '').trim();
  if (clean) return clean.slice(0, 2000);
  if (params.mediaType === 'IMAGE') return '📷 صورة';
  if (params.mediaType === 'AUDIO') {
    const dur = formatAudioDuration(params.mediaDurationSeconds);
    return `🎤 رسالة صوتية (${dur})`;
  }
  return '';
}

export function validateSupportMediaAttachment(
  attachment: SupportMediaAttachment | null | undefined
): { ok: true; normalized: SupportMediaAttachment } | { ok: false; error: string } {
  if (!attachment) {
    return { ok: false, error: 'لا يوجد مرفق محدد.' };
  }
  const dataUrl = (attachment.mediaDataUrl ?? '').trim();
  if (!dataUrl) {
    return { ok: false, error: 'ملف المرفق فارغ.' };
  }

  const mime = (attachment.mediaMimeType ?? '')
    .trim()
    .slice(0, MAX_SUPPORT_MEDIA_MIME_LENGTH);
  const fileName = attachment.mediaFileName
    ? attachment.mediaFileName.trim().slice(0, MAX_SUPPORT_MEDIA_FILE_NAME_LENGTH)
    : undefined;

  if (attachment.mediaType === 'IMAGE') {
    if (dataUrl.length > MAX_SUPPORT_IMAGE_DATA_URL_CHARS) {
      return {
        ok: false,
        error: 'حجم الصورة كبير جداً بعد الضغط. يرجى اختيار صورة أصغر.',
      };
    }
    if (!SUPPORT_IMAGE_DATA_URL_REGEX.test(dataUrl)) {
      return {
        ok: false,
        error: 'صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WEBP.',
      };
    }
    return {
      ok: true,
      normalized: {
        mediaType: 'IMAGE',
        mediaDataUrl: dataUrl,
        mediaMimeType: mime || 'image/jpeg',
        ...(fileName ? { mediaFileName: fileName } : {}),
      },
    };
  }

  if (attachment.mediaType === 'AUDIO') {
    if (dataUrl.length > MAX_SUPPORT_AUDIO_DATA_URL_CHARS) {
      return {
        ok: false,
        error: 'حجم التسجيل الصوتي كبير جداً. يرجى تسجيل رسالة أقصر (أقل من دقيقة).',
      };
    }
    if (!SUPPORT_AUDIO_DATA_URL_REGEX.test(dataUrl)) {
      return {
        ok: false,
        error: 'صيغة التسجيل الصوتي غير مدعومة.',
      };
    }
    const duration = Math.min(
      MAX_SUPPORT_AUDIO_DURATION_SECONDS,
      Math.max(0, Math.round(Number(attachment.mediaDurationSeconds ?? 0) || 0))
    );
    return {
      ok: true,
      normalized: {
        mediaType: 'AUDIO',
        mediaDataUrl: dataUrl,
        mediaMimeType: mime || 'audio/webm',
        mediaDurationSeconds: duration,
        ...(fileName ? { mediaFileName: fileName } : {}),
      },
    };
  }

  return { ok: false, error: 'نوع المرفق غير مدعوم.' };
}

export function evaluateTripleTap(
  previousTimestamps: number[],
  nowMs: number,
  windowMs: number = TRIPLE_TAP_WINDOW_MS
): { triggered: boolean; nextTimestamps: number[] } {
  const recent = previousTimestamps.filter((t) => nowMs - t <= windowMs);
  const next = [...recent, nowMs];
  if (next.length >= 3) {
    return { triggered: true, nextTimestamps: [] };
  }
  return { triggered: false, nextTimestamps: next };
}

export function normalizeHiddenThreadUid(rawNameOrUid: string): string {
  const cleaned = rawNameOrUid
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (cleaned.length >= 4) {
    return `hidden_${cleaned}`.slice(0, 64);
  }
  return `hidden_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function pickSupportedAudioRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/aac',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore browser quirks
    }
  }
  return '';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة بيانات الملف الصوتي.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة بيانات الملف الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Compresses an image File via canvas into a crisp JPEG data URL guaranteed
 * to satisfy Firestore's strict message attachment size ceiling.
 */
export async function compressSupportImageFile(
  file: File,
  maxChars: number = Math.min(280_000, MAX_SUPPORT_IMAGE_DATA_URL_CHARS)
): Promise<SupportMediaAttachment> {
  if (typeof document === 'undefined') {
    throw new Error('تعذر معالجة الصورة في هذه البيئة.');
  }
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG / PNG / WEBP).');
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
    const maxDimensions = [1024, 800, 640, 480, 360];
    const qualities = [0.78, 0.64, 0.5, 0.38, 0.28];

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
          SUPPORT_IMAGE_DATA_URL_REGEX.test(dataUrl)
        ) {
          return {
            mediaType: 'IMAGE',
            mediaDataUrl: dataUrl,
            mediaMimeType: 'image/jpeg',
            mediaFileName: (file.name || 'image.jpg')
              .replace(/\.[^.]+$/, '.jpg')
              .slice(0, MAX_SUPPORT_MEDIA_FILE_NAME_LENGTH),
          };
        }
      }
    }

    throw new Error('حجم الصورة كبير جداً بعد الضغط. يرجى اختيار صورة أصغر.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function normalizeAudioDataUrlMime(rawDataUrl: string, fallbackMime: string): {
  dataUrl: string;
  mimeType: string;
} {
  const match = /^data:([^;,]+)(?:;\s*codecs=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    rawDataUrl.trim()
  );
  if (!match) {
    return { dataUrl: rawDataUrl.trim(), mimeType: fallbackMime };
  }
  const rawBaseMime = match[1].toLowerCase().trim();
  const baseMime = rawBaseMime === 'video/webm' ? 'audio/webm' : rawBaseMime;
  const base64Body = match[2].replace(/\s+/g, '');
  const cleanDataUrl = `data:${baseMime};base64,${base64Body}`;
  return {
    dataUrl: cleanDataUrl,
    mimeType: baseMime || fallbackMime,
  };
}
