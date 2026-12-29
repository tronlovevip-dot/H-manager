import type { PackageItem, SavedCard } from '../types/hotspot';
import type {
  AdminTabSection,
  DailyUsagePoint,
  PrizeVoucherRecord,
  UserMyPrizeRecord,
} from '../types/nitroFeatures';
import type { AdminControlHubSummaryMetrics } from './adminControlHubLogic';
import { parseDurationToSeconds, toArabicBytes } from './hotspotLogic';
import { resolveGiftBoxStatus } from './nitroGiftBoxLogic';

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

/**
 * Intelligently extracts a clean MikroTik hotspot voucher code from raw or noisy
 * clipboard text (e.g., WhatsApp/SMS messages like "رقم الكرت: 8844-1122 فئة 500 ريال").
 * Prioritizes 6–12 digit voucher sequences (including dashed/spaced groups) over stray numbers.
 */
export function extractSmartVoucherCode(rawText: string, maxLength = 12): string {
  const normalized = normalizeDigits(rawText || '').trim();
  if (!normalized) return '';

  // Direct clean alphanumeric/numeric voucher code without spaces (preserves exact case)
  if (/^[A-Za-z0-9]{4,12}$/.test(normalized)) {
    return normalized.slice(0, maxLength);
  }

  // URL with voucher query parameter (e.g., http://10.0.0.1/login?username=AbC12345)
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsed = new URL(normalized);
      for (const key of ['username', 'user', 'code', 'voucher', 'card']) {
        const val = parsed.searchParams.get(key)?.trim();
        if (val) {
          const cleanParam = normalizeDigits(val)
            .replace(/[^A-Za-z0-9]/g, '')
            .slice(0, maxLength);
          if (cleanParam.length >= 4) {
            return cleanParam;
          }
        }
      }
    } catch {
      // Fall through to text token extraction
    }
  }

  // First pass: look for grouped numeric sequences like "8844-1122" or "1234 5678"
  const groupedNumericMatches =
    normalized.match(/\b\d{2,6}(?:[\s\-–—]\d{2,6})+\b/g) ?? [];
  for (const candidate of groupedNumericMatches) {
    const collapsed = candidate.replace(/\D/g, '');
    if (collapsed.length >= 6 && collapsed.length <= maxLength) {
      return collapsed;
    }
  }

  // Second pass: look for standalone numeric tokens of voucher length (6..12 digits)
  const numericTokens = normalized.match(/\b\d{4,14}\b/g) ?? [];
  const preferredVoucher = numericTokens.find(
    (tok) => tok.length >= 6 && tok.length <= maxLength
  );
  if (preferredVoucher) {
    return preferredVoucher;
  }

  // Third pass: hyphenated alphanumeric voucher codes (e.g., NITRO-7788 or ab-1234)
  const promoMatch = normalized.match(/\b[A-Za-z]{2,6}-[A-Za-z0-9]{3,8}\b/);
  if (promoMatch) {
    return promoMatch[0].replace(/[^A-Za-z0-9]/g, '').slice(0, maxLength);
  }

  // Fourth pass: standalone mixed alphanumeric code containing both letters and digits
  const mixedAlphaNum = normalized.match(
    /\b(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{4,12}\b/
  );
  if (mixedAlphaNum) {
    return mixedAlphaNum[0].slice(0, maxLength);
  }

  // Fallback: longest numeric token >= 4 digits, else stripped alphanumeric
  if (numericTokens.length > 0) {
    const longest = [...numericTokens].sort((a, b) => b.length - a.length)[0];
    return longest.slice(0, maxLength);
  }

  return normalized.replace(/[^A-Za-z0-9]/g, '').slice(0, maxLength);
}

export interface ClipboardPasteOutcome {
  ok: boolean;
  code: string;
  feedbackAr: string;
}

/**
 * Strictly resolves clipboard paste content into a clean voucher code.
 * NEVER falls back to previously saved/QR vouchers or gift codes when the clipboard
 * is empty or denied.
 */
