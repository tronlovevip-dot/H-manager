import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { tryFetchNitroJsonApi } from '../utils/nitroApiTransport';
import { auth, db } from './firebaseClient';

export interface FootballLeagueItem {
  id: string;
  slug: string;
  name: string;
  abbreviation: string;
  country: string;
  kind: string;
  sort_order?: number;
  logo?: string;
}

export interface FootballTeamSummary {
  id: string;
  name: string;
  abbreviation: string;
  logo: string;
}

export interface FootballMatchItem {
  id: string;
  leagueSlug: string;
  name: string;
  shortName: string;
  date: string | null;
  lockAt: string | null;
  lockAtMillis: number | null;
  state: string;
  completed: boolean;
  statusDetail: string;
  clock: string;
  homeTeam: FootballTeamSummary;
  awayTeam: FootballTeamSummary;
  homeScore: number | null;
  awayScore: number | null;
  venueName?: string;
}

export interface FootballStandingEntry {
  rank: number;
  team: {
    id: string;
    name: string;
    displayName: string;
    abbreviation: string;
    logo: string;
  };
  played: string;
  wins: string;
  draws: string;
  losses: string;
  goalsFor: string;
  goalsAgainst: string;
  goalDiff: string;
  points: string;
  note: string | null;
}

export interface FootballStandingGroup {
  id: string;
  name: string;
  abbreviation: string;
  season: number;
  entries: FootballStandingEntry[];
}

export interface UserMatchPrediction {
  id: string;
  userId?: string;
  eventId: string;
  leagueSlug: string;
  predictionKind: 'match' | 'champion';
  predictedHome: number;
  predictedAway: number;
  homeTeamName: string;
  awayTeamName: string;
  lockAt: string | null;
  lockAtMillis: number;
  settled: boolean;
  awardedPoints: number;
  scoringType: string;
  actualHome: number | null;
  actualAway: number | null;
  settledAt?: string | null;
  updatedAt?: string | null;
}

export interface UserFootballProfile {
  userId: string;
  displayName: string;
  totalPoints: number;
  exactCount: number;
  goalDiffCount: number;
  outcomeCount: number;
  wrongCount: number;
  settledCount: number;
  lastSettledEventId?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  totalPoints: number;
  exactCount: number;
  goalDiffCount: number;
  outcomeCount: number;
  settledCount: number;
}

export interface PointsLedgerEntry {
  id: string;
  userId: string;
  predictionId: string;
  eventId: string;
  leagueSlug: string;
  pointsDelta: number;
  previousTotalPoints: number;
  newTotalPoints: number;
  scoringType: string;
  predictedHome: number;
  predictedAway: number;
  actualHome: number;
  actualAway: number;
  source: string;
  createdAtIso: string | null;
}

const DEFAULT_LEAGUE_LIST: FootballLeagueItem[] = [
  { id: 'eng.1', slug: 'eng.1', name: 'Premier League', abbreviation: 'EPL', country: 'England', kind: 'club', sort_order: 1 },
  { id: 'esp.1', slug: 'esp.1', name: 'LaLiga', abbreviation: 'LALIGA', country: 'Spain', kind: 'club', sort_order: 2 },
  { id: 'uefa.champions', slug: 'uefa.champions', name: 'UEFA Champions League', abbreviation: 'UCL', country: 'Europe', kind: 'international', sort_order: 3 },
  { id: 'ita.1', slug: 'ita.1', name: 'Serie A', abbreviation: 'SERIE A', country: 'Italy', kind: 'club', sort_order: 4 },
  { id: 'ger.1', slug: 'ger.1', name: 'Bundesliga', abbreviation: 'BUN', country: 'Germany', kind: 'club', sort_order: 5 },
  { id: 'fra.1', slug: 'fra.1', name: 'Ligue 1', abbreviation: 'L1', country: 'France', kind: 'club', sort_order: 6 },
  { id: 'ksa.1', slug: 'ksa.1', name: 'Saudi Pro League', abbreviation: 'SPL', country: 'Saudi Arabia', kind: 'club', sort_order: 7 },
];

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without token if refresh fails
    }
  }
  return headers;
}

function toIsoStringMaybe(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export async function fetchFootballLeagues(): Promise<{
  leagues: FootballLeagueItem[];
  source: string;
}> {
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    source?: string;
    leagues?: FootballLeagueItem[];
  }>('/api/football/leagues?kind=all', { method: 'GET', headers });

  if (res.available && res.ok && Array.isArray(res.data.leagues) && res.data.leagues.length > 0) {
    return {
      leagues: res.data.leagues,
      source: res.data.source || 'server',
    };
  }

  // Direct Firestore read-only cache fallback (never calls ESPN directly from browser!)
  if (auth.currentUser) {
    try {
      const snap = await getDoc(doc(db, 'football_cache', 'leagues_index'));
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.leagues) && data.leagues.length > 0) {
          return {
            leagues: data.leagues as FootballLeagueItem[],
            source: 'firestore_cache',
          };
        }
      }
    } catch {
      // Fall back to static catalog list below
    }
  }

  return {
    leagues: DEFAULT_LEAGUE_LIST,
    source: 'fallback_catalog',
  };
}

