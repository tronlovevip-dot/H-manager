import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import type { HotspotConfig, PackageItem } from '../types/hotspot';

export interface PortalDropdownContentConfig {
  packages: PackageItem[];
  offers: string;
  salesPoints: string[];
  networkBannerTitle: string;
  textSlider1: string;
  whatsappNumber: string;
  phoneNumber: string;
  smsErrorNumber: string;
  loginEndpoint: string;
  note: string[];
  updatedAtMillis?: number;
  updatedByUid?: string;
}

export interface DropdownContentValidationResult {
  valid: boolean;
  errorAr?: string;
}

export interface SerializedPortalContentDoc {
  setting_id: 'portal_content';
  content_json: string;
  packages_count: number;
  sales_points_count: number;
  notes_count: number;
}

export const DROPDOWN_CONTENT_LIMITS = {
  maxPackages: 30,
  maxSalesPoints: 120,
  maxNotes: 40,
  maxPackageFieldLen: 80,
  maxPriceLen: 60,
  maxOfferLen: 600,
  maxSalesPointLen: 140,
  maxNoteLen: 300,
  maxBannerTitleLen: 120,
  maxNetworkSummaryLen: 1200,
  maxPhoneLen: 32,
  maxEndpointLen: 200,
  maxSerializedJsonBytes: 60000,
} as const;

const ENDPOINT_REGEX = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;

export function extractDropdownContentFromConfig(
  config: HotspotConfig
): PortalDropdownContentConfig {
  return {
    packages: config.packages.map((pkg) => ({ ...pkg })),
    offers: config.offers,
    salesPoints: [...config.salesPoints],
    networkBannerTitle: config.networkBannerTitle,
    textSlider1: config.textSlider1,
    whatsappNumber: config.whatsappNumber,
    phoneNumber: config.phoneNumber,
    smsErrorNumber: config.smsErrorNumber,
    loginEndpoint: config.loginEndpoint,
    note: [...config.note],
  };
}

function defaultFallbackContent(): PortalDropdownContentConfig {
  return extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
}

export function sanitizeDropdownContent(
  draft: Partial<PortalDropdownContentConfig>,
  fallback: PortalDropdownContentConfig = defaultFallbackContent()
): PortalDropdownContentConfig {
  const cleanPackages: PackageItem[] = (Array.isArray(draft.packages)
    ? draft.packages
    : fallback.packages
  )
    .map((pkg) => {
      const title = String(pkg?.title ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxPackageFieldLen);
      const price = String(pkg?.price ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxPriceLen);
      const time = String(pkg?.time ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxPackageFieldLen);
      const size = String(pkg?.size ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxPackageFieldLen);
      const speed =
        String(pkg?.speed ?? '')
          .trim()
          .slice(0, DROPDOWN_CONTENT_LIMITS.maxPackageFieldLen) || 'اختيارية';

      if (!title && !price && !time && !size) return null;
      return { title, time, size, speed, price };
    })
    .filter((item): item is PackageItem => item !== null)
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxPackages);

  const cleanSalesPoints = (Array.isArray(draft.salesPoints)
    ? draft.salesPoints
    : fallback.salesPoints
  )
    .map((pt) =>
      String(pt ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxSalesPointLen)
    )
    .filter(Boolean)
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxSalesPoints);

  const cleanNotes = (Array.isArray(draft.note) ? draft.note : fallback.note)
    .map((n) =>
      String(n ?? '')
        .trim()
        .slice(0, DROPDOWN_CONTENT_LIMITS.maxNoteLen)
    )
    .filter(Boolean)
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxNotes);

  const offers =
    typeof draft.offers === 'string'
      ? draft.offers.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxOfferLen)
      : fallback.offers;

  const networkBannerTitle =
    typeof draft.networkBannerTitle === 'string'
      ? draft.networkBannerTitle
          .trim()
          .slice(0, DROPDOWN_CONTENT_LIMITS.maxBannerTitleLen)
      : fallback.networkBannerTitle;

  const textSlider1 =
    typeof draft.textSlider1 === 'string'
      ? draft.textSlider1
          .trim()
          .slice(0, DROPDOWN_CONTENT_LIMITS.maxNetworkSummaryLen)
      : fallback.textSlider1;

  const whatsappNumber = (
    typeof draft.whatsappNumber === 'string'
      ? draft.whatsappNumber
      : fallback.whatsappNumber
  )
    .trim()
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxPhoneLen)
    .replace(/^\+/, '');

  const phoneNumber = (
    typeof draft.phoneNumber === 'string'
      ? draft.phoneNumber
      : fallback.phoneNumber
  )
    .trim()
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxPhoneLen);

  const smsErrorNumber = (
    typeof draft.smsErrorNumber === 'string'
      ? draft.smsErrorNumber
      : fallback.smsErrorNumber
  )
    .trim()
    .slice(0, DROPDOWN_CONTENT_LIMITS.maxPhoneLen);

  const rawEndpoint =
    typeof draft.loginEndpoint === 'string'
      ? draft.loginEndpoint.trim().slice(0, DROPDOWN_CONTENT_LIMITS.maxEndpointLen)
      : fallback.loginEndpoint;

  const loginEndpoint = rawEndpoint || fallback.loginEndpoint;

  return {
    packages: cleanPackages,
    offers,
    salesPoints: cleanSalesPoints,
    networkBannerTitle,
    textSlider1,
    whatsappNumber,
    phoneNumber,
    smsErrorNumber,
    loginEndpoint,
    note: cleanNotes,
    updatedAtMillis:
      typeof draft.updatedAtMillis === 'number' && Number.isFinite(draft.updatedAtMillis)
        ? Math.max(0, draft.updatedAtMillis)
        : 0,
    updatedByUid:
      typeof draft.updatedByUid === 'string'
        ? draft.updatedByUid.trim().slice(0, 128)
        : '',
  };
}

