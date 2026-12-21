// Live Football Scores service backed by public ESPN Soccer endpoints (server-only).
// Includes in-flight request deduplication and bounded in-memory caching (MAX_CACHE_ENTRIES = 200).

export const ESPN_SITE_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
export const ESPN_CORE_BASE = 'https://site.api.espn.com/apis/v2/sports/soccer';
export const REQUEST_TIMEOUT_MS = 8000;
export const MAX_CACHE_ENTRIES = 200;
const SERVICE_VERSION = '2.0.0';

export const LEAGUE_CATALOG = [
  { slug: 'eng.1', name: 'Premier League', abbreviation: 'EPL', country: 'England', kind: 'club', sort_order: 1 },
  { slug: 'esp.1', name: 'LaLiga', abbreviation: 'LALIGA', country: 'Spain', kind: 'club', sort_order: 2 },
  { slug: 'uefa.champions', name: 'UEFA Champions League', abbreviation: 'UCL', country: 'Europe', kind: 'international', sort_order: 3 },
  { slug: 'ita.1', name: 'Serie A', abbreviation: 'SERIE A', country: 'Italy', kind: 'club', sort_order: 4 },
  { slug: 'ger.1', name: 'Bundesliga', abbreviation: 'BUN', country: 'Germany', kind: 'club', sort_order: 5 },
  { slug: 'fra.1', name: 'Ligue 1', abbreviation: 'L1', country: 'France', kind: 'club', sort_order: 6 },
  { slug: 'ksa.1', name: 'Saudi Pro League', abbreviation: 'SPL', country: 'Saudi Arabia', kind: 'club', sort_order: 7 },
  { slug: 'uefa.europa', name: 'UEFA Europa League', abbreviation: 'UEL', country: 'Europe', kind: 'international', sort_order: 8 },
  { slug: 'uefa.europa.conf', name: 'UEFA Conference League', abbreviation: 'UECL', country: 'Europe', kind: 'international', sort_order: 9 },
  { slug: 'por.1', name: 'Primeira Liga', abbreviation: 'LP', country: 'Portugal', kind: 'club', sort_order: 10 },
  { slug: 'ned.1', name: 'Eredivisie', abbreviation: 'ERE', country: 'Netherlands', kind: 'club', sort_order: 11 },
  { slug: 'tur.1', name: 'Süper Lig', abbreviation: 'SL', country: 'Turkey', kind: 'club', sort_order: 12 },
  { slug: 'eng.2', name: 'EFL Championship', abbreviation: 'EFL', country: 'England', kind: 'club', sort_order: 13 },
  { slug: 'eng.fa', name: 'FA Cup', abbreviation: 'FA', country: 'England', kind: 'club', sort_order: 14 },
  { slug: 'esp.2', name: 'LaLiga 2', abbreviation: 'LALIGA 2', country: 'Spain', kind: 'club', sort_order: 15 },
  { slug: 'esp.copa_del_rey', name: 'Copa del Rey', abbreviation: 'CDR', country: 'Spain', kind: 'club', sort_order: 16 },
  { slug: 'usa.1', name: 'Major League Soccer', abbreviation: 'MLS', country: 'United States', kind: 'club', sort_order: 17 },
];

export const HIGHLIGHT_SLUGS = [
  'eng.1',
  'esp.1',
  'uefa.champions',
  'ita.1',
  'ger.1',
  'fra.1',
  'ksa.1',
];

const COUNTRY_BY_PREFIX = {
  eng: 'England',
  esp: 'Spain',
  uefa: 'Europe',
  ita: 'Italy',
  ger: 'Germany',
  fra: 'France',
  ksa: 'Saudi Arabia',
  por: 'Portugal',
  ned: 'Netherlands',
  tur: 'Turkey',
  usa: 'United States',
};

/** @type {Map<string, { value: any, expiresAt: number }>} */
const cache = new Map();

/** @type {Map<string, Promise<any>>} */
const inFlightRequests = new Map();

/**
 * Infer a league's country from its catalog entry or ESPN slug prefix.
 * @param {{ slug?: string, country?: string }} leagueLike
 * @returns {string}
 */
export function inferLeagueCountry(leagueLike = {}) {
  if (leagueLike && typeof leagueLike.country === 'string' && leagueLike.country.trim()) {
    return leagueLike.country.trim();
  }
  const slug = typeof leagueLike?.slug === 'string' ? leagueLike.slug.toLowerCase() : '';
  const catalogMatch = LEAGUE_CATALOG.find((item) => item.slug === slug);
  if (catalogMatch?.country) return catalogMatch.country;
  const prefix = slug.split('.')[0];
  return COUNTRY_BY_PREFIX[prefix] || 'International';
}

/**
 * @param {string} key
 */
function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

/**
 * Store value in bounded cache, evicting the oldest entry if MAX_CACHE_ENTRIES is exceeded.
 * @param {string} key
 * @param {any} value
 * @param {number} ttlMs
 */
function setCached(key, value, ttlMs) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

/**
 * Fetch JSON from ESPN with bounded cache and in-flight deduplication.
 * @param {string} url
 * @param {number} [ttlMs=30000]
 * @returns {Promise<any>}
 */
