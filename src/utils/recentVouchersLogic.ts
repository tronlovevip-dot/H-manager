import type { SavedCard } from '../types/hotspot';
import type { UsedVoucherRecord, UsedVoucherStatus } from '../types/nitroFeatures';
import { usedVoucherStatusArabicLabel } from './usageReorgLogic';

export type RecentVoucherStatusTone = 'active' | 'ended' | 'exhausted';

export interface RecentVoucherDisplayItem {
  rank: number;
  card: SavedCard;
  timestampMillis: number | null;
  relativeTimeAr: string | null;
  status: UsedVoucherStatus | null;
  statusLabelAr: string | null;
  statusTone: RecentVoucherStatusTone | null;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

export function formatArabicRelativeTime(
  timestampMillis: number | null | undefined,
  nowMillis: number = Date.now()
): string | null {
  if (
    typeof timestampMillis !== 'number' ||
    !Number.isFinite(timestampMillis) ||
    timestampMillis <= 0
  ) {
    return null;
  }

  const diffMs = nowMillis - timestampMillis;
  if (diffMs < MINUTE_MS) {
    return 'الآن';
  }

  if (diffMs < HOUR_MS) {
    const minutes = Math.floor(diffMs / MINUTE_MS);
    if (minutes === 1) return 'قبل دقيقة';
    if (minutes === 2) return 'قبل دقيقتين';
    if (minutes <= 10) return `قبل ${minutes} دقائق`;
    return `قبل ${minutes} دقيقة`;
  }

  if (diffMs < DAY_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    if (hours === 1) return 'قبل ساعة';
    if (hours === 2) return 'قبل ساعتين';
    if (hours <= 10) return `قبل ${hours} ساعات`;
    return `قبل ${hours} ساعة`;
  }

  if (diffMs < MONTH_MS) {
    const days = Math.floor(diffMs / DAY_MS);
    if (days === 1) return 'قبل يوم';
    if (days === 2) return 'قبل يومين';
    if (days <= 10) return `قبل ${days} أيام`;
    return `قبل ${days} يوم`;
  }

  if (diffMs < YEAR_MS) {
    const months = Math.floor(diffMs / MONTH_MS);
    if (months === 1) return 'قبل شهر';
    if (months === 2) return 'قبل شهرين';
    if (months <= 10) return `قبل ${months} أشهر`;
    return `قبل ${months} شهر`;
  }

  const years = Math.floor(diffMs / YEAR_MS);
  if (years === 1) return 'قبل سنة';
  if (years === 2) return 'قبل سنتين';
  if (years <= 10) return `قبل ${years} سنوات`;
  return `قبل ${years} سنة`;
}

function findMatchingUsedVoucher(
  code: string,
  usedVouchers?: ReadonlyArray<UsedVoucherRecord>
): UsedVoucherRecord | null {
  if (!usedVouchers || usedVouchers.length === 0) return null;
  const target = code.trim().toLowerCase();
  if (!target) return null;

  let best: UsedVoucherRecord | null = null;
  for (const record of usedVouchers) {
    if ((record.voucherCode || '').trim().toLowerCase() !== target) continue;
    if (!best || (record.lastUsedAtMillis ?? 0) > (best.lastUsedAtMillis ?? 0)) {
      best = record;
    }
  }
  return best;
}

function resolveStatusTone(
  status: UsedVoucherStatus,
  hasDataQuota?: boolean
): RecentVoucherStatusTone {
  if (status === 'ACTIVE') return 'active';
  if (status === 'EXHAUSTED') {
    return hasDataQuota === false ? 'active' : 'exhausted';
  }
  return 'ended';
}

export function buildRecentVoucherDisplayItems(
  savedCards: ReadonlyArray<SavedCard>,
  usedVouchers?: ReadonlyArray<UsedVoucherRecord>,
  nowMillis: number = Date.now(),
  limit: number = 10
): RecentVoucherDisplayItem[] {
  const safeLimit = Math.max(1, Math.floor(limit));
  return savedCards.slice(0, safeLimit).map((card, index) => {
    const matched = findMatchingUsedVoucher(card.username, usedVouchers);
    const savedTs =
      typeof card.savedAtMillis === 'number' &&
      Number.isFinite(card.savedAtMillis) &&
      card.savedAtMillis > 0
        ? card.savedAtMillis
        : null;
    const usedTs =
      matched &&
      typeof matched.lastUsedAtMillis === 'number' &&
      Number.isFinite(matched.lastUsedAtMillis) &&
      matched.lastUsedAtMillis > 0
        ? matched.lastUsedAtMillis
        : null;

    const timestampMillis =
      savedTs !== null && usedTs !== null
        ? Math.max(savedTs, usedTs)
        : (usedTs ?? savedTs);

    const status: UsedVoucherStatus | null = matched?.status ?? card.status ?? null;
    const statusLabelAr = status
      ? usedVoucherStatusArabicLabel(status, matched?.hasDataQuota)
      : null;
    const statusTone = status
      ? resolveStatusTone(status, matched?.hasDataQuota)
      : null;

    return {
      rank: index + 1,
      card,
      timestampMillis,
      relativeTimeAr: formatArabicRelativeTime(timestampMillis, nowMillis),
      status,
      statusLabelAr,
      statusTone,
    };
  });
}
