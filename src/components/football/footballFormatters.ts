import type {
  FootballLeagueItem,
  FootballMatchItem,
  MatchTimelineEvent,
  UserMatchPrediction,
} from '../../services/footballFirestoreService';
import { isMatchOpenForPrediction } from '../../utils/rewardsHubConfig';

export const ADEN_TIMEZONE = 'Asia/Aden';
/** Predictions open 7 days (168h) prior to kickoff once fixtures are listed. */
export const PREDICTION_OPEN_LEAD_MS = 7 * 24 * 60 * 60 * 1000;

const ARABIC_LEAGUE_NAMES: Record<string, string> = {
  'eng.1': 'الدوري الإنجليزي',
  'esp.1': 'الدوري الإسباني',
  'ksa.1': 'الدوري السعودي',
  'uefa.champions': 'أبطال أوروبا',
  'ita.1': 'الدوري الإيطالي',
  'ger.1': 'الدوري الألماني',
  'fra.1': 'الدوري الفرنسي',
  'uefa.europa': 'الدوري الأوروبي',
  'uefa.europa.conf': 'دوري المؤتمر الأوروبي',
  'por.1': 'الدوري البرتغالي',
  'ned.1': 'الدوري الهولندي',
  'tur.1': 'الدوري التركي',
  'eng.2': 'التشامبيونشيب',
  'eng.fa': 'كأس الاتحاد الإنجليزي',
  'esp.2': 'الدرجة الثانية الإسبانية',
  'esp.copa_del_rey': 'كأس ملك إسبانيا',
  'usa.1': 'الدوري الأمريكي',
};

export function getArabicLeagueName(
  league: Pick<FootballLeagueItem, 'slug' | 'name'>
): string {
  const key = (league.slug || '').trim().toLowerCase();
  return ARABIC_LEAGUE_NAMES[key] || league.name || key;
}

function toValidDate(input: number | string | null | undefined): Date | null {
  if (input == null) return null;
  const date = typeof input === 'number' ? new Date(input) : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Format match kickoff timestamp in Aden Time (Asia/Aden • UTC+3).
 */
export function formatAdenKickoffTime(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return 'موعد غير محدد';
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      timeZone: ADEN_TIMEZONE,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    const aden = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    const hh = String(aden.getUTCHours()).padStart(2, '0');
    const mm = String(aden.getUTCMinutes()).padStart(2, '0');
    return `${aden.getUTCDate()}/${aden.getUTCMonth() + 1} · ${hh}:${mm}`;
  }
}

/**
 * Format full Arabic date & time (including year) in Aden Time (Asia/Aden • UTC+3).
 */
export function formatAdenFullDateTime(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return 'غير محدد';
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      timeZone: ADEN_TIMEZONE,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    const aden = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    const hh = String(aden.getUTCHours()).padStart(2, '0');
    const mm = String(aden.getUTCMinutes()).padStart(2, '0');
    return `${aden.getUTCFullYear()}/${aden.getUTCMonth() + 1}/${aden.getUTCDate()} · ${hh}:${mm}`;
  }
}

/**
 * Format "last updated" clock strictly in Aden Time (Asia/Aden • UTC+3).
 */
