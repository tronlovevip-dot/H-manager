import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

const UPSTREAM_SCOREBOARD_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const UPSTREAM_STANDINGS_BASE = 'https://site.api.espn.com/apis/v2/sports/soccer';
const FETCH_TIMEOUT_MS = 10_000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatUtcYmd(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`;
}

export function buildDateRangeParam(now = new Date(), daysBack = 1, daysAhead = 6) {
  const start = new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000);
  const end = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  return `${formatUtcYmd(start)}-${formatUtcYmd(end)}`;
}

/**
 * Formats an ISO UTC timestamp into Aden local time (Asia/Aden = UTC+3): "YYYY-MM-DD HH:mm".
 */
export function formatAdenDateTime(isoString) {
  if (!isoString || typeof isoString !== 'string') return '';
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return '';
  // Asia/Aden has no DST and is strictly UTC+3
  const aden = new Date(ms + 3 * 60 * 60 * 1000);
  return `${aden.getUTCFullYear()}-${pad2(aden.getUTCMonth() + 1)}-${pad2(aden.getUTCDate())} ${pad2(aden.getUTCHours())}:${pad2(aden.getUTCMinutes())}`;
}

function parseOptionalScore(rawScore) {
  if (rawScore === null || rawScore === undefined || rawScore === '') return null;
  const num = Number(rawScore);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) return null;
  return num;
}

function extractTeamLogo(teamObj) {
  if (!teamObj || typeof teamObj !== 'object') return '';
  if (typeof teamObj.logo === 'string' && teamObj.logo.trim()) return teamObj.logo.trim();
  if (Array.isArray(teamObj.logos) && teamObj.logos.length > 0) {
    const first = teamObj.logos[0];
    if (first && typeof first.href === 'string') return first.href.trim();
  }
  return '';
}

function normalizeTeam(competitor, fallbackName) {
  const team = (competitor && typeof competitor.team === 'object' ? competitor.team : {}) || {};
  const id = String(team.id || competitor?.id || '');
  const name = String(team.displayName || team.shortDisplayName || team.name || fallbackName);
  const abbreviation = String(team.abbreviation || name.slice(0, 3).toUpperCase());
  const logo = extractTeamLogo(team);
  return { id, name, abbreviation, logo };
}

export function normalizeEspnEventToMatch(rawEvent, leagueSlug) {
  if (!rawEvent || typeof rawEvent !== 'object') return null;
  const id = String(rawEvent.id || '').trim();
  if (!id) return null;

  const comp =
    Array.isArray(rawEvent.competitions) && rawEvent.competitions.length > 0
      ? rawEvent.competitions[0]
      : {};
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeComp =
    competitors.find((c) => c?.homeAway === 'home') || competitors[0] || {};
  const awayComp =
    competitors.find((c) => c?.homeAway === 'away') || competitors[1] || {};

  const statusObj = comp.status || rawEvent.status || {};
  const statusType = statusObj.type || {};
  const rawState = String(statusType.state || 'pre').toLowerCase();
  const state = rawState === 'in' || rawState === 'post' ? rawState : 'pre';
  const completed = statusType.completed === true || state === 'post';

  const rawDate = typeof comp.date === 'string' ? comp.date : typeof rawEvent.date === 'string' ? rawEvent.date : null;
  const parsedMs = rawDate ? Date.parse(rawDate) : Number.NaN;
  const lockAtMillis = Number.isFinite(parsedMs) ? parsedMs : null;
  const dateIso = lockAtMillis !== null ? new Date(lockAtMillis).toISOString() : null;

  const homeTeam = normalizeTeam(homeComp, 'Home');
  const awayTeam = normalizeTeam(awayComp, 'Away');
  const homeScore = state === 'pre' && !completed ? null : parseOptionalScore(homeComp.score);
  const awayScore = state === 'pre' && !completed ? null : parseOptionalScore(awayComp.score);

  const venue = comp.venue || rawEvent.venue || {};
  const venueName =
    typeof venue.fullName === 'string'
      ? venue.fullName
      : typeof venue.displayName === 'string'
        ? venue.displayName
        : '';

  return {
    id,
    leagueSlug,
    name: String(rawEvent.name || `${homeTeam.name} vs ${awayTeam.name}`),
    shortName: String(rawEvent.shortName || `${homeTeam.abbreviation} vs ${awayTeam.abbreviation}`),
    date: dateIso,
    dateAden: dateIso ? formatAdenDateTime(dateIso) : '',
    lockAt: dateIso,
    lockAtMillis,
    state,
    completed,
    statusDetail: String(statusType.shortDetail || statusType.detail || statusType.description || ''),
    clock: String(statusObj.displayClock || ''),
    homeTeam,
    awayTeam,
    homeScore,
    awayScore,
    venueName,
  };
}

export function normalizeEspnStandings(rawStandings, leagueMeta) {
  if (!rawStandings || typeof rawStandings !== 'object') return null;
  const children = Array.isArray(rawStandings.children) ? rawStandings.children : [];
  if (children.length === 0) return null;

  const currentYear = new Date().getUTCFullYear();
  const groups = children
    .map((group) => {
      const rawEntries = Array.isArray(group?.standings?.entries) ? group.standings.entries : [];
      const entries = rawEntries.map((entry, idx) => {
        const statsList = Array.isArray(entry.stats) ? entry.stats : [];
        const findStat = (names) => {
          for (const n of names) {
            const found = statsList.find((s) => s?.name === n);
            if (found && found.displayValue != null) return String(found.displayValue);
          }
          return '0';
        };
        const team = entry.team || {};
        const noteDesc =
          entry.note && typeof entry.note.description === 'string' ? entry.note.description : null;
        return {
          rank: Number(findStat(['rank'])) || idx + 1,
          team: {
            id: String(team.id || ''),
            name: String(team.name || team.displayName || 'Team'),
            displayName: String(team.displayName || team.name || 'Team'),
            abbreviation: String(team.abbreviation || ''),
            logo: extractTeamLogo(team),
          },
          played: findStat(['gamesPlayed']),
          wins: findStat(['wins']),
          draws: findStat(['ties', 'draws']),
          losses: findStat(['losses']),
          goalsFor: findStat(['pointsFor', 'goalsFor']),
          goalsAgainst: findStat(['pointsAgainst', 'goalsAgainst']),
          goalDiff: findStat(['pointDifferential', 'goalDifference']),
          points: findStat(['points']),
          note: noteDesc,
        };
      });

      return {
        id: String(group.id || 'overall'),
        name: String(group.name || leagueMeta.name),
        abbreviation: String(group.abbreviation || 'Table'),
        season: Number(group?.standings?.season) || currentYear,
        entries,
      };
    })
    .filter((g) => g.entries.length > 0);

  if (groups.length === 0) return null;

  return {
    leagueSlug: leagueMeta.slug,
    name: String(rawStandings.name || leagueMeta.name),
    abbreviation: String(rawStandings.abbreviation || leagueMeta.abbreviation),
    season: Number(rawStandings.season) || groups[0].season || currentYear,
    groups,
  };
}

export function buildMatchesSnapshot({
  leagues = LEAGUE_CATALOG,
  matchesByLeague = {},
  standingsByLeague = {},
  generatedAt = new Date().toISOString(),
  source = 'github-actions-cron',
} = {}) {
  const normalizedLeagues = leagues.map((item) => ({
    id: item.slug,
    slug: item.slug,
    name: item.name,
    abbreviation: item.abbreviation,
    country: item.country,
    kind: item.kind,
    sort_order: item.sort_order,
    logo: item.logo || '',
  }));

  return {
    version: 1,
    generatedAt,
    source,
    leagues: normalizedLeagues,
    matchesByLeague,
    standingsByLeague,
  };
}

async function fetchJsonWithTimeout(url, extraHeaders = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'NitroMatchesCron/1.0',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return null;
    }
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Selects single-day YYYYMMDD match dates from an ESPN league calendar array.
 * ESPN soccer scoreboard rejects YYYYMMDD-YYYYMMDD ranges with HTTP 400, so
 * we query individual active matchdays: recent completed days (for settlement)
 * plus upcoming scheduled matchdays (for open predictions).
 */
export function selectCalendarMatchDates(
  calendar,
  now = new Date(),
  { pastDays = 2, maxPastDates = 2, futureDays = 30, maxFutureDates = 5 } = {}
) {
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const minPastMs = todayUtcMs - pastDays * 24 * 60 * 60 * 1000;
  const maxFutureMs = todayUtcMs + futureDays * 24 * 60 * 60 * 1000;

  const pastYmd = new Set();
  const futureYmd = new Set();

  if (Array.isArray(calendar)) {
    for (const rawEntry of calendar) {
      const iso = typeof rawEntry === 'string' ? rawEntry : rawEntry?.startDate || rawEntry?.value;
      if (typeof iso !== 'string') continue;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) continue;
      const ymd = formatUtcYmd(new Date(ms));
      if (ms >= minPastMs && ms < todayUtcMs) {
        pastYmd.add(ymd);
      } else if (ms >= todayUtcMs && ms <= maxFutureMs) {
        futureYmd.add(ymd);
      }
    }
  }

  const selectedPast = Array.from(pastYmd).sort().slice(-maxPastDates);
  const selectedFuture = Array.from(futureYmd).sort().slice(0, maxFutureDates);

  // Fallback when a league returns no calendar entries: check today + next 2 days
  if (selectedPast.length === 0 && selectedFuture.length === 0) {
    return [0, 1, 2].map((offset) =>
      formatUtcYmd(new Date(todayUtcMs + offset * 24 * 60 * 60 * 1000))
    );
  }

  return Array.from(new Set([...selectedPast, ...selectedFuture])).sort();
}

export async function fetchAllFootballData({ now = new Date() } = {}) {
  // Optional secret API key from GitHub Actions environment (never logged or written to output)
  const optionalApiKey = (process.env.FOOTBALL_API_KEY || '').trim();
  const optionalHeaders = optionalApiKey ? { 'X-Nitro-Optional-Key-Present': '1' } : {};
  void optionalHeaders;

  const leaguesWithLogos = [];
  const matchesByLeague = {};
  const standingsByLeague = {};

  const BATCH_SIZE = 4;
  for (let i = 0; i < LEAGUE_CATALOG.length; i += BATCH_SIZE) {
    const batch = LEAGUE_CATALOG.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (leagueMeta) => {
        const baseSbUrl = `${UPSTREAM_SCOREBOARD_BASE}/${encodeURIComponent(leagueMeta.slug)}/scoreboard`;
        const defaultSb = await fetchJsonWithTimeout(baseSbUrl);
        let leagueLogo = '';

        const leagueInfo =
          defaultSb && Array.isArray(defaultSb.leagues) && defaultSb.leagues[0]
            ? defaultSb.leagues[0]
            : null;
        if (leagueInfo) {
          leagueLogo = extractTeamLogo(leagueInfo);
        }

        const byEventId = new Map();
        const collectEvents = (rawPayload) => {
          const events = Array.isArray(rawPayload?.events) ? rawPayload.events : [];
          for (const ev of events) {
            const normalized = normalizeEspnEventToMatch(ev, leagueMeta.slug);
            if (normalized) {
              byEventId.set(normalized.id, normalized);
            }
          }
        };

        collectEvents(defaultSb);

        // Fetch recent + upcoming single-day matchdays from the league calendar
        const calendarDates = selectCalendarMatchDates(leagueInfo?.calendar, now);
        const dayPayloads = await Promise.all(
          calendarDates.map((ymd) =>
            fetchJsonWithTimeout(`${baseSbUrl}?dates=${encodeURIComponent(ymd)}`)
          )
        );
        for (const payload of dayPayloads) {
          collectEvents(payload);
        }

        matchesByLeague[leagueMeta.slug] = Array.from(byEventId.values()).sort(
          (a, b) => (a.lockAtMillis ?? 0) - (b.lockAtMillis ?? 0)
        );

        const isCupOnly = leagueMeta.slug.includes('fa') || leagueMeta.slug.includes('copa');
        if (!isCupOnly) {
          const stUrl = `${UPSTREAM_STANDINGS_BASE}/${encodeURIComponent(leagueMeta.slug)}/standings`;
          const rawSt = await fetchJsonWithTimeout(stUrl);
          const normalizedSt = normalizeEspnStandings(rawSt, leagueMeta);
          if (normalizedSt) {
            standingsByLeague[leagueMeta.slug] = normalizedSt;
          }
        }

        leaguesWithLogos.push({
          ...leagueMeta,
          logo: leagueLogo,
        });
      })
    );
  }

  leaguesWithLogos.sort((a, b) => a.sort_order - b.sort_order);

  return buildMatchesSnapshot({
    leagues: leaguesWithLogos,
    matchesByLeague,
    standingsByLeague,
    generatedAt: now.toISOString(),
    source: 'github-actions-cron',
  });
}

async function triggerOptionalAutoSettlement(snapshot) {
  const endpoint = (process.env.NITRO_SETTLE_ENDPOINT || '').trim();
  const adminToken = (process.env.NITRO_SETTLE_ADMIN_TOKEN || '').trim();
  if (!endpoint || !adminToken) {
    return;
  }

  const finishedLeagueSlugs = Object.entries(snapshot.matchesByLeague || {})
    .filter(([, list]) => Array.isArray(list) && list.some((m) => m && m.completed === true))
    .map(([slug]) => slug);

  if (finishedLeagueSlugs.length === 0) {
    console.log('[fetch-matches] No completed matches in snapshot — skipping settlement webhook.');
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ leagueSlugs: finishedLeagueSlugs }),
      signal: controller.signal,
    });
    const text = await response.text().catch(() => '');
    if (response.ok) {
      console.log(
        `[fetch-matches] Auto-settlement webhook succeeded (${response.status}) for ${finishedLeagueSlugs.length} leagues.`
      );
    } else {
      console.warn(
        `[fetch-matches] Auto-settlement webhook returned HTTP ${response.status}: ${text.slice(0, 200)}`
      );
    }
  } catch (err) {
    console.warn(
      '[fetch-matches] Optional auto-settlement webhook failed (non-fatal):',
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const outPath = path.resolve(process.cwd(), 'public/data/matches.json');
  const snapshot = await fetchAllFootballData();

  const totalMatches = Object.values(snapshot.matchesByLeague).reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
    0
  );
  const totalStandings = Object.keys(snapshot.standingsByLeague).length;

  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  console.log(
    `[fetch-matches] Wrote ${outPath} (${snapshot.leagues.length} leagues, ${totalMatches} matches, ${totalStandings} standings tables) at ${snapshot.generatedAt}`
  );

  await triggerOptionalAutoSettlement(snapshot);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error('[fetch-matches] Fatal error:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