export async function fetchLeagueScoreboard(slug: string): Promise<{
  events: FootballMatchItem[];
  updatedAt: string | null;
  error?: string;
}> {
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    events?: FootballMatchItem[];
    updatedAt?: string;
    error?: string;
  }>(`/api/football/scoreboard/${encodeURIComponent(slug)}`, {
    method: 'GET',
    headers,
  });

  if (res.available && res.ok && Array.isArray(res.data.events)) {
    return {
      events: res.data.events,
      updatedAt: res.data.updatedAt || null,
    };
  }

  if (auth.currentUser) {
    try {
      const snap = await getDoc(doc(db, 'football_cache', `scoreboard_${slug}`));
      if (snap.exists()) {
        const data = snap.data();
        return {
          events: Array.isArray(data.events) ? (data.events as FootballMatchItem[]) : [],
          updatedAt: toIsoStringMaybe(data.updatedAt),
        };
      }
    } catch {
      // Ignore fallback read error
    }
  }

  return {
    events: [],
    updatedAt: null,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تحميل مباريات هذه البطولة حالياً. حاول التحديث بعد لحظات.',
  };
}

export async function fetchLeagueStandings(slug: string): Promise<{
  groups: FootballStandingGroup[];
  season: number | null;
  error?: string;
}> {
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    groups?: FootballStandingGroup[];
    season?: number;
    error?: string;
  }>(`/api/football/standings/${encodeURIComponent(slug)}`, {
    method: 'GET',
    headers,
  });

  if (res.available && res.ok && Array.isArray(res.data.groups)) {
    return {
      groups: res.data.groups,
      season: typeof res.data.season === 'number' ? res.data.season : null,
    };
  }

  if (auth.currentUser) {
    try {
      const snap = await getDoc(doc(db, 'football_cache', `standings_${slug}`));
      if (snap.exists()) {
        const data = snap.data();
        return {
          groups: Array.isArray(data.groups) ? (data.groups as FootballStandingGroup[]) : [],
          season: typeof data.season === 'number' ? data.season : null,
        };
      }
    } catch {
      // Ignore fallback error
    }
  }

  return {
    groups: [],
    season: null,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'جدول الترتيب غير متاح حالياً لهذه البطولة.',
  };
}

export async function fetchMyPredictionsAndPoints(): Promise<{
  totalPoints: number;
  profile: UserFootballProfile | null;
  predictions: UserMatchPrediction[];
}> {
  const user = auth.currentUser;
  if (!user) {
    return { totalPoints: 0, profile: null, predictions: [] };
  }

  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    totalPoints?: number;
    profile?: UserFootballProfile | null;
    predictions?: UserMatchPrediction[];
  }>('/api/predictions/me?limit=80', { method: 'GET', headers });

  if (res.available && res.ok) {
    return {
      totalPoints: Number(res.data.totalPoints || 0),
      profile: res.data.profile ?? null,
      predictions: Array.isArray(res.data.predictions) ? res.data.predictions : [],
    };
  }

  // Direct Firestore fallback for own profile + own predictions
  let profile: UserFootballProfile | null = null;
  let predictions: UserMatchPrediction[] = [];
  try {
    const profileSnap = await getDoc(doc(db, 'football_profiles', user.uid));
    if (profileSnap.exists()) {
      profile = profileSnap.data() as UserFootballProfile;
    }
  } catch {
    profile = null;
  }

  try {
    const q = query(
      collection(db, 'predictions'),
      where('userId', '==', user.uid),
      limit(80)
    );
    const snap = await getDocs(q);
    predictions = snap.docs
      .map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          userId: String(raw.userId || user.uid),
          eventId: String(raw.eventId || ''),
          leagueSlug: String(raw.leagueSlug || ''),
          predictionKind: raw.predictionKind === 'champion' ? 'champion' : 'match',
          predictedHome: Number(raw.predictedHome || 0),
          predictedAway: Number(raw.predictedAway || 0),
          homeTeamName: String(raw.homeTeamName || ''),
          awayTeamName: String(raw.awayTeamName || ''),
          lockAt: toIsoStringMaybe(raw.lockAt),
          lockAtMillis: Number(raw.lockAtMillis || 0),
          settled: Boolean(raw.settled),
          awardedPoints: Number(raw.awardedPoints || 0),
          scoringType: String(raw.scoringType || 'pending'),
          actualHome: raw.actualHome == null ? null : Number(raw.actualHome),
          actualAway: raw.actualAway == null ? null : Number(raw.actualAway),
          settledAt: toIsoStringMaybe(raw.settledAt),
          updatedAt: toIsoStringMaybe(raw.updatedAt),
        } satisfies UserMatchPrediction;
      })
      .sort((a, b) => b.lockAtMillis - a.lockAtMillis);
  } catch {
    predictions = [];
  }

  return {
    totalPoints: Number(profile?.totalPoints || 0),
    profile,
    predictions,
  };
}