export function formatAdenLastUpdated(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return 'توقيت عدن (UTC+3)';
  try {
    const timeStr = new Intl.DateTimeFormat('ar-YE', {
      timeZone: ADEN_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `آخر تحديث ${timeStr} · عدن (UTC+3)`;
  } catch {
    const aden = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    const hh = String(aden.getUTCHours()).padStart(2, '0');
    const mm = String(aden.getUTCMinutes()).padStart(2, '0');
    return `آخر تحديث ${hh}:${mm} · عدن (UTC+3)`;
  }
}

export interface MatchPredictionCountdown {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  compactAr: string;
  clockText: string;
}

export interface MatchTimingSchedule {
  kickoffMillis: number | null;
  predictionStartMillis: number | null;
  predictionEndMillis: number | null;
  kickoffShortAr: string;
  kickoffFullAr: string;
  predictionStartAr: string;
  predictionEndAr: string;
  countdown: MatchPredictionCountdown;
}

/**
 * Compute live ticking countdown until prediction window closes (kickoff / lockAt).
 */
export function computePredictionCountdown(
  lockAtMillis: number | null | undefined,
  isOpen: boolean,
  nowMillis: number = Date.now()
): MatchPredictionCountdown {
  if (!isOpen || typeof lockAtMillis !== 'number' || !Number.isFinite(lockAtMillis)) {
    return {
      expired: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      compactAr: 'انتهى وقت التخمين',
      clockText: '00:00:00',
    };
  }

  const remainingMs = lockAtMillis - nowMillis;
  if (remainingMs <= 0) {
    return {
      expired: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      compactAr: 'انتهى وقت التخمين',
      clockText: '00:00:00',
    };
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const clockText =
    days > 0
      ? `${days}ي ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} يوم`);
  if (hours > 0 || days > 0) parts.push(`${pad(hours)} س`);
  parts.push(`${pad(minutes)} د`);
  parts.push(`${pad(seconds)} ث`);

  return {
    expired: false,
    days,
    hours,
    minutes,
    seconds,
    compactAr: parts.join(' : '),
    clockText,
  };
}

/**
 * Build complete Aden-time schedule for a match:
 * - Match start date & time
 * - Prediction start date & time
 * - Prediction close date & time (lockAt)
 * - Live countdown until prediction closes
 */
export function buildMatchTimingSchedule(
  match: Pick<FootballMatchItem, 'date' | 'lockAt' | 'lockAtMillis' | 'completed' | 'state'>,
  nowMillis: number = Date.now()
): MatchTimingSchedule {
  const parsedFallback = toValidDate(match.lockAt ?? match.date)?.getTime() ?? null;
  const kickoffMillis =
    typeof match.lockAtMillis === 'number' && Number.isFinite(match.lockAtMillis)
      ? match.lockAtMillis
      : parsedFallback;

  const predictionEndMillis = kickoffMillis;
  const predictionStartMillis =
    kickoffMillis !== null ? kickoffMillis - PREDICTION_OPEN_LEAD_MS : null;

  const isOpen = isMatchOpenForPrediction(
    { completed: match.completed, state: match.state, lockAtMillis: kickoffMillis },
    nowMillis
  );

  return {
    kickoffMillis,
    predictionStartMillis,
    predictionEndMillis,
    kickoffShortAr: formatAdenKickoffTime(kickoffMillis),
    kickoffFullAr: formatAdenFullDateTime(kickoffMillis),
    predictionStartAr: formatAdenKickoffTime(predictionStartMillis),
    predictionEndAr: formatAdenKickoffTime(predictionEndMillis),
    countdown: computePredictionCountdown(predictionEndMillis, isOpen, nowMillis),
  };
}

export interface MatchPredictionBadgeInfo {
  label: string;
  tone: 'open' | 'saved' | 'locked' | 'exact' | 'diff' | 'outcome' | 'wrong';
  className: string;
}

/**
 * Status badge shown on every match card:
 * - Before kickoff: «مفتوح للتخمين» or «توقعك: X - Y»
 * - After kickoff (not settled): «أُغلق التخمين»
 * - After finish & settlement: «+5 نتيجة دقيقة» / «+3 فرق أهداف» / «+2 فائز صحيح» / «0 خطأ»
 */
export function resolveMatchPredictionStatusBadge(
  match: Pick<FootballMatchItem, 'completed' | 'state' | 'lockAtMillis'>,
  prediction: UserMatchPrediction | undefined,
  nowMillis: number = Date.now()
): MatchPredictionBadgeInfo {
  if (prediction?.settled) {
    const pts = typeof prediction.awardedPoints === 'number' ? prediction.awardedPoints : 0;
    switch (prediction.scoringType) {
      case 'exactScore':
        return {
          label: `+${pts || 3} توقع أهداف`,
          tone: 'exact',
          className:
            'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
        };
      case 'correctWinner':
        return {
          label: `+${pts || 2} توقع فوز`,
          tone: 'diff',
          className:
            'bg-purple-500/15 text-purple-700 dark:text-[#C084FC] border-purple-500/35 dark:border-[#C084FC]/35',
        };
      case 'correctDraw':
        return {
          label: `+${pts || 1} توقع تعادل`,
          tone: 'outcome',
          className:
            'bg-[#A9833C]/14 text-[#7A591F] dark:text-[#E8C98F] border-[#A9833C]/35 dark:border-[#D4B274]/40',
        };
      case 'goalDiff':
        return {
          label: `+${pts || 3} فرق أهداف`,
          tone: 'diff',
          className:
            'bg-purple-500/15 text-purple-700 dark:text-[#C084FC] border-purple-500/35 dark:border-[#C084FC]/35',
        };
      case 'outcome':
        return {
          label: `+${pts || 2} توقع فوز`,
          tone: 'outcome',
          className:
            'bg-[#A9833C]/14 text-[#7A591F] dark:text-[#E8C98F] border-[#A9833C]/35 dark:border-[#D4B274]/40',
        };
      default:
        return {
          label: '0 خطأ',
          tone: 'wrong',
          className:
            'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
        };
    }
  }

  const isOpen = isMatchOpenForPrediction(match, nowMillis);
  if (isOpen) {
    if (prediction) {
      return {
        label: `توقعك: ${prediction.predictedHome} - ${prediction.predictedAway}`,
        tone: 'saved',
        className:
          'bg-purple-500/15 text-purple-700 dark:text-[#C084FC] border-purple-500/35 dark:border-[#C084FC]/35',
      };
    }
    return {
      label: 'مفتوح للتخمين',
      tone: 'open',
      className:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
    };
  }

  return {
    label: 'أُغلق التخمين',
    tone: 'locked',
    className:
      'bg-slate-200/80 dark:bg-white/[0.08] text-slate-700 dark:text-[#CBD5E1] border-slate-300/80 dark:border-white/[0.14]',
  };
}

export interface ClassifiedMatchEvent {
  kind: 'goal' | 'red_card' | 'yellow_card' | 'substitution' | 'penalty' | 'event';
  labelAr: string;
  badgeClass: string;
}

/**
 * Classify a match timeline event with Fix #1 strictly applied:
 * ALWAYS classify `Goal!` (and scoring plays / own goals) FIRST as «هدف» with a green badge,
 * NEVER misclassifying it as «طرد» (red card).
 */
export function classifyMatchTimelineEvent(
  event: Pick<
    MatchTimelineEvent,
    'text' | 'type' | 'scoringPlay' | 'ownGoal' | 'redCard' | 'yellowCard' | 'substitution' | 'penaltyKick'
  >
): ClassifiedMatchEvent {
  const rawTypeText = (event.type?.text || event.type?.type || '').toLowerCase();
  const rawBodyText = (event.text || '').toLowerCase();
  const combined = `${rawTypeText} ${rawBodyText}`;

  // FIX #1: Goal! MUST be checked FIRST before red/yellow card or any other type
  const isExplicitGoal =
    Boolean(event.scoringPlay) ||
    Boolean(event.ownGoal) ||
    rawBodyText.includes('goal!') ||
    rawTypeText.includes('goal') ||
    /\bgoal\b/.test(rawTypeText) ||
    rawBodyText.startsWith('goal!');

  if (isExplicitGoal) {
    return {
      kind: 'goal',
      labelAr: event.ownGoal || combined.includes('own goal') ? 'هدف ذاتي' : 'هدف',
      badgeClass:
        'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40',
    };
  }

  if (Boolean(event.redCard) || rawTypeText.includes('red card') || /\bred\s+card\b/.test(combined)) {
    return {
      kind: 'red_card',
      labelAr: 'طرد',
      badgeClass:
        'bg-rose-500/18 text-rose-700 dark:text-rose-300 border border-rose-500/40',
    };
  }

  if (
    Boolean(event.yellowCard) ||
    rawTypeText.includes('yellow card') ||
    /\byellow\s+card\b/.test(combined)
  ) {
    return {
      kind: 'yellow_card',
      labelAr: 'بطاقة صفراء',
      badgeClass:
        'bg-amber-500/18 text-amber-800 dark:text-amber-300 border border-amber-500/40',
    };
  }

  if (
    Boolean(event.substitution) ||
    rawTypeText.includes('substitution') ||
    combined.includes('substitution')
  ) {
    return {
      kind: 'substitution',
      labelAr: 'تبديل',
      badgeClass:
        'bg-purple-500/15 text-purple-700 dark:text-[#C084FC] border border-purple-500/35 dark:border-[#C084FC]/35',
    };
  }

  if (Boolean(event.penaltyKick) || rawTypeText.includes('penalty')) {
    return {
      kind: 'penalty',
      labelAr: 'ركلة جزاء',
      badgeClass:
        'bg-[#A9833C]/15 text-[#7A591F] dark:text-[#E8C98F] border border-[#A9833C]/40 dark:border-[#D4B274]/40',
    };
  }

  return {
    kind: 'event',
    labelAr: 'حدث',
    badgeClass:
      'bg-slate-200/80 dark:bg-white/[0.08] text-slate-700 dark:text-[#CBD5E1] border border-slate-300/70 dark:border-white/[0.12]',
  };
}

// ====================== ARABIC TRANSLATION FOR MATCH DETAILS ======================

const STATUS_DETAIL_AR_MAP: Record<string, string> = {
  ft: 'نهاية المباراة',
  'full time': 'نهاية المباراة',
  final: 'نهاية المباراة',
  ht: 'استراحة ما بين الشوطين',
  halftime: 'استراحة ما بين الشوطين',
  'half time': 'استراحة ما بين الشوطين',
  aet: 'انتهت بعد الوقت الإضافي',
  'ft-pens': 'انتهت بركلات الترجيح',
  pens: 'ركلات الترجيح',
  postponed: 'مؤجلة',
  canceled: 'ملغاة',
  cancelled: 'ملغاة',
  suspended: 'متوقفة',
  abandoned: 'ملغاة',
  scheduled: 'مجدولة',
  '1st half': 'الشوط الأول',
  '2nd half': 'الشوط الثاني',
  'extra time': 'الوقت الإضافي',
};

export function translateMatchStatusToArabic(statusDetail?: string | null): string {
  const raw = (statusDetail || '').trim();
  if (!raw) return 'نهاية المباراة';
  const key = raw.toLowerCase();
  if (STATUS_DETAIL_AR_MAP[key]) return STATUS_DETAIL_AR_MAP[key];
  if (key.includes('pen')) return 'بركلات الترجيح';
  if (key.includes('aet') || key.includes('extra')) return 'بعد الوقت الإضافي';
  if (key.includes('half')) return 'استراحة ما بين الشوطين';
  if (key.includes('postpon')) return 'مؤجلة';
  if (key.includes('cancel')) return 'ملغاة';
  if (key === 'ft' || key.startsWith('ft ')) return 'نهاية المباراة';
  return raw;
}

const MATCH_STAT_LABEL_AR_MAP: Record<string, string> = {
  possession: 'نسبة الاستحواذ',
  possessionpct: 'نسبة الاستحواذ',
  'ball possession': 'نسبة الاستحواذ',
  shots: 'إجمالي التسديدات',
  totalshots: 'إجمالي التسديدات',
  'total shots': 'إجمالي التسديدات',
  'shots on target': 'التسديدات على المرمى',
  shotsontarget: 'التسديدات على المرمى',
  'shots on goal': 'التسديدات على المرمى',
  'shots off target': 'التسديدات خارج المرمى',
  shotsofftarget: 'التسديدات خارج المرمى',
  'blocked shots': 'التسديدات المصدودة',
  blockedshots: 'التسديدات المصدودة',
  corners: 'الركنيات',
  woncorners: 'الركنيات',
  'corner kicks': 'الركنيات',
  fouls: 'الأخطاء المرتكبة',
  foulscommitted: 'الأخطاء المرتكبة',
  offsides: 'التسلل',
  'yellow cards': 'البطاقات الصفراء',
  yellowcards: 'البطاقات الصفراء',
  'red cards': 'البطاقات الحمراء',
  redcards: 'البطاقات الحمراء',
  saves: 'تصديات الحارس',
  'goalkeeper saves': 'تصديات الحارس',
  passes: 'التمريرات',
  totalpasses: 'إجمالي التمريرات',
  'accurate passes': 'التمريرات الصحيحة',
  accuratepasses: 'التمريرات الصحيحة',
  'pass accuracy': 'دقة التمرير',
  passpct: 'دقة التمرير',
  tackles: 'الافتكاكات',
  totaltackles: 'الافتكاكات',
  interceptions: 'الاعتراضات',
  clearances: 'التشتيت',
  'goal assists': 'التمريرات الحاسمة',
  goalassists: 'التمريرات الحاسمة',
  'hit woodwork': 'في العارضة أو القائم',
  'big chances': 'الفرص المحققة',
  'expected goals': 'الأهداف المتوقعة (xG)',
  xg: 'الأهداف المتوقعة (xG)',
  'free kicks': 'الركلات الحرة',
  'throw-ins': 'رميات التماس',
};

export function translateMatchStatLabelToArabic(
  name?: string | null,
  label?: string | null
): string {
  const candidates = [label, name].filter((v): v is string => Boolean(v && v.trim()));
  for (const c of candidates) {
    const key = c.trim().toLowerCase();
    if (MATCH_STAT_LABEL_AR_MAP[key]) return MATCH_STAT_LABEL_AR_MAP[key];
    const compact = key.replace(/[^a-z0-9]/g, '');
    if (MATCH_STAT_LABEL_AR_MAP[compact]) return MATCH_STAT_LABEL_AR_MAP[compact];
  }
  return candidates[0] || 'إحصائية';
}

/**
 * Translate ESPN English match commentary / key events into natural Arabic
 * while preserving team & player names cleanly.
 */
export function translateMatchEventToArabic(
  event: Pick<
    MatchTimelineEvent,
    'text' | 'alternativeText' | 'type' | 'scoringPlay' | 'ownGoal' | 'redCard' | 'yellowCard' | 'substitution' | 'penaltyKick' | 'team'
  >
): string {
  const raw = (event.text || event.alternativeText || event.type?.text || '').trim();
  if (!raw) return 'حدث في المباراة';

  // If already contains Arabic characters, return as-is
  if (/[\u0600-\u06FF]/.test(raw)) {
    return raw;
  }

  let ar = raw;

  // Common whole-sentence match milestones
  if (/^first half begins\.?$/i.test(ar)) return 'انطلاق الشوط الأول من المباراة.';
  if (/^second half begins/i.test(ar)) {
    return ar.replace(/^second half begins/i, 'انطلاق الشوط الثاني').replace(/\.$/, '') + '.';
  }
  if (/^first half ends/i.test(ar)) {
    return ar.replace(/^first half ends,?/i, 'نهاية الشوط الأول:').replace(/\.$/, '') + '.';
  }
  if (/^second half ends/i.test(ar)) {
    return ar.replace(/^second half ends,?/i, 'نهاية الشوط الثاني:').replace(/\.$/, '') + '.';
  }
  if (/^match ends/i.test(ar)) {
    return ar.replace(/^match ends,?/i, 'نهاية المباراة:').replace(/\.$/, '') + '.';
  }
  if (/^delay over\.?$/i.test(ar)) return 'استئناف اللعب بعد التوقف.';

  // Structured Substitution pattern: "Substitution, Team. Player A replaces Player B."
  const subMatch = ar.match(/^Substitution,\s*([^.]+)\.\s*(.+?)\s+replaces\s+(.+?)(?:\s+because of an injury)?\.?$/i);
  if (subMatch) {
    const [, team, playerIn, playerOut] = subMatch;
    const injuryNote = /because of an injury/i.test(ar) ? ' بسبب الإصابة' : '';
    return `تبديل في صفوف ${team.trim()}: دخول ${playerIn.trim()} وخروج ${playerOut.trim()}${injuryNote}.`;
  }

  // Structured Yellow Card pattern
  const yellowMatch = ar.match(/^(.+?)\s+is shown the yellow card(?:\s+for\s+(.+?))?\.?$/i);
  if (yellowMatch) {
    const [, player, reason] = yellowMatch;
    const reasonAr = reason
      ? ` بسبب ${translateFootballPhraseAr(reason)}`
      : '';
    return `بطاقة صفراء للاعب ${player.trim()}${reasonAr}.`;
  }

  // Structured Second Yellow / Red Card pattern
  const secondYellowMatch = ar.match(/^Second yellow card to\s+(.+?)(?:\s+for\s+(.+?))?\.?$/i);
  if (secondYellowMatch) {
    const [, player, reason] = secondYellowMatch;
    const reasonAr = reason ? ` بسبب ${translateFootballPhraseAr(reason)}` : '';
    return `بطاقة صفراء ثانية وطرد للاعب ${player.trim()}${reasonAr}.`;
  }

  const redMatch = ar.match(/^(.+?)\s+is shown the red card(?:\s+for\s+(.+?))?\.?$/i);
  if (redMatch) {
    const [, player, reason] = redMatch;
    const reasonAr = reason ? ` بسبب ${translateFootballPhraseAr(reason)}` : '';
    return `بطاقة حمراء (طرد) للاعب ${player.trim()}${reasonAr}.`;
  }

  // General phrase-by-phrase Arabic translation for goals, shots, penalties, VAR, fouls, etc.
  ar = translateFootballPhraseAr(ar);
  return ar;
}

function translateFootballPhraseAr(input: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bGoal!\s*/gi, 'هدف! '],
    [/\bOwn Goal by\b/gi, 'هدف ذاتي سجّله'],
    [/\bPenalty saved!\b/gi, 'تصدٍ لركلة جزاء!'],
    [/\bPenalty missed!\b/gi, 'إهدار ركلة جزاء!'],
    [/\bPenalty conceded by\b/gi, 'ركلة جزاء احتُسبت على'],
    [/\bPenalty\b/gi, 'ركلة جزاء'],
    [/\bconverts the penalty with a\b/gi, 'ينفّذ ركلة الجزاء بنجاح بـ'],
    [/\bconverts the penalty\b/gi, 'يسجّل ركلة الجزاء بنجاح'],
    [/\bVAR Decision:\s*/gi, 'قرار تقنية الفيديو (VAR): '],
    [/\bGoal Confirmed\b/gi, 'تأكيد الهدف'],
    [/\bNo Goal\b/gi, 'إلغاء الهدف'],
    [/\bNo Penalty\b/gi, 'لا توجد ركلة جزاء'],
    [/\bCard Upgrade\b/gi, 'تعديل البطاقة'],
    [/\bAssisted by\b/gi, 'بتمريرة حاسمة من'],
    [/\bwith a cross\b/gi, 'بعرضية متقنة'],
    [/\bwith a through ball\b/gi, 'بتمريرة بينية'],
    [/\bfollowing a corner\b/gi, 'إثر ركلة ركنية'],
    [/\bfollowing a set piece situation\b/gi, 'إثر كرة ثابتة'],
    [/\bfollowing a fast break\b/gi, 'إثر هجمة مرتدة سريعة'],
    [/\bright footed shot\b/gi, 'تسديدة بالقدم اليمنى'],
    [/\bleft footed shot\b/gi, 'تسديدة بالقدم اليسرى'],
    [/\bheader\b/gi, 'كرة رأسية'],
    [/\bfrom the centre of the box\b/gi, 'من وسط منطقة الجزاء'],
    [/\bfrom the center of the box\b/gi, 'من وسط منطقة الجزاء'],
    [/\bfrom the left side of the box\b/gi, 'من الجهة اليسرى لمنطقة الجزاء'],
    [/\bfrom the right side of the box\b/gi, 'من الجهة اليمنى لمنطقة الجزاء'],
    [/\bfrom outside the box\b/gi, 'من خارج منطقة الجزاء'],
    [/\bfrom very close range\b/gi, 'من مسافة قريبة جداً'],
    [/\bfrom a free kick\b/gi, 'من ركلة حرة مباشرة'],
    [/\bto the bottom left corner\b/gi, 'في الزاوية اليسرى السفلية'],
    [/\bto the bottom right corner\b/gi, 'في الزاوية اليمنى السفلية'],
    [/\bto the top left corner\b/gi, 'في الزاوية اليسرى العلوية'],
    [/\bto the top right corner\b/gi, 'في الزاوية اليمنى العلوية'],
    [/\bto the high centre of the goal\b/gi, 'في منتصف المرمى العالي'],
    [/\bto the centre of the goal\b/gi, 'في منتصف المرمى'],
    [/\bto the center of the goal\b/gi, 'في منتصف المرمى'],
    [/\bin the bottom left corner\b/gi, 'في الزاوية اليسرى السفلية'],
    [/\bin the bottom right corner\b/gi, 'في الزاوية اليمنى السفلية'],
    [/\bin the top left corner\b/gi, 'في الزاوية اليسرى العلوية'],
    [/\bin the top right corner\b/gi, 'في الزاوية اليمنى العلوية'],
    [/\bAttempt saved\.\s*/gi, 'محاولة متصدى لها: '],
    [/\bAttempt missed\.\s*/gi, 'محاولة ضائعة: '],
    [/\bAttempt blocked\.\s*/gi, 'محاولة مصدودة: '],
    [/\bis saved\b/gi, 'تصدّى لها الحارس'],
    [/\bis blocked\b/gi, 'اصطدمت بالدفاع'],
    [/\bmisses to the left\b/gi, 'مرّت بجانب القائم الأيسر'],
    [/\bmisses to the right\b/gi, 'مرّت بجانب القائم الأيمن'],
    [/\bis too high\b/gi, 'علت العارضة'],
    [/\bhits the bar\b/gi, 'ارتطمت بالعارضة'],
    [/\bhits the left post\b/gi, 'ارتطمت بالقائم الأيسر'],
    [/\bhits the right post\b/gi, 'ارتطمت بالقائم الأيمن'],
    [/\bCorner,\s*/gi, 'ركلة ركنية لصالح '],
    [/\bConceded by\b/gi, 'تسبب بها'],
    [/\bOffside,\s*/gi, 'تسلل على '],
    [/\bFoul by\b/gi, 'خطأ من'],
    [/\bwins a free kick in the attacking half\b/gi, 'يحصل على ركلة حرة في نصف الملعب الهجومي'],
    [/\bwins a free kick in the defensive half\b/gi, 'يحصل على ركلة حرة في نصف الملعب الدفاعي'],
    [/\bwins a free kick on the left wing\b/gi, 'يحصل على ركلة حرة على الجناح الأيسر'],
    [/\bwins a free kick on the right wing\b/gi, 'يحصل على ركلة حرة على الجناح الأيمن'],
    [/\bDelay in match because of an injury\b/gi, 'توقف اللعب بسبب إصابة'],
    [/\bDelay in match\b/gi, 'توقف مؤقت في المباراة'],
    [/\bSubstitution,\s*/gi, 'تبديل لصالح '],
    [/\breplaces\b/gi, 'يدخل بدلاً من'],
    [/\ba bad foul\b/gi, 'تدخل عنيف'],
    [/\bviolent conduct\b/gi, 'سلوك عنيف'],
    [/\bhandball\b/gi, 'لمسة يد'],
    [/\bunsporting behaviour\b/gi, 'سلوك غير رياضي'],
    [/\bexcessive celebration\b/gi, 'احتفال مبالغ فيه'],
    [/\btime wasting\b/gi, 'إضاعة الوقت'],
    [/\bdissent\b/gi, 'الاعتراض على الحكم'],
    [/\bserious foul play\b/gi, 'لعب خطير'],
    [/\bsecond yellow card\b/gi, 'بطاقة صفراء ثانية'],
    [/\byellow card\b/gi, 'بطاقة صفراء'],
    [/\bred card\b/gi, 'بطاقة حمراء'],
  ];

  let out = input;
  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export interface UserPredictionPartition<T> {
  selectedPending: T[];
  won: T[];
  lost: T[];
}

const WINNING_SCORING_TYPES = new Set([
  'exactScore',
  'correctWinner',
  'correctDraw',
  'goalDiff',
  'outcome',
  'championHit',
]);

export function isWinningUserPrediction(
  prediction: Pick<UserMatchPrediction, 'settled' | 'awardedPoints' | 'scoringType'>
): boolean {
  if (!prediction.settled) return false;
  if (typeof prediction.awardedPoints === 'number' && prediction.awardedPoints > 0) {
    return true;
  }
  return WINNING_SCORING_TYPES.has(prediction.scoringType);
}

function resolvePredictionSortTimestamp(
  prediction: Pick<UserMatchPrediction, 'settledAt' | 'updatedAt' | 'lockAtMillis'>
): number {
  const iso = prediction.settledAt || prediction.updatedAt;
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.isFinite(prediction.lockAtMillis) ? prediction.lockAtMillis : 0;
}

export function partitionUserPredictions<
  T extends Pick<
    UserMatchPrediction,
    'settled' | 'awardedPoints' | 'scoringType' | 'lockAtMillis' | 'settledAt' | 'updatedAt'
  >,
>(predictions: ReadonlyArray<T>): UserPredictionPartition<T> {
  const selectedPending: T[] = [];
  const won: T[] = [];
  const lost: T[] = [];

  for (const pred of predictions) {
    if (!pred.settled) {
      selectedPending.push(pred);
    } else if (isWinningUserPrediction(pred)) {
      won.push(pred);
    } else {
      lost.push(pred);
    }
  }

  // Pending predictions: upcoming/nearest kickoff first; settled: most recent first
  selectedPending.sort((a, b) => {
    const ta = Number.isFinite(a.lockAtMillis) && a.lockAtMillis > 0 ? a.lockAtMillis : Number.MAX_SAFE_INTEGER;
    const tb = Number.isFinite(b.lockAtMillis) && b.lockAtMillis > 0 ? b.lockAtMillis : Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });

  won.sort((a, b) => resolvePredictionSortTimestamp(b) - resolvePredictionSortTimestamp(a));
  lost.sort((a, b) => resolvePredictionSortTimestamp(b) - resolvePredictionSortTimestamp(a));

  return { selectedPending, won, lost };
}

