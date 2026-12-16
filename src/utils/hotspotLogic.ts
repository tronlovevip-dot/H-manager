import type { HotspotConfig, SpeedOption } from '../types/hotspot';

export interface NormalizeInputOptions {
  removeWhiteSpaces?: boolean;
  toArabicNumbers?: boolean;
  toLower?: boolean;
  toUpper?: boolean;
  onlyNumbers?: boolean;
  onlyAlphanumeric?: boolean;
}

export function normalizeCardInput(
  rawValue: string,
  options: NormalizeInputOptions = { removeWhiteSpaces: true, toArabicNumbers: true }
): string {
  let value = rawValue;

  if (options.removeWhiteSpaces) {
    value = value.split(' ').join('');
  }
  if (options.toLower) {
    value = value.toLowerCase();
  }
  if (options.toUpper) {
    value = value.toUpperCase();
  }
  if (options.toArabicNumbers) {
    value = value
      .replace(/:/g, '0')
      .replace(/٠/g, '0')
      .replace(/١/g, '1')
      .replace(/٢/g, '2')
      .replace(/٣/g, '3')
      .replace(/٤/g, '4')
      .replace(/٥/g, '5')
      .replace(/٦/g, '6')
      .replace(/٧/g, '7')
      .replace(/٨/g, '8')
      .replace(/٩/g, '9');
  }
  if (options.onlyNumbers) {
    value = value.replace(/\D/g, '');
  }
  if (options.onlyAlphanumeric) {
    value = value.replace(/[^0-9a-z]/gi, '');
  }

  return value;
}

export function toArabicTime(duration: string): string {
  if (!duration) return '';
  let rest = duration;
  let days = '';
  let hours = '';
  let minutes = '';
  let seconds = '';

  if (rest.includes('d')) {
    const parts = rest.split('d');
    days = parts[0] ? `${parts[0]} يوم ` : '';
    rest = parts[1] ?? '';
  }
  if (rest.includes('h')) {
    const parts = rest.split('h');
    hours = parts[0] ? `${parts[0]} ساعة ` : '';
    rest = parts[1] ?? '';
  }
  if (rest.includes('m')) {
    const parts = rest.split('m');
    minutes = parts[0] ? `${parts[0]} دقيقة ` : '';
    rest = parts[1] ?? '';
  }
  if (rest.includes('s')) {
    const parts = rest.split('s');
    seconds = parts[0] ? `${parts[0]} ثانية ` : '';
  }

  return `${days}${hours}${minutes}${seconds}`.trim();
}

