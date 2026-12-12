import type { NitroAppItem } from '../types/hotspot';

export interface PortalSliderImage {
  id: string;
  imageUrl: string;
  title: string;
}

export interface PortalMediaConfig {
  apps: NitroAppItem[];
  sliderImages: PortalSliderImage[];
  sliderVisible: boolean;
  updatedAtMillis: number;
}

export const DEFAULT_PORTAL_MEDIA_CONFIG: PortalMediaConfig = {
  apps: [],
  sliderImages: [],
  sliderVisible: true,
  updatedAtMillis: 0,
};

export function isCloudDownloadUrl(rawUrl: string | null | undefined): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  if (/^app[1-9]\d*\.apk$/i.test(trimmed)) return false;
  if (/^https?:\/\/10\.0\.0\.1\b/i.test(trimmed)) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)\b/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isCloudImageUrl(rawUrl: string | null | undefined): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  if (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return trimmed.length <= 700_000;
  }
  return isCloudDownloadUrl(trimmed);
}

export function filterAvailableCloudApps(
  apps: ReadonlyArray<NitroAppItem>
): NitroAppItem[] {
  const out: NitroAppItem[] = [];
  for (const app of apps) {
    if (!app || typeof app !== 'object') continue;
    const apkFile = String(app.apkFile ?? '').trim();
    if (!isCloudDownloadUrl(apkFile)) continue;
    const icon =
      app.icon === 'tv' || app.icon === 'shield' || app.icon === 'signal'
        ? app.icon
        : 'signal';
    out.push({
      id: String(app.id || `app_${out.length + 1}`).slice(0, 64),
      name: String(app.name || 'تطبيق نيترو').trim().slice(0, 80),
      description: String(app.description || '').trim().slice(0, 400),
      apkFile,
      icon,
    });
  }
  return out;
}

export function filterAvailableSliderImages(
  images: ReadonlyArray<PortalSliderImage>
): PortalSliderImage[] {
  const out: PortalSliderImage[] = [];
  for (const img of images) {
    if (!img || typeof img !== 'object') continue;
    const imageUrl = String(img.imageUrl ?? '').trim();
    if (!isCloudImageUrl(imageUrl)) continue;
    out.push({
      id: String(img.id || `slide_${out.length + 1}`).slice(0, 64),
      imageUrl,
      title: String(img.title ?? '').trim().slice(0, 120),
    });
    if (out.length >= 12) break;
  }
  return out;
}

export function parsePortalMediaDoc(
  data: Record<string, unknown> | null | undefined
): PortalMediaConfig {
  if (!data) return DEFAULT_PORTAL_MEDIA_CONFIG;

  let parsedApps: NitroAppItem[] = [];
  if (typeof data.apps_json === 'string' && data.apps_json.trim()) {
    try {
      const rawArr = JSON.parse(data.apps_json) as unknown;
      if (Array.isArray(rawArr)) {
        parsedApps = rawArr
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object'
          )
          .map((item, idx) => {
            const icon: NitroAppItem['icon'] =
              item.icon === 'tv' || item.icon === 'shield' || item.icon === 'signal'
                ? item.icon
                : 'signal';
            return {
              id: String(item.id || `app_${idx + 1}`).slice(0, 64),
              name: String(item.name || '').trim().slice(0, 80),
              description: String(item.description || '').trim().slice(0, 400),
              apkFile: String(item.apkUrl ?? item.apkFile ?? '').trim(),
              icon,
            };
          })
          .filter((a) => a.name.length > 0)
          .slice(0, 10);
      }
    } catch {
      parsedApps = [];
    }
  }

  let parsedSlides: PortalSliderImage[] = [];
  if (
    typeof data.slider_images_json === 'string' &&
    data.slider_images_json.trim()
  ) {
    try {
      const rawArr = JSON.parse(data.slider_images_json) as unknown;
      if (Array.isArray(rawArr)) {
        parsedSlides = filterAvailableSliderImages(
          rawArr
            .filter(
              (item): item is Record<string, unknown> =>
                Boolean(item) && typeof item === 'object'
            )
            .map((item, idx) => ({
              id: String(item.id || `slide_${idx + 1}`).slice(0, 64),
              imageUrl: String(item.imageUrl ?? item.url ?? '').trim(),
              title: String(item.title ?? '').trim().slice(0, 120),
            }))
        );
      }
    } catch {
      parsedSlides = [];
    }
  }

  return {
    apps: parsedApps,
    sliderImages: parsedSlides,
    sliderVisible: data.slider_visible !== false,
    updatedAtMillis: Date.now(),
  };
}

export function serializePortalMediaDoc(media: {
  apps: ReadonlyArray<NitroAppItem>;
  sliderImages: ReadonlyArray<PortalSliderImage>;
  sliderVisible: boolean;
}) {
  const sanitizedApps = media.apps.slice(0, 10).map((app, idx) => ({
    id: String(app.id || `app_${idx + 1}`).slice(0, 64),
    name: String(app.name || '').trim().slice(0, 80),
    description: String(app.description || '').trim().slice(0, 400),
    apkFile: isCloudDownloadUrl(app.apkFile) ? app.apkFile.trim() : '',
    icon:
      app.icon === 'tv' || app.icon === 'shield' || app.icon === 'signal'
        ? app.icon
        : 'signal',
  }));
  const sanitizedSlides = filterAvailableSliderImages(media.sliderImages);

  return {
    setting_id: 'portal_media' as const,
    apps_json: JSON.stringify(sanitizedApps).slice(0, 16000),
    slider_images_json: JSON.stringify(sanitizedSlides).slice(0, 280000),
    slider_visible: Boolean(media.sliderVisible),
  };
}