export async function fetchJson(url, ttlMs = 30000) {
  const cached = getCached(url);
  if (cached !== null) return cached;

  const existingFlight = inFlightRequests.get(url);
  if (existingFlight) {
    return existingFlight;
  }

  const requestPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'NitroLiveFootballScores/2.0',
        },
      });
      if (!response.ok) {
        const error = /** @type {Error & { status?: number }} */ (
          new Error(`Upstream HTTP ${response.status} for ${url}`)
        );
        error.status = response.status;
        throw error;
      }
      const data = await response.json();
      return setCached(url, data, ttlMs);
    } finally {
      clearTimeout(timer);
    }
  })();

  inFlightRequests.set(url, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (inFlightRequests.get(url) === requestPromise) {
      inFlightRequests.delete(url);
    }
  }
}

/**
 * @param {Date | string | number} dateValue
 * @returns {string}
 */
export function toDateKey(dateValue) {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

export function todayUtcKey() {
  return toDateKey(new Date());
}

/**
 * @param {any[]} logos
 * @param {string} [fallback='']
 */
function pickLogo(logos, fallback = '') {
  if (!Array.isArray(logos) || !logos.length) return fallback;
  const defaultLogo = logos.find((item) => Array.isArray(item.rel) && item.rel.includes('default'));
  return defaultLogo?.href || logos[0]?.href || fallback;
}

/**
 * @param {string} slug
 */
export function findCatalogEntry(slug) {
  if (typeof slug !== 'string') return null;
  const normalized = slug.trim().toLowerCase();
  return LEAGUE_CATALOG.find((item) => item.slug === normalized) || null;
}

/**
 * @param {any} entry
 * @param {any} [rawLeague=null]
 * @param {any} [coverage=null]
 */
function buildLeagueDto(entry, rawLeague = null, coverage = null) {
  const seasonObj = rawLeague?.season
    ? {
        year: rawLeague.season.year,
        display_name: rawLeague.season.displayName || `${rawLeague.season.year || ''} season`.trim(),
        current: true,
        type_id: rawLeague.season.type?.id ? String(rawLeague.season.type.id) : '',
        type_name: rawLeague.season.type?.name || '',
      }
    : {
        year: new Date().getUTCFullYear(),
        display_name: `${new Date().getUTCFullYear()} season`,
        current: true,
        type_id: '',
        type_name: '',
      };

  return {
    id: String(rawLeague?.id || entry.slug),
    uid: rawLeague?.uid || '',
    name: entry.name || rawLeague?.name || entry.slug,
    abbreviation: entry.abbreviation || rawLeague?.abbreviation || entry.slug.toUpperCase(),
    slug: entry.slug,
    country: entry.country || inferLeagueCountry({ slug: entry.slug }),
    kind: entry.kind || 'club',
    sort_order: entry.sort_order ?? 99,
    logo: pickLogo(rawLeague?.logos, ''),
    season: seasonObj,
    calendar: [],
    active: true,
    lastSyncedAt: new Date().toISOString(),
    coverage: coverage || {
      matches: 0,
      clubs: 0,
      dedicatedClubs: 0,
      standingsGroups: 0,
      hasData: true,
    },
  };
}

/**
 * @param {any} entry
 * @param {any} [rawLeague=null]
 * @param {boolean} [hasStandings=true]
 */
function buildSeoLeagueDoc(entry, rawLeague = null, hasStandings = true) {
  const year = rawLeague?.season?.year || new Date().getUTCFullYear();
  return {
    slug: entry.slug,
    name: entry.name || rawLeague?.name || entry.slug,
    abbreviation: entry.abbreviation || rawLeague?.abbreviation || entry.slug.toUpperCase(),
    country: entry.country || inferLeagueCountry({ slug: entry.slug }),
    kind: entry.kind || 'club',
    season: {
      year,
      display_name: rawLeague?.season?.displayName || `${year} season`,
      current: true,
    },
    last_synced_at: new Date(),
    hasStandings,
  };
}

/**
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseNumericScore(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {any} event
 * @param {string} leagueSlug
 */
function mapEventToSeoMatch(event, leagueSlug) {
  const comp = event?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const status = event?.status || comp.status || {};
  const statusType = status.type || {};
  const state = statusType.state || 'unknown';
  const isStarted = state === 'in' || state === 'post' || Boolean(statusType.completed);

  return {
    league_slug: leagueSlug,
    source: {
      provider: 'espn-live',
      event_id: String(event.id || ''),
      competition_id: String(comp.id || event.id || ''),
    },
    date: event.date ? new Date(event.date) : null,
    name: event.name || '',
    short_name: event.shortName || event.name || '',
    season: event.season || null,
    status: {
      state,
      name: statusType.name || '',
      description: statusType.description || '',
      detail: statusType.detail || statusType.shortDetail || '',
      short_detail: statusType.shortDetail || statusType.detail || '',
      clock: status.displayClock || '',
      completed: Boolean(statusType.completed),
    },
    home: {
      source_id: String(homeComp.id || homeComp.team?.id || ''),
      display_name: homeComp.team?.displayName || homeComp.team?.name || 'Home',
      name: homeComp.team?.name || homeComp.team?.displayName || 'Home',
      abbreviation: homeComp.team?.abbreviation || '',
      logo: homeComp.team?.logo || pickLogo(homeComp.team?.logos, ''),
      score: isStarted ? parseNumericScore(homeComp.score) : null,
      winner: Boolean(homeComp.winner),
      form: homeComp.form || '',
    },
    away: {
      source_id: String(awayComp.id || awayComp.team?.id || ''),
      display_name: awayComp.team?.displayName || awayComp.team?.name || 'Away',
      name: awayComp.team?.name || awayComp.team?.displayName || 'Away',
      abbreviation: awayComp.team?.abbreviation || '',
      logo: awayComp.team?.logo || pickLogo(awayComp.team?.logos, ''),
      score: isStarted ? parseNumericScore(awayComp.score) : null,
      winner: Boolean(awayComp.winner),
      form: awayComp.form || '',
    },
    venue: comp.venue
      ? {
          name: comp.venue.fullName || '',
          city: comp.venue.address?.city || '',
          country: comp.venue.address?.country || '',
        }
      : null,
    attendance: comp.attendance || 0,
    last_synced_at: new Date(),
  };
}

/**
 * @param {any} rawEvent
 */
function normalizeScoreboardEvent(rawEvent) {
  const comp = rawEvent?.competitions?.[0] || {};
  const status = rawEvent?.status || comp.status || {};
  const statusType = status.type || comp.status?.type || {};
  const competitors = (comp.competitors || []).map((item) => ({
    ...item,
    score: item.score == null ? null : String(item.score),
    team: {
      ...item.team,
      logo: item.team?.logo || pickLogo(item.team?.logos, ''),
      displayName: item.team?.displayName || item.team?.name || 'Team',
    },
  }));

  const kickoffDate = rawEvent?.date ? new Date(rawEvent.date) : null;
  const lockAtMillis =
    kickoffDate && !Number.isNaN(kickoffDate.getTime()) ? kickoffDate.getTime() : null;

  return {
    id: String(rawEvent.id || ''),
    uid: rawEvent.uid || '',
    date: rawEvent.date || null,
    lockAt: lockAtMillis !== null ? new Date(lockAtMillis).toISOString() : null,
    lockAtMillis,
    completed: Boolean(statusType.completed),
    state: statusType.state || 'unknown',
    name: rawEvent.name || '',
    shortName: rawEvent.shortName || rawEvent.name || '',
    season: rawEvent.season || null,
    status,
    venue: rawEvent.venue || (comp.venue ? { displayName: comp.venue.fullName || '' } : null),
    competitions: [
      {
        ...comp,
        status: comp.status || status,
        competitors,
      },
    ],
  };
}

/**
 * Extract compact canonical match info for predictions, lock checking, and settlement.
 * @param {any} event
 * @param {string} leagueSlug
 */
export function extractCanonicalMatchInfo(event, leagueSlug) {
  const comp = event?.competitions?.[0] || {};
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const status = event?.status || comp.status || {};
  const statusType = status.type || {};
  const state = String(statusType.state || event?.state || 'unknown');
  const completed = Boolean(statusType.completed ?? event?.completed);
  const kickoffRaw = event?.date || event?.lockAt || null;
  const parsedDate = kickoffRaw ? new Date(kickoffRaw) : null;
  const lockAtMillis =
    typeof event?.lockAtMillis === 'number' && Number.isFinite(event.lockAtMillis)
      ? event.lockAtMillis
      : parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate.getTime()
        : null;

  return {
    eventId: String(event?.id || ''),
    leagueSlug,
    name: String(event?.name || ''),
    shortName: String(event?.shortName || event?.name || ''),
    kickoffIso: lockAtMillis !== null ? new Date(lockAtMillis).toISOString() : null,
    lockAtMillis,
    state,
    completed,
    homeTeam: {
      id: String(homeComp.id || homeComp.team?.id || ''),
      name: String(homeComp.team?.displayName || homeComp.team?.name || 'Home'),
      abbreviation: String(homeComp.team?.abbreviation || ''),
      logo: String(homeComp.team?.logo || pickLogo(homeComp.team?.logos, '')),
    },
    awayTeam: {
      id: String(awayComp.id || awayComp.team?.id || ''),
      name: String(awayComp.team?.displayName || awayComp.team?.name || 'Away'),
      abbreviation: String(awayComp.team?.abbreviation || ''),
      logo: String(awayComp.team?.logo || pickLogo(awayComp.team?.logos, '')),
    },
    homeScore: parseNumericScore(homeComp.score),
    awayScore: parseNumericScore(awayComp.score),
    statusDetail: String(statusType.shortDetail || statusType.detail || statusType.description || ''),
    clock: String(status.displayClock || ''),
  };
}

/**
 * @param {string} slug
 * @param {string} [dateKey='']
 */
async function fetchRawScoreboard(slug, dateKey = '') {
  const query = dateKey ? `?dates=${encodeURIComponent(dateKey)}` : '';
  const url = `${ESPN_SITE_BASE}/${encodeURIComponent(slug)}/scoreboard${query}`;
  const ttl = dateKey && dateKey < todayUtcKey() ? 180000 : 15000;
  return fetchJson(url, ttl);
}

/**
 * @param {string} slug
 * @param {string} [dateKey='']
 */
export async function getScoreboard(slug, dateKey = '') {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const raw = await fetchRawScoreboard(entry.slug, dateKey);
  const rawLeague = raw?.leagues?.[0] || null;
  const events = (raw?.events || []).map(normalizeScoreboardEvent);
  return {
    leagues: [
      buildLeagueDto(entry, rawLeague, {
        matches: events.length,
        clubs: new Set(
          events.flatMap((ev) =>
            (ev.competitions?.[0]?.competitors || []).map((c) => c.id).filter(Boolean)
          )
        ).size,
        dedicatedClubs: 0,
        standingsGroups: entry.slug.includes('fa') || entry.slug.includes('copa') ? 0 : 1,
        hasData: true,
      }),
    ],
    events,
  };
}

/**
 * @param {string} slug
 * @param {{ from?: string | null, to?: string | null, status?: string, page?: number, limit?: number }} [options]
 */
export async function getFixtures(
  slug,
  { from = null, to = null, status = 'all', page = 1, limit = 100 } = {}
) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;

  const baseData = await fetchRawScoreboard(entry.slug, '');
  const rawLeague = baseData?.leagues?.[0] || null;
  const calendarDates = (rawLeague?.calendar || []).map((item) => toDateKey(item)).filter(Boolean);
  const uniqueCalendar = [...new Set(calendarDates)].sort();

  let targetDates = [];
  if (from || to) {
    const minDate = from || '00000000';
    const maxDate = to || '99999999';
    targetDates = uniqueCalendar.filter((key) => key >= minDate && key <= maxDate);
    if (targetDates.length > 10) {
      const today = todayUtcKey();
      const upcoming = targetDates.filter((d) => d >= today).slice(0, 6);
      const recent = targetDates.filter((d) => d < today).slice(-4);
      targetDates = [...new Set([...recent, ...upcoming])].sort();
    }
  }

  const fetchPromises = targetDates.map((key) =>
    fetchRawScoreboard(entry.slug, key).catch(() => ({ events: [] }))
  );
  const results = await Promise.all(fetchPromises);

  const byId = new Map();
  const baseEvents = baseData?.events || [];
  for (const rawEvent of [...baseEvents, ...results.flatMap((r) => r.events || [])]) {
    const id = String(rawEvent?.id || '');
    if (!id) continue;
    const eventDateKey = toDateKey(rawEvent.date);
    if (from && eventDateKey && eventDateKey < from) continue;
    if (to && eventDateKey && eventDateKey > to) continue;
    byId.set(id, normalizeScoreboardEvent(rawEvent));
  }

  /** @type {Record<string, string>} */
  const stateByStatus = { scheduled: 'pre', live: 'in', finished: 'post' };
  let events = [...byId.values()].sort((a, b) => {
    const ta = new Date(a.date || 0).getTime();
    const tb = new Date(b.date || 0).getTime();
    return ta - tb;
  });

  if (status !== 'all') {
    const expected = stateByStatus[status];
    events = events.filter((ev) => {
      const st = ev.status?.type?.state || ev.competitions?.[0]?.status?.type?.state || 'unknown';
      return st === expected;
    });
  }

  if (!events.length && status === 'all' && baseEvents.length && !from && !to) {
    events = baseEvents.map(normalizeScoreboardEvent);
  }

  const total = events.length;
  const start = (page - 1) * limit;
  const paged = events.slice(start, start + limit);

  const clubSet = new Set();
  for (const ev of events) {
    for (const comp of ev.competitions?.[0]?.competitors || []) {
      if (comp.id) clubSet.add(String(comp.id));
    }
  }

  return {
    league: buildLeagueDto(entry, rawLeague, {
      matches: total,
      clubs: clubSet.size,
      dedicatedClubs: 0,
      standingsGroups: entry.slug.includes('fa') || entry.slug.includes('copa') ? 0 : 1,
      hasData: true,
    }),
    count: total,
    pageIndex: page,
    pageSize: limit,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    filters: { from, to, status },
    events: paged,
  };
}