export function toArabicBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 بايت';
  if (bytes < 1024) return `${Math.round(bytes)} بايت`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} كيلوبايت`;
  if (bytes < 1073741824) return `${Math.round(bytes / 1048576)} ميجابايت`;
  return `${(bytes / 1073741824).toFixed(2)} جيجابايت`;
}

export function hideHalfCard(username: string): string {
  if (!username) return '';
  return `${username.slice(0, 4)}**`;
}

export function createClearedVoucherSession(
  prev: import('../types/hotspot').SimulatedSession
): import('../types/hotspot').SimulatedSession {
  return {
    ...prev,
    loggedIn: false,
    username: '',
    ip: '10.0.0.1',
    bytesIn: 0,
    bytesOut: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    uptime: '0h0m0s',
    validity: undefined,
    hasDataQuota: false,
    remainBytesKnown: false,
    timeLeftKnown: false,
  };
}

export function resolveHeaderAccountLabel(params: {
  loggedIn: boolean;
  username?: string | null;
  isAdmin?: boolean;
  adminDisplayName?: string;
}): string {
  const cleanUser = (params.username ?? '').trim();
  if (params.loggedIn && cleanUser.length > 0) {
    return hideHalfCard(cleanUser);
  }
  if (params.isAdmin) {
    return `الإدارة ${params.adminDisplayName || 'MT'}`;
  }
  if (params.loggedIn) {
    return 'متصل';
  }
  return 'غير متصل';
}

export function resolveHeaderProfileButtonLabel(params: {
  isVerifiedSession: boolean;
  customerName?: string | null;
  isAdmin?: boolean;
  adminDisplayName?: string;
}): string {
  if (!params.isVerifiedSession) {
    return 'إنشاء حساب';
  }
  const cleanName = (params.customerName ?? '').trim();
  if (cleanName.length > 0) {
    return cleanName;
  }
  if (params.isAdmin) {
    const adminName = (params.adminDisplayName ?? 'MT').trim();
    return adminName || 'MT';
  }
  return 'إنشاء حساب';
}

const ERROR_PATTERNS: Array<{ pattern: string; message: string }> = [
  {
    pattern: 'user&not found',
    message: 'لقد ادخلت الكرت بطريقة غير صحيحة، الرجاء المحاولة مرة اخرى',
  },
  {
    pattern: 'simultaneous session limit reached|no more sessions are allowed',
    message: 'المعذرة ، هذا الكرت مستخدم حالياً في جهاز آخر',
  },
  {
    pattern: 'invalid password',
    message: 'تاكد من كتابة كلمة المرور بشكل صحيح',
  },
  {
    pattern: 'uptime limit reached|No more online time|uptime limit',
    message: 'عذراً لقد انتهى الوقت المتاح لك',
  },
  {
    pattern: 'traffic limit|transfer limit reached',
    message: 'لقد انتهى رصيد هذا الكرت',
  },
  {
    pattern: 'invalid username or password|not found',
    message: 'لقد ادخلت اسم المستخدم بطريقة غير صحيحة، الرجاء المحاولة مرة اخرى',
  },
  {
    pattern: 'no valid profile found',
    message: 'لقد انتهى صلاحية هذا الكرت',
  },
  {
    pattern: 'invalid Calling-Station-Id',
    message: 'هذا الكرت مقترن بجهاز آخر!',
  },
  {
    pattern: 'server&is&not&responding',
    message: 'يرجى الانتظار، يتم الآن اعادة تشغيل الشبكة، هذه العملية قد تستغرق بعض الوقت',
  },
  {
    pattern: 'web&browser&did&not&send',
    message: 'يرجى محاولة ادخال الكرت مرة اخرى',
  },
];

export function toArabicError(errorText: string): string {
  const normalized = errorText || '';
  for (const entry of ERROR_PATTERNS) {
    if (entry.pattern.includes('&')) {
      const tokens = entry.pattern.split('&');
      if (tokens.every((token) => normalized.includes(token))) {
        return entry.message;
      }
    } else if (entry.pattern.includes('|')) {
      const tokens = entry.pattern.split('|');
      if (tokens.some((token) => normalized.includes(token))) {
        return entry.message;
      }
    } else if (normalized.includes(entry.pattern)) {
      return entry.message;
    }
  }
  return `حصل خطأ: ${normalized}`;
}

export interface UsageStats {
  percentage: number;
  circumference: number;
  strokeDashoffset: number;
  strokeColor: string;
}

export function calculateUsageStats(
  usedBytes: number,
  remainingBytes: number,
  hasDataQuota?: boolean
): UsageStats {
  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  if (hasDataQuota === false) {
    return {
      percentage: 100,
      circumference,
      strokeDashoffset: 0,
      strokeColor: '#22c55e',
    };
  }
  const total = Math.max(0, usedBytes) + Math.max(0, remainingBytes);
  const percentage = total === 0 ? 100 : Math.floor((remainingBytes / total) * 100);
  const clamped = Math.max(0, Math.min(100, percentage));
  const strokeDashoffset = circumference * (1 - clamped / 100);

  let strokeColor = '#dc2626';
  if (clamped > 75) strokeColor = '#22c55e';
  else if (clamped > 50) strokeColor = '#eab308';
  else if (clamped > 25) strokeColor = '#f97316';

  return {
    percentage: clamped,
    circumference,
    strokeDashoffset,
    strokeColor,
  };
}

export function getDefaultSpeedOption(speedOptions: SpeedOption[]): SpeedOption | null {
  const visible = speedOptions.filter((opt) => opt.visible);
  if (visible.length === 0) return null;
  return visible.find((opt) => opt.default) ?? visible[0];
}

export function formatConfigJs(config: HotspotConfig): string {
  const paddedSpeeds = [...config.speedOptions];
  while (paddedSpeeds.length < 8) {
    paddedSpeeds.push({
      value: '',
      name: '',
      default: false,
      visible: false,
    });
  }

  const mikrotikConfig = {
    siteName: config.siteName,
    welcomeMessage: config.welcomeMessage,
    welcomeMessageV: config.welcomeMessageV,
    textSlider1: config.textSlider1,
    speedOptions: paddedSpeeds,
    imageCount: config.imageCount,
    imageV: config.imageV,
    packages: config.packages,
    offers: config.offers,
    salesPoints: config.salesPoints,
    note: config.note,
    estr: config.estr,
    moba: config.moba,
  };

  return `window.siteConfig = ${JSON.stringify(mikrotikConfig, null, 4)};\n`;
}

export function parseConfigJs(
  rawText: string,
  fallback: HotspotConfig
): { ok: true; config: HotspotConfig } | { ok: false; error: string } {
  try {
    const trimmed = rawText.trim();
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      return { ok: false, error: 'صيغة ملف config.js غير صالحة (لم يتم العثور على كائن JSON).' };
    }

    const jsonCandidate = trimmed.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(jsonCandidate) as Partial<HotspotConfig>;

    return {
      ok: true,
      config: {
        ...fallback,
        siteName: typeof parsed.siteName === 'string' ? parsed.siteName : fallback.siteName,
        welcomeMessage:
          typeof parsed.welcomeMessage === 'string'
            ? parsed.welcomeMessage
            : fallback.welcomeMessage,
        welcomeMessageV:
          typeof parsed.welcomeMessageV === 'boolean'
            ? parsed.welcomeMessageV
            : fallback.welcomeMessageV,
        textSlider1:
          typeof parsed.textSlider1 === 'string' ? parsed.textSlider1 : fallback.textSlider1,
        speedOptions: Array.isArray(parsed.speedOptions)
          ? parsed.speedOptions
          : fallback.speedOptions,
        imageCount:
          parsed.imageCount !== undefined ? String(parsed.imageCount) : fallback.imageCount,
        imageV: typeof parsed.imageV === 'boolean' ? parsed.imageV : fallback.imageV,
        packages: Array.isArray(parsed.packages) ? parsed.packages : fallback.packages,
        offers: typeof parsed.offers === 'string' ? parsed.offers : fallback.offers,
        salesPoints: Array.isArray(parsed.salesPoints)
          ? parsed.salesPoints
          : fallback.salesPoints,
        note: Array.isArray(parsed.note) ? parsed.note : fallback.note,
        estr: typeof parsed.estr === 'string' ? parsed.estr : fallback.estr,
        moba: typeof parsed.moba === 'string' ? parsed.moba : fallback.moba,
        whatsappNumber:
          typeof parsed.whatsappNumber === 'string'
            ? parsed.whatsappNumber
            : fallback.whatsappNumber,
        phoneNumber:
          typeof parsed.phoneNumber === 'string' ? parsed.phoneNumber : fallback.phoneNumber,
        smsErrorNumber:
          typeof parsed.smsErrorNumber === 'string'
            ? parsed.smsErrorNumber
            : fallback.smsErrorNumber,
        loginEndpoint:
          typeof parsed.loginEndpoint === 'string'
            ? parsed.loginEndpoint
            : fallback.loginEndpoint,
        showPasswordField:
          typeof parsed.showPasswordField === 'boolean'
            ? parsed.showPasswordField
            : fallback.showPasswordField,
        developerName:
          typeof parsed.developerName === 'string'
            ? parsed.developerName
            : fallback.developerName,
      },
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر قراءة الملف. تأكد من أن config.js بصيغة JSON سليمة.',
    };
  }
}

export function formatCountdown(remainingMs: number): string {
  const safeMs = Math.max(0, remainingMs);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  return `${minutes} دقائق و ${seconds} ثانية`;
}

export interface CardValidationResult {
  valid: boolean;
  error: string | null;
}

export function validateCardCode(rawCode: string): CardValidationResult {
  const normalized = normalizeCardInput(rawCode, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();

  if (!normalized) {
    return {
      valid: false,
      error: 'يرجى إدخال رقم الكرت للمتابعة',
    };
  }

  if (normalized.length < 4) {
    return {
      valid: false,
      error: 'رقم الكرت يجب أن لا يقل عن 4 خانات',
    };
  }

  if (!/^[0-9a-zA-Z_-]+$/.test(normalized)) {
    return {
      valid: false,
      error: 'يُسمح بالأرقام والحروف الإنجليزية فقط',
    };
  }

  return {
    valid: true,
    error: null,
  };
}

export interface UniformCardCredentials {
  username: string;
  password: string;
}

export function buildUniformCardCredentials(rawCode: string): UniformCardCredentials {
  const clean = normalizeCardInput(rawCode, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).trim();
  return {
    username: clean,
    password: clean,
  };
}

export type BalanceTier = 'optimal' | 'good' | 'low' | 'critical';

export interface BalanceBreakdown {
  totalBytes: number;
  remainingBytes: number;
  downloadBytes: number;
  uploadBytes: number;
  remainingPercent: number;
  downloadPercent: number;
  uploadPercent: number;
  tier: BalanceTier;
  tierLabel: string;
  accentColor: string;
}

export function calculateBalanceBreakdown(
  bytesIn: number,
  bytesOut: number,
  remainBytesTotal: number,
  hasDataQuota?: boolean
): BalanceBreakdown {
  const uploadBytes = Number.isFinite(bytesIn) ? Math.max(0, bytesIn) : 0;
  const downloadBytes = Number.isFinite(bytesOut) ? Math.max(0, bytesOut) : 0;
  const remainingBytes = Number.isFinite(remainBytesTotal)
    ? Math.max(0, remainBytesTotal)
    : 0;
  if (hasDataQuota === false) {
    return {
      totalBytes: uploadBytes + downloadBytes,
      remainingBytes: 0,
      downloadBytes,
      uploadBytes,
      remainingPercent: 100,
      downloadPercent: 0,
      uploadPercent: 0,
      tier: 'optimal',
      tierLabel: 'غير محدود',
      accentColor: '#10b981',
    };
  }
  const totalBytes = uploadBytes + downloadBytes + remainingBytes;

  if (totalBytes <= 0) {
    return {
      totalBytes: 0,
      remainingBytes: 0,
      downloadBytes: 0,
      uploadBytes: 0,
      remainingPercent: 100,
      downloadPercent: 0,
      uploadPercent: 0,
      tier: 'optimal',
      tierLabel: 'ممتاز',
      accentColor: '#10b981',
    };
  }

  const remainingPercent = Math.max(
    0,
    Math.min(100, Math.floor((remainingBytes / totalBytes) * 100))
  );
  const downloadPercent = Math.max(
    0,
    Math.min(100 - remainingPercent, Math.round((downloadBytes / totalBytes) * 100))
  );
  const uploadPercent = Math.max(0, 100 - remainingPercent - downloadPercent);

  let tier: BalanceTier = 'critical';
  let tierLabel = 'حرج';
  let accentColor = '#ef4444';

  if (remainingPercent >= 70) {
    tier = 'optimal';
    tierLabel = 'ممتاز';
    accentColor = '#10b981';
  } else if (remainingPercent >= 40) {
    tier = 'good';
    tierLabel = 'جيد';
    accentColor = '#0ea5e9';
  } else if (remainingPercent >= 18) {
    tier = 'low';
    tierLabel = 'منخفض';
    accentColor = '#f59e0b';
  }

  return {
    totalBytes,
    remainingBytes,
    downloadBytes,
    uploadBytes,
    remainingPercent,
    downloadPercent,
    uploadPercent,
    tier,
    tierLabel,
    accentColor,
  };
}

export interface BalanceChartPoint {
  x: number;
  y: number;
  value: number;
}

export interface BalanceAreaChartData {
  linePath: string;
  areaPath: string;
  points: BalanceChartPoint[];
  gridLines: number[];
  latestValue: number;
  minValue: number;
  maxValue: number;
}

export function buildBalanceAreaChart(
  rawValues: number[],
  width = 320,
  height = 104,
  padX = 12,
  padY = 14
): BalanceAreaChartData {
  const sanitized = (rawValues.length > 0 ? rawValues : [100]).map((v) =>
    Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0
  );
  const series = sanitized.length === 1 ? [sanitized[0], sanitized[0]] : sanitized;

  const usableW = Math.max(10, width - padX * 2);
  const usableH = Math.max(10, height - padY * 2);
  const baselineY = height - padY;

  const rawMin = Math.min(...series);
  const rawMax = Math.max(...series);
  const minBound = Math.max(0, Math.floor((rawMin - 8) / 5) * 5);
  const maxBound = Math.min(100, Math.ceil((rawMax + 6) / 5) * 5);
  const span = Math.max(12, maxBound - minBound);

  const points: BalanceChartPoint[] = series.map((val, idx) => {
    const x =
      series.length === 1
        ? padX + usableW / 2
        : Number((padX + (idx / (series.length - 1)) * usableW).toFixed(2));
    const ratio = (val - minBound) / span;
    const y = Number((baselineY - ratio * usableH).toFixed(2));
    return { x, y, value: Math.round(val) };
  });

  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const ctrlX = Number(((p0.x + p1.x) / 2).toFixed(2));
    linePath += ` C ${ctrlX} ${p0.y}, ${ctrlX} ${p1.y}, ${p1.x} ${p1.y}`;
  }

  const firstPt = points[0];
  const lastPt = points[points.length - 1];
  const areaPath = `${linePath} L ${lastPt.x} ${baselineY} L ${firstPt.x} ${baselineY} Z`;

  const gridLines = [0.25, 0.5, 0.75].map((pct) =>
    Number((padY + usableH * pct).toFixed(2))
  );

  return {
    linePath,
    areaPath,
    points,
    gridLines,
    latestValue: points[points.length - 1].value,
    minValue: Math.round(rawMin),
    maxValue: Math.round(rawMax),
  };
}

export interface ConnectionStatusDisplay {
  status: 'online' | 'offline';
  label: string;
  compactLabel: string;
  ariaLabel: string;
}

export function getConnectionStatusDisplay(isOnline: boolean): ConnectionStatusDisplay {
  if (isOnline) {
    return {
      status: 'online',
      label: 'متصل بالإنترنت',
      compactLabel: 'متصل',
      ariaLabel: 'حالة الاتصال: متصل بالإنترنت',
    };
  }
  return {
    status: 'offline',
    label: 'انقطع الاتصال',
    compactLabel: 'انقطع الاتصال',
    ariaLabel: 'حالة الاتصال: انقطع الاتصال بالإنترنت',
  };
}

export function parseDurationToSeconds(duration: string): number {
  if (!duration) return 0;
  const daysMatch = duration.match(/(\d+)\s*d/);
  const hoursMatch = duration.match(/(\d+)\s*h/);
  const minsMatch = duration.match(/(\d+)\s*m/);
  const secsMatch = duration.match(/(\d+)\s*s/);

  const days = daysMatch ? Number(daysMatch[1]) : 0;
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const mins = minsMatch ? Number(minsMatch[1]) : 0;
  const secs = secsMatch ? Number(secsMatch[1]) : 0;

  return Math.max(0, days * 86400 + hours * 3600 + mins * 60 + secs);
}

export function formatSecondsToMikrotikDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  let out = '';
  if (days > 0) out += `${days}d`;
  if (hours > 0 || days > 0) out += `${hours}h`;
  if (mins > 0 || hours > 0 || days > 0) out += `${mins}m`;
  out += `${secs}s`;
  return out;
}

export function tickDurationString(duration: string, deltaSeconds: number): string {
  const current = parseDurationToSeconds(duration);
  const next = Math.max(0, current + deltaSeconds);
  return formatSecondsToMikrotikDuration(next);
}

export function parseVoucherFromQrPayload(rawPayload: string): string | null {
  const trimmed = (rawPayload || '').trim();
  if (!trimmed) return null;

  let candidate = trimmed;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const fromJson =
        parsed.username ?? parsed.user ?? parsed.voucher ?? parsed.code ?? parsed.card;
      if (typeof fromJson === 'string' && fromJson.trim()) {
        candidate = fromJson.trim();
      }
    } catch {
      // Fallback to raw parsing below
    }
  } else if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    try {
      const urlObj = new URL(
        trimmed.startsWith('http') ? trimmed : `https://hotspot.local/${trimmed.replace(/^\//, '')}`
      );
      const paramValue =
        urlObj.searchParams.get('username') ??
        urlObj.searchParams.get('user') ??
        urlObj.searchParams.get('voucher') ??
        urlObj.searchParams.get('code') ??
        urlObj.searchParams.get('card');
      if (paramValue && paramValue.trim()) {
        candidate = paramValue.trim();
      }
    } catch {
      // Fallback to raw value
    }
  }

  const normalized = normalizeCardInput(candidate, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  });

  const check = validateCardCode(normalized);
  return check.valid ? normalized : null;
}

