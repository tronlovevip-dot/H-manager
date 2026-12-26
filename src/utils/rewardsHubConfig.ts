export type RewardsSubView =
  | 'hub'
  | 'nitro-cards'
  | 'match-predictions'
  | 'points-history';

export type RewardsHubSectionId =
  | 'nitro-cards'
  | 'match-predictions'
  | string;

export interface RewardsHubSectionConfig {
  id: RewardsHubSectionId;
  targetView: Exclude<RewardsSubView, 'hub'> | null;
  title: string;
  subtitle: string;
  metaLine: string;
  ctaLabel: string;
  iconKey: 'cards' | 'predictions' | 'tasks' | 'champion';
  accent: 'cyan-violet' | 'emerald-sky' | 'amber-violet';
  enabled: boolean;
  comingSoonLabel?: string;
}

/**
 * Extensible registry of Rewards Hub ("هدايا نيترو" / "ربح النقاط") sections.
 * Adding future sections (e.g. Daily Tasks or League Champion Predictions) requires
 * only appending an item here without rewriting the hub layout.
 */
export const REWARDS_HUB_SECTIONS: ReadonlyArray<RewardsHubSectionConfig> = [
  {
    id: 'nitro-cards',
    targetView: 'nitro-cards',
    title: 'بطائق نيترو',
    subtitle: 'جرب حظك واربح هدايا كروت نيترو',
    metaLine: '6 بطاقات تفاعلية · جوائز فورية داخل صندوق الهدايا',
    ctaLabel: 'افتح بطائق نيترو',
    iconKey: 'cards',
    accent: 'cyan-violet',
    enabled: true,
  },
  {
    id: 'match-predictions',
    targetView: 'match-predictions',
    title: 'توقعات المباريات',
    subtitle: 'خمّن نتائج المباريات، اجمع 10 نقاط توقعات واستبدلها بكرت من مخزن الجوائز',
    metaLine: 'دخول: 1 نقطة نيترو · أهداف +3 · فوز +2 · تعادل +1',
    ctaLabel: 'ابدأ التوقع الآن',
    iconKey: 'predictions',
    accent: 'emerald-sky',
    enabled: true,
  },
];

export type MatchFilterMode = 'all' | 'open' | 'live' | 'finished';

export interface MatchLockLike {
  completed?: boolean;
  state?: string;
  lockAtMillis?: number | null;
}

export function isMatchOpenForPrediction(
  match: MatchLockLike,
  nowMillis: number = Date.now()
): boolean {
  if (match.completed) return false;
  if (match.state === 'in' || match.state === 'post') return false;
  if (typeof match.lockAtMillis !== 'number' || !Number.isFinite(match.lockAtMillis)) {
    return false;
  }
  return nowMillis < match.lockAtMillis;
}

export function formatMatchCountdownAr(
  lockAtMillis: number | null | undefined,
  nowMillis: number = Date.now()
): string {
  if (typeof lockAtMillis !== 'number' || !Number.isFinite(lockAtMillis)) {
    return 'موعد غير محدد';
  }
  const diffMs = lockAtMillis - nowMillis;
  if (diffMs <= 0) {
    return 'أُغلق التوقع';
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 1) {
    return 'يغلق خلال أقل من دقيقة';
  }
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `يغلق خلال ${days}ي ${hours}س`;
  }
  if (hours > 0) {
    return `يغلق خلال ${hours}س ${minutes}د`;
  }
  return `يغلق خلال ${minutes} دقيقة`;
}

export function formatScoringCategoryAr(scoringType: string | undefined): {
  label: string;
  tone: 'emerald' | 'sky' | 'violet' | 'rose' | 'slate';
} {
  switch (scoringType) {
    case 'exactScore':
      return { label: 'توقع أهداف (+3)', tone: 'emerald' };
    case 'correctWinner':
      return { label: 'توقع فوز (+2)', tone: 'sky' };
    case 'correctDraw':
      return { label: 'توقع تعادل (+1)', tone: 'violet' };
    case 'goalDiff':
      return { label: 'فائز + فرق أهداف (+3)', tone: 'sky' };
    case 'outcome':
      return { label: 'توقع فوز (+2)', tone: 'violet' };
    case 'prizeRedemption':
      return { label: 'استبدال بكرت من الجوائز', tone: 'emerald' };
    case 'championHit':
      return { label: 'توقع بطل الدوري', tone: 'emerald' };
    case 'wrong':
    case 'championMiss':
      return { label: 'لم يصب (0)', tone: 'rose' };
    default:
      return { label: 'بانتظار النتيجة', tone: 'slate' };
  }
}

export function filterScoreboardMatches<T extends MatchLockLike>(
  matches: ReadonlyArray<T>,
  filter: MatchFilterMode,
  nowMillis: number = Date.now()
): T[] {
  if (filter === 'all') return [...matches];
  if (filter === 'open') {
    return matches.filter((m) => isMatchOpenForPrediction(m, nowMillis));
  }
  if (filter === 'live') {
    return matches.filter((m) => !m.completed && m.state === 'in');
  }
  return matches.filter((m) => Boolean(m.completed) || m.state === 'post');
}

export function formatArabicKickoffTime(isoOrMillis: string | number | null | undefined): string {
  if (isoOrMillis === null || isoOrMillis === undefined) return '—';
  const date = typeof isoOrMillis === 'number' ? new Date(isoOrMillis) : new Date(isoOrMillis);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      numberingSystem: 'latn',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}
