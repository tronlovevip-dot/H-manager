export const DAILY_CHECKINS_STORAGE_PREFIX = 'nitro_daily_checkins_v1_';

export interface DailyStreakDayDot {
  dateKey: string;
  dayLabelAr: string;
  checked: boolean;
  isToday: boolean;
}

export interface DailyStreakSummary {
  todayKey: string;
  checkedInToday: boolean;
  currentStreak: number;
  longestStreak: number;
  totalCheckIns: number;
  last7Days: DailyStreakDayDot[];
}

export type DailyMissionId = 'daily_checkin' | 'play_prediction' | 'check_nitro_cards';

export interface DailyMissionStatus {
  id: DailyMissionId;
  titleAr: string;
  subtitleAr: string;
  completed: boolean;
}

export type UnifiedTimelineFilter = 'all' | 'predictions' | 'redemptions' | 'checkins';

export interface UnifiedPointsTimelineItem {
  id: string;
  source: 'prediction' | 'redemption' | 'checkin';
  titleAr: string;
  subtitleAr: string;
  deltaLabelAr: string;
  isPositive: boolean;
  timestampIso: string;
}

const ADEN_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ARABIC_SHORT_DAYS = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

export function getAdenDateKey(dateOrMillis: Date | number = Date.now()): string {
  const ms = dateOrMillis instanceof Date ? dateOrMillis.getTime() : dateOrMillis;
  const shifted = new Date(ms + ADEN_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const next = new Date(utc + deltaDays * DAY_MS);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayLabelArFromDateKey(dateKey: string): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return ARABIC_SHORT_DAYS[utc.getUTCDay()] ?? '';
}

export function normalizeCheckInDateKeys(keys: ReadonlyArray<string>): string[] {
  const valid = new Set<string>();
  for (const key of keys) {
    const clean = String(key || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      valid.add(clean);
    }
  }
  return Array.from(valid).sort();
}

export function computeDailyStreakSummary(
  rawDateKeys: ReadonlyArray<string>,
  todayKey: string = getAdenDateKey()
): DailyStreakSummary {
  const sorted = normalizeCheckInDateKeys(rawDateKeys);
  const set = new Set(sorted);
  const checkedInToday = set.has(todayKey);

  // Current streak counts consecutive days ending today (or yesterday if today not yet checked)
  let currentStreak = 0;
  let cursor = checkedInToday ? todayKey : shiftDateKey(todayKey, -1);
  while (set.has(cursor) && currentStreak < 3650) {
    currentStreak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  // Longest streak across recorded history
  let longestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const key of sorted) {
    if (prev && shiftDateKey(prev, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = key;
  }

  const last7Days: DailyStreakDayDot[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const key = shiftDateKey(todayKey, offset);
    last7Days.push({
      dateKey: key,
      dayLabelAr: getDayLabelArFromDateKey(key),
      checked: set.has(key),
      isToday: offset === 0,
    });
  }

  return {
    todayKey,
    checkedInToday,
    currentStreak,
    longestStreak,
    totalCheckIns: sorted.length,
    last7Days,
  };
}

export function evaluateDailyMissions(input: {
  checkedInToday: boolean;
  todayPredictionsCount: number;
  hasAvailableNitroPoints: boolean;
}): {
  missions: DailyMissionStatus[];
  completedCount: number;
  totalCount: number;
} {
  const missions: DailyMissionStatus[] = [
    {
      id: 'daily_checkin',
      titleAr: 'تسجيل الحضور اليومي',
      subtitleAr: 'حافظ على سلسلتك المتتالية داخل نيترو',
      completed: input.checkedInToday,
    },
    {
      id: 'play_prediction',
      titleAr: 'توقّع مباراة',
      subtitleAr: 'شارك بتوقع واحد على الأقل لكسب نقاط الصدارة',
      completed: input.todayPredictionsCount > 0,
    },
    {
      id: 'check_nitro_cards',
      titleAr: 'استعد لبطائق نيترو',
      subtitleAr: 'اجمع نقاطك من الإعلانات والمباريات لفتح بطائق الجوائز',
      completed: input.hasAvailableNitroPoints,
    },
  ];
  const completedCount = missions.filter((m) => m.completed).length;
  return {
    missions,
    completedCount,
    totalCount: missions.length,
  };
}

export interface LedgerEntryLike {
  id: string;
  eventTitle?: string;
  scoringType?: string;
  source?: string;
  pointsDelta: number;
  createdAt?: string;
}

export function buildUnifiedPointsTimeline(input: {
  ledgerEntries: ReadonlyArray<LedgerEntryLike>;
  checkInDateKeys: ReadonlyArray<string>;
  filter: UnifiedTimelineFilter;
}): UnifiedPointsTimelineItem[] {
  const items: UnifiedPointsTimelineItem[] = [];

  for (const entry of input.ledgerEntries) {
    const isRedemption =
      entry.scoringType === 'prizeRedemption' ||
      entry.source === 'prediction_prize_redemption' ||
      entry.pointsDelta < 0;
    const source: UnifiedPointsTimelineItem['source'] = isRedemption
      ? 'redemption'
      : 'prediction';
    if (
      (input.filter === 'predictions' && source !== 'prediction') ||
      (input.filter === 'redemptions' && source !== 'redemption') ||
      input.filter === 'checkins'
    ) {
      continue;
    }
    const sign = entry.pointsDelta >= 0 ? '+' : '';
    items.push({
      id: `ledger_${entry.id}`,
      source,
      titleAr: entry.eventTitle || (isRedemption ? 'استبدال جائزة التوقعات' : 'توقع مباراة'),
      subtitleAr: isRedemption ? 'خصم نقاط مقابل كرت جائزة' : 'مكافأة نقاط توقعات',
      deltaLabelAr: `${sign}${entry.pointsDelta} نقطة`,
      isPositive: entry.pointsDelta >= 0,
      timestampIso: entry.createdAt || '1970-01-01T00:00:00.000Z',
    });
  }

  if (input.filter === 'all' || input.filter === 'checkins') {
    for (const dateKey of normalizeCheckInDateKeys(input.checkInDateKeys)) {
      items.push({
        id: `checkin_${dateKey}`,
        source: 'checkin',
        titleAr: 'حضور يومي مسجّل',
        subtitleAr: `تاريخ ${dateKey} (توقيت عدن)`,
        deltaLabelAr: 'سلسلة يومية',
        isPositive: true,
        timestampIso: `${dateKey}T12:00:00.000Z`,
      });
    }
  }

  return items.sort((a, b) => b.timestampIso.localeCompare(a.timestampIso));
}

export function loadLocalDailyCheckIns(
  uid: string,
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): string[] {
  if (!storage || !uid) return [];
  try {
    const raw = storage.getItem(`${DAILY_CHECKINS_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeCheckInDateKeys(parsed) : [];
  } catch {
    return [];
  }
}

export function saveLocalDailyCheckIns(
  uid: string,
  dateKeys: ReadonlyArray<string>,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): void {
  if (!storage || !uid) return;
  try {
    const normalized = normalizeCheckInDateKeys(dateKeys).slice(-60);
    storage.setItem(`${DAILY_CHECKINS_STORAGE_PREFIX}${uid}`, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
}
