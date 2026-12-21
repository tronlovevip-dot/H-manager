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
import { auth, db, OperationType } from './firebaseClient';
import {
  fetchDirectFootballScoreboard,
  fetchDirectFootballStandings,
  fetchDirectMatchDetailsSummary,
  getFallbackFootballLeagues,
} from './footballDirectFallback';
import {
  FOOTBALL_CACHE_STORAGE_PREFIX,
  FOOTBALL_TTL_LEADERBOARD_MS,
  FOOTBALL_TTL_LEAGUES_MS,
  FOOTBALL_TTL_LIVE_MATCHES_MS,
  FOOTBALL_TTL_MATCHES_MS,
  FOOTBALL_TTL_MATCH_DETAIL_MS,
  FOOTBALL_TTL_MATCH_PREDICTIONS_MS,
  FOOTBALL_TTL_STANDINGS_MS,
  clearFootballLocalCache,
  hasLiveMatchInScoreboard,
  readFootballLocalCache,
  resolveScoreboardCacheTtlMs,
  writeFootballLocalCache,
  type StorageLike,
} from '../utils/footballCacheStorage';

export {
  FOOTBALL_CACHE_STORAGE_PREFIX,
  FOOTBALL_TTL_LEADERBOARD_MS,
  FOOTBALL_TTL_LEAGUES_MS,
  FOOTBALL_TTL_LIVE_MATCHES_MS,
  FOOTBALL_TTL_MATCHES_MS,
  FOOTBALL_TTL_MATCH_DETAIL_MS,
  FOOTBALL_TTL_MATCH_PREDICTIONS_MS,
  FOOTBALL_TTL_STANDINGS_MS,
  clearFootballLocalCache,
  hasLiveMatchInScoreboard,
  readFootballLocalCache,
  resolveScoreboardCacheTtlMs,
  writeFootballLocalCache,
  type StorageLike,
};

// ====================== SHARED TYPES ======================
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
  predictionPoints?: number;
  exactCount: number;
  goalDiffCount: number;
  outcomeCount: number;
  wrongCount: number;
  settledCount: number;
  lastSettledEventId?: string;
  lastRedemptionId?: string;
  lastRedemptionPrizeId?: string;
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
  previousPredictionPoints?: number;
  newPredictionPoints?: number;
  scoringType: string;
  predictedHome: number;
  predictedAway: number;
  actualHome: number;
  actualAway: number;
  prizeId?: string;
  maskedCode?: string;
  source: string;
  createdAtIso: string | null;
}

export interface RedeemPredictionPrizeResult {
  ok: boolean;
  redemptionId?: string;
  prizeId?: string;
  prizeCode?: string;
  maskedCode?: string;
  prizeProfile?: string;
  previousPredictionPoints?: number;
  newPredictionPoints?: number;
  leaderboardPoints?: number;
  systemMessageId?: string;
  systemMessageText?: string;
  messageAr?: string;
  error?: string;
}

export type MatchPredictionTier = 'exactScore' | 'win' | 'draw' | 'wrong' | 'pending';

export interface MatchPredictionsSummaryCounts {
  total: number;
  exactCount: number;
  winCount: number;
  drawCount: number;
  lostCount: number;
  pendingCount: number;
}

export interface MatchPredictionSummaryEntry {
  displayName: string;
  predictedHome: number | null;
  predictedAway: number | null;
  status: 'pending' | 'settled';
  tier: MatchPredictionTier;
  pointsDelta: number;
  isCurrentUser?: boolean;
  hiddenUntilKickoff?: boolean;
}

export interface MatchPredictionsSummaryPayload {
  eventId: string;
  leagueSlug: string;
  lockAtMillis: number;
  settled: boolean;
  actualHome: number | null;
  actualAway: number | null;
  updatedAt: string | null;
  summary: MatchPredictionsSummaryCounts;
  entries: MatchPredictionSummaryEntry[];
  fromCache?: boolean;
  error?: string;
}

export interface MatchTimelineEvent {
  id: string;
  type?: {
    id?: string;
    text?: string;
    type?: string;
  };
  text: string;
  alternativeText?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  period?: { number?: number };
  clock?: {
    value?: number;
    displayValue?: string;
  };
  scoringPlay?: boolean;
  yellowCard?: boolean;
  redCard?: boolean;
  substitution?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  team?: {
    id?: string;
    displayName?: string;
    name?: string;
  } | null;
}