/**
 * @param {any} rawGroup
 * @param {number | string | null} seasonYear
 */
function normalizeStandingGroup(rawGroup, seasonYear) {
  const entries = (rawGroup?.standings?.entries || [])
    .map((entry, idx) => {
      const rankStat = (entry.stats || []).find((s) => s.name === 'rank');
      const rank = rankStat?.value ?? idx + 1;
      return {
        team: {
          id: String(entry.team?.id || ''),
          uid: entry.team?.uid || '',
          slug: entry.team?.slug || '',
          name: entry.team?.name || entry.team?.displayName || 'Team',
          displayName: entry.team?.displayName || entry.team?.name || 'Team',
          shortDisplayName: entry.team?.shortDisplayName || entry.team?.displayName || 'Team',
          abbreviation: entry.team?.abbreviation || '',
          logo: pickLogo(entry.team?.logos, ''),
        },
        stats: (entry.stats || []).map((stat) => ({
          name: stat.name,
          abbreviation: stat.abbreviation || stat.name,
          displayValue: stat.displayValue ?? (stat.value == null ? '—' : String(stat.value)),
        })),
        note: entry.note || null,
        rank: Number(rank) || idx + 1,
      };
    })
    .sort((a, b) => a.rank - b.rank);

  return {
    id: String(rawGroup?.id || 'overall'),
    name: rawGroup?.name || 'Standings',
    abbreviation: rawGroup?.abbreviation || rawGroup?.name || 'Table',
    standings: {
      season: rawGroup?.standings?.season || seasonYear || new Date().getUTCFullYear(),
      entries,
    },
    lastSyncedAt: new Date().toISOString(),
  };
}

