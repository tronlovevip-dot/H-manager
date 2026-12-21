/**
 * Pure Unicode-safe SSID normalization, matching, and state evaluation logic
 * for NITRO Network Guard.
 *
 * Mirrors `app/src/main/java/com/nitro/hotspot/network/NitroNetworkGuardMatcher.kt`
 * 1:1 so Web and Android Native evaluate every SSID identically.
 */

export const NETWORK_GUARD_STATE_EVENT_NAME = 'nitro:network-guard-state';
export const NITRO_EXPECTED_GATEWAY_IP = '10.0.0.1';

export type NetworkGuardStatus =
  | 'VERIFYING'
  | 'AUTHORIZED'
  | 'UNAUTHORIZED_NETWORK'
  | 'WIFI_DISCONNECTED'
  | 'LOCATION_PERMISSION_REQUIRED'
  | 'LOCATION_SERVICES_DISABLED'
  | 'SSID_HIDDEN_OR_UNAVAILABLE'
  | 'UNSUPPORTED_BROWSER';

export type NetworkGuardMatchedKeyword = 'nitro' | 'نيترو' | null;

export interface SsidMatchResult {
  matched: boolean;
  cleanSsid: string | null;
  normalizedSsid: string;
  matchedKeyword: NetworkGuardMatchedKeyword;
}

export interface NetworkGuardSnapshot {
  supported: boolean;
  status: NetworkGuardStatus;
  authorized: boolean;
  wifiConnected: boolean;
  wifiEnabled: boolean;
  ssid: string | null;
  normalizedSsid: string;
  matchedKeyword: NetworkGuardMatchedKeyword;
  hiddenSsid: boolean;
  locationPermissionGranted: boolean;
  approximateLocationOnly: boolean;
  locationServicesEnabled: boolean;
  gatewayIp: string | null;
  gatewayIsNitroSubnet: boolean;
  mikrotikGatewayConfirmed: boolean;
  sdkInt: number;
  checkedAtMillis: number;
}

export interface EvaluateNetworkGuardInput {
  supported: boolean;
  wifiConnected: boolean;
  wifiEnabled?: boolean;
  rawSsid?: string | null;
  hiddenSsid?: boolean;
  locationPermissionGranted: boolean;
  approximateLocationOnly?: boolean;
  locationServicesEnabled: boolean;
  gatewayIp?: string | null;
  mikrotikGatewayConfirmed?: boolean;
  sdkInt?: number;
  checkedAtMillis?: number;
}

export type NetworkGuardPrimaryActionKind =
  | 'OPEN_WIFI_SETTINGS'
  | 'REQUEST_LOCATION_PERMISSION'
  | 'OPEN_LOCATION_SETTINGS'
  | 'NONE';

export interface NetworkGuardPresentation {
  tone: 'emerald' | 'rose' | 'amber' | 'cyan';
  statusLabelAr: string;
  titleAr: string;
  messageAr: string;
  helperNoteAr: string;
  networkReadoutLabelAr: string;
  networkReadoutValue: string;
  networkReadoutIsLtr: boolean;
  primaryAction: NetworkGuardPrimaryActionKind;
  primaryActionLabelAr: string | null;
  showRecheckButton: boolean;
}

const INVALID_SSID_MARKERS = new Set([
  '<unknown ssid>',
  'unknown ssid',
  '<unknown>',
  'unknown',
  '0x',
  'null',
  'none',
]);

/**
 * Decorative Unicode blocks & homoglyphs that NFKC alone does not fold to ASCII
 * (Small Caps, Negative/Squared/Regional Indicators, Cyrillic/Greek lookalikes, slashed O).
 */