export interface MatchBoxscoreTeam {
  team?: {
    id?: string;
    displayName?: string;
    name?: string;
    logo?: string;
  };
  statistics?: Array<{
    name?: string;
    label?: string;
    displayValue?: string;
  }>;
}

export interface MatchDetailsSummary {
  keyEvents: MatchTimelineEvent[];
  commentary: Array<{
    id?: string;
    text?: string;
    time?: { displayValue?: string; value?: number };
    type?: { text?: string; type?: string };
    scoringPlay?: boolean;
  }>;
  boxscore: {
    teams?: MatchBoxscoreTeam[];
  };
  gameInfo?: {
    venue?: {
      fullName?: string;
      address?: { city?: string; country?: string };
    };
    attendance?: number;
  };
  updatedAt: string | null;
}

export type FootballDataSource =
  | 'local_cache'
  | 'firestore_cache'
  | 'server_api'
  | 'empty';

// ====================== INTERNAL HELPERS ======================

function logStructuredFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string
): void {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
    },
  };
  console.warn('[FootballFirestore] Read error:', JSON.stringify(errInfo));
}

function toIsoStringMaybe(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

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
      // Proceed without token
    }
  }
  return headers;
}

// ====================== 1. LEAGUES (TTL: 24h) ======================

export async function getFootballLeagues(options?: {
  forceRefresh?: boolean;
}): Promise<{
  leagues: FootballLeagueItem[];
  updatedAt: string | null;
  source: FootballDataSource;
  error?: string;
}> {
  const cacheKey = 'leagues_index';
  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<{
      leagues: FootballLeagueItem[];
      updatedAt: string | null;
    }>(cacheKey);
    if (cached.hit && cached.value.leagues.length > 0) {
      return {
        leagues: cached.value.leagues,
        updatedAt: cached.value.updatedAt,
        source: 'local_cache',
      };
    }
  }

  // Primary read: aggregated Firestore doc via one-time getDoc()
  if (auth.currentUser) {
    const docPath = 'football_cache/leagues_index';
    try {
      const snap = await getDoc(doc(db, 'football_cache', 'leagues_index'));
      if (snap.exists()) {
        const data = snap.data();
        const leagues = Array.isArray(data.leagues)
          ? (data.leagues as FootballLeagueItem[])
          : [];
        if (leagues.length > 0) {
          const updatedAt =
            toIsoStringMaybe(data.updatedAt) ||
            toIsoStringMaybe(data.updatedAtMillis) ||
            new Date().toISOString();
          writeFootballLocalCache(cacheKey, { leagues, updatedAt }, FOOTBALL_TTL_LEAGUES_MS);
          return { leagues, updatedAt, source: 'firestore_cache' };
        }
      }
    } catch (err) {
      logStructuredFirestoreError(err, OperationType.GET, docPath);
    }
  }

  // Secondary fallback: backend server route (never calls ESPN directly from browser)
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    leagues?: FootballLeagueItem[];
    meta?: { generatedAt?: string };
    error?: string;
  }>('/api/football/leagues?kind=all', { method: 'GET', headers });

  if (res.available && res.ok && Array.isArray(res.data.leagues) && res.data.leagues.length > 0) {
    const updatedAt = res.data.meta?.generatedAt || new Date().toISOString();
    writeFootballLocalCache(
      cacheKey,
      { leagues: res.data.leagues, updatedAt },
      FOOTBALL_TTL_LEAGUES_MS
    );
    return {
      leagues: res.data.leagues,
      updatedAt,
      source: 'server_api',
    };
  }

  if (!res.available) {
    const fallbackLeagues = getFallbackFootballLeagues();
    const updatedAt = new Date().toISOString();
    writeFootballLocalCache(
      cacheKey,
      { leagues: fallbackLeagues, updatedAt },
      FOOTBALL_TTL_LEAGUES_MS
    );
    return {
      leagues: fallbackLeagues,
      updatedAt,
      source: 'server_api',
    };
  }

  return {
    leagues: [],
    updatedAt: null,
    source: 'empty',
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تحميل قائمة البطولات حالياً. تأكد من الاتصال وحاول مجدداً.',
  };
}

// ====================== 2. SCOREBOARD / MATCHES (TTL: 5m, or 1m if live) ======================

