import { createHash, randomBytes } from 'node:crypto';
import {
  beginTransactionRest,
  commitRest,
  getDocRest,
  getFirestoreDocPath,
  rollbackTransactionRest,
  runQueryRest,
  toFirestoreFields,
  type AuthenticatedCaller,
} from '../firestoreRestCore';
import {
  extractCanonicalMatchInfo,
  findCatalogEntry,
  getLeagues,
  getMatchSummary,
  getScoreboard,
  getStandings,
  HIGHLIGHT_SLUGS,
  LEAGUE_CATALOG,
} from './liveFootballService.js';
import {
  buildPredictionDocId,
  calculatePredictionPoints,
  isPredictionWindowOpen,
  normalizeScoreInteger,
  PREDICTION_ENTRY_FEE,
  PREDICTION_REDEEM_THRESHOLD,
} from './predictionScoringService.js';

const FOOTBALL_CACHE_COLLECTION = 'football_cache';
const PREDICTIONS_COLLECTION = 'predictions';
const FOOTBALL_PROFILES_COLLECTION = 'football_profiles';
const POINTS_LEDGER_COLLECTION = 'points_ledger';
const GAME_PRIZE_POOL_COLLECTION = 'game_prize_pool';
const USER_MY_PRIZES_COLLECTION = 'user_my_prizes';

const CACHE_TTL_LEAGUES_MS = 10 * 60 * 1000;
const CACHE_TTL_SCOREBOARD_MS = 2 * 60 * 1000;
const CACHE_TTL_STANDINGS_MS = 15 * 60 * 1000;

const EVENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const TEAM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export interface CompactScoreboardMatch {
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
  homeTeam: {
    id: string;
    name: string;
    abbreviation: string;
    logo: string;
  };
  awayTeam: {
    id: string;
    name: string;
    abbreviation: string;
    logo: string;
  };
  homeScore: number | null;
  awayScore: number | null;
  venueName: string;
}

export interface UpsertPredictionInput {
  leagueSlug: string;
  eventId?: string;
  predictionKind?: 'match' | 'champion';
  predictedHome?: number;
  predictedAway?: number;
  championTeamId?: string;
  championTeamName?: string;
}

export interface ManualResultOverride {
  leagueSlug: string;
  eventId: string;
  homeScore: number;
  awayScore: number;
  homeTeamName?: string;
  awayTeamName?: string;
}

export interface ManualChampionOverride {
  leagueSlug: string;
  championTeamId: string;
  championTeamName: string;
  bonusPoints?: number;
}

export interface SettlePredictionsOptions {
  leagueSlugs?: string[];
  manualResult?: ManualResultOverride;
  manualChampion?: ManualChampionOverride;
}

function assertValidLeagueSlug(rawSlug: unknown): string {
  if (typeof rawSlug !== 'string') {
    throw Object.assign(new Error('رمز البطولة غير صالح.'), { status: 400 });
  }
  const slug = rawSlug.trim().toLowerCase();
  const entry = findCatalogEntry(slug);
  if (!entry) {
    throw Object.assign(new Error('البطولة المطلوبة غير مدعومة حالياً.'), { status: 404 });
  }
  return entry.slug;
}

function assertValidEventId(rawEventId: unknown): string {
  if (typeof rawEventId !== 'string') {
    throw Object.assign(new Error('معرف المباراة غير صالح.'), { status: 400 });
  }
  const eventId = rawEventId.trim();
  if (!EVENT_ID_PATTERN.test(eventId)) {
    throw Object.assign(new Error('صيغة معرف المباراة غير صالحة.'), { status: 400 });
  }
  return eventId;
}

