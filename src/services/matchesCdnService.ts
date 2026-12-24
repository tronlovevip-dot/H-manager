import type {
  FootballLeagueItem,
  FootballMatchItem,
  FootballStandingGroup,
  MatchDetailsSummary,
} from './footballFirestoreService';
import {
  buildEspnMatchSummaryUrl,
  normalizeEspnMatchSummaryPayload,
} from '../utils/espnMatchSummaryNormalizer';

export interface StaticMatchesJsonPayload {
  version: number;
  generatedAt: string;
  source?: string;
  leagues: FootballLeagueItem[];
  matchesByLeague: Record<string, FootballMatchItem[]>;
  standingsByLeague: Record<
    string,
    {
      leagueSlug: string;
      name: string;
      abbreviation: string;
      season: number;
      groups: FootballStandingGroup[];
    }
  >;
}

const DEFAULT_GITHUB_REPO = 'H-manager/H-manager';
const SNAPSHOT_MEMORY_TTL_MS = 2 * 60 * 1000;
const SNAPSHOT_STORAGE_KEY = 'nitro_static_matches_snapshot_v2';
const SNAPSHOT_STORAGE_TTL_MS = 10 * 60 * 1000;
const CDN_TIMEOUT_MS = 6_000;
const LOCAL_TIMEOUT_MS = 4_000;
const ESPN_SUMMARY_TIMEOUT_MS = 7_000;
const MATCH_SUMMARY_LIVE_TTL_MS = 60_000;
const MATCH_SUMMARY_COMPLETED_TTL_MS = 10 * 60_000;
const MATCH_SUMMARY_DEFAULT_TTL_MS = 3 * 60_000;

export const FALLBACK_LEAGUE_CATALOG: FootballLeagueItem[] = [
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

let memorySnapshot: { data: StaticMatchesJsonPayload; fetchedAt: number } | null = null;
let inFlightSnapshot: Promise<StaticMatchesJsonPayload | null> | null = null;
const matchSummaryMemoryCache = new Map<
  string,
  { summary: MatchDetailsSummary; expiresAt: number }
>();

function resolveGithubRepoSlug(): string {
  const envRepo =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String((import.meta.env as Record<string, unknown>).VITE_GITHUB_REPO || '').trim()
      : '';
  return /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(envRepo) ? envRepo : DEFAULT_GITHUB_REPO;
}

export function buildMatchesCdnUrl(forceRefresh = false): string {
  const repo = resolveGithubRepoSlug();
  const baseUrl = `https://cdn.jsdelivr.net/gh/${repo}@main/public/data/matches.json`;
  const bucket = forceRefresh ? Date.now() : Math.floor(Date.now() / (5 * 60 * 1000));
  return `${baseUrl}?t=${bucket}`;
}

export function buildLocalMatchesFallbackUrl(): string {
  return './data/matches.json';
}

function normalizeSnapshotPayload(raw: unknown): StaticMatchesJsonPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const leagues =
    Array.isArray(obj.leagues) && obj.leagues.length > 0
      ? (obj.leagues as FootballLeagueItem[])
      : FALLBACK_LEAGUE_CATALOG;
  const matchesByLeague =
    obj.matchesByLeague && typeof obj.matchesByLeague === 'object'
      ? (obj.matchesByLeague as Record<string, FootballMatchItem[]>)
      : {};
  const standingsByLeague =
    obj.standingsByLeague && typeof obj.standingsByLeague === 'object'
      ? (obj.standingsByLeague as StaticMatchesJsonPayload['standingsByLeague'])
      : {};

  return {
    version: typeof obj.version === 'number' ? obj.version : 1,
    generatedAt:
      typeof obj.generatedAt === 'string' && obj.generatedAt
        ? obj.generatedAt
        : new Date().toISOString(),
    source: typeof obj.source === 'string' ? obj.source : 'jsdelivr-cdn',
    leagues,
    matchesByLeague,
    standingsByLeague,
  };
}