const STYLISTIC_CHAR_FOLD_MAP: Record<string, string> = {
  // Latin Small Caps
  '\u1D00': 'a',
  '\u0299': 'b',
  '\u1D04': 'c',
  '\u1D05': 'd',
  '\u1D07': 'e',
  '\uA730': 'f',
  '\u0262': 'g',
  '\u029C': 'h',
  '\u026A': 'i',
  '\u1D0A': 'j',
  '\u1D0B': 'k',
  '\u029F': 'l',
  '\u1D0D': 'm',
  '\u0274': 'n',
  '\u1D0F': 'o',
  '\u1D18': 'p',
  '\u0280': 'r',
  '\uA731': 's',
  '\u1D1B': 't',
  '\u1D1C': 'u',
  '\u1D20': 'v',
  '\u1D21': 'w',
  '\u028F': 'y',
  '\u1D22': 'z',
  // Slashed / stroked Latin variants
  '\u00D8': 'o',
  '\u00F8': 'o',
  '\u0131': 'i',
  '\u0130': 'i',
  // Common Cyrillic & Greek lookalikes
  '\u0410': 'a',
  '\u0430': 'a',
  '\u0412': 'b',
  '\u0415': 'e',
  '\u0435': 'e',
  '\u0406': 'i',
  '\u0456': 'i',
  '\u041A': 'k',
  '\u043A': 'k',
  '\u041C': 'm',
  '\u041D': 'h',
  '\u041E': 'o',
  '\u043E': 'o',
  '\u0420': 'p',
  '\u0440': 'p',
  '\u0421': 'c',
  '\u0441': 'c',
  '\u0422': 't',
  '\u0442': 't',
  '\u0425': 'x',
  '\u0445': 'x',
  '\u039D': 'n',
  '\u0399': 'i',
  '\u03B9': 'i',
  '\u03A4': 't',
  '\u03A1': 'p',
  '\u039F': 'o',
  '\u03BF': 'o',
};

function foldExtendedCodePoint(cp: number): string | null {
  // Negative Circled Latin Capital Letters: U+1F150 (🅐) .. U+1F169 (🅩)
  if (cp >= 0x1f150 && cp <= 0x1f169) {
    return String.fromCharCode(0x61 + (cp - 0x1f150));
  }
  // Negative Squared Latin Capital Letters: U+1F170 (🅰) .. U+1F189 (🆉)
  if (cp >= 0x1f170 && cp <= 0x1f189) {
    return String.fromCharCode(0x61 + (cp - 0x1f170));
  }
  // Squared Latin Capital Letters: U+1F130 (🄰) .. U+1F149 (🅉)
  if (cp >= 0x1f130 && cp <= 0x1f149) {
    return String.fromCharCode(0x61 + (cp - 0x1f130));
  }
  // Regional Indicator Symbols: U+1F1E6 (🇦) .. U+1F1FF (🇿)
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) {
    return String.fromCharCode(0x61 + (cp - 0x1f1e6));
  }
  return null;
}