/**
 * @param {string} slug
 * @param {number | string | null} [season=null]
 */
export async function getStandings(slug, season = null) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const query = season ? `?season=${encodeURIComponent(String(season))}` : '';
  const url = `${ESPN_CORE_BASE}/${encodeURIComponent(entry.slug)}/standings${query}`;
  const raw = await fetchJson(url, 60000);
  const children = (raw?.children || []).map((group) => normalizeStandingGroup(group, season));
  return {
    id: String(raw?.id || entry.slug),
    slug: entry.slug,
    name: entry.name || raw?.name || entry.slug,
    abbreviation: entry.abbreviation || raw?.abbreviation || '',
    season: children[0]?.standings?.season || season || new Date().getUTCFullYear(),
    children,
  };
}

/**
 * @param {string} slug
 */
export async function getClubs(slug) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const url = `${ESPN_SITE_BASE}/${encodeURIComponent(entry.slug)}/teams`;
  const raw = await fetchJson(url, 300000);
  const leagueObj = raw?.sports?.[0]?.leagues?.[0] || {};
  const teams = (leagueObj.teams || []).map((item) => item.team || item).filter(Boolean);
  const clubs = teams
    .map((team) => ({
      id: String(team.id || ''),
      uid: team.uid || '',
      slug: team.slug || '',
      name: team.name || team.displayName || 'Club',
      displayName: team.displayName || team.name || 'Club',
      shortDisplayName: team.shortDisplayName || team.displayName || 'Club',
      abbreviation: team.abbreviation || '',
      location: team.location || entry.country || '',
      country: entry.country || '',
      city: team.location || '',
      logo: pickLogo(team.logos, ''),
      logos: team.logos || [],
      color: team.color || '',
      alternateColor: team.alternateColor || '',
      foundedYear: null,
      venue: team.venue || null,
      isActive: team.isActive !== false,
      catalogSource: 'live-provider',
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'en'));

  return {
    league: buildLeagueDto(entry, leagueObj, {
      matches: 0,
      clubs: clubs.length,
      dedicatedClubs: clubs.length,
      standingsGroups: 1,
      hasData: true,
    }),
    clubs,
    meta: {
      count: clubs.length,
      dedicatedCatalogCount: clubs.length,
      matchSnapshotFallback: false,
    },
  };
}