export function resolveClipboardPasteOutcome(
  clipboard: { text: string; status: 'ok' | 'empty' | 'denied' },
  maxLength = 12
): ClipboardPasteOutcome {
  if (clipboard.status === 'denied') {
    return {
      ok: false,
      code: '',
      feedbackAr: 'تعذر قراءة الحافظة — امنح إذن اللصق أو استخدم لوحة المفاتيح',
    };
  }

  const rawText = (clipboard.text || '').trim();
  if (!rawText || clipboard.status === 'empty') {
    return {
      ok: false,
      code: '',
      feedbackAr: 'الحافظة فارغة — انسخ رقم الكرت أولاً',
    };
  }

  const extracted = extractSmartVoucherCode(rawText, maxLength);
  if (!extracted) {
    return {
      ok: false,
      code: '',
      feedbackAr: 'لا يوجد رقم كرت صالح في الحافظة',
    };
  }

  const wasExtractedFromSentence = extracted !== rawText;
  return {
    ok: true,
    code: extracted,
    feedbackAr: wasExtractedFromSentence
      ? `تم استخراج الكود (${extracted})`
      : `تم لصق الكرت (${extracted.slice(0, maxLength)})`,
  };
}

export interface QuickVoucherSuggestion {
  source: 'gift' | 'saved';
  code: string;
  titleAr: string;
  subtitleAr: string;
}

/**
 * Resolves a single zero-friction quick-fill suggestion when the voucher input is empty.
 * Prioritizes an unredeemed AVAILABLE Gift Box prize first, then the most recent saved card.
 */
export function resolveQuickVoucherSuggestion(params: {
  cardInput: string;
  availableGifts?: ReadonlyArray<UserMyPrizeRecord>;
  savedCards?: ReadonlyArray<SavedCard>;
  nowMillis?: number;
}): QuickVoucherSuggestion | null {
  if ((params.cardInput || '').trim().length > 0) {
    return null;
  }

  const now = params.nowMillis ?? Date.now();
  const gifts = params.availableGifts ?? [];
  const firstAvailableGift = gifts.find((gift) => {
    if (gift.hiddenByCustomer) return false;
    if (!(gift.prizeCode || '').trim()) return false;
    return resolveGiftBoxStatus(gift, now).codeStatus === 'AVAILABLE';
  });

  if (firstAvailableGift) {
    return {
      source: 'gift',
      code: firstAvailableGift.prizeCode.trim(),
      titleAr: 'لديك هدية متاحة جاهزة للاتصال',
      subtitleAr: firstAvailableGift.prizeProfile || 'جائزة بطائق نيترو',
    };
  }

  const latestSaved = (params.savedCards ?? []).find(
    (c) => (c.username || '').trim().length >= 4
  );
  if (latestSaved) {
    return {
      source: 'saved',
      code: latestSaved.username.trim(),
      titleAr: 'آخر كرت تم استخدامه',
      subtitleAr: 'تعبئة فورية بنقرة واحدة',
    };
  }

  return null;
}

export type SessionRunwayTone = 'healthy' | 'watch' | 'critical';

export interface SessionRunwayIntelligence {
  tone: SessionRunwayTone;
  burnRateMbPerHour: number | null;
  estimatedRunwayMinutes: number | null;
  headlineAr: string;
  detailAr: string;
  recommendDataSaver: boolean;
}