export function buildChampionEventId(leagueSlug: string): string {
  return `champion_${leagueSlug.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

function toCompactScoreboardMatch(rawEvent: Record<string, unknown>, leagueSlug: string): CompactScoreboardMatch {
  const info = extractCanonicalMatchInfo(rawEvent, leagueSlug);
  const venue = rawEvent.venue as { displayName?: string; fullName?: string } | null | undefined;
  return {
    id: info.eventId,
    leagueSlug,
    name: info.name,
    shortName: info.shortName,
    date: info.kickoffIso,
    lockAt: info.kickoffIso,
    lockAtMillis: info.lockAtMillis,
    state: info.state,
    completed: info.completed,
    statusDetail: info.statusDetail,
    clock: info.clock,
    homeTeam: info.homeTeam,
    awayTeam: info.awayTeam,
    homeScore: info.homeScore,
    awayScore: info.awayScore,
    venueName: typeof venue?.displayName === 'string'
      ? venue.displayName
      : typeof venue?.fullName === 'string'
        ? venue.fullName
        : '',
  };
}

function toCompactStandingsPayload(
  rawStandings: Awaited<ReturnType<typeof getStandings>>,
  leagueSlug: string
): Record<string, unknown> {
  const children = Array.isArray(rawStandings?.children) ? rawStandings.children : [];
  const groups = children.map((group) => {
    const entries = Array.isArray(group?.standings?.entries)
      ? group.standings.entries.map((entry: Record<string, unknown>) => {
          const statsList = Array.isArray(entry.stats)
            ? (entry.stats as Array<{ name?: string; displayValue?: string }>)
            : [];
          const findStat = (names: string[]): string => {
            for (const n of names) {
              const found = statsList.find((s) => s.name === n);
              if (found && found.displayValue != null) return String(found.displayValue);
            }
            return '0';
          };
          const team = (entry.team || {}) as Record<string, unknown>;
          const noteObj = entry.note as { description?: string } | null | undefined;
          return {
            rank: Number(entry.rank) || 0,
            team: {
              id: String(team.id || ''),
              name: String(team.name || team.displayName || 'Team'),
              displayName: String(team.displayName || team.name || 'Team'),
              abbreviation: String(team.abbreviation || ''),
              logo: String(team.logo || ''),
            },
            played: findStat(['gamesPlayed']),
            wins: findStat(['wins']),
            draws: findStat(['ties', 'draws']),
            losses: findStat(['losses']),
            goalsFor: findStat(['pointsFor', 'goalsFor']),
            goalsAgainst: findStat(['pointsAgainst', 'goalsAgainst']),
            goalDiff: findStat(['pointDifferential', 'goalDifference']),
            points: findStat(['points']),
            note: typeof noteObj?.description === 'string' ? noteObj.description : null,
          };
        })
      : [];

    return {
      id: String(group.id || 'overall'),
      name: String(group.name || 'Standings'),
      abbreviation: String(group.abbreviation || 'Table'),
      season: Number(group?.standings?.season) || new Date().getUTCFullYear(),
      entries,
    };
  });

  return {
    docType: 'standings',
    leagueSlug,
    name: String(rawStandings?.name || leagueSlug),
    abbreviation: String(rawStandings?.abbreviation || ''),
    season: Number(rawStandings?.season) || new Date().getUTCFullYear(),
    groupsCount: groups.length,
    groups,
    updatedAtMillis: Date.now(),
  };
}

function buildFootballCacheWrite(docId: string, fields: Record<string, unknown>): Record<string, unknown> {
  return {
    update: {
      name: getFirestoreDocPath(FOOTBALL_CACHE_COLLECTION, docId),
      fields: toFirestoreFields(fields),
    },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  };
}

// ====================== FIRESTORE CACHE READS (READ-OPTIMIZED) ======================

export async function readLeaguesCachedOrLive(
  caller: AuthenticatedCaller | null,
  options: { kind?: string; availableOnly?: boolean; forceLive?: boolean } = {}
): Promise<{ source: 'firestore_cache' | 'espn_live'; data: Record<string, unknown> }> {
  const kind = typeof options.kind === 'string' && options.kind.trim() ? options.kind.trim() : 'all';
  const availableOnly = Boolean(options.availableOnly);

  if (caller && !options.forceLive) {
    try {
      const cachedDoc = await getDocRest(FOOTBALL_CACHE_COLLECTION, 'leagues_index', caller.idToken);
      const updatedAtMillis = Number(cachedDoc.data.updatedAtMillis || 0);
      if (
        cachedDoc.exists &&
        Array.isArray(cachedDoc.data.leagues) &&
        Date.now() - updatedAtMillis < CACHE_TTL_LEAGUES_MS
      ) {
        let leagues = cachedDoc.data.leagues as Array<Record<string, unknown>>;
        if (kind !== 'all') {
          leagues = leagues.filter((item) => item.kind === kind);
        }
        if (availableOnly) {
          leagues = leagues.filter((item) => {
            const cov = item.coverage as { hasData?: boolean } | undefined;
            return cov?.hasData !== false;
          });
        }
        return {
          source: 'firestore_cache',
          data: {
            meta: {
              kind,
              availableOnly,
              count: leagues.length,
              generatedAt: cachedDoc.data.updatedAt || new Date(updatedAtMillis).toISOString(),
            },
            leagues,
          },
        };
      }
    } catch {
      // Fall back cleanly to live server-cached ESPN feed
    }
  }

  const live = await getLeagues({ kind, availableOnly });
  return {
    source: 'espn_live',
    data: live as unknown as Record<string, unknown>,
  };
}

export async function readScoreboardCachedOrLive(
  caller: AuthenticatedCaller | null,
  rawSlug: string,
  dateKey = '',
  options: { forceLive?: boolean } = {}
): Promise<{ source: 'firestore_cache' | 'espn_live'; data: Record<string, unknown> }> {
  const slug = assertValidLeagueSlug(rawSlug);
  const cleanDateKey = /^\d{8}$/.test(dateKey) ? dateKey : '';

  if (caller && !cleanDateKey && !options.forceLive) {
    try {
      const docId = `scoreboard_${slug}`;
      const cachedDoc = await getDocRest(FOOTBALL_CACHE_COLLECTION, docId, caller.idToken);
      const updatedAtMillis = Number(cachedDoc.data.updatedAtMillis || 0);
      if (cachedDoc.exists && Array.isArray(cachedDoc.data.events)) {
        const now = Date.now();
        const cachedEvents = cachedDoc.data.events as Array<{
          state?: string;
          completed?: boolean;
          lockAtMillis?: number | null;
        }>;
        const hasLiveOrImminent = cachedEvents.some((ev) => {
          if (!ev || ev.completed) return false;
          if (ev.state === 'in') return true;
          if (typeof ev.lockAtMillis === 'number' && Number.isFinite(ev.lockAtMillis) && ev.lockAtMillis > 0) {
            const delta = ev.lockAtMillis - now;
            if (delta <= 5 * 60 * 1000 && delta >= -15 * 60 * 1000) return true;
          }
          return false;
        });
        const effectiveTtlMs = hasLiveOrImminent ? 45 * 1000 : CACHE_TTL_SCOREBOARD_MS;
        if (now - updatedAtMillis < effectiveTtlMs) {
          return {
            source: 'firestore_cache',
            data: {
              leagueSlug: slug,
              league: cachedDoc.data.league || null,
              eventsCount: Number(cachedDoc.data.eventsCount || cachedDoc.data.events.length),
              events: cachedDoc.data.events,
              updatedAt: cachedDoc.data.updatedAt || new Date(updatedAtMillis).toISOString(),
            },
          };
        }
      }
    } catch {
      // Fall back to live ESPN service
    }
  }

  const live = await getScoreboard(slug, cleanDateKey);
  if (!live) {
    throw Object.assign(new Error('تعذر جلب بيانات مباريات البطولة المطلوبة.'), { status: 404 });
  }
  const compactEvents = (live.events || []).map((ev: Record<string, unknown>) =>
    toCompactScoreboardMatch(ev, slug)
  );
  return {
    source: 'espn_live',
    data: {
      leagueSlug: slug,
      league: live.leagues?.[0] || null,
      eventsCount: compactEvents.length,
      events: compactEvents,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function readStandingsCachedOrLive(
  caller: AuthenticatedCaller | null,
  rawSlug: string,
  season: string | null = null,
  options: { forceLive?: boolean } = {}
): Promise<{ source: 'firestore_cache' | 'espn_live'; data: Record<string, unknown> }> {
  const slug = assertValidLeagueSlug(rawSlug);
  const cleanSeason = season && /^\d{4}$/.test(season) ? season : null;

  if (caller && !cleanSeason && !options.forceLive) {
    try {
      const docId = `standings_${slug}`;
      const cachedDoc = await getDocRest(FOOTBALL_CACHE_COLLECTION, docId, caller.idToken);
      const updatedAtMillis = Number(cachedDoc.data.updatedAtMillis || 0);
      if (
        cachedDoc.exists &&
        Array.isArray(cachedDoc.data.groups) &&
        Date.now() - updatedAtMillis < CACHE_TTL_STANDINGS_MS
      ) {
        return {
          source: 'firestore_cache',
          data: {
            leagueSlug: slug,
            name: cachedDoc.data.name || slug,
            abbreviation: cachedDoc.data.abbreviation || '',
            season: cachedDoc.data.season || new Date().getUTCFullYear(),
            groups: cachedDoc.data.groups,
            updatedAt: cachedDoc.data.updatedAt || new Date(updatedAtMillis).toISOString(),
          },
        };
      }
    } catch {
      // Fall back to live ESPN service
    }
  }

  const live = await getStandings(slug, cleanSeason);
  if (!live) {
    throw Object.assign(new Error('تعذر جلب جدول الترتيب للبطولة المطلوبة.'), { status: 404 });
  }
  const compact = toCompactStandingsPayload(live, slug);
  return {
    source: 'espn_live',
    data: {
      leagueSlug: slug,
      name: compact.name,
      abbreviation: compact.abbreviation,
      season: compact.season,
      groups: compact.groups,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function readLeaderboardTop50(
  caller: AuthenticatedCaller
): Promise<Record<string, unknown>> {
  const doc = await getDocRest(FOOTBALL_CACHE_COLLECTION, 'leaderboard_top50', caller.idToken);
  if (!doc.exists) {
    return {
      count: 0,
      entries: [],
      updatedAt: null,
    };
  }
  return {
    count: Number(doc.data.count || 0),
    entries: Array.isArray(doc.data.entries) ? doc.data.entries : [],
    updatedAt: doc.data.updatedAt || null,
  };
}

// ====================== ADMIN SYNC: ESPN -> FIRESTORE CACHE ======================

export async function syncFootballCacheToFirestore(
  adminCaller: AuthenticatedCaller,
  options: {
    leagueSlugs?: string[];
    includeStandings?: boolean;
    includeAllLeagues?: boolean;
  } = {}
): Promise<Record<string, unknown>> {
  const includeStandings = options.includeStandings !== false;
  let targetSlugs: string[];

  if (Array.isArray(options.leagueSlugs) && options.leagueSlugs.length > 0) {
    const validated = new Set<string>();
    for (const raw of options.leagueSlugs) {
      validated.add(assertValidLeagueSlug(raw));
    }
    targetSlugs = [...validated];
  } else if (options.includeAllLeagues) {
    targetSlugs = LEAGUE_CATALOG.map((l) => l.slug);
  } else {
    targetSlugs = [...HIGHLIGHT_SLUGS];
  }

  const leaguesPayload = await getLeagues({ kind: 'all', availableOnly: false });
  const compactLeagues = (leaguesPayload.leagues || []).map((l) => ({
    id: String(l.id || l.slug),
    slug: l.slug,
    name: l.name,
    abbreviation: l.abbreviation,
    country: l.country,
    kind: l.kind,
    sort_order: l.sort_order ?? 99,
    logo: l.logo || '',
    season: l.season || null,
    coverage: l.coverage || null,
  }));

  const writes: Array<Record<string, unknown>> = [
    buildFootballCacheWrite('leagues_index', {
      docType: 'leagues_index',
      count: compactLeagues.length,
      leagues: compactLeagues,
      updatedAtMillis: Date.now(),
    }),
  ];

  const syncedScoreboards: string[] = [];
  const syncedStandings: string[] = [];
  const errors: Array<{ slug: string; stage: string; message: string }> = [];

  // Process leagues in small batches of 4 to avoid flooding upstream ESPN
  const BATCH_SIZE = 4;
  for (let i = 0; i < targetSlugs.length; i += BATCH_SIZE) {
    const batch = targetSlugs.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (slug) => {
        try {
          const sb = await getScoreboard(slug, '');
          if (sb) {
            const compactEvents = (sb.events || []).map((ev: Record<string, unknown>) =>
              toCompactScoreboardMatch(ev, slug)
            );
            writes.push(
              buildFootballCacheWrite(`scoreboard_${slug}`, {
                docType: 'scoreboard',
                leagueSlug: slug,
                league: sb.leagues?.[0] || null,
                eventsCount: compactEvents.length,
                events: compactEvents,
                updatedAtMillis: Date.now(),
              })
            );
            syncedScoreboards.push(slug);
          }
        } catch (err) {
          errors.push({
            slug,
            stage: 'scoreboard',
            message: err instanceof Error ? err.message : 'Scoreboard sync failed',
          });
        }

        if (includeStandings && !slug.includes('fa') && !slug.includes('copa')) {
          try {
            const st = await getStandings(slug, null);
            if (st) {
              writes.push(
                buildFootballCacheWrite(`standings_${slug}`, toCompactStandingsPayload(st, slug))
              );
              syncedStandings.push(slug);
            }
          } catch (err) {
            errors.push({
              slug,
              stage: 'standings',
              message: err instanceof Error ? err.message : 'Standings sync failed',
            });
          }
        }
      })
    );
  }

  // Commit in chunks of 10 writes to keep REST payloads small and atomic
  const WRITE_CHUNK_SIZE = 10;
  for (let i = 0; i < writes.length; i += WRITE_CHUNK_SIZE) {
    const chunk = writes.slice(i, i + WRITE_CHUNK_SIZE);
    const result = await commitRest(chunk, adminCaller.idToken);
    if (!result.ok) {
      throw Object.assign(
        new Error(`فشل حفظ بيانات الكاش في Firestore (رمز ${result.status}).`),
        { status: 502 }
      );
    }
  }

  return {
    ok: true,
    leaguesIndexed: compactLeagues.length,
    syncedScoreboards,
    syncedStandings,
    writtenDocsCount: writes.length,
    errorsCount: errors.length,
    syncedAt: new Date().toISOString(),
  };
}

// ====================== USER PREDICTIONS (SERVER UTC LOCK) ======================

async function resolveAuthoritativeMatchForPrediction(
  caller: AuthenticatedCaller,
  leagueSlug: string,
  eventId: string
): Promise<CompactScoreboardMatch> {
  // 1. Check Firestore cache first to minimize ESPN traffic
  try {
    const cached = await getDocRest(
      FOOTBALL_CACHE_COLLECTION,
      `scoreboard_${leagueSlug}`,
      caller.idToken
    );
    if (cached.exists && Array.isArray(cached.data.events)) {
      const found = (cached.data.events as CompactScoreboardMatch[]).find(
        (ev) => String(ev.id) === eventId
      );
      if (found && typeof found.lockAtMillis === 'number' && found.lockAtMillis > 0) {
        return found;
      }
    }
  } catch {
    // Proceed to live ESPN lookup
  }

  // 2. Check live ESPN scoreboard
  const liveScoreboard = await getScoreboard(leagueSlug, '');
  if (liveScoreboard?.events?.length) {
    const foundEvent = liveScoreboard.events.find(
      (ev: Record<string, unknown>) => String(ev.id) === eventId
    );
    if (foundEvent) {
      return toCompactScoreboardMatch(foundEvent as Record<string, unknown>, leagueSlug);
    }
  }

  // 3. Fallback to ESPN match summary by eventId
  const summary = await getMatchSummary(leagueSlug, eventId);
  if (summary?.header) {
    const headerComp = summary.header.competitions?.[0] || {};
    const syntheticEvent = {
      id: eventId,
      date: headerComp.date || summary.header.date || null,
      name: summary.header.name || '',
      shortName: summary.header.shortName || '',
      status: headerComp.status || summary.header.status || {},
      competitions: [headerComp],
    };
    return toCompactScoreboardMatch(syntheticEvent, leagueSlug);
  }

  throw Object.assign(new Error('المباراة المطلوبة غير موجودة في جدول البطولة.'), { status: 404 });
}

export async function upsertUserPrediction(
  caller: AuthenticatedCaller,
  input: UpsertPredictionInput
): Promise<Record<string, unknown>> {
  const leagueSlug = assertValidLeagueSlug(input.leagueSlug);
  const kind = input.predictionKind === 'champion' ? 'champion' : 'match';
  const nowMillis = Date.now();

  if (kind === 'champion') {
    const championTeamId = typeof input.championTeamId === 'string' ? input.championTeamId.trim() : '';
    const championTeamName =
      typeof input.championTeamName === 'string' ? input.championTeamName.trim().slice(0, 100) : '';
    if (!TEAM_ID_PATTERN.test(championTeamId) || championTeamName.length < 2) {
      throw Object.assign(new Error('يرجى تحديد الفريق المرشح للفوز بالبطولة بشكل صحيح.'), {
        status: 400,
      });
    }

    // Check if champion has already been officially declared in football_cache
    const championCache = await getDocRest(
      FOOTBALL_CACHE_COLLECTION,
      `champion_${leagueSlug}`,
      caller.idToken
    );
    if (championCache.exists) {
      throw Object.assign(new Error('انتهى وقت توقع بطل هذه البطولة بعد اعتماد النتيجة.'), {
        status: 409,
      });
    }

    const eventId = buildChampionEventId(leagueSlug);
    const docId = buildPredictionDocId(caller.uid, eventId);
    const existing = await getDocRest(PREDICTIONS_COLLECTION, docId, caller.idToken);
    if (existing.exists && existing.data.settled === true) {
      throw Object.assign(new Error('تمت تسوية هذا التوقع مسبقاً ولا يمكن تعديله.'), { status: 409 });
    }

    // Default lock horizon: 365 days ahead unless overridden by admin settlement
    const lockAtMillis =
      existing.exists && typeof existing.data.lockAtMillis === 'number'
        ? existing.data.lockAtMillis
        : nowMillis + 365 * 24 * 60 * 60 * 1000;

    if (!isPredictionWindowOpen(lockAtMillis, nowMillis)) {
      throw Object.assign(new Error('انتهى الوقت المسموح لتعديل توقع البطل.'), { status: 409 });
    }

    const writeOp = existing.exists
      ? {
          update: {
            name: getFirestoreDocPath(PREDICTIONS_COLLECTION, docId),
            fields: toFirestoreFields({
              predictedChampionTeamId: championTeamId,
              predictedChampionTeamName: championTeamName,
            }),
          },
          updateMask: {
            fieldPaths: ['predictedChampionTeamId', 'predictedChampionTeamName'],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: existing.updateTime
            ? { updateTime: existing.updateTime }
            : { exists: true },
        }
      : {
          update: {
            name: getFirestoreDocPath(PREDICTIONS_COLLECTION, docId),
            fields: toFirestoreFields({
              id: docId,
              userId: caller.uid,
              eventId,
              leagueSlug,
              predictionKind: 'champion',
              predictedHome: 0,
              predictedAway: 0,
              predictedChampionTeamId: championTeamId,
              predictedChampionTeamName: championTeamName,
              homeTeamName: leagueSlug,
              awayTeamName: championTeamName,
              lockAt: new Date(lockAtMillis),
              lockAtMillis,
              settled: false,
              awardedPoints: 0,
              scoringType: 'pending',
              actualHome: null,
              actualAway: null,
              settledAt: null,
            }),
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        };

    const commit = await commitRest([writeOp], caller.idToken);
    if (!commit.ok) {
      throw Object.assign(new Error('تعذر حفظ توقع بطل البطولة حالياً. حاول مرة أخرى.'), {
        status: commit.status === 403 ? 403 : 409,
      });
    }

    return {
      ok: true,
      id: docId,
      predictionKind: 'champion',
      leagueSlug,
      eventId,
      predictedChampionTeamId: championTeamId,
      predictedChampionTeamName: championTeamName,
      lockAt: new Date(lockAtMillis).toISOString(),
      settled: false,
      awardedPoints: 0,
    };
  }

  // Standard match score prediction
  const eventId = assertValidEventId(input.eventId);
  let predictedHome: number;
  let predictedAway: number;
  try {
    predictedHome = normalizeScoreInteger(input.predictedHome, 'predictedHome');
    predictedAway = normalizeScoreInteger(input.predictedAway, 'predictedAway');
  } catch (err) {
    throw Object.assign(
      new Error(err instanceof Error ? err.message : 'نتيجة التوقع غير صالحة.'),
      { status: 400 }
    );
  }

  const matchInfo = await resolveAuthoritativeMatchForPrediction(caller, leagueSlug, eventId);
  if (!matchInfo.lockAtMillis) {
    throw Object.assign(new Error('موعد انطلاق المباراة غير محدد بعد.'), { status: 409 });
  }

  // Strict server-side UTC deadline verification (`Date.now() < lockAt`)
  if (
    matchInfo.completed ||
    matchInfo.state === 'in' ||
    matchInfo.state === 'post' ||
    !isPredictionWindowOpen(matchInfo.lockAtMillis, nowMillis)
  ) {
    throw Object.assign(
      new Error('تم إغلاق التوقعات لهذه المباراة لأن موعد انطلاقها قد حان أو بدأت بالفعل.'),
      { status: 409 }
    );
  }

  const docId = buildPredictionDocId(caller.uid, eventId);
  const matchCacheDocId = `match_predictions_${eventId}`;
  const callerEntryKey = buildMatchPredictionEntryKey(eventId, caller.uid);
  const MAX_RETRIES = 3;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const tx = await beginTransactionRest(caller.idToken);
    try {
      const [existing, userDoc, matchCacheDoc] = await Promise.all([
        getDocRest(PREDICTIONS_COLLECTION, docId, caller.idToken, tx),
        getDocRest('users', caller.uid, caller.idToken, tx),
        getDocRest(FOOTBALL_CACHE_COLLECTION, matchCacheDocId, caller.idToken, tx),
      ]);

      if (existing.exists && existing.data.settled === true) {
        await rollbackTransactionRest(tx, caller.idToken);
        throw Object.assign(new Error('تمت تسوية توقع هذه المباراة مسبقاً ولا يمكن تعديله.'), {
          status: 409,
        });
      }

      const safeDisplayName =
        (userDoc.exists &&
          typeof userDoc.data.full_name === 'string' &&
          userDoc.data.full_name.trim().slice(0, 60)) ||
        `مشترك #${caller.uid.slice(0, 6)}`;

      const cacheWriteOp = buildAtomicPendingMatchPredictionsCacheWrite({
        cacheDocId: matchCacheDocId,
        existingCacheDoc: matchCacheDoc,
        eventId,
        leagueSlug,
        lockAtMillis: matchInfo.lockAtMillis,
        entryKey: callerEntryKey,
        displayName: safeDisplayName,
        predictedHome,
        predictedAway,
      });

      if (existing.exists) {
        // Editing an already-submitted prediction before kickoff: NO additional entry fee charged.
        const writes: Array<Record<string, unknown>> = [
          {
            update: {
              name: getFirestoreDocPath(PREDICTIONS_COLLECTION, docId),
              fields: toFirestoreFields({
                predictedHome,
                predictedAway,
              }),
            },
            updateMask: {
              fieldPaths: ['predictedHome', 'predictedAway'],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: existing.updateTime
              ? { updateTime: existing.updateTime }
              : { exists: true },
          },
        ];
        if (cacheWriteOp) {
          writes.push(cacheWriteOp);
        }

        const commit = await commitRest(writes, caller.idToken, tx);
        if (commit.ok) {
          return {
            ok: true,
            id: docId,
            predictionKind: 'match',
            leagueSlug,
            eventId,
            homeTeamName: matchInfo.homeTeam.name,
            awayTeamName: matchInfo.awayTeam.name,
            predictedHome,
            predictedAway,
            lockAt: new Date(matchInfo.lockAtMillis).toISOString(),
            lockAtMillis: matchInfo.lockAtMillis,
            entryFee: typeof existing.data.entryFee === 'number' ? existing.data.entryFee : PREDICTION_ENTRY_FEE,
            entryFeeCharged: 0,
            settled: false,
            awardedPoints: 0,
          };
        }

        if ((commit.status === 409 || commit.status === 412) && attempt < MAX_RETRIES) {
          continue;
        }
        throw Object.assign(
          new Error('تعذر تحديث التوقع. تأكد من أن المباراة لم تبدأ بعد وحاول مجدداً.'),
          { status: commit.status === 403 ? 403 : 409 }
        );
      }

      // NEW match prediction: atomically verify & deduct fixed 1 نقطة نيترو entry fee
      // (refunded back if prediction wins; stays deducted if prediction fails).
      if (!userDoc.exists) {
        await rollbackTransactionRest(tx, caller.idToken);
        throw Object.assign(new Error('حساب المشترك غير مسجل بعد.'), { status: 404 });
      }

      const currentNitroPoints =
        typeof userDoc.data.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
          : 3;

      if (currentNitroPoints < PREDICTION_ENTRY_FEE) {
        await rollbackTransactionRest(tx, caller.idToken);
        throw Object.assign(
          new Error(
            `رصيدك من نقاط نيترو غير كافٍ. تحتاج إلى ${PREDICTION_ENTRY_FEE} نقطة نيترو للدخول في التوقع.`
          ),
          { status: 409 }
        );
      }

      const nextNitroPoints = currentNitroPoints - PREDICTION_ENTRY_FEE;

      const writes: Array<Record<string, unknown>> = [
        {
          update: {
            name: getFirestoreDocPath(PREDICTIONS_COLLECTION, docId),
            fields: toFirestoreFields({
              id: docId,
              userId: caller.uid,
              eventId,
              leagueSlug,
              predictionKind: 'match',
              predictedHome,
              predictedAway,
              homeTeamName: matchInfo.homeTeam.name.slice(0, 100),
              awayTeamName: matchInfo.awayTeam.name.slice(0, 100),
              lockAt: new Date(matchInfo.lockAtMillis),
              lockAtMillis: matchInfo.lockAtMillis,
              entryFee: PREDICTION_ENTRY_FEE,
              settled: false,
              awardedPoints: 0,
              scoringType: 'pending',
              actualHome: null,
              actualAway: null,
              settledAt: null,
            }),
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        },
        {
          update: {
            name: getFirestoreDocPath('users', caller.uid),
            fields: toFirestoreFields({
              remaining_game_attempts: nextNitroPoints,
            }),
          },
          updateMask: {
            fieldPaths: ['remaining_game_attempts'],
          },
          updateTransforms: [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: userDoc.updateTime
            ? { updateTime: userDoc.updateTime }
            : { exists: true },
        },
      ];
      if (cacheWriteOp) {
        writes.push(cacheWriteOp);
      }

      const commit = await commitRest(writes, caller.idToken, tx);
      if (commit.ok) {
        return {
          ok: true,
          id: docId,
          predictionKind: 'match',
          leagueSlug,
          eventId,
          homeTeamName: matchInfo.homeTeam.name,
          awayTeamName: matchInfo.awayTeam.name,
          predictedHome,
          predictedAway,
          lockAt: new Date(matchInfo.lockAtMillis).toISOString(),
          lockAtMillis: matchInfo.lockAtMillis,
          entryFee: PREDICTION_ENTRY_FEE,
          entryFeeCharged: PREDICTION_ENTRY_FEE,
          nitroPoints: nextNitroPoints,
          settled: false,
          awardedPoints: 0,
        };
      }

      if ((commit.status === 409 || commit.status === 412) && attempt < MAX_RETRIES) {
        continue;
      }

      throw Object.assign(
        new Error('تعذر حفظ التوقع. تأكد من أن المباراة لم تبدأ بعد وحاول مجدداً.'),
        { status: commit.status === 403 ? 403 : 409 }
      );
    } catch (err) {
      await rollbackTransactionRest(tx, caller.idToken);
      if ((err as { status?: number })?.status && (err as { status?: number }).status !== 409) {
        throw err;
      }
      if (attempt >= MAX_RETRIES) throw err;
      // Non-contention 409 business errors (insufficient points / settled) should not retry
      if (
        err instanceof Error &&
        (err.message.includes('غير كافٍ') || err.message.includes('تسوية'))
      ) {
        throw err;
      }
    }
  }

  throw Object.assign(new Error('تعذر حفظ التوقع حالياً. يرجى المحاولة مجدداً.'), { status: 409 });
}

export async function listUserPredictions(
  caller: AuthenticatedCaller,
  limit = 50
): Promise<Record<string, unknown>> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await runQueryRest(
    {
      from: [{ collectionId: PREDICTIONS_COLLECTION }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'userId' },
          op: 'EQUAL',
          value: { stringValue: caller.uid },
        },
      },
      limit: safeLimit,
    },
    caller.idToken
  );

  const predictions = rows
    .map((row) => ({
      id: row.docId,
      ...row.data,
    }))
    .sort((a, b) => {
      const ta = Number((a as Record<string, unknown>).lockAtMillis || 0);
      const tb = Number((b as Record<string, unknown>).lockAtMillis || 0);
      return tb - ta;
    });

  let profile: Record<string, unknown> | null = null;
  try {
    const profileDoc = await getDocRest(FOOTBALL_PROFILES_COLLECTION, caller.uid, caller.idToken);
    if (profileDoc.exists) {
      profile = profileDoc.data;
    }
  } catch {
    profile = null;
  }

  let nitroPoints: number | null = null;
  try {
    const userDoc = await getDocRest('users', caller.uid, caller.idToken);
    if (userDoc.exists && typeof userDoc.data.remaining_game_attempts === 'number') {
      nitroPoints = Math.max(0, Math.floor(userDoc.data.remaining_game_attempts));
    }
  } catch {
    nitroPoints = null;
  }

  const leaderboardPoints = Number(profile?.totalPoints || 0);
  const predictionPoints =
    typeof profile?.predictionPoints === 'number'
      ? Math.max(0, Math.floor(profile.predictionPoints))
      : leaderboardPoints;

  return {
    ok: true,
    count: predictions.length,
    totalPoints: leaderboardPoints,
    leaderboardPoints,
    predictionPoints,
    redeemThreshold: PREDICTION_REDEEM_THRESHOLD,
    nitroPoints,
    profile,
    predictions,
  };
}