export async function getLeagueScoreboard(
  slug: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  events: FootballMatchItem[];
  updatedAt: string | null;
  source: FootballDataSource;
  hasLive: boolean;
  error?: string;
}> {
  const cleanSlug = slug.trim().toLowerCase();
  const cacheKey = `scoreboard_${cleanSlug}`;

  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<{
      events: FootballMatchItem[];
      updatedAt: string | null;
    }>(cacheKey);
    if (cached.hit) {
      return {
        events: cached.value.events,
        updatedAt: cached.value.updatedAt,
        source: 'local_cache',
        hasLive: hasLiveMatchInScoreboard(cached.value.events),
      };
    }
  }

  // Primary read: aggregated Firestore doc via getDoc()
  if (auth.currentUser) {
    const docId = `scoreboard_${cleanSlug}`;
    const docPath = `football_cache/${docId}`;
    try {
      const snap = await getDoc(doc(db, 'football_cache', docId));
      if (snap.exists()) {
        const data = snap.data();
        const events = Array.isArray(data.events) ? (data.events as FootballMatchItem[]) : [];
        const updatedAt =
          toIsoStringMaybe(data.updatedAt) ||
          toIsoStringMaybe(data.updatedAtMillis) ||
          new Date().toISOString();
        const ttlMs = resolveScoreboardCacheTtlMs(events);
        writeFootballLocalCache(cacheKey, { events, updatedAt }, ttlMs);
        return {
          events,
          updatedAt,
          source: 'firestore_cache',
          hasLive: hasLiveMatchInScoreboard(events),
        };
      }
    } catch (err) {
      logStructuredFirestoreError(err, OperationType.GET, docPath);
    }
  }

  // Secondary fallback: backend API (if Firestore cache doc not synced yet)
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    events?: FootballMatchItem[];
    updatedAt?: string;
    error?: string;
  }>(`/api/football/scoreboard/${encodeURIComponent(cleanSlug)}`, {
    method: 'GET',
    headers,
  });

  if (res.available && res.ok && Array.isArray(res.data.events)) {
    const events = res.data.events;
    const updatedAt = res.data.updatedAt || new Date().toISOString();
    const ttlMs = resolveScoreboardCacheTtlMs(events);
    writeFootballLocalCache(cacheKey, { events, updatedAt }, ttlMs);
    return {
      events,
      updatedAt,
      source: 'server_api',
      hasLive: hasLiveMatchInScoreboard(events),
    };
  }

  if (!res.available) {
    const direct = await fetchDirectFootballScoreboard(cleanSlug);
    if (direct) {
      const ttlMs = resolveScoreboardCacheTtlMs(direct.events);
      writeFootballLocalCache(
        cacheKey,
        { events: direct.events, updatedAt: direct.updatedAt },
        ttlMs
      );
      return {
        events: direct.events,
        updatedAt: direct.updatedAt,
        source: 'server_api',
        hasLive: hasLiveMatchInScoreboard(direct.events),
      };
    }
  }

  return {
    events: [],
    updatedAt: null,
    source: 'empty',
    hasLive: false,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تحميل مباريات هذه البطولة حالياً. اضغط على «إعادة المحاولة».',
  };
}

// ====================== 3. STANDINGS (TTL: 6h) ======================

