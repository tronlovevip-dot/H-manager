import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface StaticLeagueCatalogEntry {
  id: string;
  slug: string;
  name: string;
  abbreviation: string;
  country: string;
  kind: 'club' | 'international' | string;
  sort_order: number;
  logo?: string;
}

export interface StaticFootballMatch {
  id: string;
  leagueSlug: string;
  name: string;
  shortName: string;
  date: string | null;
  dateAden?: string;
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

export interface StaticFootballStandingEntry {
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

export interface StaticFootballStandingGroup {
  id: string;
  name: string;
  abbreviation: string;
  season: number;
  entries: StaticFootballStandingEntry[];
}

export interface StaticFootballLeagueStandings {
  leagueSlug: string;
  name: string;
  abbreviation: string;
  season: number;
  groups: StaticFootballStandingGroup[];
}

export interface StaticMatchesSnapshot {
  version: number;
  generatedAt: string;
  source: string;
  leagues: StaticLeagueCatalogEntry[];
  matchesByLeague: Record<string, StaticFootballMatch[]>;
  standingsByLeague: Record<string, StaticFootballLeagueStandings>;
}

export const LEAGUE_CATALOG: StaticLeagueCatalogEntry[] = [
  { id: 'eng.1', slug: 'eng.1', name: 'Premier League', abbreviation: 'EPL', country: 'England', kind: 'club', sort_order: 1 },
  { id: 'esp.1', slug: 'esp.1', name: 'LaLiga', abbreviation: 'LALIGA', country: 'Spain', kind: 'club', sort_order: 2 },
  { id: 'uefa.champions', slug: 'uefa.champions', name: 'UEFA Champions League', abbreviation: 'UCL', country: 'Europe', kind: 'international', sort_order: 3 },
  { id: 'ita.1', slug: 'ita.1', name: 'Serie A', abbreviation: 'SERIE A', country: 'Italy', kind: 'club', sort_order: 4 },
  { id: 'ger.1', slug: 'ger.1', name: 'Bundesliga', abbreviation: 'BUN', country: 'Germany', kind: 'club', sort_order: 5 },
  { id: 'fra.1', slug: 'fra.1', name: 'Ligue 1', abbreviation: 'L1', country: 'France', kind: 'club', sort_order: 6 },
  { id: 'ksa.1', slug: 'ksa.1', name: 'Saudi Pro League', abbreviation: 'SPL', country: 'Saudi Arabia', kind: 'club', sort_order: 7 },
  { id: 'uefa.europa', slug: 'uefa.europa', name: 'UEFA Europa League', abbreviation: 'UEL', country: 'Europe', kind: 'international', sort_order: 8 },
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

export const HIGHLIGHT_SLUGS = [
  'eng.1',
  'esp.1',
  'uefa.champions',
  'ita.1',
  'ger.1',
  'fra.1',
  'ksa.1',
];

const DEFAULT_GITHUB_REPO = 'H-manager/H-manager';
const MEMORY_TTL_MS = 60_000;
const CDN_FETCH_TIMEOUT_MS = 5_000;

let cachedSnapshot: { data: StaticMatchesSnapshot; loadedAt: number } | null = null;
let overrideSnapshotForTests: StaticMatchesSnapshot | null = null;

export function findCatalogEntry(rawSlug: unknown): StaticLeagueCatalogEntry | null {
  if (typeof rawSlug !== 'string') return null;
  const slug = rawSlug.trim().toLowerCase();
  if (!slug || !/^[a-z0-9._-]{2,40}$/.test(slug)) return null;
  return LEAGUE_CATALOG.find((item) => item.slug === slug) || null;
}

export function getMatchesCdnUrl(): string {
  const repo = (process.env.VITE_GITHUB_REPO || process.env.GITHUB_REPOSITORY || DEFAULT_GITHUB_REPO).trim();
  const cleanRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) ? repo : DEFAULT_GITHUB_REPO;
  return `https://cdn.jsdelivr.net/gh/${cleanRepo}@main/public/data/matches.json`;
}

function createEmptySnapshot(): StaticMatchesSnapshot {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'static-fallback',
    leagues: LEAGUE_CATALOG,
    matchesByLeague: {},
    standingsByLeague: {},
  };
}

function normalizeSnapshot(raw: unknown): StaticMatchesSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const leagues =
    Array.isArray(obj.leagues) && obj.leagues.length > 0
      ? (obj.leagues as StaticLeagueCatalogEntry[])
      : LEAGUE_CATALOG;
  const matchesByLeague =
    obj.matchesByLeague && typeof obj.matchesByLeague === 'object'
      ? (obj.matchesByLeague as Record<string, StaticFootballMatch[]>)
      : {};
  const standingsByLeague =
    obj.standingsByLeague && typeof obj.standingsByLeague === 'object'
      ? (obj.standingsByLeague as Record<string, StaticFootballLeagueStandings>)
      : {};

  return {
    version: typeof obj.version === 'number' ? obj.version : 1,
    generatedAt:
      typeof obj.generatedAt === 'string' && obj.generatedAt
        ? obj.generatedAt
        : new Date().toISOString(),
    source: typeof obj.source === 'string' && obj.source ? obj.source : 'static-json',
    leagues,
    matchesByLeague,
    standingsByLeague,
  };
}