// ====================== TRANSACTIONAL SETTLEMENT + LEADERBOARD ======================

async function resolveSafeUserDisplayName(
  userId: string,
  adminIdToken: string,
  existingProfileName: unknown
): Promise<string> {
  if (typeof existingProfileName === 'string' && existingProfileName.trim().length >= 2) {
    return existingProfileName.trim().slice(0, 80);
  }
  try {
    const userDoc = await getDocRest('users', userId, adminIdToken);
    if (userDoc.exists && typeof userDoc.data.full_name === 'string' && userDoc.data.full_name.trim()) {
      return userDoc.data.full_name.trim().slice(0, 80);
    }
  } catch {
    // Fallback below
  }
  return `مشترك #${userId.slice(0, 6)}`;
}

async function settleMatchPredictionInTransaction(params: {
  adminCaller: AuthenticatedCaller;
  predictionDocId: string;
  leagueSlug: string;
  eventId: string;
  actualHome: number;
  actualAway: number;
  source: 'espn_auto' | 'admin_manual_result';
}): Promise<{ status: 'settled' | 'already_settled' | 'skipped'; pointsAwarded: number; userId?: string }> {
  const MAX_RETRIES = 3;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const tx = await beginTransactionRest(params.adminCaller.idToken);
    try {
      const predDoc = await getDocRest(
        PREDICTIONS_COLLECTION,
        params.predictionDocId,
        params.adminCaller.idToken,
        tx
      );
      if (!predDoc.exists) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'skipped', pointsAwarded: 0 };
      }

      if (predDoc.data.settled === true) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'already_settled', pointsAwarded: 0 };
      }

      const userId = String(predDoc.data.userId || '');
      if (!userId) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'skipped', pointsAwarded: 0 };
      }

      const predictedHome = Number(predDoc.data.predictedHome);
      const predictedAway = Number(predDoc.data.predictedAway);
      const scoreResult = calculatePredictionPoints(
        predictedHome,
        predictedAway,
        params.actualHome,
        params.actualAway
      );

      const profileDoc = await getDocRest(
        FOOTBALL_PROFILES_COLLECTION,
        userId,
        params.adminCaller.idToken,
        tx
      );
      const userDoc = await getDocRest(
        'users',
        userId,
        params.adminCaller.idToken,
        tx
      );

      const previousTotalPoints = Number(profileDoc.data.totalPoints || 0);
      const newTotalPoints = previousTotalPoints + scoreResult.points;
      const previousPredictionPoints =
        typeof profileDoc.data.predictionPoints === 'number'
          ? Math.max(0, Math.floor(profileDoc.data.predictionPoints))
          : previousTotalPoints;
      const newPredictionPoints = previousPredictionPoints + scoreResult.points;

      const exactCount =
        Number(profileDoc.data.exactCount || 0) + (scoreResult.category === 'exactScore' ? 1 : 0);
      const goalDiffCount =
        Number(profileDoc.data.goalDiffCount || 0) + (scoreResult.category === 'correctDraw' ? 1 : 0);
      const outcomeCount =
        Number(profileDoc.data.outcomeCount || 0) + (scoreResult.category === 'correctWinner' ? 1 : 0);
      const wrongCount =
        Number(profileDoc.data.wrongCount || 0) + (scoreResult.category === 'wrong' ? 1 : 0);
      const settledCount = Number(profileDoc.data.settledCount || 0) + 1;

      const existingProfileName = profileDoc.data.displayName;
      const displayName =
        typeof existingProfileName === 'string' && existingProfileName.trim().length >= 2
          ? existingProfileName.trim().slice(0, 80)
          : userDoc.exists && typeof userDoc.data.full_name === 'string' && userDoc.data.full_name.trim()
          ? userDoc.data.full_name.trim().slice(0, 80)
          : await resolveSafeUserDisplayName(
              userId,
              params.adminCaller.idToken,
              existingProfileName
            );

      const profileFields: Record<string, unknown> = {
        userId,
        displayName,
        totalPoints: newTotalPoints,
        predictionPoints: newPredictionPoints,
        exactCount,
        goalDiffCount,
        outcomeCount,
        wrongCount,
        settledCount,
        lastSettledEventId: params.eventId,
      };
      if (typeof profileDoc.data.lastRedemptionId === 'string' && profileDoc.data.lastRedemptionId) {
        profileFields.lastRedemptionId = profileDoc.data.lastRedemptionId;
      }
      if (typeof profileDoc.data.lastRedemptionPrizeId === 'string' && profileDoc.data.lastRedemptionPrizeId) {
        profileFields.lastRedemptionPrizeId = profileDoc.data.lastRedemptionPrizeId;
      }

      const ledgerId = params.predictionDocId;
      const writes: Array<Record<string, unknown>> = [
        // 1. Mark prediction as settled atomically
        {
          update: {
            name: getFirestoreDocPath(PREDICTIONS_COLLECTION, params.predictionDocId),
            fields: toFirestoreFields({
              settled: true,
              awardedPoints: scoreResult.points,
              scoringType: scoreResult.category,
              actualHome: params.actualHome,
              actualAway: params.actualAway,
            }),
          },
          updateMask: {
            fieldPaths: ['settled', 'awardedPoints', 'scoringType', 'actualHome', 'actualAway'],
          },
          updateTransforms: [
            { fieldPath: 'settledAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: predDoc.updateTime
            ? { updateTime: predDoc.updateTime }
            : { exists: true },
        },
        // 2. Atomically increment both cumulative leaderboard totalPoints (نقاط الصدارة) & redeemable predictionPoints (نقاط التوقعات)
        {
          update: {
            name: getFirestoreDocPath(FOOTBALL_PROFILES_COLLECTION, userId),
            fields: toFirestoreFields(profileFields),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: profileDoc.exists
            ? profileDoc.updateTime
              ? { updateTime: profileDoc.updateTime }
              : { exists: true }
            : { exists: false },
        },
        // 3. Immutable audit entry in points_ledger/{entryId} (exists: false prevents double award)
        {
          update: {
            name: getFirestoreDocPath(POINTS_LEDGER_COLLECTION, ledgerId),
            fields: toFirestoreFields({
              id: ledgerId,
              userId,
              predictionId: params.predictionDocId,
              eventId: params.eventId,
              leagueSlug: params.leagueSlug,
              pointsDelta: scoreResult.points,
              previousTotalPoints,
              newTotalPoints,
              previousPredictionPoints,
              newPredictionPoints,
              scoringType: scoreResult.category,
              predictedHome,
              predictedAway,
              actualHome: params.actualHome,
              actualAway: params.actualAway,
              source: params.source,
              settledByUid: params.adminCaller.uid,
            }),
          },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        },
      ];

      // 4. Entry fee rule: 1 نقطة نيترو is deducted on entry and refunded on WIN,
      // so ONLY failed predictions permanently lose the 1 نقطة نيترو entry fee.
      const entryFeePaid =
        typeof predDoc.data.entryFee === 'number'
          ? Math.max(0, Math.floor(predDoc.data.entryFee))
          : 0;
      if (userDoc.exists && scoreResult.points > 0 && entryFeePaid > 0) {
        const previousNitroPoints =
          typeof userDoc.data.remaining_game_attempts === 'number'
            ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
            : 0;
        const nextNitroPoints = Math.min(1_000_000, previousNitroPoints + entryFeePaid);
        writes.push({
          update: {
            name: getFirestoreDocPath('users', userId),
            fields: toFirestoreFields({
              remaining_game_attempts: nextNitroPoints,
            }),
          },
          updateMask: {
            fieldPaths: ['remaining_game_attempts'],
          },
          updateTransforms: [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: userDoc.updateTime
            ? { updateTime: userDoc.updateTime }
            : { exists: true },
        });
      }

      const commit = await commitRest(writes, params.adminCaller.idToken, tx);
      if (commit.ok) {
        return { status: 'settled', pointsAwarded: scoreResult.points, userId };
      }

      if ((commit.status === 409 || commit.status === 400) && attempt < MAX_RETRIES) {
        continue;
      }

      throw new Error(`Transaction commit failed (${commit.status}): ${commit.errorText || ''}`);
    } catch (err) {
      await rollbackTransactionRest(tx, params.adminCaller.idToken);
      if (attempt >= MAX_RETRIES) throw err;
    }
  }

  return { status: 'skipped', pointsAwarded: 0 };
}

async function settleChampionPredictionInTransaction(params: {
  adminCaller: AuthenticatedCaller;
  predictionDocId: string;
  leagueSlug: string;
  eventId: string;
  championTeamId: string;
  bonusPoints: number;
}): Promise<{ status: 'settled' | 'already_settled' | 'skipped'; pointsAwarded: number; userId?: string }> {
  const MAX_RETRIES = 3;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const tx = await beginTransactionRest(params.adminCaller.idToken);
    try {
      const predDoc = await getDocRest(
        PREDICTIONS_COLLECTION,
        params.predictionDocId,
        params.adminCaller.idToken,
        tx
      );
      if (!predDoc.exists) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'skipped', pointsAwarded: 0 };
      }
      if (predDoc.data.settled === true) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'already_settled', pointsAwarded: 0 };
      }

      const userId = String(predDoc.data.userId || '');
      if (!userId) {
        await rollbackTransactionRest(tx, params.adminCaller.idToken);
        return { status: 'skipped', pointsAwarded: 0 };
      }

      const isHit = String(predDoc.data.predictedChampionTeamId || '') === params.championTeamId;
      const points = isHit ? params.bonusPoints : 0;
      const scoringType = isHit ? 'championHit' : 'championMiss';

      const profileDoc = await getDocRest(
        FOOTBALL_PROFILES_COLLECTION,
        userId,
        params.adminCaller.idToken,
        tx
      );
      const userDoc = await getDocRest(
        'users',
        userId,
        params.adminCaller.idToken,
        tx
      );
      const previousTotalPoints = Number(profileDoc.data.totalPoints || 0);
      const newTotalPoints = previousTotalPoints + points;
      const previousPredictionPoints =
        typeof profileDoc.data.predictionPoints === 'number'
          ? Math.max(0, Math.floor(profileDoc.data.predictionPoints))
          : previousTotalPoints;
      const newPredictionPoints = previousPredictionPoints + points;
      const existingProfileName = profileDoc.data.displayName;
      const displayName =
        typeof existingProfileName === 'string' && existingProfileName.trim().length >= 2
          ? existingProfileName.trim().slice(0, 80)
          : userDoc.exists && typeof userDoc.data.full_name === 'string' && userDoc.data.full_name.trim()
          ? userDoc.data.full_name.trim().slice(0, 80)
          : await resolveSafeUserDisplayName(
              userId,
              params.adminCaller.idToken,
              existingProfileName
            );

      const champProfileFields: Record<string, unknown> = {
        userId,
        displayName,
        totalPoints: newTotalPoints,
        predictionPoints: newPredictionPoints,
        exactCount: Number(profileDoc.data.exactCount || 0),
        goalDiffCount: Number(profileDoc.data.goalDiffCount || 0),
        outcomeCount: Number(profileDoc.data.outcomeCount || 0),
        wrongCount: Number(profileDoc.data.wrongCount || 0) + (isHit ? 0 : 1),
        settledCount: Number(profileDoc.data.settledCount || 0) + 1,
        lastSettledEventId: params.eventId,
      };
      if (typeof profileDoc.data.lastRedemptionId === 'string' && profileDoc.data.lastRedemptionId) {
        champProfileFields.lastRedemptionId = profileDoc.data.lastRedemptionId;
      }
      if (typeof profileDoc.data.lastRedemptionPrizeId === 'string' && profileDoc.data.lastRedemptionPrizeId) {
        champProfileFields.lastRedemptionPrizeId = profileDoc.data.lastRedemptionPrizeId;
      }

      const ledgerId = params.predictionDocId;
      const writes: Array<Record<string, unknown>> = [
        {
          update: {
            name: getFirestoreDocPath(PREDICTIONS_COLLECTION, params.predictionDocId),
            fields: toFirestoreFields({
              settled: true,
              awardedPoints: points,
              scoringType,
              actualHome: 0,
              actualAway: 0,
            }),
          },
          updateMask: {
            fieldPaths: ['settled', 'awardedPoints', 'scoringType', 'actualHome', 'actualAway'],
          },
          updateTransforms: [
            { fieldPath: 'settledAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: predDoc.updateTime
            ? { updateTime: predDoc.updateTime }
            : { exists: true },
        },
        {
          update: {
            name: getFirestoreDocPath(FOOTBALL_PROFILES_COLLECTION, userId),
            fields: toFirestoreFields(champProfileFields),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: profileDoc.exists
            ? profileDoc.updateTime
              ? { updateTime: profileDoc.updateTime }
              : { exists: true }
            : { exists: false },
        },
        {
          update: {
            name: getFirestoreDocPath(POINTS_LEDGER_COLLECTION, ledgerId),
            fields: toFirestoreFields({
              id: ledgerId,
              userId,
              predictionId: params.predictionDocId,
              eventId: params.eventId,
              leagueSlug: params.leagueSlug,
              pointsDelta: points,
              previousTotalPoints,
              newTotalPoints,
              previousPredictionPoints,
              newPredictionPoints,
              scoringType,
              predictedHome: 0,
              predictedAway: 0,
              actualHome: 0,
              actualAway: 0,
              source: 'admin_manual_champion',
              settledByUid: params.adminCaller.uid,
            }),
          },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        },
      ];

      const commit = await commitRest(writes, params.adminCaller.idToken, tx);
      if (commit.ok) {
        return { status: 'settled', pointsAwarded: points, userId };
      }
      if ((commit.status === 409 || commit.status === 400) && attempt < MAX_RETRIES) {
        continue;
      }
      throw new Error(`Champion transaction commit failed (${commit.status}): ${commit.errorText || ''}`);
    } catch (err) {
      await rollbackTransactionRest(tx, params.adminCaller.idToken);
      if (attempt >= MAX_RETRIES) throw err;
    }
  }

  return { status: 'skipped', pointsAwarded: 0 };
}