/**
 * @param {string} slug
 * @param {string} clubId
 */
export async function getClubDetail(slug, clubId) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const url = `${ESPN_SITE_BASE}/${encodeURIComponent(entry.slug)}/teams/${encodeURIComponent(clubId)}?enable=roster`;
  const raw = await fetchJson(url, 300000);
  const team = raw?.team;
  if (!team) return null;

  return {
    club: {
      id: String(team.id || clubId),
      uid: team.uid || '',
      slug: team.slug || '',
      name: team.name || team.displayName || 'Club',
      displayName: team.displayName || team.name || 'Club',
      shortDisplayName: team.shortDisplayName || team.displayName || 'Club',
      abbreviation: team.abbreviation || '',
      location: team.location || entry.country || '',
      country: entry.country || '',
      city: team.location || '',
      logo: pickLogo(team.logos, ''),
      logos: team.logos || [],
      color: team.color || '',
      alternateColor: team.alternateColor || '',
      venue: team.franchise?.venue || null,
      isActive: team.isActive !== false,
      catalogSource: 'live-provider',
    },
    roster: (team.athletes || []).map((player) => ({
      id: String(player.id || ''),
      displayName: player.displayName || player.fullName || '',
      jersey: player.jersey || '',
      position: player.position?.displayName || player.position?.abbreviation || '',
      age: player.age || null,
      citizenship: player.citizenship || '',
      headshot: player.headshot?.href || '',
    })),
    coach: team.coaches?.[0] || null,
    lastSyncedAt: new Date().toISOString(),
    meta: {
      catalogSource: 'live-provider',
      rosterAvailable: Boolean(team.athletes?.length),
    },
  };
}

/**
 * @param {any} ev
 * @param {number} idx
 */
function mapKeyEventToPlay(ev, idx) {
  const typeText = ev?.type?.text || '';
  const typeName = (ev?.type?.type || typeText || '').toLowerCase();
  const isGoal = Boolean(ev?.scoringPlay) || typeName.includes('goal');
  const isYellow = typeName.includes('yellow');
  const isRed = typeName.includes('red');
  const isSub = typeName.includes('substitution');
  const isPenalty = typeName.includes('penalty') || Boolean(ev?.penaltyKick);
  const isOwnGoal = typeName.includes('own goal') || Boolean(ev?.ownGoal);
  const participants = (ev?.participants || []).map((p) => p?.athlete || p).filter(Boolean);

  return {
    id: String(ev?.id || `play-${idx}`),
    type: {
      id: String(ev?.type?.id || ''),
      text: typeText || typeName || 'Event',
      type: typeName || 'event',
    },
    text: ev?.text || ev?.shortText || typeText || '',
    alternativeText: ev?.shortText || '',
    awayScore: ev?.awayScore ?? null,
    homeScore: ev?.homeScore ?? null,
    period: { number: ev?.period?.number ?? 0 },
    clock: {
      value: Number(ev?.clock?.value) || 0,
      displayValue: ev?.clock?.displayValue || '',
    },
    scoringPlay: isGoal,
    scoreValue: isGoal ? 1 : 0,
    substitution: isSub,
    yellowCard: isYellow,
    redCard: isRed,
    penaltyKick: isPenalty,
    ownGoal: isOwnGoal,
    shootout: Boolean(ev?.shootout),
    wallclock: ev?.wallclock || null,
    team: ev?.team
      ? {
          id: String(ev.team.id || ''),
          displayName: ev.team.displayName || ev.team.name || '',
          name: ev.team.name || ev.team.displayName || '',
        }
      : null,
    athletesInvolved: participants.slice(0, 1),
    participants: ev?.participants || [],
  };
}

/**
 * @param {string} slug
 * @param {string} eventId
 */