export async function submitMatchPrediction(params: {
  leagueSlug: string;
  eventId: string;
  predictedHome: number;
  predictedAway: number;
}): Promise<{
  ok: boolean;
  prediction?: UserMatchPrediction;
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'يرجى تسجيل الدخول بحسابك أولاً لحفظ التوقع.' };
  }

  const headers = await buildAuthHeaders();
  headers['Content-Type'] = 'application/json';

  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    id?: string;
    leagueSlug?: string;
    eventId?: string;
    homeTeamName?: string;
    awayTeamName?: string;
    predictedHome?: number;
    predictedAway?: number;
    lockAt?: string;
    lockAtMillis?: number;
    settled?: boolean;
    awardedPoints?: number;
    error?: string;
  }>('/api/predictions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      predictionKind: 'match',
      leagueSlug: params.leagueSlug,
      eventId: params.eventId,
      predictedHome: params.predictedHome,
      predictedAway: params.predictedAway,
    }),
  });

  if (res.available && res.ok && res.data.ok) {
    return {
      ok: true,
      prediction: {
        id: res.data.id || `${user.uid}_${params.eventId}`,
        userId: user.uid,
        eventId: params.eventId,
        leagueSlug: params.leagueSlug,
        predictionKind: 'match',
        predictedHome: params.predictedHome,
        predictedAway: params.predictedAway,
        homeTeamName: res.data.homeTeamName || '',
        awayTeamName: res.data.awayTeamName || '',
        lockAt: res.data.lockAt || null,
        lockAtMillis: Number(res.data.lockAtMillis || 0),
        settled: false,
        awardedPoints: 0,
        scoringType: 'pending',
        actualHome: null,
        actualAway: null,
      },
    };
  }

  return {
    ok: false,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر الاتصال بخادم التوقعات حالياً. تحقق من الإنترنت وحاول مجدداً.',
  };
}

export async function fetchLeaderboardTop50(): Promise<{
  entries: LeaderboardEntry[];
  updatedAt: string | null;
}> {
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    entries?: LeaderboardEntry[];
    updatedAt?: string | null;
  }>('/api/predictions/leaderboard', { method: 'GET', headers });

  if (res.available && res.ok && Array.isArray(res.data.entries)) {
    return {
      entries: res.data.entries,
      updatedAt: res.data.updatedAt || null,
    };
  }

  if (auth.currentUser) {
    try {
      const snap = await getDoc(doc(db, 'football_cache', 'leaderboard_top50'));
      if (snap.exists()) {
        const data = snap.data();
        return {
          entries: Array.isArray(data.entries) ? (data.entries as LeaderboardEntry[]) : [],
          updatedAt: toIsoStringMaybe(data.updatedAt),
        };
      }
    } catch {
      // Ignore fallback read error
    }
  }

  return { entries: [], updatedAt: null };
}

export async function fetchMyPointsLedger(): Promise<PointsLedgerEntry[]> {
  const user = auth.currentUser;
  if (!user) return [];

  try {
    const q = query(
      collection(db, 'points_ledger'),
      where('userId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          userId: String(raw.userId || user.uid),
          predictionId: String(raw.predictionId || ''),
          eventId: String(raw.eventId || ''),
          leagueSlug: String(raw.leagueSlug || ''),
          pointsDelta: Number(raw.pointsDelta || 0),
          previousTotalPoints: Number(raw.previousTotalPoints || 0),
          newTotalPoints: Number(raw.newTotalPoints || 0),
          scoringType: String(raw.scoringType || 'wrong'),
          predictedHome: Number(raw.predictedHome || 0),
          predictedAway: Number(raw.predictedAway || 0),
          actualHome: Number(raw.actualHome || 0),
          actualAway: Number(raw.actualAway || 0),
          source: String(raw.source || 'espn_auto'),
          createdAtIso: toIsoStringMaybe(raw.createdAt),
        } satisfies PointsLedgerEntry;
      })
      .sort((a, b) => {
        const ta = a.createdAtIso ? new Date(a.createdAtIso).getTime() : 0;
        const tb = b.createdAtIso ? new Date(b.createdAtIso).getTime() : 0;
        return tb - ta;
      });
  } catch {
    return [];
  }
}