export async function rebuildLeaderboardTop50(
  adminCaller: AuthenticatedCaller
): Promise<{ count: number; updatedAt: string }> {
  const topRows = await runQueryRest(
    {
      from: [{ collectionId: FOOTBALL_PROFILES_COLLECTION }],
      orderBy: [{ field: { fieldPath: 'totalPoints' }, direction: 'DESCENDING' }],
      limit: 50,
    },
    adminCaller.idToken
  );

  const entries = topRows.map((row, idx) => ({
    rank: idx + 1,
    userId: String(row.data.userId || row.docId),
    displayName: String(row.data.displayName || `مشترك #${row.docId.slice(0, 6)}`),
    totalPoints: Number(row.data.totalPoints || 0),
    exactCount: Number(row.data.exactCount || 0),
    goalDiffCount: Number(row.data.goalDiffCount || 0),
    outcomeCount: Number(row.data.outcomeCount || 0),
    settledCount: Number(row.data.settledCount || 0),
  }));

  const write = buildFootballCacheWrite('leaderboard_top50', {
    docType: 'leaderboard_top50',
    count: entries.length,
    entries,
    updatedAtMillis: Date.now(),
  });

  const commit = await commitRest([write], adminCaller.idToken);
  if (!commit.ok) {
    throw new Error(`Failed to update leaderboard_top50 (${commit.status})`);
  }

  return {
    count: entries.length,
    updatedAt: new Date().toISOString(),
  };
}