async function getRawSummary(slug, eventId) {
  const url = `${ESPN_SITE_BASE}/${encodeURIComponent(slug)}/summary?event=${encodeURIComponent(eventId)}`;
  return fetchJson(url, 15000);
}

/**
 * @param {string} slug
 * @param {string} eventId
 */
export async function getMatchSummary(slug, eventId) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const raw = await getRawSummary(entry.slug, eventId);
  if (!raw?.header) return null;

  const rawKeyEvents = (raw.keyEvents || []).map(mapKeyEventToPlay);
  const hasGoals = rawKeyEvents.some((e) => e.scoringPlay);
  const hasStats = (raw.boxscore?.teams || []).some((t) => (t.statistics || []).length > 0);
  const headerComp = raw.header?.competitions?.[0] || {};
  const normalizedCompetitors = (headerComp.competitors || []).map((c) => ({
    ...c,
    score: c.score == null ? null : String(c.score),
    team: {
      ...c.team,
      logo: c.team?.logo || pickLogo(c.team?.logos, ''),
      displayName: c.team?.displayName || c.team?.name || 'Team',
    },
  }));

  return {
    header: {
      ...raw.header,
      league: raw.header?.league || buildLeagueDto(entry),
      competitions: [
        {
          ...headerComp,
          competitors: normalizedCompetitors,
        },
      ],
    },
    boxscore: raw.boxscore || { teams: [] },
    keyEvents: rawKeyEvents,
    rosters: raw.rosters || [],
    gameInfo: raw.gameInfo || {},
    commentary: raw.commentary || [],
    broadcasts: raw.broadcasts || [],
    odds: raw.odds || [],
    leaders: raw.leaders || [],
    news: raw.news || [],
    videos: raw.videos || [],
    format: raw.format || null,
    meta: {
      dataSource: 'live-provider',
      provider: 'espn-live',
      lastSyncedAt: new Date().toISOString(),
      dataAvailability: {
        timeline: {
          available: rawKeyEvents.length > 0 || Boolean(raw.commentary?.length),
          storedIn: 'live-feed',
        },
        matchGoals: { available: hasGoals, storedIn: ['live-feed'] },
        statisticsAndSummary: { available: hasStats, storedIn: 'live-feed' },
        leagueTopScorers: {
          available: false,
          reason: 'Live feed exposes match-level scorers and timeline.',
        },
      },
    },
  };
}

/**
 * @param {string} slug
 * @param {string} eventId
 * @param {{ importantOnly?: boolean, page?: number, limit?: number }} [options]
 */
export async function getMatchPlays(
  slug,
  eventId,
  { importantOnly = false, page = 1, limit = 100 } = {}
) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;
  const raw = await getRawSummary(entry.slug, eventId);
  if (!raw?.header) return null;

  let plays = (raw.keyEvents || []).map(mapKeyEventToPlay);
  if (importantOnly) {
    plays = plays.filter(
      (item) => item.scoringPlay || item.yellowCard || item.redCard || item.substitution
    );
  }

  const total = plays.length;
  const start = (page - 1) * limit;
  const items = plays.slice(start, start + limit);

  return {
    count: total,
    pageIndex: page,
    pageSize: limit,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    dataSource: 'live-provider',
    importantOnly,
    items,
  };
}

/**
 * @param {{ kind?: string, availableOnly?: boolean }} [options]
 */
export async function getLeagues({ kind = 'all', availableOnly = false } = {}) {
  const filtered =
    kind === 'all' ? LEAGUE_CATALOG : LEAGUE_CATALOG.filter((item) => item.kind === kind);

  const enriched = await Promise.all(
    filtered.map(async (entry) => {
      try {
        const raw = await fetchRawScoreboard(entry.slug, '');
        const rawLeague = raw?.leagues?.[0] || null;
        const events = raw?.events || [];
        const clubs = new Set();
        for (const ev of events) {
          for (const c of ev.competitions?.[0]?.competitors || []) {
            if (c.id) clubs.add(String(c.id));
          }
        }
        const calendarCount = (rawLeague?.calendar || []).length;
        return buildLeagueDto(entry, rawLeague, {
          matches: events.length || calendarCount,
          clubs: clubs.size,
          dedicatedClubs: 0,
          standingsGroups: entry.slug.includes('fa') || entry.slug.includes('copa') ? 0 : 1,
          hasData: true,
        });
      } catch {
        return buildLeagueDto(entry, null, {
          matches: 0,
          clubs: 0,
          dedicatedClubs: 0,
          standingsGroups: 0,
          hasData: !availableOnly,
        });
      }
    })
  );

  const visible = availableOnly ? enriched.filter((l) => l.coverage.hasData) : enriched;
  return {
    meta: {
      kind,
      availableOnly,
      count: visible.length,
      generatedAt: new Date().toISOString(),
    },
    leagues: visible,
  };
}

