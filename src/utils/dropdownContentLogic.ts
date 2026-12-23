import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import type { HotspotConfig, PackageItem, SpeedOption } from '../types/hotspot';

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
  speedOptions?: SpeedOption[];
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
  maxSpeedOptions: 12,
  maxSpeedNameLen: 60,
  maxSpeedValueLen: 32,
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

export function sanitizeSpeedOptions(
  raw: unknown,
  fallback: readonly SpeedOption[] = DEFAULT_HOTSPOT_CONFIG.speedOptions
): SpeedOption[] {
  const source = Array.isArray(raw) ? raw : fallback;
  const seenValues = new Set<string>();
  const cleaned: SpeedOption[] = [];

  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SpeedOption>;
    const name = String(obj.name ?? '')
      .trim()
      .slice(0, DROPDOWN_CONTENT_LIMITS.maxSpeedNameLen);
    const value = String(obj.value ?? '')
      .trim()
      .slice(0, DROPDOWN_CONTENT_LIMITS.maxSpeedValueLen);
    if (!name) continue;
    if (seenValues.has(value)) continue;
    seenValues.add(value);
    cleaned.push({
      name,
      value,
      visible: obj.visible !== false,
      default: Boolean(obj.default),
    });
    if (cleaned.length >= DROPDOWN_CONTENT_LIMITS.maxSpeedOptions) break;
  }

  if (cleaned.length === 0) {
    return fallback.map((opt) => ({ ...opt }));
  }

  // Ensure at least one visible speed option
  if (!cleaned.some((opt) => opt.visible)) {
    cleaned[0].visible = true;
  }

  // Ensure exactly one default option and that it is visible
  const visibleDefaultIdx = cleaned.findIndex((opt) => opt.default && opt.visible);
  const targetDefaultIdx =
    visibleDefaultIdx >= 0
      ? visibleDefaultIdx
      : cleaned.findIndex((opt) => opt.visible);

  return cleaned.map((opt, idx) => ({
    ...opt,
    default: idx === targetDefaultIdx,
  }));
}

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
    speedOptions: sanitizeSpeedOptions(config.speedOptions),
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

  const speedOptions = sanitizeSpeedOptions(
    draft.speedOptions,
    fallback.speedOptions ?? DEFAULT_HOTSPOT_CONFIG.speedOptions
  );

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
    speedOptions,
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
    speedOptions: Array.isArray(content.speedOptions)
      ? content.speedOptions.map((opt) => ({
          name: opt.name,
          value: opt.value,
          visible: opt.visible !== false,
          default: Boolean(opt.default),
        }))
      : undefined,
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
  if (Array.isArray(draft.speedOptions)) {
    if (draft.speedOptions.length === 0) {
      return {
        valid: false,
        errorAr: 'يجب الإبقاء على سرعة واحدة على الأقل داخل إعدادات السرعات.',
      };
    }
    if (draft.speedOptions.length > DROPDOWN_CONTENT_LIMITS.maxSpeedOptions) {
      return {
        valid: false,
        errorAr: `الحد الأقصى للسرعات هو ${DROPDOWN_CONTENT_LIMITS.maxSpeedOptions} سرعة.`,
      };
    }
    const seenValues = new Set<string>();
    let visibleCount = 0;
    for (let i = 0; i < draft.speedOptions.length; i++) {
      const sp = draft.speedOptions[i];
      if (!sp.name || !sp.name.trim()) {
        return {
          valid: false,
          errorAr: `يرجى إدخال اسم للسرعة رقم ${i + 1}.`,
        };
      }
      const val = (sp.value ?? '').trim();
      if (val.includes('|')) {
        return {
          valid: false,
          errorAr: `قيمة السرعة "${sp.name.trim()}" لا يجب أن تحتوي على الرمز |.`,
        };
      }
      if (seenValues.has(val)) {
        return {
          valid: false,
          errorAr: `قيمة السرعة "${val || 'فارغة (الإدارة)'}" مكررة، يرجى استخدام قيم مختلفة.`,
        };
      }
      seenValues.add(val);
      if (sp.visible !== false) visibleCount += 1;
    }
    if (visibleCount === 0) {
      return {
        valid: false,
        errorAr: 'يجب أن تبقى سرعة واحدة على الأقل ظاهرة للمشتركين.',
      };
    }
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

  const safeSpeedOptions = sanitizeSpeedOptions(
    sanitized.speedOptions,
    baseConfig.speedOptions
  );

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
    speedOptions: safeSpeedOptions,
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
        speedOptions: Array.isArray(parsed.speedOptions)
          ? sanitizeSpeedOptions(
              parsed.speedOptions,
              fallback.speedOptions ?? DEFAULT_HOTSPOT_CONFIG.speedOptions
            )
          : fallback.speedOptions ?? DEFAULT_HOTSPOT_CONFIG.speedOptions,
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