export async function settlePredictions(
  adminCaller: AuthenticatedCaller,
  options: SettlePredictionsOptions = {}
): Promise<Record<string, unknown>> {
  let settledPredictionsCount = 0;
  let alreadySettledCount = 0;
  let totalPointsDistributed = 0;
  const processedEvents: Array<Record<string, unknown>> = [];

  // Mode A: Manual league champion override (fallback when needed)
  if (options.manualChampion) {
    const leagueSlug = assertValidLeagueSlug(options.manualChampion.leagueSlug);
    const championTeamId = String(options.manualChampion.championTeamId || '').trim();
    const championTeamName = String(options.manualChampion.championTeamName || '').trim().slice(0, 100);
    const rawBonus = options.manualChampion.bonusPoints ?? 15;
    const bonusPoints =
      typeof rawBonus === 'number' && Number.isInteger(rawBonus) && rawBonus >= 1 && rawBonus <= 100
        ? rawBonus
        : 15;

    if (!TEAM_ID_PATTERN.test(championTeamId) || championTeamName.length < 2) {
      throw Object.assign(new Error('بيانات بطل البطولة غير صالحة.'), { status: 400 });
    }

    const championEventId = buildChampionEventId(leagueSlug);

    // Persist official champion doc in football_cache
    const cacheCommit = await commitRest(
      [
        buildFootballCacheWrite(`champion_${leagueSlug}`, {
          docType: 'champion',
          leagueSlug,
          championTeamId,
          championTeamName,
          bonusPoints,
          updatedAtMillis: Date.now(),
        }),
      ],
      adminCaller.idToken
    );
    if (!cacheCommit.ok) {
      throw Object.assign(new Error('فشل حفظ سجل بطل البطولة في الكاش.'), { status: 502 });
    }

    const predRows = await runQueryRest(
      {
        from: [{ collectionId: PREDICTIONS_COLLECTION }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'eventId' },
            op: 'EQUAL',
            value: { stringValue: championEventId },
          },
        },
        limit: 500,
      },
      adminCaller.idToken
    );

    for (const row of predRows) {
      if (row.data.settled === true) {
        alreadySettledCount += 1;
        continue;
      }
      const res = await settleChampionPredictionInTransaction({
        adminCaller,
        predictionDocId: row.docId,
        leagueSlug,
        eventId: championEventId,
        championTeamId,
        bonusPoints,
      });
      if (res.status === 'settled') {
        settledPredictionsCount += 1;
        totalPointsDistributed += res.pointsAwarded;
      } else if (res.status === 'already_settled') {
        alreadySettledCount += 1;
      }
    }

    const leaderboard = await rebuildLeaderboardTop50(adminCaller);
    return {
      ok: true,
      mode: 'manual_champion',
      leagueSlug,
      championTeamId,
      championTeamName,
      bonusPoints,
      settledPredictionsCount,
      alreadySettledCount,
      totalPointsDistributed,
      leaderboardCount: leaderboard.count,
      settledAt: new Date().toISOString(),
    };
  }

  // Mode B: Manual single match result override (fallback when ESPN delays or omits a fixture)
  if (options.manualResult) {
    const leagueSlug = assertValidLeagueSlug(options.manualResult.leagueSlug);
    const eventId = assertValidEventId(options.manualResult.eventId);
    const actualHome = normalizeScoreInteger(options.manualResult.homeScore, 'homeScore');
    const actualAway = normalizeScoreInteger(options.manualResult.awayScore, 'awayScore');

    const predRows = await runQueryRest(
      {
        from: [{ collectionId: PREDICTIONS_COLLECTION }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'eventId' },
            op: 'EQUAL',
            value: { stringValue: eventId },
          },
        },
        limit: 500,
      },
      adminCaller.idToken
    );

    let eventSettled = 0;
    for (const row of predRows) {
      if (row.data.settled === true) {
        alreadySettledCount += 1;
        continue;
      }
      const res = await settleMatchPredictionInTransaction({
        adminCaller,
        predictionDocId: row.docId,
        leagueSlug,
        eventId,
        actualHome,
        actualAway,
        source: 'admin_manual_result',
      });
      if (res.status === 'settled') {
        settledPredictionsCount += 1;
        eventSettled += 1;
        totalPointsDistributed += res.pointsAwarded;
      } else if (res.status === 'already_settled') {
        alreadySettledCount += 1;
      }
    }

    await rebuildMatchPredictionsCache(adminCaller, {
      eventId,
      leagueSlug,
      actualHome,
      actualAway,
      lockAtMillis: Number(predRows[0]?.data.lockAtMillis || 0),
    });

    processedEvents.push({
      leagueSlug,
      eventId,
      actualHome,
      actualAway,
      settledCount: eventSettled,
      source: 'admin_manual_result',
    });

    const leaderboard = await rebuildLeaderboardTop50(adminCaller);
    return {
      ok: true,
      mode: 'manual_result',
      processedEvents,
      settledPredictionsCount,
      alreadySettledCount,
      totalPointsDistributed,
      leaderboardCount: leaderboard.count,
      settledAt: new Date().toISOString(),
    };
  }

  // Mode C: Automatic ESPN settlement for officially completed matches (`completed === true`)
  const targetSlugs =
    Array.isArray(options.leagueSlugs) && options.leagueSlugs.length > 0
      ? [...new Set(options.leagueSlugs.map((s) => assertValidLeagueSlug(s)))]
      : [...HIGHLIGHT_SLUGS];

  for (const slug of targetSlugs) {
    const sb = await getScoreboard(slug, '');
    if (!sb?.events?.length) continue;

    for (const rawEv of sb.events) {
      const info = extractCanonicalMatchInfo(rawEv, slug);
      // Only settle officially completed matches with valid integer scores
      if (
        !info.completed ||
        info.homeScore === null ||
        info.awayScore === null ||
        !Number.isInteger(info.homeScore) ||
        !Number.isInteger(info.awayScore)
      ) {
        continue;
      }

      const predRows = await runQueryRest(
        {
          from: [{ collectionId: PREDICTIONS_COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'eventId' },
              op: 'EQUAL',
              value: { stringValue: info.eventId },
            },
          },
          limit: 500,
        },
        adminCaller.idToken
      );

      if (!predRows.length) continue;

      let eventSettled = 0;
      for (const row of predRows) {
        if (row.data.settled === true) {
          alreadySettledCount += 1;
          continue;
        }
        const res = await settleMatchPredictionInTransaction({
          adminCaller,
          predictionDocId: row.docId,
          leagueSlug: slug,
          eventId: info.eventId,
          actualHome: info.homeScore,
          actualAway: info.awayScore,
          source: 'espn_auto',
        });
        if (res.status === 'settled') {
          settledPredictionsCount += 1;
          eventSettled += 1;
          totalPointsDistributed += res.pointsAwarded;
        } else if (res.status === 'already_settled') {
          alreadySettledCount += 1;
        }
      }

      await rebuildMatchPredictionsCache(adminCaller, {
        eventId: info.eventId,
        leagueSlug: slug,
        actualHome: info.homeScore,
        actualAway: info.awayScore,
        lockAtMillis: info.lockAtMillis ?? Number(predRows[0]?.data.lockAtMillis || 0),
      });

      processedEvents.push({
        leagueSlug: slug,
        eventId: info.eventId,
        actualHome: info.homeScore,
        actualAway: info.awayScore,
        settledCount: eventSettled,
        source: 'espn_auto',
      });
    }
  }

  const leaderboard = await rebuildLeaderboardTop50(adminCaller);

  return {
    ok: true,
    mode: 'espn_auto',
    scannedLeagues: targetSlugs,
    processedEvents,
    settledPredictionsCount,
    alreadySettledCount,
    totalPointsDistributed,
    leaderboardCount: leaderboard.count,
    settledAt: new Date().toISOString(),
  };
}