export async function getMeta() {
  const sampleResults = await Promise.allSettled(
    HIGHLIGHT_SLUGS.map((slug) => fetchRawScoreboard(slug, ''))
  );
  let matches = 0;
  let competitionsWithMatches = 0;
  let calendarEvents = 0;

  for (const res of sampleResults) {
    if (res.status !== 'fulfilled') continue;
    const events = res.value?.events || [];
    if (events.length) competitionsWithMatches += 1;
    matches += events.length;
    calendarEvents += (res.value?.leagues?.[0]?.calendar || []).length;
  }

  return {
    service: {
      name: 'Free Football Live Scores API',
      version: SERVICE_VERSION,
      dataSource: 'Live Football Feed',
      upstreamCallsDuringRequest: true,
    },
    coverage: {
      competitions: LEAGUE_CATALOG.length,
      activeClubCompetitions: LEAGUE_CATALOG.filter((l) => l.kind === 'club').length,
      activeInternationalCompetitions: LEAGUE_CATALOG.filter((l) => l.kind === 'international')
        .length,
      competitionsWithMatches,
      dedicatedClubDocuments: 0,
      matches,
      playByPlayEvents: calendarEvents,
      standingsGroups: LEAGUE_CATALOG.length - 2,
    },
    features: [
      'league-catalog',
      'club-catalog',
      'fixtures-and-live-scores',
      'match-summary',
      'play-by-play',
      'standings',
    ],
    lastSuccessfulSyncAt: new Date().toISOString(),
    generatedAt: new Date().toISOString(),
  };
}

export async function getSeoHomeData() {
  const results = await Promise.allSettled(
    HIGHLIGHT_SLUGS.map(async (slug) => {
      const entry = findCatalogEntry(slug);
      const raw = await fetchRawScoreboard(slug, '');
      return { entry, raw };
    })
  );

  const leagues = [];
  const todayMatches = [];
  const recentMatches = [];

  for (const entry of LEAGUE_CATALOG) {
    const matchRes = results.find(
      (r) => r.status === 'fulfilled' && r.value.entry?.slug === entry.slug
    );
    const rawLeague =
      matchRes && matchRes.status === 'fulfilled'
        ? matchRes.value.raw?.leagues?.[0] || null
        : null;
    leagues.push(
      buildSeoLeagueDoc(entry, rawLeague, !entry.slug.includes('fa') && !entry.slug.includes('copa'))
    );

    if (matchRes && matchRes.status === 'fulfilled') {
      const leagueDoc = leagues[leagues.length - 1];
      for (const ev of matchRes.value.raw?.events || []) {
        const mapped = { ...mapEventToSeoMatch(ev, entry.slug), league: leagueDoc };
        if (mapped.status.state === 'post') {
          recentMatches.push(mapped);
        } else {
          todayMatches.push(mapped);
        }
      }
    }
  }

  todayMatches.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
  recentMatches.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  return {
    leagues,
    todayMatches: todayMatches.slice(0, 14),
    recentMatches: recentMatches.slice(0, 14),
  };
}

/**
 * @param {string} slug
 */
export async function getSeoLeagueData(slug) {
  const entry = findCatalogEntry(slug);
  if (!entry) return null;

  const [rawScoreboard, rawStandings] = await Promise.all([
    fetchRawScoreboard(entry.slug, ''),
    fetchJson(`${ESPN_CORE_BASE}/${encodeURIComponent(entry.slug)}/standings`, 60000).catch(
      () => null
    ),
  ]);

  const rawLeague = rawScoreboard?.leagues?.[0] || null;
  const league = buildSeoLeagueDoc(entry, rawLeague, Boolean(rawStandings?.children?.length));
  const matches = (rawScoreboard?.events || []).map((ev) => mapEventToSeoMatch(ev, entry.slug));
  const upcomingMatches = matches.filter((m) => m.status.state !== 'post').slice(0, 10);
  const recentMatches = matches.filter((m) => m.status.state === 'post').slice(0, 10);

  const standings = (rawStandings?.children || []).map((group) => ({
    season_year: group.standings?.season || league.season.year,
    group_name: group.name || league.name,
    entries: (group.standings?.entries || [])
      .map((item, idx) => {
        /** @type {Record<string, any>} */
        const statsObj = {};
        for (const st of item.stats || []) {
          statsObj[st.name] = st.displayValue ?? st.value;
        }
        return {
          rank: Number(statsObj.rank) || idx + 1,
          club: {
            source_id: String(item.team?.id || ''),
            display_name: item.team?.displayName || item.team?.name || 'Club',
          },
          stats: statsObj,
        };
      })
      .sort((a, b) => a.rank - b.rank),
  }));

  const relatedLeagues = LEAGUE_CATALOG.filter(
    (item) => item.slug !== entry.slug && item.country === entry.country
  ).map((item) => buildSeoLeagueDoc(item, null, true));

  return {
    league,
    upcomingMatches,
    recentMatches,
    relatedLeagues,
    matchCount: matches.length,
    standings,
  };
}

export const PERIODIC_SYNC_LIVE_MS = 60 * 1000;
export const PERIODIC_SYNC_IDLE_MS = 3 * 60 * 1000;
const PERIODIC_SYNC_IMMINENT_LEAD_MS = 5 * 60 * 1000;
const PERIODIC_SYNC_RECENT_GRACE_MS = 15 * 60 * 1000;

/** @type {ReturnType<typeof setTimeout> | null} */
let periodicSyncTimer = null;
let periodicSyncActive = false;
let periodicSyncRunning = false;
let periodicSyncLastRunAt = null;
let periodicSyncLastIntervalMs = PERIODIC_SYNC_IDLE_MS;
let periodicSyncCycleCount = 0;

/**
 * Determine whether synced scoreboard events require fast live polling cadence.
 * @param {Array<{ state?: string, completed?: boolean, lockAtMillis?: number | null }>} events
 * @param {number} [nowMillis=Date.now()]
 * @returns {number}
 */