function buildContentJsonString(content: PortalDropdownContentConfig): string {
  return JSON.stringify({
    packages: content.packages.map((pkg) => ({
      title: pkg.title,
      time: pkg.time,
      size: pkg.size,
      speed: pkg.speed,
      price: pkg.price,
    })),
    offers: content.offers,
    salesPoints: content.salesPoints,
    networkBannerTitle: content.networkBannerTitle,
    textSlider1: content.textSlider1,
    whatsappNumber: content.whatsappNumber,
    phoneNumber: content.phoneNumber,
    smsErrorNumber: content.smsErrorNumber,
    loginEndpoint: content.loginEndpoint,
    note: content.note,
  });
}

export function validateDropdownContent(
  draft: PortalDropdownContentConfig
): DropdownContentValidationResult {
  if (!Array.isArray(draft.packages) || draft.packages.length === 0) {
    return {
      valid: false,
      errorAr: 'يجب الإبقاء على باقة واحدة على الأقل داخل قسم أسعار الكروت.',
    };
  }
  if (draft.packages.length > DROPDOWN_CONTENT_LIMITS.maxPackages) {
    return {
      valid: false,
      errorAr: `الحد الأقصى للباقات هو ${DROPDOWN_CONTENT_LIMITS.maxPackages} باقة.`,
    };
  }
  for (let i = 0; i < draft.packages.length; i++) {
    const pkg = draft.packages[i];
    if (!pkg.title || !pkg.title.trim()) {
      return {
        valid: false,
        errorAr: `يرجى إدخال عنوان للباقة رقم ${i + 1}.`,
      };
    }
    if (!pkg.price || !pkg.price.trim()) {
      return {
        valid: false,
        errorAr: `يرجى إدخال السعر للباقة "${pkg.title.trim()}".`,
      };
    }
  }
  if (!draft.networkBannerTitle || !draft.networkBannerTitle.trim()) {
    return {
      valid: false,
      errorAr: 'يرجى إدخال اسم/عنوان الشبكة في قسم الشبكة والتواصل.',
    };
  }
  const ep = (draft.loginEndpoint || '').trim();
  if (ep && !ENDPOINT_REGEX.test(ep)) {
    return {
      valid: false,
      errorAr: 'رابط نقطة اتصال النظام غير صالح (يجب أن يبدأ بـ http:// أو https://).',
    };
  }
  const jsonLen = buildContentJsonString(draft).length;
  if (jsonLen > DROPDOWN_CONTENT_LIMITS.maxSerializedJsonBytes) {
    return {
      valid: false,
      errorAr: 'حجم بيانات القائمة المنسدلة تجاوز الحد السحابي المسموح.',
    };
  }
  return { valid: true };
}

export function applyDropdownContentToConfig(
  baseConfig: HotspotConfig,
  content: PortalDropdownContentConfig
): HotspotConfig {
  const fallback = extractDropdownContentFromConfig(baseConfig);
  const sanitized = sanitizeDropdownContent(content, fallback);
  const safePackages = sanitized.packages.length > 0 ? sanitized.packages : fallback.packages;
  const safeEndpoint = ENDPOINT_REGEX.test(sanitized.loginEndpoint)
    ? sanitized.loginEndpoint
    : fallback.loginEndpoint;
  const safeBannerTitle = sanitized.networkBannerTitle || fallback.networkBannerTitle;

  return {
    ...baseConfig,
    packages: safePackages,
    offers: sanitized.offers,
    salesPoints: sanitized.salesPoints,
    networkBannerTitle: safeBannerTitle,
    textSlider1: sanitized.textSlider1,
    whatsappNumber: sanitized.whatsappNumber,
    phoneNumber: sanitized.phoneNumber,
    smsErrorNumber: sanitized.smsErrorNumber,
    loginEndpoint: safeEndpoint,
    note: sanitized.note,
  };
}