export interface ArabicBytesParts {
  value: string;
  unit: string;
  full: string;
}

export function splitArabicBytesParts(bytes: number): ArabicBytesParts {
  const full = toArabicBytes(bytes);
  const spaceIdx = full.indexOf(' ');
  if (spaceIdx === -1) {
    return { value: full, unit: '', full };
  }
  return {
    value: full.slice(0, spaceIdx),
    unit: full.slice(spaceIdx + 1),
    full,
  };
}

export interface SemiCircularArcTick {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isMajor: boolean;
  isLit: boolean;
}

export interface SemiCircularBalanceArc {
  trackPath: string;
  arcLength: number;
  dashOffset: number;
  tipX: number;
  tipY: number;
  ticks: SemiCircularArcTick[];
  clampedPercent: number;
}

/**
 * Computes geometry for a sleek 210° semi-circular arc gauge (Starlink / Revolut style)
 * spanning from -105° (bottom-left) through 0° (top-center) to +105° (bottom-right).
 */
export function describeSemiCircularBalanceArc(
  percentage: number,
  cx = 140,
  cy = 130,
  radius = 104
): SemiCircularBalanceArc {
  const clampedPercent = Number.isFinite(percentage)
    ? Math.max(0, Math.min(100, percentage))
    : 0;

  const startDeg = -105;
  const endDeg = 105;
  const sweepDeg = endDeg - startDeg; // 210°

  const toPolarXY = (degFromTop: number, r: number) => {
    const rad = ((degFromTop - 90) * Math.PI) / 180;
    return {
      x: Number((cx + r * Math.cos(rad)).toFixed(2)),
      y: Number((cy + r * Math.sin(rad)).toFixed(2)),
    };
  };

  const startPt = toPolarXY(startDeg, radius);
  const endPt = toPolarXY(endDeg, radius);
  const trackPath = `M ${startPt.x} ${startPt.y} A ${radius} ${radius} 0 1 1 ${endPt.x} ${endPt.y}`;

  const arcLength = Number(((2 * Math.PI * radius * sweepDeg) / 360).toFixed(2));
  const dashOffset = Number((arcLength * (1 - clampedPercent / 100)).toFixed(2));

  const tipDeg = startDeg + (clampedPercent / 100) * sweepDeg;
  const tipPt = toPolarXY(tipDeg, radius);

  const tickCount = 29;
  const ticks: SemiCircularArcTick[] = Array.from({ length: tickCount }, (_, idx) => {
    const ratio = idx / (tickCount - 1);
    const deg = startDeg + ratio * sweepDeg;
    const isMajor = idx % 7 === 0;
    const outerPt = toPolarXY(deg, radius - 14);
    const innerPt = toPolarXY(deg, radius - (isMajor ? 22 : 18));
    return {
      x1: innerPt.x,
      y1: innerPt.y,
      x2: outerPt.x,
      y2: outerPt.y,
      isMajor,
      isLit: ratio * 100 <= clampedPercent + 0.5,
    };
  });

  return {
    trackPath,
    arcLength,
    dashOffset,
    tipX: tipPt.x,
    tipY: tipPt.y,
    ticks,
    clampedPercent,
  };
}