function tryDecodeHexUtf8Ssid(candidate: string): string | null {
  const hex = candidate.startsWith('0x') || candidate.startsWith('0X')
    ? candidate.slice(2)
    : candidate;
  if (hex.length < 4 || hex.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
  // Avoid falsely decoding plain ASCII hex-looking SSIDs like "cafe" or "beef" unless prefixed with 0x or containing non-ASCII bytes
  const bytes = new Uint8Array(hex.length / 2);
  let hasHighBit = false;
  for (let i = 0; i < bytes.length; i += 1) {
    const val = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (val >= 0x80) hasHighBit = true;
    bytes[i] = val;
  }
  const hadPrefix = candidate.startsWith('0x') || candidate.startsWith('0X');
  if (!hadPrefix && !hasHighBit) return null;
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    if (!decoded || /[\u0000-\u001F\u007F]/.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Cleans a raw Android SSID string (removes outer quotes, decodes UTF-8 hex SSIDs,
 * and rejects Android's `<unknown ssid>` / empty / invalid sentinels).
 */
export function decodeRawSsid(rawSsid: string | null | undefined): string | null {
  if (!rawSsid) return null;
  let cleaned = rawSsid.trim();
  if (!cleaned) return null;

  const wasQuoted =
    cleaned.length >= 2 && cleaned.startsWith('"') && cleaned.endsWith('"');
  if (wasQuoted) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (INVALID_SSID_MARKERS.has(lower)) {
    return null;
  }

  if (!wasQuoted) {
    const decodedHex = tryDecodeHexUtf8Ssid(cleaned);
    if (decodedHex) {
      cleaned = decodedHex;
    }
  }

  const finalCheck = cleaned.trim();
  if (!finalCheck || INVALID_SSID_MARKERS.has(finalCheck.toLowerCase())) {
    return null;
  }
  return finalCheck.slice(0, 128);
}

/**
 * Full Unicode normalization pipeline for NITRO Network Guard:
 * 1. NFKC (folds mathematical bold/italic/sans/fullwidth/circled like 𝗡𝗜𝗧𝗥𝗢 -> NITRO)
 * 2. Extended stylistic & confusable folding (small caps, squared/circled, homoglyphs)
 * 3. NFD + combining diacritics strip (removes Latin accents & Arabic tashkeel/harakat)
 * 4. Strips invisible Unicode format controls & Arabic Tatweel (U+0640)
 * 5. Normalizes Arabic & Persian letter forms (Yeh/Alef/Waw/Kaf/Heh)
 * 6. Lowercases English characters
 * 7. Strips spaces, dashes, underscores, dots, slashes, emojis, and punctuation
 */
export function normalizeNetworkSsidForGuard(rawSsid: string): string {
  if (!rawSsid) return '';

  // 1. Unicode NFKC compatibility decomposition & composition
  let text = rawSsid.normalize('NFKC');

  // 2. Fold extended decorative code points and confusables
  let folded = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      const ext = foldExtendedCodePoint(cp);
      if (ext !== null) {
        folded += ext;
        continue;
      }
    }
    folded += STYLISTIC_CHAR_FOLD_MAP[ch] ?? ch;
  }

  // 3. Remove combining diacritics (Latin accents + Arabic tashkeel) via NFD
  text = folded.normalize('NFD').replace(/\p{Mn}+/gu, '');

  // 4. Remove invisible Unicode characters (zero-width, bidi marks, BOM, soft hyphen) & Arabic Tatweel (U+0640)
  text = text.replace(
    /[\u00AD\u034F\u061C\u0640\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g,
    ''
  );

  // 5. Arabic & Persian orthographic unification
  text = text
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // آ أ إ ٱ -> ا
    .replace(/[\u0649\u0626\u06CC\u06CE\u06D0\u06D2]/g, '\u064A') // ى ئ ی ێ ې ے -> ي
    .replace(/\u0624/g, '\u0648') // ؤ -> و
    .replace(/\u0629/g, '\u0647') // ة -> ه
    .replace(/\u06A9/g, '\u0643') // ک -> ك
    .replace(/[\u06C1\u06BE\u06D5]/g, '\u0647'); // ہ ھ ە -> ه

  // 6. Lowercase English
  text = text.toLowerCase();

  // 7. Strip whitespace, dashes, punctuation, symbols, and emojis between letters
  text = text.replace(/[^\p{L}\p{N}]+/gu, '');

  return text;
}

/**
 * Matches a Wi-Fi SSID against NITRO network brand tokens (`nitro` or `نيترو`)
 * using substring containment on the Unicode-normalized form.
 */
export function matchNitroNetworkSsid(
  rawSsid: string | null | undefined
): SsidMatchResult {
  const cleanSsid = decodeRawSsid(rawSsid);
  if (!cleanSsid) {
    return {
      matched: false,
      cleanSsid: null,
      normalizedSsid: '',
      matchedKeyword: null,
    };
  }

  const normalizedSsid = normalizeNetworkSsidForGuard(cleanSsid);
  if (normalizedSsid.includes('nitro')) {
    return {
      matched: true,
      cleanSsid,
      normalizedSsid,
      matchedKeyword: 'nitro',
    };
  }
  if (normalizedSsid.includes('نيترو')) {
    return {
      matched: true,
      cleanSsid,
      normalizedSsid,
      matchedKeyword: 'نيترو',
    };
  }

  return {
    matched: false,
    cleanSsid,
    normalizedSsid,
    matchedKeyword: null,
  };
}

/**
 * Evaluates full NITRO Network Guard state.
 * - Non-Android web browser (`supported: false`) bypasses SSID/gateway enforcement (`authorized: true`)
 *   so NITRO Web opens directly without network verification.
 * - Android Native (`supported: true`) enforces strict fail-closed verification:
 *   - Wi-Fi disconnected returns `WIFI_DISCONNECTED` (`authorized: false`).
 *   - Missing fine location permission or disabled OS location services return explicit blocked states.
 *   - Hidden or unknown SSID returns `SSID_HIDDEN_OR_UNAVAILABLE` (`authorized: false`).
 *   - Non-NITRO SSID returns `UNAUTHORIZED_NETWORK` (`authorized: false`).
 *   - Valid NITRO SSID returns `AUTHORIZED` (`authorized: true`; gateway 10.0.0.1 strengthens metadata
 *     but ICMP/gateway failure alone NEVER blocks a valid NITRO SSID).
 */
export function evaluateNetworkGuardSnapshot(
  input: EvaluateNetworkGuardInput
): NetworkGuardSnapshot {
  const now = input.checkedAtMillis ?? Date.now();
  const sdkInt = input.sdkInt ?? 0;
  const gatewayIp =
    typeof input.gatewayIp === 'string' && input.gatewayIp.trim()
      ? input.gatewayIp.trim()
      : null;
  const gatewayIsNitroSubnet = gatewayIp === NITRO_EXPECTED_GATEWAY_IP;
  const mikrotikGatewayConfirmed = Boolean(input.mikrotikGatewayConfirmed);
  const wifiEnabled = input.wifiEnabled ?? input.wifiConnected;
  const hiddenSsid = Boolean(input.hiddenSsid);
  const approximateLocationOnly = Boolean(input.approximateLocationOnly);

  if (!input.supported) {
    return {
      supported: false,
      status: 'UNSUPPORTED_BROWSER',
      authorized: true,
      wifiConnected: false,
      wifiEnabled: false,
      ssid: null,
      normalizedSsid: '',
      matchedKeyword: null,
      hiddenSsid: false,
      locationPermissionGranted: false,
      approximateLocationOnly: false,
      locationServicesEnabled: false,
      gatewayIp: null,
      gatewayIsNitroSubnet: false,
      mikrotikGatewayConfirmed: false,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  if (!input.wifiConnected) {
    return {
      supported: true,
      status: 'WIFI_DISCONNECTED',
      authorized: false,
      wifiConnected: false,
      wifiEnabled,
      ssid: null,
      normalizedSsid: '',
      matchedKeyword: null,
      hiddenSsid: false,
      locationPermissionGranted: input.locationPermissionGranted,
      approximateLocationOnly,
      locationServicesEnabled: input.locationServicesEnabled,
      gatewayIp: null,
      gatewayIsNitroSubnet: false,
      mikrotikGatewayConfirmed: false,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  const match = matchNitroNetworkSsid(input.rawSsid);
  if (match.matched) {
    return {
      supported: true,
      status: 'AUTHORIZED',
      authorized: true,
      wifiConnected: true,
      wifiEnabled: true,
      ssid: match.cleanSsid,
      normalizedSsid: match.normalizedSsid,
      matchedKeyword: match.matchedKeyword,
      hiddenSsid: false,
      locationPermissionGranted: input.locationPermissionGranted,
      approximateLocationOnly,
      locationServicesEnabled: input.locationServicesEnabled,
      gatewayIp,
      gatewayIsNitroSubnet,
      mikrotikGatewayConfirmed,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  if (match.cleanSsid) {
    return {
      supported: true,
      status: 'UNAUTHORIZED_NETWORK',
      authorized: false,
      wifiConnected: true,
      wifiEnabled: true,
      ssid: match.cleanSsid,
      normalizedSsid: match.normalizedSsid,
      matchedKeyword: null,
      hiddenSsid: false,
      locationPermissionGranted: input.locationPermissionGranted,
      approximateLocationOnly,
      locationServicesEnabled: input.locationServicesEnabled,
      gatewayIp,
      gatewayIsNitroSubnet,
      mikrotikGatewayConfirmed,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  // SSID could not be read — classify exact cause honestly (never allow bypass)
  if (!input.locationPermissionGranted) {
    return {
      supported: true,
      status: 'LOCATION_PERMISSION_REQUIRED',
      authorized: false,
      wifiConnected: true,
      wifiEnabled: true,
      ssid: null,
      normalizedSsid: '',
      matchedKeyword: null,
      hiddenSsid,
      locationPermissionGranted: false,
      approximateLocationOnly,
      locationServicesEnabled: input.locationServicesEnabled,
      gatewayIp,
      gatewayIsNitroSubnet,
      mikrotikGatewayConfirmed,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  if (!input.locationServicesEnabled) {
    return {
      supported: true,
      status: 'LOCATION_SERVICES_DISABLED',
      authorized: false,
      wifiConnected: true,
      wifiEnabled: true,
      ssid: null,
      normalizedSsid: '',
      matchedKeyword: null,
      hiddenSsid,
      locationPermissionGranted: true,
      approximateLocationOnly,
      locationServicesEnabled: false,
      gatewayIp,
      gatewayIsNitroSubnet,
      mikrotikGatewayConfirmed,
      sdkInt,
      checkedAtMillis: now,
    };
  }

  return {
    supported: true,
    status: 'SSID_HIDDEN_OR_UNAVAILABLE',
    authorized: false,
    wifiConnected: true,
    wifiEnabled: true,
    ssid: null,
    normalizedSsid: '',
    matchedKeyword: null,
    hiddenSsid,
    locationPermissionGranted: true,
    approximateLocationOnly,
    locationServicesEnabled: true,
    gatewayIp,
    gatewayIsNitroSubnet,
    mikrotikGatewayConfirmed,
    sdkInt,
    checkedAtMillis: now,
  };
}

export function isLikelyLtrNetworkName(value: string | null | undefined): boolean {
  if (!value) return false;
  return !/[\u0600-\u06FF]/.test(value);
}

export function getNetworkGuardPresentation(
  snapshot: NetworkGuardSnapshot
): NetworkGuardPresentation {
  const coreBlockedTitle = 'أنت غير متصل بشبكة NITRO';
  const coreBlockedMessage =
    'للاستفادة من خدمات تطبيق NITRO والوصول إلى حسابك، يرجى الاتصال بإحدى شبكات NITRO Wi-Fi ثم إعادة المحاولة.';

  switch (snapshot.status) {
    case 'VERIFYING':
      return {
        tone: 'cyan',
        statusLabelAr: 'جاري التحقق من شبكة Wi-Fi',
        titleAr: 'التحقق من شبكة NITRO',
        messageAr:
          'جاري قراءة اسم شبكة Wi-Fi المتصل بها الجهاز حالياً للتأكد من انتمائها إلى شبكة NITRO.',
        helperNoteAr: 'يتم التحقق محلياً عبر نظام Android دون الحاجة لإعادة تشغيل التطبيق.',
        networkReadoutLabelAr: 'حالة الفحص',
        networkReadoutValue: 'جاري قراءة الشبكة...',
        networkReadoutIsLtr: false,
        primaryAction: 'NONE',
        primaryActionLabelAr: null,
        showRecheckButton: false,
      };

    case 'AUTHORIZED':
      return {
        tone: 'emerald',
        statusLabelAr: 'شبكة NITRO معتمدة',
        titleAr: 'تم التحقق من شبكة NITRO',
        messageAr: 'جاري فتح واجهة التطبيق تلقائياً واستعادة خدمات النظام.',
        helperNoteAr: snapshot.gatewayIsNitroSubnet
          ? 'تم التحقق من اسم الشبكة والاتصال بالنظام بنجاح.'
          : 'تم التحقق من اسم شبكة NITRO Wi-Fi بنجاح.',
        networkReadoutLabelAr: 'الشبكة المتصل بها',
        networkReadoutValue: snapshot.ssid ?? 'NITRO Wi-Fi',
        networkReadoutIsLtr: isLikelyLtrNetworkName(snapshot.ssid ?? 'NITRO'),
        primaryAction: 'NONE',
        primaryActionLabelAr: null,
        showRecheckButton: false,
      };

    case 'UNAUTHORIZED_NETWORK':
      return {
        tone: 'rose',
        statusLabelAr: 'الشبكة الحالية غير معتمدة',
        titleAr: coreBlockedTitle,
        messageAr: coreBlockedMessage,
        helperNoteAr:
          'سيتم الانتقال تلقائياً إلى التطبيق فور الاتصال بأي شبكة Wi-Fi تحمل اسم NITRO أو نيترو.',
        networkReadoutLabelAr: 'الشبكة المتصل بها حالياً',
        networkReadoutValue: snapshot.ssid ?? 'شبكة غير معتمدة',
        networkReadoutIsLtr: isLikelyLtrNetworkName(snapshot.ssid),
        primaryAction: 'OPEN_WIFI_SETTINGS',
        primaryActionLabelAr: 'فتح إعدادات Wi-Fi',
        showRecheckButton: true,
      };

    case 'WIFI_DISCONNECTED':
      return {
        tone: 'rose',
        statusLabelAr: 'لا يوجد اتصال بشبكة Wi-Fi',
        titleAr: coreBlockedTitle,
        messageAr: coreBlockedMessage,
        helperNoteAr:
          'يرجى تفعيل Wi-Fi على الهاتف والاتصال بإحدى شبكات NITRO بدلاً من بيانات الهاتف المحمول.',
        networkReadoutLabelAr: 'حالة الاتصال الحالية',
        networkReadoutValue: snapshot.wifiEnabled
          ? 'Wi-Fi غير متصل بأي شبكة'
          : 'Wi-Fi متوقف حالياً',
        networkReadoutIsLtr: false,
        primaryAction: 'OPEN_WIFI_SETTINGS',
        primaryActionLabelAr: 'فتح إعدادات Wi-Fi',
        showRecheckButton: true,
      };

    case 'LOCATION_PERMISSION_REQUIRED':
      return {
        tone: 'amber',
        statusLabelAr: snapshot.approximateLocationOnly
          ? 'مطلوب إذن الموقع الدقيق لقراءة اسم الشبكة'
          : 'يلزم إذن قراءة اسم شبكة Wi-Fi',
        titleAr: 'تعذر التحقق من اسم شبكة Wi-Fi',
        messageAr: snapshot.approximateLocationOnly
          ? 'تم منح الموقع التقريبي فقط، ويشترط نظام Android تفعيل «الموقع الدقيق» لقراءة اسم شبكة NITRO Wi-Fi والتحقق منها.'
          : 'يشترط نظام Android منح إذن الموقع الدقيق لقراءة اسم شبكة Wi-Fi الحالية والتأكد من اتصالك بشبكة NITRO. لا يُستخدم الإذن لتتبع موقعك الجغرافي.',
        helperNoteAr:
          'بعد منح الصلاحية سيتم التحقق من الشبكة وفتح التطبيق تلقائياً دون إعادة تشغيله.',
        networkReadoutLabelAr: 'سبب عدم التحقق',
        networkReadoutValue: snapshot.approximateLocationOnly
          ? 'الموقع التقريبي فقط غير كافٍ'
          : 'صلاحية قراءة SSID غير ممنوحة',
        networkReadoutIsLtr: false,
        primaryAction: 'REQUEST_LOCATION_PERMISSION',
        primaryActionLabelAr: 'منح صلاحية قراءة الشبكة',
        showRecheckButton: true,
      };

    case 'LOCATION_SERVICES_DISABLED':
      return {
        tone: 'amber',
        statusLabelAr: 'خدمة الموقع في النظام متوقفة',
        titleAr: 'يلزم تفعيل خدمة الموقع مؤقتاً',
        messageAr:
          'يقوم نظام Android بإخفاء اسم شبكة Wi-Fi عند إيقاف زر الموقع (Location). يرجى تفعيل الموقع ليتمكن التطبيق من التحقق من شبكة NITRO Wi-Fi.',
        helperNoteAr:
          'سيتم فتح التطبيق تلقائياً بمجرد تفعيل الموقع والاتصال بشبكة NITRO.',
        networkReadoutLabelAr: 'سبب عدم التحقق',
        networkReadoutValue: 'زر الموقع (Location) متوقف في الهاتف',
        networkReadoutIsLtr: false,
        primaryAction: 'OPEN_LOCATION_SETTINGS',
        primaryActionLabelAr: 'تفعيل خدمة الموقع',
        showRecheckButton: true,
      };

    case 'SSID_HIDDEN_OR_UNAVAILABLE':
      return {
        tone: 'amber',
        statusLabelAr: 'اسم الشبكة مخفي أو غير متاح',
        titleAr: coreBlockedTitle,
        messageAr:
          'تعذر قراءة اسم شبكة Wi-Fi المتصل بها حالياً لأنها مخفية أو لم يوفّر النظام اسمها. يرجى الاتصال بشبكة NITRO Wi-Fi ظاهرة ثم إعادة المحاولة.',
        helperNoteAr:
          'لا يعتمد التطبيق على أسماء شبكات محفوظة مسبقاً لضمان التحقق الفعلي من الشبكة الحالية.',
        networkReadoutLabelAr: 'الشبكة المتصل بها حالياً',
        networkReadoutValue: snapshot.hiddenSsid
          ? 'شبكة مخفية (Hidden SSID)'
          : 'اسم الشبكة غير متاح (Unknown SSID)',
        networkReadoutIsLtr: false,
        primaryAction: 'OPEN_WIFI_SETTINGS',
        primaryActionLabelAr: 'فتح إعدادات Wi-Fi',
        showRecheckButton: true,
      };

    case 'UNSUPPORTED_BROWSER':
      return {
        tone: 'amber',
        statusLabelAr: 'بيئة المتصفح لا تدعم قراءة SSID',
        titleAr: 'يتطلب التحقق فتح تطبيق NITRO على Android',
        messageAr:
          'تمنع متصفحات الويب قراءة اسم شبكة Wi-Fi لأسباب أمنية، لذلك لا يمكن إثبات الاتصال بشبكة NITRO من داخل المتصفح. يرجى استخدام تطبيق NITRO الرسمي على Android بعد الاتصال بشبكة NITRO Wi-Fi.',
        helperNoteAr:
          'يعمل نظام NITRO Network Guard عبر واجهات Android الأصلية فقط للتحقق الفعلي من اسم الشبكة.',
        networkReadoutLabelAr: 'بيئة التشغيل الحالية',
        networkReadoutValue: 'متصفح ويب — قراءة SSID غير متاحة',
        networkReadoutIsLtr: false,
        primaryAction: 'NONE',
        primaryActionLabelAr: null,
        showRecheckButton: true,
      };
  }
}

export const NITRO_DOMAIN_HOST = 'www.n.net';
export const NITRO_LOGIN_PROBE_URL = 'http://www.n.net/login';
export const NITRO_LOGIN_CALLBACK_PROBE_URL =
  'http://www.n.net/login?var=callBack';
export const NITRO_INDEX_PROBE_URL = 'http://www.n.net/index.html';
export const NITRO_LOGIN_HTML_SIGNATURE =
  'link-login-only="http://www.n.net/login"';

const NITRO_HTML_ATTR_SIGNATURE_RE =
  /link-login-only\s*=\s*["']?http:\/\/www\.n\.net\/login["']?(?=[\s>/"']|$)/i;
const NITRO_JSON_CALLBACK_SIGNATURE_RE =
  /["']link_login_only["']\s*:\s*["']http:\/\/www\.n\.net\/login["']/i;

export function matchesNitroLoginHtmlSignature(
  html: string | null | undefined
): boolean {
  if (!html) return false;
  return (
    html.toLowerCase().includes(NITRO_LOGIN_HTML_SIGNATURE.toLowerCase()) ||
    NITRO_HTML_ATTR_SIGNATURE_RE.test(html) ||
    NITRO_JSON_CALLBACK_SIGNATURE_RE.test(html)
  );
}

export type NitroLockedSectionId =
  | 'hotspot-login'
  | 'smart-live-notification'
  | 'consumption'
  | 'smart-alerts';

export interface NitroSectionLockPolicy {
  isLocked: boolean;
  isVerifying: boolean;
  isAdminExempt: boolean;
  status: NetworkGuardStatus;
  badgeLabelAr: string;
  titleAr: string;
  messageAr: string;
  helperAr: string;
  showWifiSettingsButton: boolean;
  showRecheckButton: boolean;
}

const SECTION_LABEL_AR: Record<NitroLockedSectionId, string> = {
  'hotspot-login': 'تسجيل دخول الكرت',
  'smart-live-notification': 'نظام الإشعارات الذكية',
  consumption: 'الاستهلاك',
  'smart-alerts': 'التنبيهات',
};

export function getNitroLockedSectionLabelAr(
  sectionId: NitroLockedSectionId
): string {
  return SECTION_LABEL_AR[sectionId];
}

/**
 * Computes whether the 4 NITRO-network-only sections (Hotspot Login, Smart Live
 * Notification, Consumption, and Smart Alerts) and their underlying functions
 * must be locked for the current user.
 *
 * - MT Admin (`isCloudAdmin === true`) is always exempt so remote administration
 *   works over any network.
 * - Browser previews without Android Native bridge (`supported === false`) stay
 *   unlocked.
 * - Android customers (`supported === true && !isCloudAdmin`) are locked whenever
 *   `!guard.authorized`.
 */
export function resolveNitroSectionLockPolicy(
  guard: NetworkGuardSnapshot,
  isCloudAdmin: boolean
): NitroSectionLockPolicy {
  if (isCloudAdmin) {
    return {
      isLocked: false,
      isVerifying: false,
      isAdminExempt: true,
      status: guard.status,
      badgeLabelAr: 'متاح للإدارة',
      titleAr: 'متاح لحساب الإدارة',
      messageAr: '',
      helperAr: '',
      showWifiSettingsButton: false,
      showRecheckButton: false,
    };
  }

  if (!guard.supported || guard.authorized) {
    return {
      isLocked: false,
      isVerifying: false,
      isAdminExempt: false,
      status: guard.status,
      badgeLabelAr: 'متصل بشبكة نيترو',
      titleAr: 'متصل بشبكة نيترو',
      messageAr: '',
      helperAr: '',
      showWifiSettingsButton: false,
      showRecheckButton: false,
    };
  }

  if (guard.status === 'VERIFYING') {
    return {
      isLocked: true,
      isVerifying: true,
      isAdminExempt: false,
      status: guard.status,
      badgeLabelAr: 'جاري التحقق',
      titleAr: 'جاري التحقق من اتصال شبكة نيترو',
      messageAr:
        'يتم الآن التحقق من اتصالك بشبكة نيترو عبر الواي فاي لفتح هذا القسم وتفعيل جميع وظائفه تلقائياً.',
      helperAr: 'انتظر لحظات أو اضغط على إعادة الفحص.',
      showWifiSettingsButton: true,
      showRecheckButton: true,
    };
  }

  if (guard.status === 'WIFI_DISCONNECTED') {
    return {
      isLocked: true,
      isVerifying: false,
      isAdminExempt: false,
      status: guard.status,
      badgeLabelAr: 'مغلق خارج الشبكة',
      titleAr: 'أنت غير متصل بشبكة نيترو',
      messageAr:
        'هذا القسم وجميع وظائفه مغلقة حالياً لأن الهاتف غير متصل بشبكة Wi-Fi. يرجى الاتصال بشبكة نيترو ثم الضغط على إعادة الفحص.',
      helperAr:
        'يبقى تسجيل دخول حساب العميل وملفك الشخصي والدعم الفني متاحاً من أي اتصال.',
      showWifiSettingsButton: true,
      showRecheckButton: true,
    };
  }

  return {
    isLocked: true,
    isVerifying: false,
    isAdminExempt: false,
    status: guard.status,
    badgeLabelAr: 'مغلق خارج الشبكة',
    titleAr: 'أنت غير متصل بشبكة نيترو',
    messageAr:
      'الشبكة المتصل بها حالياً ليست شبكة نيترو، لذلك تم إيقاف هذا القسم وجميع وظائفه مؤقتاً. اتصل بشبكة نيترو ثم اضغط على إعادة الفحص.',
    helperAr:
      'سيُفتح القسم وتعود جميع الوظائف تلقائياً فور الاتصال بشبكة نيترو.',
    showWifiSettingsButton: true,
    showRecheckButton: true,
  };
}