function readStoredSnapshot(): StaticMatchesJsonPayload | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: number; value?: unknown };
    if (typeof parsed.expiresAt === 'number' && Date.now() <= parsed.expiresAt) {
      return normalizeSnapshotPayload(parsed.value);
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeStoredSnapshot(payload: StaticMatchesJsonPayload): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        expiresAt: Date.now() + SNAPSHOT_STORAGE_TTL_MS,
        value: payload,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown | null> {
  if (typeof fetch !== 'function') return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export async function fetchStaticMatchesSnapshot(options?: {
  forceRefresh?: boolean;
}): Promise<StaticMatchesJsonPayload | null> {
  const forceRefresh = options?.forceRefresh === true;
  const now = Date.now();

  if (!forceRefresh && memorySnapshot && now - memorySnapshot.fetchedAt < SNAPSHOT_MEMORY_TTL_MS) {
    return memorySnapshot.data;
  }

  if (!forceRefresh) {
    const stored = readStoredSnapshot();
    if (stored) {
      memorySnapshot = { data: stored, fetchedAt: now };
      return stored;
    }
  }

  if (inFlightSnapshot) {
    return inFlightSnapshot;
  }

  const hasAnyMatches = (snap: StaticMatchesJsonPayload | null): boolean =>
    Boolean(
      snap &&
        Object.values(snap.matchesByLeague).some(
          (list) => Array.isArray(list) && list.length > 0
        )
    );

  const task = (async (): Promise<StaticMatchesJsonPayload | null> => {
    // 1. Primary source: jsDelivr CDN backed by GitHub Actions 15-minute cron
    const cdnRaw = await fetchJsonWithTimeout(buildMatchesCdnUrl(forceRefresh), CDN_TIMEOUT_MS);
    const cdnPayload = normalizeSnapshotPayload(cdnRaw);
    if (cdnPayload && hasAnyMatches(cdnPayload)) {
      memorySnapshot = { data: cdnPayload, fetchedAt: Date.now() };
      writeStoredSnapshot(cdnPayload);
      return cdnPayload;
    }

    // 2. Fallback source: bundled/local ./data/matches.json (works offline in Android WebView & local web)
    const localRaw = await fetchJsonWithTimeout(buildLocalMatchesFallbackUrl(), LOCAL_TIMEOUT_MS);
    const localPayload = normalizeSnapshotPayload(localRaw);
    if (localPayload && (hasAnyMatches(localPayload) || !cdnPayload)) {
      memorySnapshot = { data: localPayload, fetchedAt: Date.now() };
      writeStoredSnapshot(localPayload);
      return localPayload;
    }

    if (cdnPayload) {
      memorySnapshot = { data: cdnPayload, fetchedAt: Date.now() };
      writeStoredSnapshot(cdnPayload);
      return cdnPayload;
    }

    return null;
  })();

  inFlightSnapshot = task;
  try {
    return await task;
  } finally {
    if (inFlightSnapshot === task) {
      inFlightSnapshot = null;
    }
  }
}

export function getFallbackFootballLeagues(): FootballLeagueItem[] {
  return FALLBACK_LEAGUE_CATALOG.map((item) => ({ ...item }));
}

export async function getStaticCdnLeagues(options?: {
  forceRefresh?: boolean;
}): Promise<{ leagues: FootballLeagueItem[]; updatedAt: string } | null> {
  const snapshot = await fetchStaticMatchesSnapshot(options);
  if (!snapshot) return null;
  return {
    leagues: snapshot.leagues,
    updatedAt: snapshot.generatedAt,
  };
}

export async function getStaticCdnScoreboard(
  slug: string,
  options?: { forceRefresh?: boolean }
): Promise<{ events: FootballMatchItem[]; updatedAt: string } | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const snapshot = await fetchStaticMatchesSnapshot(options);
  if (!snapshot) return null;
  const events = Array.isArray(snapshot.matchesByLeague[cleanSlug])
    ? snapshot.matchesByLeague[cleanSlug]
    : [];
  return {
    events,
    updatedAt: snapshot.generatedAt,
  };
}

export async function getStaticCdnAllScoreboards(
  slugs: string[],
  options?: { forceRefresh?: boolean }
): Promise<{ events: FootballMatchItem[]; updatedAt: string } | null> {
  const snapshot = await fetchStaticMatchesSnapshot(options);
  if (!snapshot) return null;

  const targetSlugs =
    slugs.length > 0 ? slugs : snapshot.leagues.map((l) => l.slug);
  const byId = new Map<string, FootballMatchItem>();

  for (const slug of targetSlugs) {
    const clean = slug.trim().toLowerCase();
    const list = snapshot.matchesByLeague[clean];
    if (!Array.isArray(list)) continue;
    for (const ev of list) {
      if (!ev?.id || byId.has(ev.id)) continue;
      byId.set(ev.id, { ...ev, leagueSlug: ev.leagueSlug || clean });
    }
  }

  return {
    events: Array.from(byId.values()),
    updatedAt: snapshot.generatedAt,
  };
}

export async function getStaticCdnStandings(
  slug: string,
  options?: { forceRefresh?: boolean }
): Promise<{ groups: FootballStandingGroup[]; season: number | null; updatedAt: string } | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const snapshot = await fetchStaticMatchesSnapshot(options);
  if (!snapshot) return null;
  const st = snapshot.standingsByLeague[cleanSlug];
  if (!st || !Array.isArray(st.groups) || st.groups.length === 0) {
    return null;
  }
  return {
    groups: st.groups,
    season: typeof st.season === 'number' ? st.season : null,
    updatedAt: snapshot.generatedAt,
  };
}

