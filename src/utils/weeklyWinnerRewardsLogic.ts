import type {
  PublicWeeklyWinnerItem,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerEntry,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';

const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function formatWeekRangeLabelAr(startYmd: string, endYmd: string): string {
  const sp = (startYmd || '').trim().split('-');
  const ep = (endYmd || '').trim().split('-');
  if (sp.length !== 3 || ep.length !== 3) {
    return startYmd && endYmd ? `${startYmd} – ${endYmd}` : startYmd || endYmd || '';
  }
  const sm = Number(sp[1]) - 1;
  const sd = Number(sp[2]);
  const em = Number(ep[1]) - 1;
  const ed = Number(ep[2]);
  const ey = ep[0];
  const smName = AR_MONTHS[sm] ?? sp[1];
  const emName = AR_MONTHS[em] ?? ep[1];
  if (sm === em && sp[0] === ep[0]) {
    return `${sd} – ${ed} ${emName} ${ey}`;
  }
  return `${sd} ${smName} – ${ed} ${emName} ${ey}`;
}

export const DEFAULT_WEEKLY_GIFT_LABEL = 'جائزة الفائز الأسبوعي';
export const DEFAULT_WEEKLY_CONGRATS_TEMPLATE =
  'مبارك لك فوزك بلقب أكثر عميل استهلاكاً لهذا الأسبوع! إليك كود جائزتك المجانية: {CODE}';

export const DEFAULT_WEEKLY_WINNER_SHOWCASE: WeeklyWinnerShowcaseConfig = {
  isVisible: true,
  weekId: '',
  startYmd: '',
  endYmd: '',
  isJointTie: false,
  winners: [],
  updatedAtMillis: 0,
};

export const DEFAULT_WEEKLY_WINNER_REWARD_CONFIG: WeeklyWinnerRewardConfig = {
  autoSendEnabled: false,
  giftLabel: DEFAULT_WEEKLY_GIFT_LABEL,
  messageTemplate: DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
  updatedAtMillis: 0,
};

const ARABIC_DIGITS_MAP: Record<string, string> = {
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

const VALID_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{3,63}$/;

export function normalizeWeeklyPrizeCode(raw: string): string {
  const converted = String(raw || '')
    .split('')
    .map((ch) => ARABIC_DIGITS_MAP[ch] ?? ch)
    .join('');
  return converted.trim().replace(/\s+/g, '').toUpperCase();
}

export function maskWeeklyPrizeCode(rawCode: string): string {
  const clean = normalizeWeeklyPrizeCode(rawCode);
  if (!clean) return '—';
  if (clean.length <= 4) {
    return `${'*'.repeat(Math.max(1, clean.length - 1))}${clean.slice(-1)}`;
  }
  const visibleTail = clean.slice(-4);
  const maskedLen = Math.min(8, Math.max(2, clean.length - 4));
  return `${'*'.repeat(maskedLen)}${visibleTail}`;
}

export function buildWeeklyDeliveryId(weekId: string, winnerUid: string): string {
  return `${weekId.trim()}__${winnerUid.trim()}`;
}

export interface ParsedBulkPrizeCodesResult {
  validCodes: string[];
  invalidLines: string[];
  duplicateCount: number;
}

export function parseBulkWeeklyPrizeCodes(
  rawText: string,
  existingCodesOrNormalized: ReadonlySet<string> = new Set()
): ParsedBulkPrizeCodesResult {
  const lines = String(rawText || '').split(/[\r\n,;]+/);
  const seen = new Set<string>();
  for (const existing of existingCodesOrNormalized) {
    const norm = normalizeWeeklyPrizeCode(existing);
    if (norm) seen.add(norm);
  }

  const validCodes: string[] = [];
  const invalidLines: string[] = [];
  let duplicateCount = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const norm = normalizeWeeklyPrizeCode(trimmed);
    if (!VALID_CODE_REGEX.test(norm)) {
      invalidLines.push(trimmed);
      continue;
    }
    if (seen.has(norm)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(norm);
    validCodes.push(norm);
  }

  return { validCodes, invalidLines, duplicateCount };
}

/**
 * Builds the privacy-safe public Home screen showcase payload from the latest finalized weekly archive.
 * Strictly strips UIDs, phone numbers, emails, avatars, and voucher codes.
 */
export function buildPublicWeeklyWinnerShowcase(params: {
  latestFinalizedArchive: WeeklyTopConsumerArchiveRecord | null;
  isVisible: boolean;
  actorUid?: string;
  nowMillis?: number;
}): WeeklyWinnerShowcaseConfig {
  const nowMillis = params.nowMillis ?? Date.now();
  const arch = params.latestFinalizedArchive;
  if (!arch || arch.status !== 'FINALIZED' || arch.winners.length === 0) {
    return {
      isVisible: Boolean(params.isVisible),
      weekId: '',
      startYmd: '',
      endYmd: '',
      isJointTie: false,
      winners: [],
      updatedAtMillis: nowMillis,
      updatedByUid: params.actorUid,
    };
  }

  const safeWinners: PublicWeeklyWinnerItem[] = arch.winners
    .slice(0, 10)
    .map((w) => ({
      customerName: (w.customerName || 'مشترك نيترو').trim().slice(0, 80),
      totalBytes: Math.max(0, Math.round(Number(w.totalBytes) || 0)),
    }));

  return {
    isVisible: Boolean(params.isVisible),
    weekId: arch.weekId,
    startYmd: arch.startYmd,
    endYmd: arch.endYmd,
    isJointTie: safeWinners.length > 1 || Boolean(arch.isJointTie),
    winners: safeWinners,
    updatedAtMillis: nowMillis,
    updatedByUid: params.actorUid,
  };
}

export function shouldDisplayWeeklyWinnerOnHome(
  showcase: WeeklyWinnerShowcaseConfig | null | undefined
): boolean {
  if (!showcase) return false;
  return (
    Boolean(showcase.isVisible) &&
    Boolean(showcase.weekId) &&
    Array.isArray(showcase.winners) &&
    showcase.winners.length > 0
  );
}

export function formatWeeklyWinnerCongratsMessage(params: {
  winnerName: string;
  startYmd: string;
  endYmd: string;
  prizeCode: string;
  giftLabel?: string;
  template?: string;
}): string {
  const weekRange = formatWeekRangeLabelAr(params.startYmd, params.endYmd);
  const gift = (params.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL).trim();
  const baseTemplate = (params.template || DEFAULT_WEEKLY_CONGRATS_TEMPLATE).trim();
  const body = baseTemplate.includes('{CODE}')
    ? baseTemplate.replace(/\{CODE\}/g, params.prizeCode)
    : `${baseTemplate}\nكود الجائزة: ${params.prizeCode}`;

  return `🏆 تهانينا ${params.winnerName}!\n${gift} (${weekRange})\n${body}`;
}

export interface PlannedWeeklyPrizeAllocation {
  winner: WeeklyWinnerEntry;
  prizeCodeRecord: WeeklyPrizeCodeRecord;
  updatedPrizeCodeRecord: WeeklyPrizeCodeRecord;
  deliveryRecord: WeeklyWinnerDeliveryRecord;
  chatMessageText: string;
}

export interface WeeklyPrizeAllocationPlan {
  allocations: PlannedWeeklyPrizeAllocation[];
  outOfStockWinners: WeeklyWinnerEntry[];
  alreadyDeliveredUids: string[];
}

/**
 * Pure deterministic FIFO allocator for weekly winner prize codes.
 * - Never sends duplicate codes to a winner who already has a delivery for `archive.weekId`.
 * - Handles single winners and exact #1 joint ties fairly in deterministic order.
 * - Pulls strictly from AVAILABLE codes ordered oldest-first (`createdAtMillis` ascending).
 */
export function planWeeklyWinnerPrizeAllocations(params: {
  archive: WeeklyTopConsumerArchiveRecord;
  existingDeliveries: ReadonlyArray<WeeklyWinnerDeliveryRecord>;
  prizeCodes: ReadonlyArray<WeeklyPrizeCodeRecord>;
  rewardConfig: WeeklyWinnerRewardConfig;
  actorUid: string;
  nowMillis?: number;
  ignoreAutoSendFlag?: boolean;
}): WeeklyPrizeAllocationPlan {
  const { archive, existingDeliveries, prizeCodes, rewardConfig } = params;
  const nowMillis = params.nowMillis ?? Date.now();

  if (archive.status !== 'FINALIZED' || archive.winners.length === 0) {
    return { allocations: [], outOfStockWinners: [], alreadyDeliveredUids: [] };
  }
  if (!params.ignoreAutoSendFlag && !rewardConfig.autoSendEnabled) {
    return { allocations: [], outOfStockWinners: [], alreadyDeliveredUids: [] };
  }

  const deliveredIds = new Set(existingDeliveries.map((d) => d.deliveryId));
  const availableQueue = prizeCodes
    .filter((c) => c.status === 'AVAILABLE' && Boolean(c.code.trim()))
    .slice()
    .sort((a, b) => {
      if (a.createdAtMillis !== b.createdAtMillis) {
        return a.createdAtMillis - b.createdAtMillis;
      }
      return a.id.localeCompare(b.id);
    });

  let queueIndex = 0;
  const allocations: PlannedWeeklyPrizeAllocation[] = [];
  const outOfStockWinners: WeeklyWinnerEntry[] = [];
  const alreadyDeliveredUids: string[] = [];

  for (const winner of archive.winners) {
    const deliveryId = buildWeeklyDeliveryId(archive.weekId, winner.uid);
    if (deliveredIds.has(deliveryId)) {
      alreadyDeliveredUids.push(winner.uid);
      continue;
    }

    const nextCode = availableQueue[queueIndex];
    if (!nextCode) {
      outOfStockWinners.push(winner);
      continue;
    }
    queueIndex += 1;

    const giftLabel =
      (nextCode.label || rewardConfig.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL).trim();
    const updatedCode: WeeklyPrizeCodeRecord = {
      ...nextCode,
      status: 'SENT',
      assignedWeekId: archive.weekId,
      assignedWinnerUid: winner.uid,
      assignedWinnerName: winner.customerName,
      sentAtMillis: nowMillis,
    };
    const deliveryRecord: WeeklyWinnerDeliveryRecord = {
      deliveryId,
      weekId: archive.weekId,
      startYmd: archive.startYmd,
      endYmd: archive.endYmd,
      winnerUid: winner.uid,
      winnerName: winner.customerName,
      prizeCode: nextCode.code,
      maskedCode: nextCode.maskedCode || maskWeeklyPrizeCode(nextCode.code),
      giftLabel,
      sentAtMillis: nowMillis,
      sentByUid: params.actorUid || 'mt-admin',
      acknowledgedAtMillis: null,
    };
    const chatMessageText = formatWeeklyWinnerCongratsMessage({
      winnerName: winner.customerName,
      startYmd: archive.startYmd,
      endYmd: archive.endYmd,
      prizeCode: nextCode.code,
      giftLabel,
      template: rewardConfig.messageTemplate,
    });

    allocations.push({
      winner,
      prizeCodeRecord: nextCode,
      updatedPrizeCodeRecord: updatedCode,
      deliveryRecord,
      chatMessageText,
    });
  }

  return { allocations, outOfStockWinners, alreadyDeliveredUids };
}