// ====================== PER-MATCH PREDICTIONS AGGREGATION CACHE ======================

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
  entryKey?: string;
  displayName: string;
  predictedHome: number | null;
  predictedAway: number | null;
  status: 'pending' | 'settled';
  tier: MatchPredictionTier;
  pointsDelta: number;
  isCurrentUser?: boolean;
  hiddenUntilKickoff?: boolean;
}

const MAX_MATCH_PREDICTION_ENTRIES = 300;

export function buildMatchPredictionEntryKey(eventId: string, userId: string): string {
  return createHash('sha256')
    .update(`nitro_pred_entry:${eventId}:${userId}`)
    .digest('hex')
    .slice(0, 12);
}

export function classifyMatchPredictionEntry(
  scoringType: unknown,
  settled: boolean
): {
  status: 'pending' | 'settled';
  tier: MatchPredictionTier;
  pointsDelta: number;
} {
  if (!settled || scoringType === 'pending' || !scoringType) {
    return { status: 'pending', tier: 'pending', pointsDelta: 0 };
  }
  const key = String(scoringType);
  if (key === 'exactScore') {
    return { status: 'settled', tier: 'exactScore', pointsDelta: 3 };
  }
  if (key === 'correctWinner' || key === 'win' || key === 'goalDiff' || key === 'outcome') {
    return { status: 'settled', tier: 'win', pointsDelta: 2 };
  }
  if (key === 'correctDraw' || key === 'draw') {
    return { status: 'settled', tier: 'draw', pointsDelta: 1 };
  }
  return { status: 'settled', tier: 'wrong', pointsDelta: -1 };
}

export function computeMatchPredictionsSummary(
  entries: ReadonlyArray<Pick<MatchPredictionSummaryEntry, 'tier'>>
): MatchPredictionsSummaryCounts {
  let exactCount = 0;
  let winCount = 0;
  let drawCount = 0;
  let lostCount = 0;
  let pendingCount = 0;

  for (const item of entries) {
    switch (item.tier) {
      case 'exactScore':
        exactCount += 1;
        break;
      case 'win':
        winCount += 1;
        break;
      case 'draw':
        drawCount += 1;
        break;
      case 'wrong':
        lostCount += 1;
        break;
      default:
        pendingCount += 1;
        break;
    }
  }

  return {
    total: entries.length,
    exactCount,
    winCount,
    drawCount,
    lostCount,
    pendingCount,
  };
}

const TIER_SORT_ORDER: Record<MatchPredictionTier, number> = {
  exactScore: 0,
  win: 1,
  draw: 2,
  pending: 3,
  wrong: 4,
};

function sortMatchPredictionEntries<T extends Pick<MatchPredictionSummaryEntry, 'tier' | 'displayName'>>(
  entries: T[]
): T[] {
  return [...entries].sort((a, b) => {
    const diff = (TIER_SORT_ORDER[a.tier] ?? 9) - (TIER_SORT_ORDER[b.tier] ?? 9);
    if (diff !== 0) return diff;
    return a.displayName.localeCompare(b.displayName, 'ar');
  });
}

function normalizeStoredCacheEntry(raw: unknown): MatchPredictionSummaryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const displayName =
    typeof obj.displayName === 'string' && obj.displayName.trim()
      ? obj.displayName.trim().slice(0, 60)
      : 'مشترك نيترو';
  const predictedHome =
    typeof obj.predictedHome === 'number' && Number.isInteger(obj.predictedHome)
      ? obj.predictedHome
      : null;
  const predictedAway =
    typeof obj.predictedAway === 'number' && Number.isInteger(obj.predictedAway)
      ? obj.predictedAway
      : null;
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

  return {
    ...(typeof obj.entryKey === 'string' && obj.entryKey.trim()
      ? { entryKey: obj.entryKey.trim().slice(0, 24) }
      : {}),
    displayName,
    predictedHome,
    predictedAway,
    status,
    tier,
    pointsDelta,
  };
}

export function mergePendingEntryIntoMatchPredictionsCache(params: {
  existingEntries: unknown[];
  entryKey: string;
  displayName: string;
  predictedHome: number;
  predictedAway: number;
}): {
  entries: MatchPredictionSummaryEntry[];
  summary: MatchPredictionsSummaryCounts;
  cappedOut: boolean;
} {
  const normalized: MatchPredictionSummaryEntry[] = [];
  for (const raw of params.existingEntries) {
    const item = normalizeStoredCacheEntry(raw);
    if (item) {
      normalized.push({
        ...item,
        status: 'pending',
        tier: 'pending',
        pointsDelta: 0,
      });
    }
  }

  const nextEntry: MatchPredictionSummaryEntry = {
    entryKey: params.entryKey,
    displayName: params.displayName.trim().slice(0, 60) || 'مشترك نيترو',
    predictedHome: params.predictedHome,
    predictedAway: params.predictedAway,
    status: 'pending',
    tier: 'pending',
    pointsDelta: 0,
  };

  const existingIdx = normalized.findIndex((item) => item.entryKey === params.entryKey);
  if (existingIdx >= 0) {
    normalized[existingIdx] = nextEntry;
  } else {
    if (normalized.length >= MAX_MATCH_PREDICTION_ENTRIES) {
      return {
        entries: normalized,
        summary: computeMatchPredictionsSummary(normalized),
        cappedOut: true,
      };
    }
    normalized.push(nextEntry);
  }

  return {
    entries: normalized,
    summary: computeMatchPredictionsSummary(normalized),
    cappedOut: false,
  };
}