function readLocalMatchesFile(): StaticMatchesSnapshot | null {
  const candidates = [
    resolve(process.cwd(), 'public/data/matches.json'),
    resolve(process.cwd(), 'dist/data/matches.json'),
  ];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      const normalized = normalizeSnapshot(parsed);
      if (normalized) return normalized;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function fetchCdnMatchesFile(): Promise<StaticMatchesSnapshot | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CDN_FETCH_TIMEOUT_MS);
  try {
    const cacheBucket = Math.floor(Date.now() / (5 * 60 * 1000));
    const res = await fetch(`${getMatchesCdnUrl()}?t=${cacheBucket}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const parsed = await res.json();
    return normalizeSnapshot(parsed);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function readStaticMatchesSnapshot(options?: {
  forceRefresh?: boolean;
}): Promise<StaticMatchesSnapshot> {
  if (overrideSnapshotForTests) {
    return overrideSnapshotForTests;
  }

  const now = Date.now();
  if (!options?.forceRefresh && cachedSnapshot && now - cachedSnapshot.loadedAt < MEMORY_TTL_MS) {
    return cachedSnapshot.data;
  }

  // Prefer fresh jsDelivr CDN snapshot when forceRefresh is requested, falling back to local matches.json
  if (options?.forceRefresh) {
    const remote = await fetchCdnMatchesFile();
    if (remote) {
      cachedSnapshot = { data: remote, loadedAt: now };
      return remote;
    }
  }

  const local = readLocalMatchesFile();
  if (local) {
    cachedSnapshot = { data: local, loadedAt: now };
    return local;
  }

  const remote = await fetchCdnMatchesFile();
  if (remote) {
    cachedSnapshot = { data: remote, loadedAt: now };
    return remote;
  }

  return createEmptySnapshot();
}

export async function getStaticLeagues(options?: {
  kind?: string;
  availableOnly?: boolean;
  forceRefresh?: boolean;
}): Promise<{
  meta: {
    kind: string;
    availableOnly: boolean;
    count: number;
    generatedAt: string;
    source: string;
  };
  leagues: StaticLeagueCatalogEntry[];
}> {
  const snapshot = await readStaticMatchesSnapshot({ forceRefresh: options?.forceRefresh });
  const kind = typeof options?.kind === 'string' && options.kind.trim() ? options.kind.trim() : 'all';
  const availableOnly = Boolean(options?.availableOnly);

  let leagues = [...snapshot.leagues];
  if (kind !== 'all') {
    leagues = leagues.filter((l) => l.kind === kind);
  }
  if (availableOnly) {
    leagues = leagues.filter((l) => (snapshot.matchesByLeague[l.slug]?.length ?? 0) > 0);
  }

  return {
    meta: {
      kind,
      availableOnly,
      count: leagues.length,
      generatedAt: snapshot.generatedAt,
      source: snapshot.source,
    },
    leagues,
  };
}

export async function getStaticScoreboard(
  rawSlug: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  leagueSlug: string;
  league: StaticLeagueCatalogEntry;
  events: StaticFootballMatch[];
  updatedAt: string;
} | null> {
  const entry = findCatalogEntry(rawSlug);
  if (!entry) return null;

  const snapshot = await readStaticMatchesSnapshot({ forceRefresh: options?.forceRefresh });
  const leagueMeta = snapshot.leagues.find((l) => l.slug === entry.slug) || entry;
  const events = Array.isArray(snapshot.matchesByLeague[entry.slug])
    ? snapshot.matchesByLeague[entry.slug]
    : [];

  return {
    leagueSlug: entry.slug,
    league: leagueMeta,
    events,
    updatedAt: snapshot.generatedAt,
  };
}

export async function getStaticStandings(
  rawSlug: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  leagueSlug: string;
  name: string;
  abbreviation: string;
  season: number;
  groups: StaticFootballStandingGroup[];
  updatedAt: string;
} | null> {
  const entry = findCatalogEntry(rawSlug);
  if (!entry) return null;

  const snapshot = await readStaticMatchesSnapshot({ forceRefresh: options?.forceRefresh });
  const standings = snapshot.standingsByLeague[entry.slug];
  if (!standings || !Array.isArray(standings.groups) || standings.groups.length === 0) {
    return null;
  }

  return {
    leagueSlug: entry.slug,
    name: standings.name || entry.name,
    abbreviation: standings.abbreviation || entry.abbreviation,
    season: standings.season || new Date().getUTCFullYear(),
    groups: standings.groups,
    updatedAt: snapshot.generatedAt,
  };
}

export async function findStaticMatchById(
  rawSlug: string,
  eventId: string,
  options?: { forceRefresh?: boolean }
): Promise<{ match: StaticFootballMatch; updatedAt: string } | null> {
  const cleanEventId = eventId.trim();
  if (!cleanEventId) return null;

  const snapshot = await readStaticMatchesSnapshot({ forceRefresh: options?.forceRefresh });
  const entry = findCatalogEntry(rawSlug);

  if (entry) {
    const list = snapshot.matchesByLeague[entry.slug] || [];
    const found = list.find((m) => String(m.id) === cleanEventId);
    if (found) return { match: found, updatedAt: snapshot.generatedAt };
  }

  for (const list of Object.values(snapshot.matchesByLeague)) {
    if (!Array.isArray(list)) continue;
    const found = list.find((m) => String(m.id) === cleanEventId);
    if (found) return { match: found, updatedAt: snapshot.generatedAt };
  }

  return null;
}

export function __clearStaticMatchesCacheForTests(): void {
  cachedSnapshot = null;
  overrideSnapshotForTests = null;
}

export function __setStaticMatchesSnapshotForTests(snapshot: StaticMatchesSnapshot | null): void {
  overrideSnapshotForTests = snapshot;
  cachedSnapshot = null;
}
