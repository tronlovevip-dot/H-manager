import type {
  FootballLeagueItem,
  FootballMatchItem,
  FootballStandingEntry,
  FootballStandingGroup,
  MatchDetailsSummary,
  MatchTimelineEvent,
} from './footballFirestoreService';

// Public CORS-enabled soccer JSON endpoints used strictly as a last-resort fallback
// on bundled Android WebView / static SPA hosts (e.g. Cloudflare Workers) when both
// Firestore `football_cache/*` and the `/api/football/*` backend route are unavailable.
const PUBLIC_SOCCER_SITE_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const PUBLIC_SOCCER_CORE_BASE = 'https://site.api.espn.com/apis/v2/sports/soccer';
const DIRECT_FETCH_TIMEOUT_MS = 8000;

export const FALLBACK_LEAGUE_CATALOG: FootballLeagueItem[] = [
  { id: '700', slug: 'eng.1', name: 'Premier League', abbreviation: 'EPL', country: 'England', kind: 'club', sort_order: 1, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/23.png' },
  { id: '740', slug: 'esp.1', name: 'LaLiga', abbreviation: 'LALIGA', country: 'Spain', kind: 'club', sort_order: 2, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/15.png' },
  { id: '2002', slug: 'uefa.champions', name: 'UEFA Champions League', abbreviation: 'UCL', country: 'Europe', kind: 'international', sort_order: 3, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2.png' },
  { id: '730', slug: 'ita.1', name: 'Serie A', abbreviation: 'SERIE A', country: 'Italy', kind: 'club', sort_order: 4, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/12.png' },
  { id: '720', slug: 'ger.1', name: 'Bundesliga', abbreviation: 'BUN', country: 'Germany', kind: 'club', sort_order: 5, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/10.png' },
  { id: '710', slug: 'fra.1', name: 'Ligue 1', abbreviation: 'L1', country: 'France', kind: 'club', sort_order: 6, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/9.png' },
  { id: 'ksa.1', slug: 'ksa.1', name: 'Saudi Pro League', abbreviation: 'SPL', country: 'Saudi Arabia', kind: 'club', sort_order: 7, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png' },
  { id: 'uefa.europa', slug: 'uefa.europa', name: 'UEFA Europa League', abbreviation: 'UEL', country: 'Europe', kind: 'international', sort_order: 8, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2310.png' },
  { id: 'uefa.europa.conf', slug: 'uefa.europa.conf', name: 'UEFA Conference League', abbreviation: 'UECL', country: 'Europe', kind: 'international', sort_order: 9 },
  { id: 'por.1', slug: 'por.1', name: 'Primeira Liga', abbreviation: 'LP', country: 'Portugal', kind: 'club', sort_order: 10 },
  { id: 'ned.1', slug: 'ned.1', name: 'Eredivisie', abbreviation: 'ERE', country: 'Netherlands', kind: 'club', sort_order: 11 },
  { id: 'tur.1', slug: 'tur.1', name: 'Süper Lig', abbreviation: 'SL', country: 'Turkey', kind: 'club', sort_order: 12 },
  { id: 'eng.2', slug: 'eng.2', name: 'EFL Championship', abbreviation: 'EFL', country: 'England', kind: 'club', sort_order: 13 },
  { id: 'eng.fa', slug: 'eng.fa', name: 'FA Cup', abbreviation: 'FA', country: 'England', kind: 'club', sort_order: 14 },
  { id: 'esp.2', slug: 'esp.2', name: 'LaLiga 2', abbreviation: 'LALIGA 2', country: 'Spain', kind: 'club', sort_order: 15 },
  { id: 'esp.copa_del_rey', slug: 'esp.copa_del_rey', name: 'Copa del Rey', abbreviation: 'CDR', country: 'Spain', kind: 'club', sort_order: 16 },
  { id: 'usa.1', slug: 'usa.1', name: 'Major League Soccer', abbreviation: 'MLS', country: 'United States', kind: 'club', sort_order: 17 },
];

function isValidSlug(slug: string): boolean {
  return /^[a-z0-9._-]{1,40}$/i.test(slug);
}

function isValidEventId(eventId: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(eventId);
}

function parseNullableScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

async function fetchPublicJson(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, unknown> | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null
      ? setTimeout(() => {
          controller.abort();
        }, DIRECT_FETCH_TIMEOUT_MS)
      : null;

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function normalizeDirectScoreboardEvents(
  slug: string,
  payload: Record<string, unknown>
): FootballMatchItem[] {
  const rawEvents = Array.isArray(payload.events) ? payload.events : [];
  const items: FootballMatchItem[] = [];

  for (const rawEv of rawEvents) {
    if (!rawEv || typeof rawEv !== 'object') continue;
    const ev = rawEv as Record<string, unknown>;
    const competitions = Array.isArray(ev.competitions) ? ev.competitions : [];
    const comp = (competitions[0] || {}) as Record<string, unknown>;
    const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];

    const home = competitors.find(
      (c) => (c as Record<string, unknown>)?.homeAway === 'home'
    ) as Record<string, unknown> | undefined;
    const away = competitors.find(
      (c) => (c as Record<string, unknown>)?.homeAway === 'away'
    ) as Record<string, unknown> | undefined;
    const homeTeamRaw = (home?.team || {}) as Record<string, unknown>;
    const awayTeamRaw = (away?.team || {}) as Record<string, unknown>;

    const status = (ev.status || comp.status || {}) as Record<string, unknown>;
    const statusType = (status.type || {}) as Record<string, unknown>;
    const dateStr = typeof ev.date === 'string' ? ev.date : null;
    const parsedMillis = dateStr ? Date.parse(dateStr) : NaN;
    const lockAtMillis = Number.isFinite(parsedMillis) ? parsedMillis : null;
    const state = typeof statusType.state === 'string' ? statusType.state : 'pre';
    const completed = Boolean(statusType.completed) || state === 'post';

    const venue = (comp.venue || {}) as Record<string, unknown>;
    const venueName = typeof venue.fullName === 'string' ? venue.fullName : undefined;

    items.push({
      id: String(ev.id || ''),
      leagueSlug: slug,
      name: String(ev.name || ''),
      shortName: String(ev.shortName || ''),
      date: dateStr,
      lockAt: dateStr,
      lockAtMillis,
      state,
      completed,
      statusDetail: String(
        statusType.shortDetail || statusType.detail || statusType.description || ''
      ),
      clock: String(status.displayClock || ''),
      homeTeam: {
        id: String(homeTeamRaw.id || ''),
        name: String(homeTeamRaw.displayName || homeTeamRaw.shortDisplayName || homeTeamRaw.name || ''),
        abbreviation: String(homeTeamRaw.abbreviation || ''),
        logo: String(homeTeamRaw.logo || ''),
      },
      awayTeam: {
        id: String(awayTeamRaw.id || ''),
        name: String(awayTeamRaw.displayName || awayTeamRaw.shortDisplayName || awayTeamRaw.name || ''),
        abbreviation: String(awayTeamRaw.abbreviation || ''),
        logo: String(awayTeamRaw.logo || ''),
      },
      homeScore: parseNullableScore(home?.score),
      awayScore: parseNullableScore(away?.score),
      ...(venueName ? { venueName } : {}),
    });
  }

  return items.filter((item) => Boolean(item.id));
}

export function normalizeDirectStandingsGroups(
  payload: Record<string, unknown>
): { groups: FootballStandingGroup[]; season: number | null } {
  const children = Array.isArray(payload.children) ? payload.children : [];
  const sourceGroups = children.length > 0 ? children : payload.standings ? [payload] : [];
  const groups: FootballStandingGroup[] = [];
  let topSeason: number | null = null;

  for (const rawGroup of sourceGroups) {
    if (!rawGroup || typeof rawGroup !== 'object') continue;
    const grp = rawGroup as Record<string, unknown>;
    const standings = (grp.standings || {}) as Record<string, unknown>;
    const rawEntries = Array.isArray(standings.entries) ? standings.entries : [];
    const seasonVal = Number(standings.season);
    const season = Number.isFinite(seasonVal) && seasonVal > 0 ? seasonVal : new Date().getUTCFullYear();
    if (topSeason === null) topSeason = season;

    const entries: FootballStandingEntry[] = rawEntries
      .map((rawEntry, idx) => {
        const entry = (rawEntry || {}) as Record<string, unknown>;
        const team = (entry.team || {}) as Record<string, unknown>;
        const logos = Array.isArray(team.logos) ? team.logos : [];
        const firstLogo = (logos[0] || {}) as Record<string, unknown>;
        const stats = Array.isArray(entry.stats) ? entry.stats : [];
        const statMap = new Map<string, string>();
        for (const s of stats) {
          const statObj = (s || {}) as Record<string, unknown>;
          const key = typeof statObj.name === 'string' ? statObj.name : '';
          if (!key) continue;
          const display = statObj.displayValue ?? statObj.value ?? '0';
          statMap.set(key, String(display));
        }
        const rankNum = Number(statMap.get('rank'));
        const noteObj = (entry.note || {}) as Record<string, unknown>;
        return {
          rank: Number.isFinite(rankNum) && rankNum > 0 ? rankNum : idx + 1,
          team: {
            id: String(team.id || ''),
            name: String(team.name || team.displayName || ''),
            displayName: String(team.displayName || team.name || ''),
            abbreviation: String(team.abbreviation || ''),
            logo: String(firstLogo.href || team.logo || ''),
          },
          played: statMap.get('gamesPlayed') || '0',
          wins: statMap.get('wins') || '0',
          draws: statMap.get('ties') || '0',
          losses: statMap.get('losses') || '0',
          goalsFor: statMap.get('pointsFor') || '0',
          goalsAgainst: statMap.get('pointsAgainst') || '0',
          goalDiff: statMap.get('pointDifferential') || '0',
          points: statMap.get('points') || '0',
          note: typeof noteObj.description === 'string' ? noteObj.description : null,
        };
      })
      .sort((a, b) => a.rank - b.rank);

    if (entries.length > 0) {
      groups.push({
        id: String(grp.id || grp.name || `group-${groups.length}`),
        name: String(grp.name || ''),
        abbreviation: String(grp.abbreviation || ''),
        season,
        entries,
      });
    }
  }

  return { groups, season: topSeason };
}

export function normalizeDirectMatchSummary(
  payload: Record<string, unknown>
): MatchDetailsSummary {
  const rawKeyEvents = Array.isArray(payload.keyEvents) ? payload.keyEvents : [];
  const keyEvents: MatchTimelineEvent[] = rawKeyEvents.map((rawEv, idx) => {
    const ev = (rawEv || {}) as Record<string, unknown>;
    const type = (ev.type || {}) as Record<string, unknown>;
    const typeText = String(type.text || '');
    const typeName = String(type.type || typeText || '').toLowerCase();
    const isGoal = Boolean(ev.scoringPlay) || typeName.includes('goal');
    const isYellow = typeName.includes('yellow');
    const isRed = typeName.includes('red');
    const isSub = typeName.includes('substitution');
    const isPenalty = typeName.includes('penalty') || Boolean(ev.penaltyKick);
    const isOwnGoal = typeName.includes('own goal') || Boolean(ev.ownGoal);
    const clock = (ev.clock || {}) as Record<string, unknown>;
    const team = ev.team && typeof ev.team === 'object' ? (ev.team as Record<string, unknown>) : null;
    return {
      id: String(ev.id || `play-${idx}`),
      type: {
        text: typeText || typeName || 'Event',
        type: typeName || 'event',
      },
      text: String(ev.text || ev.shortText || typeText || ''),
      clock: {
        displayValue: String(clock.displayValue || ''),
        value: Number(clock.value) || 0,
      },
      scoringPlay: isGoal,
      yellowCard: isYellow,
      redCard: isRed,
      substitution: isSub,
      penaltyKick: isPenalty,
      ownGoal: isOwnGoal,
      team: team
        ? {
            id: typeof team.id === 'string' ? team.id : undefined,
            displayName: typeof team.displayName === 'string' ? team.displayName : undefined,
            name: typeof team.name === 'string' ? team.name : undefined,
          }
        : null,
    };
  });

  const rawCommentary = Array.isArray(payload.commentary) ? payload.commentary : [];
  const commentary = rawCommentary.map((rawItem) => {
    const item = (rawItem || {}) as Record<string, unknown>;
    const time = (item.time || {}) as Record<string, unknown>;
    const type = (item.type || {}) as Record<string, unknown>;
    return {
      id: typeof item.id === 'string' ? item.id : undefined,
      text: typeof item.text === 'string' ? item.text : undefined,
      time: {
        displayValue: typeof time.displayValue === 'string' ? time.displayValue : undefined,
        value: typeof time.value === 'number' ? time.value : undefined,
      },
      type: {
        text: typeof type.text === 'string' ? type.text : undefined,
        type: typeof type.type === 'string' ? type.type : undefined,
      },
      scoringPlay: Boolean(item.scoringPlay),
    };
  });

  const rawBoxscore = (payload.boxscore || {}) as Record<string, unknown>;
  const boxscoreTeams = Array.isArray(rawBoxscore.teams) ? rawBoxscore.teams : [];
  const rawGameInfo = (payload.gameInfo || {}) as Record<string, unknown>;

  return {
    keyEvents,
    commentary,
    boxscore: {
      teams: boxscoreTeams as MatchDetailsSummary['boxscore']['teams'],
    },
    gameInfo: rawGameInfo as MatchDetailsSummary['gameInfo'],
    updatedAt: new Date().toISOString(),
  };
}

export function getFallbackFootballLeagues(): FootballLeagueItem[] {
  return FALLBACK_LEAGUE_CATALOG.map((item) => ({ ...item }));
}

export async function fetchDirectFootballScoreboard(
  slug: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ events: FootballMatchItem[]; updatedAt: string } | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!isValidSlug(cleanSlug)) return null;
  const payload = await fetchPublicJson(
    `${PUBLIC_SOCCER_SITE_BASE}/${encodeURIComponent(cleanSlug)}/scoreboard`,
    fetchImpl
  );
  if (!payload) return null;
  return {
    events: normalizeDirectScoreboardEvents(cleanSlug, payload),
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchDirectFootballStandings(
  slug: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ groups: FootballStandingGroup[]; season: number | null; updatedAt: string } | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!isValidSlug(cleanSlug)) return null;
  const payload = await fetchPublicJson(
    `${PUBLIC_SOCCER_CORE_BASE}/${encodeURIComponent(cleanSlug)}/standings`,
    fetchImpl
  );
  if (!payload) return null;
  const normalized = normalizeDirectStandingsGroups(payload);
  return {
    ...normalized,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchDirectMatchDetailsSummary(
  slug: string,
  eventId: string,
  fetchImpl: typeof fetch = fetch
): Promise<MatchDetailsSummary | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const cleanEventId = eventId.trim();
  if (!isValidSlug(cleanSlug) || !isValidEventId(cleanEventId)) return null;
  const payload = await fetchPublicJson(
    `${PUBLIC_SOCCER_SITE_BASE}/${encodeURIComponent(cleanSlug)}/summary?event=${encodeURIComponent(cleanEventId)}`,
    fetchImpl
  );
  if (!payload) return null;
  return normalizeDirectMatchSummary(payload);
}