function buildAtomicPendingMatchPredictionsCacheWrite(params: {
  cacheDocId: string;
  existingCacheDoc: { exists: boolean; data: Record<string, unknown>; updateTime?: string };
  eventId: string;
  leagueSlug: string;
  lockAtMillis: number;
  entryKey: string;
  displayName: string;
  predictedHome: number;
  predictedAway: number;
}): Record<string, unknown> | null {
  if (params.existingCacheDoc.exists && params.existingCacheDoc.data.settled === true) {
    return null;
  }

  const rawEntries =
    params.existingCacheDoc.exists && Array.isArray(params.existingCacheDoc.data.entries)
      ? params.existingCacheDoc.data.entries
      : [];

  const merged = mergePendingEntryIntoMatchPredictionsCache({
    existingEntries: rawEntries,
    entryKey: params.entryKey,
    displayName: params.displayName,
    predictedHome: params.predictedHome,
    predictedAway: params.predictedAway,
  });

  if (merged.cappedOut) {
    return null;
  }

  if (!params.existingCacheDoc.exists) {
    return {
      update: {
        name: getFirestoreDocPath(FOOTBALL_CACHE_COLLECTION, params.cacheDocId),
        fields: toFirestoreFields({
          docType: 'match_predictions',
          eventId: params.eventId,
          leagueSlug: params.leagueSlug,
          lockAtMillis: params.lockAtMillis,
          settled: false,
          actualHome: null,
          actualAway: null,
          summary: merged.summary,
          entries: merged.entries,
          updatedAtMillis: Date.now(),
        }),
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    };
  }

  return {
    update: {
      name: getFirestoreDocPath(FOOTBALL_CACHE_COLLECTION, params.cacheDocId),
      fields: toFirestoreFields({
        leagueSlug: params.leagueSlug,
        lockAtMillis: params.lockAtMillis,
        summary: merged.summary,
        entries: merged.entries,
        updatedAtMillis: Date.now(),
      }),
    },
    updateMask: {
      fieldPaths: ['leagueSlug', 'lockAtMillis', 'summary', 'entries', 'updatedAtMillis'],
    },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: params.existingCacheDoc.updateTime
      ? { updateTime: params.existingCacheDoc.updateTime }
      : { exists: true },
  };
}

export async function rebuildMatchPredictionsCache(
  adminCaller: AuthenticatedCaller,
  params: {
    eventId: string;
    leagueSlug: string;
    actualHome: number;
    actualAway: number;
    lockAtMillis: number;
  }
): Promise<{ total: number; summary: MatchPredictionsSummaryCounts }> {
  const predRows = await runQueryRest(
    {
      from: [{ collectionId: PREDICTIONS_COLLECTION }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'eventId' },
          op: 'EQUAL',
          value: { stringValue: params.eventId },
        },
      },
      limit: MAX_MATCH_PREDICTION_ENTRIES,
    },
    adminCaller.idToken
  );

  const nameCache = new Map<string, string>();
  const builtEntries: MatchPredictionSummaryEntry[] = [];

  for (const row of predRows) {
    if (row.data.predictionKind === 'champion') continue;
    const userId = String(row.data.userId || '').trim();
    if (!userId) continue;

    let displayName = nameCache.get(userId);
    if (!displayName) {
      let existingProfileName: unknown = undefined;
      try {
        const prof = await getDocRest(FOOTBALL_PROFILES_COLLECTION, userId, adminCaller.idToken);
        if (prof.exists) existingProfileName = prof.data.displayName;
      } catch {
        // fallback to users/{uid}
      }
      displayName = await resolveSafeUserDisplayName(userId, adminCaller.idToken, existingProfileName);
      nameCache.set(userId, displayName);
    }

    const predictedHome =
      typeof row.data.predictedHome === 'number' && Number.isInteger(row.data.predictedHome)
        ? row.data.predictedHome
        : 0;
    const predictedAway =
      typeof row.data.predictedAway === 'number' && Number.isInteger(row.data.predictedAway)
        ? row.data.predictedAway
        : 0;
    const isSettled = row.data.settled === true;
    const classified = classifyMatchPredictionEntry(row.data.scoringType, isSettled);

    builtEntries.push({
      entryKey: buildMatchPredictionEntryKey(params.eventId, userId),
      displayName,
      predictedHome,
      predictedAway,
      status: classified.status,
      tier: classified.tier,
      pointsDelta: classified.pointsDelta,
    });
  }

  const sortedEntries = sortMatchPredictionEntries(builtEntries).slice(
    0,
    MAX_MATCH_PREDICTION_ENTRIES
  );
  const summary = computeMatchPredictionsSummary(sortedEntries);

  await commitRest(
    [
      buildFootballCacheWrite(`match_predictions_${params.eventId}`, {
        docType: 'match_predictions',
        eventId: params.eventId,
        leagueSlug: params.leagueSlug,
        lockAtMillis: params.lockAtMillis,
        settled: true,
        actualHome: params.actualHome,
        actualAway: params.actualAway,
        summary,
        entries: sortedEntries,
        updatedAtMillis: Date.now(),
      }),
    ],
    adminCaller.idToken
  );

  return { total: sortedEntries.length, summary };
}

export async function readMatchPredictionsSummary(
  caller: AuthenticatedCaller | null,
  rawEventId: string
): Promise<{
  ok: true;
  eventId: string;
  leagueSlug: string;
  lockAtMillis: number;
  settled: boolean;
  actualHome: number | null;
  actualAway: number | null;
  updatedAt: string | null;
  summary: MatchPredictionsSummaryCounts;
  entries: Array<{
    displayName: string;
    predictedHome: number | null;
    predictedAway: number | null;
    status: 'pending' | 'settled';
    tier: MatchPredictionTier;
    pointsDelta: number;
    isCurrentUser: boolean;
    hiddenUntilKickoff: boolean;
  }>;
}> {
  const eventId = assertValidEventId(rawEventId);
  const emptySummary: MatchPredictionsSummaryCounts = {
    total: 0,
    exactCount: 0,
    winCount: 0,
    drawCount: 0,
    lostCount: 0,
    pendingCount: 0,
  };

  if (!caller?.idToken) {
    return {
      ok: true,
      eventId,
      leagueSlug: '',
      lockAtMillis: 0,
      settled: false,
      actualHome: null,
      actualAway: null,
      updatedAt: null,
      summary: emptySummary,
      entries: [],
    };
  }

  const docSnap = await getDocRest(
    FOOTBALL_CACHE_COLLECTION,
    `match_predictions_${eventId}`,
    caller.idToken
  );

  if (!docSnap.exists) {
    return {
      ok: true,
      eventId,
      leagueSlug: '',
      lockAtMillis: 0,
      settled: false,
      actualHome: null,
      actualAway: null,
      updatedAt: null,
      summary: emptySummary,
      entries: [],
    };
  }

  const data = docSnap.data;
  const settled = data.settled === true;
  const lockAtMillis = typeof data.lockAtMillis === 'number' ? data.lockAtMillis : 0;
  const hideScoresBeforeLock = !settled && lockAtMillis > 0 && Date.now() < lockAtMillis;
  const callerEntryKey = buildMatchPredictionEntryKey(eventId, caller.uid);

  const rawEntries = Array.isArray(data.entries) ? data.entries : [];
  const normalizedEntries = rawEntries
    .map(normalizeStoredCacheEntry)
    .filter((item): item is MatchPredictionSummaryEntry => item !== null);

  const sortedEntries = sortMatchPredictionEntries(normalizedEntries);
  const summary = computeMatchPredictionsSummary(sortedEntries);

  const sanitizedEntries = sortedEntries.map((item) => {
    const isCurrentUser = Boolean(item.entryKey && item.entryKey === callerEntryKey);
    const hiddenUntilKickoff = hideScoresBeforeLock && !isCurrentUser;
    return {
      displayName: item.displayName,
      predictedHome: hiddenUntilKickoff ? null : item.predictedHome,
      predictedAway: hiddenUntilKickoff ? null : item.predictedAway,
      status: item.status,
      tier: item.tier,
      pointsDelta: item.pointsDelta,
      isCurrentUser,
      hiddenUntilKickoff,
    };
  });

  return {
    ok: true,
    eventId,
    leagueSlug: typeof data.leagueSlug === 'string' ? data.leagueSlug : '',
    lockAtMillis,
    settled,
    actualHome: typeof data.actualHome === 'number' ? data.actualHome : null,
    actualAway: typeof data.actualAway === 'number' ? data.actualAway : null,
    updatedAt:
      typeof data.updatedAtMillis === 'number' && data.updatedAtMillis > 0
        ? new Date(data.updatedAtMillis).toISOString()
        : null,
    summary,
    entries: sanitizedEntries,
  };
}

// ====================== TRANSACTIONAL PRIZE REDEMPTION + SYSTEM MESSAGE ======================

export function buildPredictionPrizeSystemMessageAr(params: {
  customerName: string;
  prizeCode: string;
  prizeProfile: string;
  redeemedPoints: number;
}): string {
  const safeName = params.customerName.trim() || 'مشترك نيترو';
  return [
    `🎉 تهانينا يا ${safeName}!`,
    `تم استبدال ${params.redeemedPoints} من نقاط التوقعات الخاصة بك بنجاح والحصول على كرت من مخزن جوائز نيترو.`,
    `🎁 الفئة: ${params.prizeProfile}`,
    `🔑 كود جائزتك: ${params.prizeCode}`,
    `يمكنك استخدام الكود فوراً كما تم حفظه لك في صندوق الهدايا. بالتوفيق في التوقعات القادمة!`,
  ].join('\n');
}

function maskPrizeCodeFallback(code: string): string {
  const clean = code.trim();
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
}

/**
 * Manual prize redemption inside a single atomic Firestore Transaction:
 * 1. Verifies football_profiles/{uid}.predictionPoints >= 10.
 * 2. Claims the oldest AVAILABLE unused voucher from game_prize_pool.
 * 3. Marks the voucher REWARDED and binds it to userId.
 * 4. Resets ONLY predictionPoints to 0 (keeping totalPoints / نقاط الصدارة and users/{uid} Nitro points intact).
 * 5. Records an immutable redemption entry in points_ledger + Gift Box user_my_prizes.
 * 6. Sends an official system message to the customer's support chat containing the redeemed prize code.
 */