export async function getLeagueStandings(
  slug: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  groups: FootballStandingGroup[];
  season: number | null;
  updatedAt: string | null;
  source: FootballDataSource;
  error?: string;
}> {
  const cleanSlug = slug.trim().toLowerCase();
  const cacheKey = `standings_${cleanSlug}`;

  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<{
      groups: FootballStandingGroup[];
      season: number | null;
      updatedAt: string | null;
    }>(cacheKey);
    if (cached.hit) {
      return {
        groups: cached.value.groups,
        season: cached.value.season,
        updatedAt: cached.value.updatedAt,
        source: 'local_cache',
      };
    }
  }

  // Primary read: aggregated Firestore doc via getDoc()
  if (auth.currentUser) {
    const docId = `standings_${cleanSlug}`;
    const docPath = `football_cache/${docId}`;
    try {
      const snap = await getDoc(doc(db, 'football_cache', docId));
      if (snap.exists()) {
        const data = snap.data();
        const groups = Array.isArray(data.groups)
          ? (data.groups as FootballStandingGroup[])
          : [];
        const season = typeof data.season === 'number' ? data.season : null;
        const updatedAt =
          toIsoStringMaybe(data.updatedAt) ||
          toIsoStringMaybe(data.updatedAtMillis) ||
          new Date().toISOString();
        writeFootballLocalCache(cacheKey, { groups, season, updatedAt }, FOOTBALL_TTL_STANDINGS_MS);
        return {
          groups,
          season,
          updatedAt,
          source: 'firestore_cache',
        };
      }
    } catch (err) {
      logStructuredFirestoreError(err, OperationType.GET, docPath);
    }
  }

  // Secondary fallback: backend API
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    groups?: FootballStandingGroup[];
    season?: number;
    updatedAt?: string;
    error?: string;
  }>(`/api/football/standings/${encodeURIComponent(cleanSlug)}`, {
    method: 'GET',
    headers,
  });

  if (res.available && res.ok && Array.isArray(res.data.groups)) {
    const groups = res.data.groups;
    const season = typeof res.data.season === 'number' ? res.data.season : null;
    const updatedAt = res.data.updatedAt || new Date().toISOString();
    writeFootballLocalCache(cacheKey, { groups, season, updatedAt }, FOOTBALL_TTL_STANDINGS_MS);
    return {
      groups,
      season,
      updatedAt,
      source: 'server_api',
    };
  }

  if (!res.available) {
    const direct = await fetchDirectFootballStandings(cleanSlug);
    if (direct) {
      writeFootballLocalCache(
        cacheKey,
        { groups: direct.groups, season: direct.season, updatedAt: direct.updatedAt },
        FOOTBALL_TTL_STANDINGS_MS
      );
      return {
        groups: direct.groups,
        season: direct.season,
        updatedAt: direct.updatedAt,
        source: 'server_api',
      };
    }
  }

  return {
    groups: [],
    season: null,
    updatedAt: null,
    source: 'empty',
    error:
      res.available && res.data.error
        ? res.data.error
        : 'جدول الترتيب غير متاح حالياً لهذه البطولة.',
  };
}

// ====================== 4. LEADERBOARD TOP 50 (TTL: 5m, getDoc) ======================

export async function getLeaderboardTop50(options?: {
  forceRefresh?: boolean;
}): Promise<{
  entries: LeaderboardEntry[];
  updatedAt: string | null;
  source: FootballDataSource;
  error?: string;
}> {
  const cacheKey = 'leaderboard_top50';
  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<{
      entries: LeaderboardEntry[];
      updatedAt: string | null;
    }>(cacheKey);
    if (cached.hit) {
      return {
        entries: cached.value.entries,
        updatedAt: cached.value.updatedAt,
        source: 'local_cache',
      };
    }
  }

  if (auth.currentUser) {
    const docPath = 'football_cache/leaderboard_top50';
    try {
      const snap = await getDoc(doc(db, 'football_cache', 'leaderboard_top50'));
      if (snap.exists()) {
        const data = snap.data();
        const entries = Array.isArray(data.entries)
          ? (data.entries as LeaderboardEntry[])
          : [];
        const updatedAt =
          toIsoStringMaybe(data.updatedAt) ||
          toIsoStringMaybe(data.updatedAtMillis) ||
          null;
        writeFootballLocalCache(cacheKey, { entries, updatedAt }, FOOTBALL_TTL_LEADERBOARD_MS);
        return { entries, updatedAt, source: 'firestore_cache' };
      }
    } catch (err) {
      logStructuredFirestoreError(err, OperationType.GET, docPath);
    }
  }

  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    entries?: LeaderboardEntry[];
    updatedAt?: string | null;
    error?: string;
  }>('/api/predictions/leaderboard', { method: 'GET', headers });

  if (res.available && res.ok && Array.isArray(res.data.entries)) {
    const updatedAt = res.data.updatedAt || null;
    writeFootballLocalCache(
      cacheKey,
      { entries: res.data.entries, updatedAt },
      FOOTBALL_TTL_LEADERBOARD_MS
    );
    return {
      entries: res.data.entries,
      updatedAt,
      source: 'server_api',
    };
  }

  return {
    entries: [],
    updatedAt: null,
    source: 'empty',
    error: res.available && res.data.error ? res.data.error : undefined,
  };
}

// ====================== 5. USER PREDICTIONS, PROFILE & POINTS LEDGER ======================