export async function getStaticCdnMatchDetailsSummary(
  slug: string,
  eventId: string,
  options?: { forceRefresh?: boolean }
): Promise<MatchDetailsSummary | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const cleanEventId = eventId.trim();
  const snapshot = await fetchStaticMatchesSnapshot({ forceRefresh: false });

  let found: FootballMatchItem | undefined;
  if (snapshot) {
    const leagueMatches = snapshot.matchesByLeague[cleanSlug] || [];
    found = leagueMatches.find((m) => String(m.id) === cleanEventId);
    if (!found) {
      for (const list of Object.values(snapshot.matchesByLeague)) {
        if (!Array.isArray(list)) continue;
        found = list.find((m) => String(m.id) === cleanEventId);
        if (found) break;
      }
    }
  }

  const resolvedSlug = (found?.leagueSlug || cleanSlug).trim().toLowerCase();
  const cacheKey = `${resolvedSlug}:${cleanEventId}`;
  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = matchSummaryMemoryCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.summary;
    }
  }

  const espnUrl = buildEspnMatchSummaryUrl(resolvedSlug, cleanEventId);
  if (espnUrl) {
    const rawEspn = await fetchJsonWithTimeout(espnUrl, ESPN_SUMMARY_TIMEOUT_MS);
    const normalized = normalizeEspnMatchSummaryPayload(rawEspn, {
      venueName: found?.venueName,
      updatedAt: new Date().toISOString(),
    });
    if (normalized) {
      const ttlMs = found?.completed
        ? MATCH_SUMMARY_COMPLETED_TTL_MS
        : found?.state === 'in'
        ? MATCH_SUMMARY_LIVE_TTL_MS
        : MATCH_SUMMARY_DEFAULT_TTL_MS;
      if (matchSummaryMemoryCache.size >= 80) {
        const oldestKey = matchSummaryMemoryCache.keys().next().value;
        if (oldestKey) matchSummaryMemoryCache.delete(oldestKey);
      }
      matchSummaryMemoryCache.set(cacheKey, {
        summary: normalized,
        expiresAt: now + ttlMs,
      });
      return normalized;
    }
  }

  if (!found) return null;
  return {
    keyEvents: [],
    commentary: [],
    boxscore: { teams: [] },
    gameInfo: found.venueName
      ? { venue: { fullName: found.venueName } }
      : {},
    updatedAt: snapshot?.generatedAt || new Date().toISOString(),
    unavailableReason:
      'تعذر تحميل أحداث وإحصائيات المباراة من المصدر المباشر حالياً. تحقق من الاتصال ثم أعد المحاولة.',
  };
}

export function clearStaticMatchesCdnCache(): void {
  memorySnapshot = null;
  inFlightSnapshot = null;
  matchSummaryMemoryCache.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(SNAPSHOT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