export function resolveServerPeriodicSyncIntervalMs(events, nowMillis = Date.now()) {
  const needsFastPoll = (Array.isArray(events) ? events : []).some((ev) => {
    if (!ev || ev.completed) return false;
    if (ev.state === 'in') return true;
    if (typeof ev.lockAtMillis === 'number' && Number.isFinite(ev.lockAtMillis) && ev.lockAtMillis > 0) {
      const delta = ev.lockAtMillis - nowMillis;
      if (delta <= PERIODIC_SYNC_IMMINENT_LEAD_MS && delta >= -PERIODIC_SYNC_RECENT_GRACE_MS) {
        return true;
      }
    }
    return false;
  });
  return needsFastPoll ? PERIODIC_SYNC_LIVE_MS : PERIODIC_SYNC_IDLE_MS;
}

/**
 * Execute one non-overlapping automatic match sync cycle across target leagues
 * without requiring admin authentication or manual approval.
 * @param {{ leagueSlugs?: string[], includeStandings?: boolean }} [options]
 */
export async function runPeriodicFootballSyncCycle(options = {}) {
  if (periodicSyncRunning) {
    return {
      ok: true,
      skipped: true,
      syncedLeagues: 0,
      matchesCount: 0,
      nextIntervalMs: periodicSyncLastIntervalMs,
      syncedAt: periodicSyncLastRunAt,
    };
  }

  periodicSyncRunning = true;
  const targetSlugs =
    Array.isArray(options.leagueSlugs) && options.leagueSlugs.length > 0
      ? options.leagueSlugs
      : HIGHLIGHT_SLUGS;
  const includeStandings =
    typeof options.includeStandings === 'boolean'
      ? options.includeStandings
      : periodicSyncCycleCount % 10 === 0;

  /** @type {Array<{ state?: string, completed?: boolean, lockAtMillis?: number | null }>} */
  const collectedEvents = [];
  let syncedLeagues = 0;

  try {
    const BATCH_SIZE = 4;
    for (let i = 0; i < targetSlugs.length; i += BATCH_SIZE) {
      const batch = targetSlugs.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (slug) => {
          const sb = await getScoreboard(slug, '');
          if (sb) {
            syncedLeagues += 1;
            if (Array.isArray(sb.events)) {
              for (const ev of sb.events) {
                collectedEvents.push(ev);
              }
            }
          }
          if (includeStandings && !slug.includes('fa') && !slug.includes('copa')) {
            await getStandings(slug, null).catch(() => null);
          }
        })
      );
    }

    periodicSyncCycleCount += 1;
    periodicSyncLastRunAt = new Date().toISOString();
    periodicSyncLastIntervalMs = resolveServerPeriodicSyncIntervalMs(collectedEvents);

    return {
      ok: true,
      skipped: false,
      syncedLeagues,
      matchesCount: collectedEvents.length,
      nextIntervalMs: periodicSyncLastIntervalMs,
      syncedAt: periodicSyncLastRunAt,
    };
  } finally {
    periodicSyncRunning = false;
  }
}

/**
 * Start the automatic periodic background match sync loop (idempotent).
 * Keeps server match caches warm continuously with zero admin intervention.
 * @param {{ leagueSlugs?: string[], initialDelayMs?: number }} [options]
 */
export function startPeriodicFootballSync(options = {}) {
  if (periodicSyncActive) {
    return getPeriodicFootballSyncState();
  }
  periodicSyncActive = true;
  const initialDelayMs =
    typeof options.initialDelayMs === 'number' && options.initialDelayMs >= 0
      ? options.initialDelayMs
      : 2000;

  const scheduleNext = (delayMs) => {
    if (!periodicSyncActive) return;
    if (periodicSyncTimer) {
      clearTimeout(periodicSyncTimer);
    }
    periodicSyncTimer = setTimeout(async () => {
      periodicSyncTimer = null;
      if (!periodicSyncActive) return;
      let nextDelay = PERIODIC_SYNC_IDLE_MS;
      try {
        const result = await runPeriodicFootballSyncCycle({
          leagueSlugs: options.leagueSlugs,
        });
        nextDelay = result.nextIntervalMs;
      } catch {
        nextDelay = PERIODIC_SYNC_IDLE_MS;
      }
      scheduleNext(nextDelay);
    }, delayMs);
    if (typeof periodicSyncTimer.unref === 'function') {
      periodicSyncTimer.unref();
    }
  };

  scheduleNext(initialDelayMs);
  return getPeriodicFootballSyncState();
}

export function stopPeriodicFootballSync() {
  periodicSyncActive = false;
  if (periodicSyncTimer) {
    clearTimeout(periodicSyncTimer);
    periodicSyncTimer = null;
  }
}

export function getPeriodicFootballSyncState() {
  return {
    active: periodicSyncActive,
    running: periodicSyncRunning,
    cycleCount: periodicSyncCycleCount,
    lastRunAt: periodicSyncLastRunAt,
    nextIntervalMs: periodicSyncLastIntervalMs,
  };
}

export function __clearLiveFootballCacheForTests() {
  stopPeriodicFootballSync();
  cache.clear();
  inFlightRequests.clear();
  periodicSyncRunning = false;
  periodicSyncLastRunAt = null;
  periodicSyncLastIntervalMs = PERIODIC_SYNC_IDLE_MS;
  periodicSyncCycleCount = 0;
}

export function __getLiveFootballCacheStatsForTests() {
  return {
    cacheSize: cache.size,
    inFlightSize: inFlightRequests.size,
    keys: [...cache.keys()],
  };
}