export async function getMyPredictionsAndProfile(): Promise<{
  totalPoints: number;
  leaderboardPoints: number;
  predictionPoints: number;
  nitroPoints: number | null;
  profile: UserFootballProfile | null;
  predictions: UserMatchPrediction[];
}> {
  const user = auth.currentUser;
  if (!user) {
    return {
      totalPoints: 0,
      leaderboardPoints: 0,
      predictionPoints: 0,
      nitroPoints: null,
      profile: null,
      predictions: [],
    };
  }

  let profile: UserFootballProfile | null = null;
  let nitroPoints: number | null = null;
  let predictions: UserMatchPrediction[] = [];
  let firestoreReadSucceeded = false;

  try {
    const [profileSnap, userSnap] = await Promise.all([
      getDoc(doc(db, 'football_profiles', user.uid)),
      getDoc(doc(db, 'users', user.uid)),
    ]);
    if (profileSnap.exists()) {
      profile = profileSnap.data() as UserFootballProfile;
    }
    if (userSnap.exists()) {
      const rawUser = userSnap.data() as Record<string, unknown>;
      if (typeof rawUser.remaining_game_attempts === 'number') {
        nitroPoints = Math.max(0, Math.floor(rawUser.remaining_game_attempts));
      }
    }
    firestoreReadSucceeded = true;
  } catch (err) {
    logStructuredFirestoreError(err, OperationType.GET, `football_profiles/${user.uid}`);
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
    firestoreReadSucceeded = true;
  } catch (err) {
    logStructuredFirestoreError(err, OperationType.LIST, 'predictions');
  }

  if (firestoreReadSucceeded) {
    const leaderboardPoints = Number(profile?.totalPoints || 0);
    const predictionPoints =
      typeof profile?.predictionPoints === 'number'
        ? Math.max(0, Math.floor(profile.predictionPoints))
        : leaderboardPoints;
    return {
      totalPoints: leaderboardPoints,
      leaderboardPoints,
      predictionPoints,
      nitroPoints,
      profile,
      predictions,
    };
  }

  // Fallback to server API if direct Firestore client read failed
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    totalPoints?: number;
    leaderboardPoints?: number;
    predictionPoints?: number;
    nitroPoints?: number | null;
    profile?: UserFootballProfile | null;
    predictions?: UserMatchPrediction[];
  }>('/api/predictions/me?limit=80', { method: 'GET', headers });

  if (res.available && res.ok) {
    const leaderboardPoints = Number(res.data.leaderboardPoints ?? res.data.totalPoints ?? 0);
    const predictionPoints = Number(res.data.predictionPoints ?? leaderboardPoints);
    return {
      totalPoints: leaderboardPoints,
      leaderboardPoints,
      predictionPoints,
      nitroPoints:
        typeof res.data.nitroPoints === 'number' ? Math.max(0, Math.floor(res.data.nitroPoints)) : null,
      profile: res.data.profile ?? null,
      predictions: Array.isArray(res.data.predictions) ? res.data.predictions : [],
    };
  }

  return {
    totalPoints: 0,
    leaderboardPoints: 0,
    predictionPoints: 0,
    nitroPoints: null,
    profile: null,
    predictions: [],
  };
}

export async function getMyPointsLedger(): Promise<{
  entries: PointsLedgerEntry[];
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user) return { entries: [] };

  try {
    const q = query(
      collection(db, 'points_ledger'),
      where('userId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const entries = snap.docs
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
          previousPredictionPoints:
            typeof raw.previousPredictionPoints === 'number'
              ? raw.previousPredictionPoints
              : undefined,
          newPredictionPoints:
            typeof raw.newPredictionPoints === 'number' ? raw.newPredictionPoints : undefined,
          scoringType: String(raw.scoringType || 'wrong'),
          predictedHome: Number(raw.predictedHome || 0),
          predictedAway: Number(raw.predictedAway || 0),
          actualHome: Number(raw.actualHome || 0),
          actualAway: Number(raw.actualAway || 0),
          prizeId: typeof raw.prizeId === 'string' ? raw.prizeId : undefined,
          maskedCode: typeof raw.maskedCode === 'string' ? raw.maskedCode : undefined,
          source: String(raw.source || 'espn_auto'),
          createdAtIso: toIsoStringMaybe(raw.createdAt),
        } satisfies PointsLedgerEntry;
      })
      .sort((a, b) => {
        const ta = a.createdAtIso ? new Date(a.createdAtIso).getTime() : 0;
        const tb = b.createdAtIso ? new Date(b.createdAtIso).getTime() : 0;
        return tb - ta;
      });
    return { entries };
  } catch (err) {
    logStructuredFirestoreError(err, OperationType.LIST, 'points_ledger');
    return {
      entries: [],
      error: 'تعذر تحميل سجل النقاط حالياً.',
    };
  }
}

// ====================== 6. SAVE PREDICTION & MATCH DETAILS ======================