export const ARABIC_WEEKDAY_LABELS: ReadonlyArray<string> = [
  'سبت',
  'أحد',
  'اثنين',
  'ثلاثاء',
  'أربعاء',
  'خميس',
  'جمعة',
];

export interface WeeklyConsumptionPoint {
  x: number;
  y: number;
  dayLabel: string;
  valueMb: number;
  formattedValue: string;
}

export interface WeeklyConsumptionChartData {
  linePath: string;
  areaPath: string;
  points: WeeklyConsumptionPoint[];
  gridLines: Array<{ y: number; label: string }>;
  peakMb: number;
  averageMb: number;
  totalBytes: number;
}

export function buildWeeklyDailyConsumptionChart(
  rawMbSeries?: number[],
  width = 440,
  height = 148,
  padX = 24,
  padTop = 18,
  padBottom = 28
): WeeklyConsumptionChartData {
  const defaultSeries = [0, 0, 0, 0, 0, 0, 0];
  const source =
    rawMbSeries && rawMbSeries.length > 0 ? rawMbSeries : defaultSeries;

  const normalizedMb = ARABIC_WEEKDAY_LABELS.map((_, idx) => {
    const candidate = source[idx % source.length];
    return Number.isFinite(candidate) && candidate >= 0
      ? Math.round(candidate)
      : defaultSeries[idx];
  });

  const usableW = Math.max(20, width - padX * 2);
  const usableH = Math.max(20, height - padTop - padBottom);
  const baselineY = height - padBottom;

  const peakMb = Math.max(100, ...normalizedMb);
  const maxAxisMb = Math.ceil((peakMb * 1.15) / 100) * 100;

  const points: WeeklyConsumptionPoint[] = normalizedMb.map((valMb, idx) => {
    const x = Number(
      (padX + (idx / (ARABIC_WEEKDAY_LABELS.length - 1)) * usableW).toFixed(2)
    );
    const ratio = Math.min(1, Math.max(0, valMb / maxAxisMb));
    const y = Number((baselineY - ratio * usableH).toFixed(2));
    return {
      x,
      y,
      dayLabel: ARABIC_WEEKDAY_LABELS[idx],
      valueMb: valMb,
      formattedValue: toArabicBytes(valMb * 1024 * 1024),
    };
  });

  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const ctrlX = Number(((p0.x + p1.x) / 2).toFixed(2));
    linePath += ` C ${ctrlX} ${p0.y}, ${ctrlX} ${p1.y}, ${p1.x} ${p1.y}`;
  }

  const firstPt = points[0];
  const lastPt = points[points.length - 1];
  const areaPath = `${linePath} L ${lastPt.x} ${baselineY} L ${firstPt.x} ${baselineY} Z`;

  const gridLines = [0.25, 0.6, 0.95].map((ratio) => ({
    y: Number((baselineY - ratio * usableH).toFixed(2)),
    label: `${Math.round((maxAxisMb * ratio) / 10) * 10} م.ب`,
  }));

  const sumMb = normalizedMb.reduce((acc, v) => acc + v, 0);
  const averageMb = Math.round(sumMb / normalizedMb.length);

  return {
    linePath,
    areaPath,
    points,
    gridLines,
    peakMb,
    averageMb,
    totalBytes: sumMb * 1024 * 1024,
  };
}