export function serializePortalContentDoc(
  content: PortalDropdownContentConfig
): SerializedPortalContentDoc {
  const sanitized = sanitizeDropdownContent(content);
  const safePackages =
    sanitized.packages.length > 0
      ? sanitized.packages
      : extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG).packages;
  const normalized: PortalDropdownContentConfig = {
    ...sanitized,
    packages: safePackages,
    networkBannerTitle:
      sanitized.networkBannerTitle || DEFAULT_HOTSPOT_CONFIG.networkBannerTitle,
    loginEndpoint: ENDPOINT_REGEX.test(sanitized.loginEndpoint)
      ? sanitized.loginEndpoint
      : DEFAULT_HOTSPOT_CONFIG.loginEndpoint,
  };

  return {
    setting_id: 'portal_content',
    content_json: buildContentJsonString(normalized),
    packages_count: normalized.packages.length,
    sales_points_count: normalized.salesPoints.length,
    notes_count: normalized.note.length,
  };
}

export function parsePortalContentDoc(
  data: Record<string, unknown> | null | undefined,
  fallback: PortalDropdownContentConfig = defaultFallbackContent()
): PortalDropdownContentConfig {
  if (!data || typeof data.content_json !== 'string' || !data.content_json.trim()) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(data.content_json) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const rawPackages = Array.isArray(parsed.packages)
      ? parsed.packages.map((item) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          return {
            title: String(obj.title ?? ''),
            time: String(obj.time ?? ''),
            size: String(obj.size ?? ''),
            speed: String(obj.speed ?? 'اختيارية'),
            price: String(obj.price ?? ''),
          };
        })
      : fallback.packages;

    const rawSalesPoints = Array.isArray(parsed.salesPoints)
      ? parsed.salesPoints.map((v) => String(v ?? ''))
      : fallback.salesPoints;

    const rawNotesSource = Array.isArray(parsed.note)
      ? parsed.note
      : Array.isArray(parsed.notes)
        ? parsed.notes
        : fallback.note;
    const rawNotes = rawNotesSource.map((v) => String(v ?? ''));

    const rawEndpoint =
      typeof parsed.loginEndpoint === 'string'
        ? parsed.loginEndpoint.trim()
        : fallback.loginEndpoint;

    const sanitized = sanitizeDropdownContent(
      {
        packages: rawPackages,
        offers: typeof parsed.offers === 'string' ? parsed.offers : fallback.offers,
        salesPoints: rawSalesPoints,
        networkBannerTitle:
          typeof parsed.networkBannerTitle === 'string' && parsed.networkBannerTitle.trim()
            ? parsed.networkBannerTitle
            : fallback.networkBannerTitle,
        textSlider1:
          typeof parsed.textSlider1 === 'string'
            ? parsed.textSlider1
            : typeof parsed.textSlider === 'string'
              ? parsed.textSlider
              : fallback.textSlider1,
        whatsappNumber:
          typeof parsed.whatsappNumber === 'string'
            ? parsed.whatsappNumber
            : fallback.whatsappNumber,
        phoneNumber:
          typeof parsed.phoneNumber === 'string'
            ? parsed.phoneNumber
            : fallback.phoneNumber,
        smsErrorNumber:
          typeof parsed.smsErrorNumber === 'string'
            ? parsed.smsErrorNumber
            : fallback.smsErrorNumber,
        loginEndpoint: ENDPOINT_REGEX.test(rawEndpoint)
          ? rawEndpoint
          : fallback.loginEndpoint,
        note: rawNotes,
        updatedByUid:
          typeof data.updated_by_uid === 'string' ? data.updated_by_uid : '',
      },
      fallback
    );

    if (sanitized.packages.length === 0) {
      return {
        ...sanitized,
        packages: fallback.packages,
      };
    }
    return sanitized;
  } catch {
    return fallback;
  }
}

export function moveArrayItem<T>(
  list: readonly T[],
  index: number,
  direction: 'up' | 'down'
): T[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return [...list];
  }
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(target, 0, item);
  return copy;
}

export function countTotalDropdownItems(input: {
  packages: readonly unknown[];
  salesPoints: readonly unknown[];
  note?: readonly unknown[];
  notes?: readonly unknown[];
}): number {
  const notesCount = Array.isArray(input.note)
    ? input.note.length
    : Array.isArray(input.notes)
      ? input.notes.length
      : 0;
  return input.packages.length + input.salesPoints.length + notesCount;
}