export async function submitMatchPrediction(params: {
  leagueSlug: string;
  eventId: string;
  predictedHome: number;
  predictedAway: number;
}): Promise<{
  ok: boolean;
  prediction?: UserMatchPrediction;
  entryFeeCharged?: number;
  nitroPoints?: number;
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
    entryFeeCharged?: number;
    nitroPoints?: number;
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
    clearFootballLocalCache(`match_predictions_${params.eventId}`);
    return {
      ok: true,
      entryFeeCharged:
        typeof res.data.entryFeeCharged === 'number' ? res.data.entryFeeCharged : 0,
      nitroPoints:
        typeof res.data.nitroPoints === 'number' ? res.data.nitroPoints : undefined,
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

export async function redeemPredictionPrize(): Promise<RedeemPredictionPrizeResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'يرجى تسجيل الدخول بحسابك أولاً لاستبدال الجائزة.' };
  }

  const headers = await buildAuthHeaders();
  headers['Content-Type'] = 'application/json';

  const res = await tryFetchNitroJsonApi<RedeemPredictionPrizeResult>(
    '/api/predictions/redeem-prize',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    }
  );

  if (res.available && res.ok && res.data.ok) {
    return res.data;
  }

  return {
    ok: false,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تنفيذ استبدال الجائزة حالياً. تحقق من الاتصال وحاول مجدداً.',
  };
}

export async function getMatchDetailsSummary(
  slug: string,
  eventId: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  summary: MatchDetailsSummary | null;
  error?: string;
}> {
  const cleanSlug = slug.trim().toLowerCase();
  const cleanEventId = eventId.trim();
  const cacheKey = `match_detail_${cleanSlug}_${cleanEventId}`;

  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<MatchDetailsSummary>(cacheKey);
    if (cached.hit) {
      return { summary: cached.value };
    }
  }

  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<{
    ok?: boolean;
    summary?: MatchDetailsSummary;
    error?: string;
  }>(
    `/api/football/match/${encodeURIComponent(cleanSlug)}/${encodeURIComponent(cleanEventId)}`,
    { method: 'GET', headers }
  );

  if (res.available && res.ok && res.data.summary) {
    writeFootballLocalCache(cacheKey, res.data.summary, FOOTBALL_TTL_MATCH_DETAIL_MS);
    return { summary: res.data.summary };
  }

  if (!res.available) {
    const directSummary = await fetchDirectMatchDetailsSummary(cleanSlug, cleanEventId);
    if (directSummary) {
      writeFootballLocalCache(cacheKey, directSummary, FOOTBALL_TTL_MATCH_DETAIL_MS);
      return { summary: directSummary };
    }
  }

  return {
    summary: null,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تحميل تفاصيل وأحداث المباراة حالياً. حاول مجدداً.',
  };
}