export async function redeemPredictionPrize(
  caller: AuthenticatedCaller
): Promise<Record<string, unknown>> {
  // Pre-check profile balance before querying the prize pool
  const initialProfile = await getDocRest(
    FOOTBALL_PROFILES_COLLECTION,
    caller.uid,
    caller.idToken
  );
  const initialPredPoints =
    initialProfile.exists && typeof initialProfile.data.predictionPoints === 'number'
      ? Math.max(0, Math.floor(initialProfile.data.predictionPoints))
      : 0;

  if (!initialProfile.exists || initialPredPoints < PREDICTION_REDEEM_THRESHOLD) {
    throw Object.assign(
      new Error(
        `تحتاج إلى ${PREDICTION_REDEEM_THRESHOLD} نقاط توقعات على الأقل لاستبدال كرت من الجوائز (رصيدك الحالي: ${initialPredPoints}).`
      ),
      { status: 400 }
    );
  }

  // Fetch up to 5 oldest AVAILABLE vouchers from the cloud prize inventory
  const availRows = await runQueryRest(
    {
      from: [{ collectionId: GAME_PRIZE_POOL_COLLECTION }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'AVAILABLE' },
        },
      },
      limit: 5,
    },
    caller.idToken
  );

  if (!availRows.length) {
    throw Object.assign(
      new Error('لا توجد كروت جوائز متاحة في مخزن الجوائز حالياً. يرجى المحاولة لاحقاً.'),
      { status: 409 }
    );
  }

  const candidates = [...availRows].sort(
    (a, b) =>
      Number(a.data.created_at_millis || 0) - Number(b.data.created_at_millis || 0) ||
      a.docId.localeCompare(b.docId)
  );

  for (const candidate of candidates) {
    const tx = await beginTransactionRest(caller.idToken);
    try {
      const [profileDoc, prizeDoc, userDoc, chatDoc] = await Promise.all([
        getDocRest(FOOTBALL_PROFILES_COLLECTION, caller.uid, caller.idToken, tx),
        getDocRest(GAME_PRIZE_POOL_COLLECTION, candidate.docId, caller.idToken, tx),
        getDocRest('users', caller.uid, caller.idToken, tx),
        getDocRest('chats', caller.uid, caller.idToken, tx),
      ]);

      const prevPredictionPoints =
        profileDoc.exists && typeof profileDoc.data.predictionPoints === 'number'
          ? Math.max(0, Math.floor(profileDoc.data.predictionPoints))
          : 0;
      const leaderboardPoints =
        profileDoc.exists && typeof profileDoc.data.totalPoints === 'number'
          ? Math.max(0, Math.floor(profileDoc.data.totalPoints))
          : 0;

      if (!profileDoc.exists || prevPredictionPoints < PREDICTION_REDEEM_THRESHOLD) {
        await rollbackTransactionRest(tx, caller.idToken);
        throw Object.assign(
          new Error(
            `تحتاج إلى ${PREDICTION_REDEEM_THRESHOLD} نقاط توقعات على الأقل لاستبدال كرت من الجوائز.`
          ),
          { status: 400 }
        );
      }

      if (!prizeDoc.exists || String(prizeDoc.data.status || '') !== 'AVAILABLE') {
        await rollbackTransactionRest(tx, caller.idToken);
        continue;
      }

      const prizeCode = String(prizeDoc.data.code || '').trim();
      if (prizeCode.length < 4 || prizeCode.length > 64) {
        await rollbackTransactionRest(tx, caller.idToken);
        continue;
      }

      const maskedCode = (
        String(prizeDoc.data.masked_code || '').trim() || maskPrizeCodeFallback(prizeCode)
      ).slice(0, 64);
      const prizeProfile = (
        String(prizeDoc.data.prize_profile || '').trim() || 'كرت جائزة توقعات نيترو'
      ).slice(0, 120);

      const customerName = (
        (userDoc.exists && typeof userDoc.data.full_name === 'string' && userDoc.data.full_name.trim()) ||
        (typeof profileDoc.data.displayName === 'string' && profileDoc.data.displayName.trim()) ||
        'مشترك نيترو'
      ).slice(0, 120);
      const customerPhone = (
        userDoc.exists && typeof userDoc.data.phone === 'string' ? userDoc.data.phone.trim() : ''
      ).slice(0, 20);

      const nowMillis = Date.now();
      const redemptionId = `pr_${nowMillis.toString(36)}_${randomBytes(4).toString('hex')}`;
      const messageId = `pred_msg_${redemptionId}`;

      const systemMessageText = buildPredictionPrizeSystemMessageAr({
        customerName,
        prizeCode,
        prizeProfile,
        redeemedPoints: prevPredictionPoints,
      });

      const existingUnread =
        chatDoc.exists && typeof chatDoc.data.unread_by_admin === 'number'
          ? Math.max(0, Math.floor(chatDoc.data.unread_by_admin))
          : 0;

      const writes: Array<Record<string, unknown>> = [
        // 1. Mark prize voucher as REWARDED & bind to userId
        {
          update: {
            name: getFirestoreDocPath(GAME_PRIZE_POOL_COLLECTION, candidate.docId),
            fields: toFirestoreFields({
              status: 'REWARDED',
              assigned_to_uid: caller.uid,
              assigned_to_name: customerName,
              delivered_at_millis: nowMillis,
            }),
          },
          updateMask: {
            fieldPaths: [
              'status',
              'assigned_to_uid',
              'assigned_to_name',
              'delivered_at_millis',
            ],
          },
          updateTransforms: [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: prizeDoc.updateTime
            ? { updateTime: prizeDoc.updateTime }
            : { exists: true },
        },
        // 2. Reset ONLY predictionPoints to 0 (keeping totalPoints / نقاط الصدارة untouched!)
        {
          update: {
            name: getFirestoreDocPath(FOOTBALL_PROFILES_COLLECTION, caller.uid),
            fields: toFirestoreFields({
              predictionPoints: 0,
              lastRedemptionId: redemptionId,
              lastRedemptionPrizeId: candidate.docId,
            }),
          },
          updateMask: {
            fieldPaths: ['predictionPoints', 'lastRedemptionId', 'lastRedemptionPrizeId'],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: profileDoc.updateTime
            ? { updateTime: profileDoc.updateTime }
            : { exists: true },
        },
        // 3. Immutable redemption record in points_ledger
        {
          update: {
            name: getFirestoreDocPath(POINTS_LEDGER_COLLECTION, redemptionId),
            fields: toFirestoreFields({
              id: redemptionId,
              userId: caller.uid,
              predictionId: redemptionId,
              eventId: candidate.docId,
              leagueSlug: 'prize_redemption',
              pointsDelta: -prevPredictionPoints,
              previousTotalPoints: leaderboardPoints,
              newTotalPoints: leaderboardPoints,
              previousPredictionPoints: prevPredictionPoints,
              newPredictionPoints: 0,
              scoringType: 'prizeRedemption',
              predictedHome: 0,
              predictedAway: 0,
              actualHome: 0,
              actualAway: 0,
              prizeId: candidate.docId,
              maskedCode,
              source: 'prediction_prize_redemption',
              settledByUid: caller.uid,
            }),
          },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        },
        // 4. Persist prize in customer's Gift Box (user_my_prizes)
        {
          update: {
            name: getFirestoreDocPath(USER_MY_PRIZES_COLLECTION, redemptionId),
            fields: toFirestoreFields({
              prize_delivery_id: redemptionId,
              uid: caller.uid,
              card_id: redemptionId,
              round_id: 'match_predictions',
              prize_id: candidate.docId,
              prize_profile: prizeProfile,
              prize_code: prizeCode,
              masked_code: maskedCode,
              source_game: 'MATCH_PREDICTIONS',
              status: 'DELIVERED',
              awarded_at_millis: nowMillis,
              delivered_at_millis: nowMillis,
              acknowledged_at_millis: null,
              fulfilled_from_backorder: false,
            }),
          },
          updateTransforms: [{ fieldPath: 'delivered_at', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        },
        // 5. Ensure/update customer's Support Chat thread with the latest system message preview
        chatDoc.exists
          ? {
              update: {
                name: getFirestoreDocPath('chats', caller.uid),
                fields: toFirestoreFields({
                  user_name: customerName,
                  user_phone: customerPhone,
                  last_message: systemMessageText.slice(0, 200),
                }),
              },
              updateMask: {
                fieldPaths: ['user_name', 'user_phone', 'last_message'],
              },
              updateTransforms: [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: chatDoc.updateTime
                ? { updateTime: chatDoc.updateTime }
                : { exists: true },
            }
          : {
              update: {
                name: getFirestoreDocPath('chats', caller.uid),
                fields: toFirestoreFields({
                  uid: caller.uid,
                  user_name: customerName,
                  user_phone: customerPhone,
                  last_message: systemMessageText.slice(0, 200),
                  unread_by_admin: existingUnread,
                }),
              },
              updateTransforms: [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { exists: false },
            },
        // 6. Send system message containing the redeemed voucher code directly to the customer
        {
          update: {
            name: getFirestoreDocPath(`chats/${caller.uid}/messages`, messageId),
            fields: toFirestoreFields({
              sender_id: 'system_predictions',
              is_admin: true,
              text: systemMessageText,
            }),
          },
          updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        },
      ];

      const commit = await commitRest(writes, caller.idToken, tx);
      if (commit.ok) {
        return {
          ok: true,
          redemptionId,
          prizeId: candidate.docId,
          prizeCode,
          maskedCode,
          prizeProfile,
          previousPredictionPoints: prevPredictionPoints,
          newPredictionPoints: 0,
          leaderboardPoints,
          systemMessageId: messageId,
          systemMessageText,
          messageAr: `مبروك! تم استبدال ${prevPredictionPoints} نقطة توقعات بكرت جائزة (${prizeProfile}) وإرسال رسالة من النظام بالكود إلى رسائلك.`,
        };
      }

      if (commit.status === 409 || commit.status === 412) {
        // Contention on this prize doc — try next available candidate
        continue;
      }

      console.error(
        '[NITRO football] redeem-prize commit failed:',
        commit.status,
        (commit.errorText || '').slice(0, 400)
      );
      throw Object.assign(
        new Error('تعذر إتمام عملية استبدال الجائزة حالياً. يرجى المحاولة مجدداً.'),
        { status: commit.status === 403 ? 403 : 500 }
      );
    } catch (err) {
      await rollbackTransactionRest(tx, caller.idToken);
      if ((err as { status?: number })?.status === 400) {
        throw err;
      }
      if ((err as { status?: number })?.status === 403) {
        throw err;
      }
      if (candidate === candidates[candidates.length - 1]) {
        throw err;
      }
    }
  }

  throw Object.assign(
    new Error('تم سحب آخر كرت متاح قبل لحظات. يرجى إعادة المحاولة لاحقاً.'),
    { status: 409 }
  );
}