function formatArabicRunwayDuration(totalMinutes: number): string {
  const clamped = Math.max(1, Math.round(totalMinutes));
  if (clamped < 60) {
    return `${clamped} دقيقة`;
  }
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days} يوم و ${remHours} ساعة` : `${days} يوم`;
  }
  return mins >= 5 ? `${hours} ساعة و ${mins} دقيقة` : `${hours} ساعة`;
}

/**
 * Computes live burn-rate and estimated remaining balance runway for an active hotspot session.
 * Pure deterministic calculation requiring zero external network calls.
 */
export function computeSessionRunwayIntelligence(params: {
  bytesIn: number;
  bytesOut: number;
  remainBytesTotal: number;
  uptime: string;
  blockGoogleUpdates: boolean;
  hasDataQuota?: boolean;
}): SessionRunwayIntelligence {
  const usedBytes = Math.max(0, (params.bytesIn || 0) + (params.bytesOut || 0));
  const remainBytes = Math.max(0, params.remainBytesTotal || 0);
  const totalBytes = usedBytes + remainBytes;
  const remainPercent =
    totalBytes > 0 ? Math.round((remainBytes / totalBytes) * 100) : 100;

  const uptimeSeconds = parseDurationToSeconds(params.uptime || '');
  const hasEnoughSample = uptimeSeconds >= 120 && usedBytes >= 1024 * 1024; // >= 2 min & >= 1 MB

  let burnRateMbPerHour: number | null = null;
  let estimatedRunwayMinutes: number | null = null;

  if (hasEnoughSample) {
    const bytesPerSecond = usedBytes / uptimeSeconds;
    const mbPerHourRaw = (bytesPerSecond * 3600) / (1024 * 1024);
    burnRateMbPerHour = Math.round(mbPerHourRaw * 10) / 10;
    if (bytesPerSecond > 0 && remainBytes > 0 && params.hasDataQuota !== false) {
      estimatedRunwayMinutes = Math.round(remainBytes / bytesPerSecond / 60);
    }
  }

  if (params.hasDataQuota === false) {
    return {
      tone: 'healthy',
      burnRateMbPerHour,
      estimatedRunwayMinutes: null,
      headlineAr: 'رصيد البيانات مفتوح (غير محدود)',
      detailAr:
        burnRateMbPerHour !== null
          ? `تم استهلاك ${toArabicBytes(usedBytes)} بمعدل ${burnRateMbPerHour} ميجا/ساعة · بدون حد بيانات.`
          : usedBytes > 0
          ? `تم استهلاك ${toArabicBytes(usedBytes)} حتى الآن · الجلسة مفتوحة بدون حد بيانات.`
          : 'أنت متصل على باقة مفتوحة الرصيد بدون حد استهلاك بيانات.',
      recommendDataSaver: false,
    };
  }

  const isLowBalance = totalBytes > 0 && remainPercent <= 20;
  const isWatchBalance = totalBytes > 0 && remainPercent <= 38;
  const isHighBurn = burnRateMbPerHour !== null && burnRateMbPerHour >= 350;

  const tone: SessionRunwayTone =
    isLowBalance ||
    (estimatedRunwayMinutes !== null && estimatedRunwayMinutes <= 45)
      ? 'critical'
      : isWatchBalance || isHighBurn
      ? 'watch'
      : 'healthy';

  const recommendDataSaver =
    !params.blockGoogleUpdates && (tone === 'critical' || tone === 'watch');

  if (remainBytes === 0 && totalBytes > 0) {
    return {
      tone: 'critical',
      burnRateMbPerHour,
      estimatedRunwayMinutes: 0,
      headlineAr: 'رصيد الكرت أوشك على النفاد الكامل',
      detailAr: 'جهّز كرتاً جديداً أو استخدم هدية متاحة من صندوق الهدايا.',
      recommendDataSaver: false,
    };
  }

  if (estimatedRunwayMinutes !== null && burnRateMbPerHour !== null) {
    const runwayText = formatArabicRunwayDuration(estimatedRunwayMinutes);
    return {
      tone,
      burnRateMbPerHour,
      estimatedRunwayMinutes,
      headlineAr: `الرصيد يكفي لحوالي ${runwayText} بالمعدل الحالي`,
      detailAr: recommendDataSaver
        ? `معدل السحب ${burnRateMbPerHour} ميجا/ساعة — تفعيل حماية الرصيد يقلل سحب الخلفية.`
        : `معدل السحب الحالي ${burnRateMbPerHour} ميجا/ساعة (${remainPercent}% متبقي).`,
      recommendDataSaver,
    };
  }

  if (tone === 'critical') {
    return {
      tone,
      burnRateMbPerHour: null,
      estimatedRunwayMinutes: null,
      headlineAr: `تنبيه: تبقّى ${remainPercent}% فقط من رصيد الكرت`,
      detailAr: recommendDataSaver
        ? 'ننصح بتفعيل إيقاف تحديثات جوجل للحفاظ على ما تبقى من الباقة.'
        : 'استهلاكك قارب نهاية الرصيد المتاح للكرت الحالي.',
      recommendDataSaver,
    };
  }

  return {
    tone,
    burnRateMbPerHour: null,
    estimatedRunwayMinutes: null,
    headlineAr:
      tone === 'watch'
        ? `تبقّى ${remainPercent}% من رصيد الكرت الحالي`
        : 'الجلسة مستقرة واستهلاك الرصيد ضمن النطاق الآمن',
    detailAr: recommendDataSaver
      ? 'تفعيل إيقاف تحديثات جوجل يمنع استنزاف الرصيد في الخلفية.'
      : 'سيتم احتساب المدة التقديرية للرصيد تلقائياً مع استمرار التصفح.',
    recommendDataSaver,
  };
}

/**
 * Parses Arabic/English package quota strings (e.g. "2 جيجا", "500 ميجا", "1.5 GB") into MB.
 */
export function parsePackageSizeToMb(sizeText: string): number | null {
  const normalized = normalizeDigits(sizeText || '').toLowerCase();
  const numMatch = normalized.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const value = Number.parseFloat(numMatch[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  if (
    normalized.includes('جيجا') ||
    normalized.includes('قيقا') ||
    normalized.includes('gb')
  ) {
    return Math.round(value * 1024);
  }
  if (normalized.includes('ميجا') || normalized.includes('mb')) {
    return Math.round(value);
  }
  return null;
}

export interface UsageForecastInsight {
  hasData: boolean;
  activeDaysCount: number;
  avgDailyMb: number;
  projectedWeeklyMb: number;
  peakDayDate: string | null;
  peakDayMb: number;
  recommendedPackage: PackageItem | null;
  recommendationReasonAr: string;
}

/**
 * Aggregates recorded daily usage points by date, forecasts 7-day data demand,
 * and recommends the best-fit Hotspot package from the live portal catalog.
 */
export function computeUsageForecastAndPackageMatch(params: {
  records: ReadonlyArray<DailyUsagePoint>;
  packages: ReadonlyArray<PackageItem>;
}): UsageForecastInsight {
  // Aggregate multi-voucher entries per calendar date
  const bytesByDate = new Map<string, number>();
  for (const r of params.records) {
    const used = Math.max(0, r.bytesUsed || 0);
    if (used <= 0 || !r.date) continue;
    bytesByDate.set(r.date, (bytesByDate.get(r.date) ?? 0) + used);
  }

  const dailyTotals = Array.from(bytesByDate.entries())
    .map(([date, bytes]) => ({ date, bytes }))
    .sort((a, b) => b.date.localeCompare(a.date));

  if (dailyTotals.length === 0) {
    return {
      hasData: false,
      activeDaysCount: 0,
      avgDailyMb: 0,
      projectedWeeklyMb: 0,
      peakDayDate: null,
      peakDayMb: 0,
      recommendedPackage: null,
      recommendationReasonAr:
        'تظهر التوقعات الذكية والباقة الأنسب تلقائياً بمجرد تسجيل استهلاك حقيقي.',
    };
  }

  // Use the most recent 14 active days for accurate current-habit forecasting
  const recent = dailyTotals.slice(0, 14);

  let totalBytes = 0;
  let peakDay = recent[0];
  for (const day of recent) {
    totalBytes += day.bytes;
    if (day.bytes > peakDay.bytes) {
      peakDay = day;
    }
  }

  const avgDailyMb = Math.max(
    1,
    Math.round(totalBytes / recent.length / (1024 * 1024))
  );
  const projectedWeeklyMb = avgDailyMb * 7;
  const peakDayMb = Math.max(1, Math.round(peakDay.bytes / (1024 * 1024)));

  const parsedPackages = params.packages
    .map((pkg) => ({ pkg, sizeMb: parsePackageSizeToMb(pkg.size) }))
    .filter(
      (entry): entry is { pkg: PackageItem; sizeMb: number } =>
        entry.sizeMb !== null
    )
    .sort((a, b) => a.sizeMb - b.sizeMb);

  let recommendedPackage: PackageItem | null = null;
  if (parsedPackages.length > 0) {
    // Pick the smallest package whose quota covers the projected 7-day need, or the largest tier
    const fit = parsedPackages.find((p) => p.sizeMb >= projectedWeeklyMb);
    recommendedPackage = (fit ?? parsedPackages[parsedPackages.length - 1]).pkg;
  }

  const weeklyDisplay =
    projectedWeeklyMb >= 1024
      ? `${(projectedWeeklyMb / 1024).toFixed(1)} جيجا`
      : `${projectedWeeklyMb} ميجا`;

  const recommendationReasonAr = recommendedPackage
    ? `متوسطك اليومي ${avgDailyMb} ميجا (~${weeklyDisplay} أسبوعياً) — الباقة الأنسب لتغطية استهلاكك هي «${recommendedPackage.title}» (${recommendedPackage.size}).`
    : `متوسط استهلاكك اليومي ${avgDailyMb} ميجا (~${weeklyDisplay} أسبوعياً).`;

  return {
    hasData: true,
    activeDaysCount: recent.length,
    avgDailyMb,
    projectedWeeklyMb,
    peakDayDate: peakDay.date,
    peakDayMb,
    recommendedPackage,
    recommendationReasonAr,
  };
}

export interface AdminPriorityAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  targetSection: AdminTabSection;
  titleAr: string;
  detailAr: string;
  actionLabelAr: string;
}

/**
 * Surfaces actionable operational priorities for the MT Admin Control Hub
 * (depleted/low prize stock, unread customer support chats, pending sync backlog).
 */
export function computeAdminPriorityAlerts(params: {
  metrics: AdminControlHubSummaryMetrics;
  prizes: ReadonlyArray<PrizeVoucherRecord>;
  lowStockThreshold?: number;
  wifiDevicesSummary?: {
    totalDevices: number;
    mappedDevices: number;
    crowdedDevicesCount?: number;
  } | null;
}): AdminPriorityAlert[] {
  const alerts: AdminPriorityAlert[] = [];
  const threshold = params.lowStockThreshold ?? 3;

  // 1. Check prize inventory stock per pool & profile
  const stockByProfile = new Map<string, number>();
  let welcomeTotalCount = 0;
  let welcomeAvailableCount = 0;
  let predictionTotalCount = 0;
  let predictionAvailableCount = 0;
  for (const item of params.prizes) {
    if (item.prizeCategory === 'NEW_USER_WELCOME') {
      welcomeTotalCount += 1;
      if (item.status === 'AVAILABLE') {
        welcomeAvailableCount += 1;
      }
      continue;
    }
    if (item.prizeCategory === 'PREDICTION_PRIZE') {
      predictionTotalCount += 1;
      if (item.status === 'AVAILABLE') {
        predictionAvailableCount += 1;
      }
      continue;
    }
    const profile = (item.prizeProfile || 'فئة عامة').trim();
    if (!stockByProfile.has(profile)) {
      stockByProfile.set(profile, 0);
    }
    if (item.status === 'AVAILABLE') {
      stockByProfile.set(profile, (stockByProfile.get(profile) ?? 0) + 1);
    }
  }

  const depletedProfiles: string[] = [];
  const lowProfiles: string[] = [];
  for (const [profile, available] of stockByProfile.entries()) {
    if (available === 0) {
      depletedProfiles.push(profile);
    } else if (available <= threshold) {
      lowProfiles.push(`${profile} (${available})`);
    }
  }

  if (params.metrics.availablePrizesCount === 0 && params.prizes.length > 0) {
    alerts.push({
      id: 'prize-stock-empty',
      severity: 'critical',
      targetSection: 'prize-inventory',
      titleAr: 'مخزون أكواد الجوائز نفد بالكامل',
      detailAr:
        'أضف أكواد جوائز جديدة حتى يتسلم الفائزون في بطائق نيترو جوائزهم فوراً.',
      actionLabelAr: 'تعبئة المخزون',
    });
  } else if (depletedProfiles.length > 0) {
    alerts.push({
      id: 'prize-profile-depleted',
      severity: 'critical',
      targetSection: 'prize-inventory',
      titleAr: `نفاد فئات جوائز اللعبة (${depletedProfiles.length})`,
      detailAr: `الفئات الفارغة: ${depletedProfiles.slice(0, 2).join('، ')}`,
      actionLabelAr: 'إدارة الأكواد',
    });
  } else if (lowProfiles.length > 0) {
    alerts.push({
      id: 'prize-stock-low',
      severity: 'warning',
      targetSection: 'prize-inventory',
      titleAr: 'مخزون بعض فئات جوائز اللعبة منخفض',
      detailAr: `المتبقي قليل في: ${lowProfiles.slice(0, 2).join('، ')}`,
      actionLabelAr: 'تزويد المخزون',
    });
  }

  if (welcomeTotalCount > 0 && welcomeAvailableCount === 0) {
    alerts.push({
      id: 'welcome-prize-stock-empty',
      severity: 'critical',
      targetSection: 'prize-inventory',
      titleAr: 'نفد مخزون جوائز المستخدمين الجدد',
      detailAr:
        'أضف أكواداً في قسم «جوائز المستخدمين الجدد» لاستئناف الإرسال التلقائي عبر رسائل الدعم.',
      actionLabelAr: 'تزويد الجدد',
    });
  } else if (welcomeTotalCount > 0 && welcomeAvailableCount <= threshold) {
    alerts.push({
      id: 'welcome-prize-stock-low',
      severity: 'warning',
      targetSection: 'prize-inventory',
      titleAr: `مخزون جوائز المستخدمين الجدد منخفض (${welcomeAvailableCount})`,
      detailAr:
        'المتبقي للإرسال التلقائي للمسجلين الجدد قليل — يُنصح بتغذية المخزون.',
      actionLabelAr: 'تعبئة المخزون',
    });
  }

  if (predictionTotalCount > 0 && predictionAvailableCount === 0) {
    alerts.push({
      id: 'prediction-prize-stock-empty',
      severity: 'critical',
      targetSection: 'prize-inventory',
      titleAr: 'نفد مخزون جوائز التوقعات',
      detailAr:
        'أضف أكواداً في خزنة «جوائز التوقعات» حتى يتمكن المشتركون من استبدال نقاط التوقعات.',
      actionLabelAr: 'تزويد التوقعات',
    });
  } else if (predictionTotalCount > 0 && predictionAvailableCount <= threshold) {
    alerts.push({
      id: 'prediction-prize-stock-low',
      severity: 'warning',
      targetSection: 'prize-inventory',
      titleAr: `مخزون جوائز التوقعات منخفض (${predictionAvailableCount})`,
      detailAr:
        'المتبقي لاستبدال نقاط التوقعات قليل — يُنصح بتغذية الخزنة.',
      actionLabelAr: 'تعبئة الخزنة',
    });
  }

  // 2. Unread customer support messages
  if (params.metrics.unreadThreadsCount > 0) {
    alerts.push({
      id: 'unread-support-threads',
      severity: 'warning',
      targetSection: 'inbox',
      titleAr: `${params.metrics.unreadThreadsCount} محادثات دعم بانتظار الرد`,
      detailAr: 'عملاء بانتظار استجابة فريق الإدارة في صندوق الرسائل.',
      actionLabelAr: 'فتح الصندوق',
    });
  }

  // 3. Unmapped or crowded Wi-Fi Access Points
  if (params.wifiDevicesSummary) {
    const unmappedCount = Math.max(
      0,
      params.wifiDevicesSummary.totalDevices - params.wifiDevicesSummary.mappedDevices
    );
    const crowdedCount = Math.max(0, params.wifiDevicesSummary.crowdedDevicesCount ?? 0);

    if (crowdedCount > 0) {
      alerts.push({
        id: 'wifi-aps-crowded',
        severity: 'warning',
        targetSection: 'device-locations',
        titleAr: `${crowdedCount} أجهزة واي فاي عليها ضغط عملاء مرتفع`,
        detailAr: 'راجع توزيع العملاء على نقاط البث لتخفيف الضغط وتحسين جودة الاتصال.',
        actionLabelAr: 'فتح الخريطة',
      });
    }

    if (unmappedCount > 0) {
      alerts.push({
        id: 'wifi-aps-unmapped',
        severity: 'warning',
        targetSection: 'device-locations',
        titleAr: `${unmappedCount} أجهزة واي فاي بدون موقع على الخريطة`,
        detailAr: 'ثبّت مواقع الأجهزة غير المحددة لمتابعة التغطية الجغرافية بدقة.',
        actionLabelAr: 'تثبيت المواقع',
      });
    }
  }

  return alerts;
}

const PREFERRED_SPEED_STORAGE_KEY = 'nitro_preferred_speed_v1';

export function loadPreferredSpeedValue(): string | null {
  try {
    const val = window.localStorage.getItem(PREFERRED_SPEED_STORAGE_KEY);
    return val !== null && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

export function savePreferredSpeedValue(speedValue: string): void {
  try {
    if (speedValue) {
      window.localStorage.setItem(PREFERRED_SPEED_STORAGE_KEY, speedValue);
    }
  } catch {
    // Ignore storage quota errors
  }
}