async function computeLocalMatchEntryKey(eventId: string, uid: string): Promise<string | null> {
  if (!uid || typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const bytes = new TextEncoder().encode(`nitro_pred_entry:${eventId}:${uid}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 12);
  } catch {
    return null;
  }
}

function createEmptyMatchPredictionsPayload(eventId: string): MatchPredictionsSummaryPayload {
  return {
    eventId,
    leagueSlug: '',
    lockAtMillis: 0,
    settled: false,
    actualHome: null,
    actualAway: null,
    updatedAt: null,
    summary: {
      total: 0,
      exactCount: 0,
      winCount: 0,
      drawCount: 0,
      lostCount: 0,
      pendingCount: 0,
    },
    entries: [],
  };
}

const MATCH_PRED_TIER_ORDER: Record<MatchPredictionTier, number> = {
  exactScore: 0,
  win: 1,
  draw: 2,
  pending: 3,
  wrong: 4,
};

function normalizeMatchPredictionsPayload(params: {
  eventId: string;
  raw: Record<string, unknown>;
  callerEntryKey: string | null;
  fallbackLockAtMillis?: number;
}): MatchPredictionsSummaryPayload {
  const settled = params.raw.settled === true;
  const rawLockAt =
    typeof params.raw.lockAtMillis === 'number' && params.raw.lockAtMillis > 0
      ? params.raw.lockAtMillis
      : params.fallbackLockAtMillis || 0;
  const hideScoresBeforeLock = !settled && rawLockAt > 0 && Date.now() < rawLockAt;

  const rawEntries = Array.isArray(params.raw.entries) ? params.raw.entries : [];
  const entries: MatchPredictionSummaryEntry[] = [];
  let exactCount = 0;
  let winCount = 0;
  let drawCount = 0;
  let lostCount = 0;
  let pendingCount = 0;

  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const displayName =
      typeof obj.displayName === 'string' && obj.displayName.trim()
        ? obj.displayName.trim().slice(0, 60)
        : 'مشترك نيترو';
    const rawTier = String(obj.tier || 'pending');
    const tier: MatchPredictionTier =
      rawTier === 'exactScore' ||
      rawTier === 'win' ||
      rawTier === 'draw' ||
      rawTier === 'wrong'
        ? rawTier
        : 'pending';
    const status: 'pending' | 'settled' = obj.status === 'settled' ? 'settled' : 'pending';
    const pointsDelta =
      typeof obj.pointsDelta === 'number' && Number.isFinite(obj.pointsDelta)
        ? obj.pointsDelta
        : tier === 'exactScore'
        ? 3
        : tier === 'win'
        ? 2
        : tier === 'draw'
        ? 1
        : tier === 'wrong'
        ? -1
        : 0;
    const isCurrentUser =
      obj.isCurrentUser === true ||
      Boolean(
        params.callerEntryKey &&
          typeof obj.entryKey === 'string' &&
          obj.entryKey === params.callerEntryKey
      );
    const hiddenUntilKickoff =
      obj.hiddenUntilKickoff === true || (hideScoresBeforeLock && !isCurrentUser);

    if (tier === 'exactScore') exactCount += 1;
    else if (tier === 'win') winCount += 1;
    else if (tier === 'draw') drawCount += 1;
    else if (tier === 'wrong') lostCount += 1;
    else pendingCount += 1;

    entries.push({
      displayName,
      predictedHome:
        hiddenUntilKickoff
          ? null
          : typeof obj.predictedHome === 'number' && Number.isInteger(obj.predictedHome)
          ? obj.predictedHome
          : null,
      predictedAway:
        hiddenUntilKickoff
          ? null
          : typeof obj.predictedAway === 'number' && Number.isInteger(obj.predictedAway)
          ? obj.predictedAway
          : null,
      status,
      tier,
      pointsDelta,
      isCurrentUser,
      hiddenUntilKickoff,
    });
  }

  entries.sort((a, b) => {
    const diff = (MATCH_PRED_TIER_ORDER[a.tier] ?? 9) - (MATCH_PRED_TIER_ORDER[b.tier] ?? 9);
    if (diff !== 0) return diff;
    return a.displayName.localeCompare(b.displayName, 'ar');
  });

  const updatedAtMillis = Number(params.raw.updatedAtMillis || 0);
  const updatedAt =
    typeof params.raw.updatedAt === 'string' && params.raw.updatedAt
      ? params.raw.updatedAt
      : updatedAtMillis > 0
      ? new Date(updatedAtMillis).toISOString()
      : null;

  return {
    eventId: params.eventId,
    leagueSlug: typeof params.raw.leagueSlug === 'string' ? params.raw.leagueSlug : '',
    lockAtMillis: rawLockAt,
    settled,
    actualHome: typeof params.raw.actualHome === 'number' ? params.raw.actualHome : null,
    actualAway: typeof params.raw.actualAway === 'number' ? params.raw.actualAway : null,
    updatedAt,
    summary: {
      total: entries.length,
      exactCount,
      winCount,
      drawCount,
      lostCount,
      pendingCount,
    },
    entries,
  };
}

export async function getMatchPredictionsSummary(
  eventId: string,
  options?: { forceRefresh?: boolean; lockAtMillis?: number }
): Promise<MatchPredictionsSummaryPayload> {
  const cleanEventId = eventId.trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanEventId)) {
    return {
      ...createEmptyMatchPredictionsPayload(cleanEventId),
      error: 'معرف المباراة غير صالح.',
    };
  }

  const cacheKey = `match_predictions_${cleanEventId}`;
  if (!options?.forceRefresh) {
    const cached = readFootballLocalCache<MatchPredictionsSummaryPayload>(cacheKey);
    if (cached.hit) {
      return { ...cached.value, fromCache: true };
    }
  }

  const currentUid = auth.currentUser?.uid || '';
  const callerEntryKey = await computeLocalMatchEntryKey(cleanEventId, currentUid);

  // 1. Primary read: single aggregated Firestore doc via getDoc()
  if (auth.currentUser) {
    try {
      const ref = doc(db, 'football_cache', `match_predictions_${cleanEventId}`);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const payload = normalizeMatchPredictionsPayload({
          eventId: cleanEventId,
          raw: snap.data() as Record<string, unknown>,
          callerEntryKey,
          fallbackLockAtMillis: options?.lockAtMillis,
        });
        writeFootballLocalCache(cacheKey, payload, FOOTBALL_TTL_MATCH_PREDICTIONS_MS);
        return payload;
      }
      const emptyPayload = createEmptyMatchPredictionsPayload(cleanEventId);
      writeFootballLocalCache(cacheKey, emptyPayload, FOOTBALL_TTL_MATCH_PREDICTIONS_MS);
      return emptyPayload;
    } catch (err) {
      logStructuredFirestoreError(
        err,
        OperationType.GET,
        `football_cache/match_predictions_${cleanEventId}`
      );
    }
  }

  // 2. Fallback: fast server route GET /api/football/matches/:eventId/predictions
  const headers = await buildAuthHeaders();
  const res = await tryFetchNitroJsonApi<Record<string, unknown>>(
    `/api/football/matches/${encodeURIComponent(cleanEventId)}/predictions`,
    { method: 'GET', headers }
  );

  if (res.available && res.ok) {
    const payload = normalizeMatchPredictionsPayload({
      eventId: cleanEventId,
      raw: res.data,
      callerEntryKey,
      fallbackLockAtMillis: options?.lockAtMillis,
    });
    writeFootballLocalCache(cacheKey, payload, FOOTBALL_TTL_MATCH_PREDICTIONS_MS);
    return payload;
  }

  return {
    ...createEmptyMatchPredictionsPayload(cleanEventId),
    error:
      res.available && typeof res.data.error === 'string'
        ? res.data.error
        : 'تعذر تحميل قائمة المتوقعين لهذه المباراة حالياً.',
  };
}

// ====================== 7. ADMIN ACTIONS (SYNC + SETTLE + MANUAL OVERRIDE) ======================

export interface AdminFootballSyncResult {
  ok: boolean;
  leaguesIndexed?: number;
  syncedScoreboards?: string[];
  syncedStandings?: string[];
  writtenDocsCount?: number;
  errorsCount?: number;
  syncedAt?: string;
  error?: string;
}

export async function adminSyncFootballFromEspn(options?: {
  leagueSlugs?: string[];
  includeStandings?: boolean;
  includeAllLeagues?: boolean;
}): Promise<AdminFootballSyncResult> {
  const headers = await buildAuthHeaders();
  headers['Content-Type'] = 'application/json';

  const res = await tryFetchNitroJsonApi<AdminFootballSyncResult>('/api/football/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      leagueSlugs: options?.leagueSlugs,
      includeStandings: options?.includeStandings ?? true,
      includeAllLeagues: options?.includeAllLeagues ?? false,
    }),
  });

  if (res.available && res.ok && res.data.ok) {
    clearFootballLocalCache();
    return res.data;
  }

  return {
    ok: false,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تنفيذ مزامنة المباريات من الخادم. تأكد من صلاحية الإدارة والاتصال.',
  };
}

export interface AdminSettlePredictionsResult {
  ok: boolean;
  mode?: string;
  settledPredictionsCount?: number;
  alreadySettledCount?: number;
  totalPointsDistributed?: number;
  leaderboardCount?: number;
  settledAt?: string;
  error?: string;
}

export async function adminSettleFootballPredictions(options?: {
  leagueSlugs?: string[];
  manualResult?: {
    leagueSlug: string;
    eventId: string;
    homeScore: number;
    awayScore: number;
    homeTeamName?: string;
    awayTeamName?: string;
  };
  manualChampion?: {
    leagueSlug: string;
    championTeamId: string;
    championTeamName: string;
    bonusPoints?: number;
  };
}): Promise<AdminSettlePredictionsResult> {
  const headers = await buildAuthHeaders();
  headers['Content-Type'] = 'application/json';

  const res = await tryFetchNitroJsonApi<AdminSettlePredictionsResult>(
    '/api/predictions/settle',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(options || {}),
    }
  );

  if (res.available && res.ok && res.data.ok) {
    clearFootballLocalCache('leaderboard_top50');
    clearFootballLocalCache('scoreboard_');
    clearFootballLocalCache('match_predictions_');
    return res.data;
  }

  return {
    ok: false,
    error:
      res.available && res.data.error
        ? res.data.error
        : 'تعذر تنفيذ تسوية المباريات وتوزيع النقاط حالياً.',
  };
}
