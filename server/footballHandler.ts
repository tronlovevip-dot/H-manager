import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  authenticateCaller,
  authenticateCallerOptional,
  enforceApiRateLimit,
  extractClientIpKey,
  isVerifiedAdminCaller,
  readJsonBody,
  sanitizeArabicServerError,
  sendJson,
} from './firestoreRestCore';
import {
  listUserPredictions,
  readLeaderboardTop50,
  readLeaguesCachedOrLive,
  readMatchPredictionsSummary,
  readScoreboardCachedOrLive,
  readStandingsCachedOrLive,
  redeemPredictionPrize,
  settlePredictions,
  syncFootballCacheToFirestore,
  upsertUserPrediction,
  type SettlePredictionsOptions,
  type UpsertPredictionInput,
} from './services/footballFirestoreService';
import { findStaticMatchById } from './services/staticMatchesReader';
import {
  buildEspnMatchSummaryUrl,
  normalizeEspnMatchSummaryPayload,
} from '../src/utils/espnMatchSummaryNormalizer';
import type { MatchDetailsSummary } from '../src/services/footballFirestoreService';

interface CachedMatchSummaryEntry {
  expiresAt: number;
  leagueSlug: string;
  source: 'espn_live' | 'static_fallback';
  summary: MatchDetailsSummary;
}

const MATCH_SUMMARY_CACHE_MAX_ENTRIES = 150;
const MATCH_SUMMARY_TTL_LIVE_MS = 60_000;
const MATCH_SUMMARY_TTL_COMPLETED_MS = 10 * 60_000;
const MATCH_SUMMARY_TTL_DEFAULT_MS = 3 * 60_000;
const ESPN_SUMMARY_TIMEOUT_MS = 8_000;

const matchSummaryCache = new Map<string, CachedMatchSummaryEntry>();

function pruneMatchSummaryCache(now: number): void {
  for (const [key, entry] of matchSummaryCache.entries()) {
    if (entry.expiresAt <= now) {
      matchSummaryCache.delete(key);
    }
  }
  while (matchSummaryCache.size >= MATCH_SUMMARY_CACHE_MAX_ENTRIES) {
    const oldestKey = matchSummaryCache.keys().next().value;
    if (!oldestKey) break;
    matchSummaryCache.delete(oldestKey);
  }
}

async function fetchEspnMatchSummaryFromServer(
  slug: string,
  eventId: string,
  fallbackVenue?: string | null
): Promise<MatchDetailsSummary | null> {
  const url = buildEspnMatchSummaryUrl(slug, eventId);
  if (!url) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ESPN_SUMMARY_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'NitroHotspotPortal/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const raw = (await response.json()) as unknown;
    return normalizeEspnMatchSummaryPayload(raw, {
      venueName: fallbackVenue,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[NITRO football] ESPN match summary fetch failed:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseUrlParts(req: IncomingMessage): { pathname: string; searchParams: URLSearchParams } {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  return {
    pathname: parsed.pathname.replace(/\/+$/, '') || '/',
    searchParams: parsed.searchParams,
  };
}

function safeDecodeSlug(raw: string): string {
  try {
    return decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    throw Object.assign(new Error('رمز البطولة في الرابط غير صالح.'), { status: 400 });
  }
}

export async function handleFootballApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const { pathname, searchParams } = parseUrlParts(req);

  const isFootballRoute =
    pathname.startsWith('/api/football/') ||
    pathname === '/api/football' ||
    pathname.startsWith('/api/predictions/') ||
    pathname === '/api/predictions';

  if (!isFootballRoute) {
    return false;
  }

  const method = (req.method || 'GET').toUpperCase();
  const ipKey = extractClientIpKey(req);

  try {
    // 1. GET /api/football/leagues
    if (method === 'GET' && pathname === '/api/football/leagues') {
      enforceApiRateLimit({
        bucket: 'football_read',
        identityKey: ipKey,
        limit: 90,
        windowMs: 60_000,
      });
      const caller = await authenticateCallerOptional(req);
      const kind = searchParams.get('kind') || 'all';
      const availableOnly = searchParams.get('availableOnly') === 'true';
      const forceLive = searchParams.get('fresh') === 'true';
      const result = await readLeaguesCachedOrLive(caller, { kind, availableOnly, forceLive });
      sendJson(res, 200, { ok: true, source: result.source, ...result.data });
      return true;
    }

    // 2. GET /api/football/scoreboard/:slug
    const scoreboardMatch = pathname.match(/^\/api\/football\/scoreboard\/([^/]+)$/);
    if (method === 'GET' && scoreboardMatch) {
      enforceApiRateLimit({
        bucket: 'football_read',
        identityKey: ipKey,
        limit: 90,
        windowMs: 60_000,
      });
      const slug = safeDecodeSlug(scoreboardMatch[1]);
      const dateKey = searchParams.get('dates') || '';
      const forceLive = searchParams.get('fresh') === 'true';
      const caller = await authenticateCallerOptional(req);
      const result = await readScoreboardCachedOrLive(caller, slug, dateKey, { forceLive });
      sendJson(res, 200, { ok: true, source: result.source, ...result.data });
      return true;
    }

    // 3. GET /api/football/standings/:slug
    const standingsMatch = pathname.match(/^\/api\/football\/standings\/([^/]+)$/);
    if (method === 'GET' && standingsMatch) {
      enforceApiRateLimit({
        bucket: 'football_read',
        identityKey: ipKey,
        limit: 90,
        windowMs: 60_000,
      });
      const slug = safeDecodeSlug(standingsMatch[1]);
      const season = searchParams.get('season');
      const forceLive = searchParams.get('fresh') === 'true';
      const caller = await authenticateCallerOptional(req);
      const result = await readStandingsCachedOrLive(caller, slug, season, { forceLive });
      sendJson(res, 200, { ok: true, source: result.source, ...result.data });
      return true;
    }

    // 3b. GET /api/football/match/:slug/:eventId (Match details, timeline & stats via ESPN + TTL cache)
    const matchDetailMatch = pathname.match(/^\/api\/football\/match\/([^/]+)\/([^/]+)$/);
    if (method === 'GET' && matchDetailMatch) {
      enforceApiRateLimit({
        bucket: 'football_read',
        identityKey: ipKey,
        limit: 90,
        windowMs: 60_000,
      });
      const slug = safeDecodeSlug(matchDetailMatch[1]);
      let eventId = '';
      try {
        eventId = decodeURIComponent(matchDetailMatch[2]).trim();
      } catch {
        sendJson(res, 400, { ok: false, error: 'معرف المباراة غير صالح.' });
        return true;
      }
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) {
        sendJson(res, 400, { ok: false, error: 'معرف المباراة غير صالح.' });
        return true;
      }

      const forceFresh = searchParams.get('fresh') === 'true';
      const cacheKey = `${slug}:${eventId}`;
      const now = Date.now();
      if (!forceFresh) {
        const cached = matchSummaryCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          sendJson(res, 200, {
            ok: true,
            source: cached.source,
            leagueSlug: cached.leagueSlug,
            eventId,
            summary: cached.summary,
          });
          return true;
        }
      }

      const found = await findStaticMatchById(slug, eventId);
      const resolvedSlug = found?.match.leagueSlug || slug;
      const liveSummary = await fetchEspnMatchSummaryFromServer(
        resolvedSlug,
        eventId,
        found?.match.venueName
      );

      if (liveSummary) {
        const ttlMs = found?.match.completed
          ? MATCH_SUMMARY_TTL_COMPLETED_MS
          : found?.match.state === 'in'
          ? MATCH_SUMMARY_TTL_LIVE_MS
          : MATCH_SUMMARY_TTL_DEFAULT_MS;
        pruneMatchSummaryCache(now);
        matchSummaryCache.set(cacheKey, {
          expiresAt: now + ttlMs,
          leagueSlug: resolvedSlug,
          source: 'espn_live',
          summary: liveSummary,
        });
        sendJson(res, 200, {
          ok: true,
          source: 'espn_live',
          leagueSlug: resolvedSlug,
          eventId,
          summary: liveSummary,
        });
        return true;
      }

      if (!found) {
        sendJson(res, 404, {
          ok: false,
          error: 'تفاصيل هذه المباراة غير متوفرة حالياً.',
        });
        return true;
      }

      const fallbackSummary: MatchDetailsSummary = {
        keyEvents: [],
        commentary: [],
        boxscore: { teams: [] },
        gameInfo: found.match.venueName
          ? { venue: { fullName: found.match.venueName } }
          : {},
        updatedAt: found.updatedAt || new Date().toISOString(),
        unavailableReason:
          'تعذر جلب أحداث وإحصائيات المباراة من المصدر حالياً. يرجى المحاولة لاحقاً.',
      };
      sendJson(res, 200, {
        ok: true,
        source: 'static_fallback',
        leagueSlug: resolvedSlug,
        eventId,
        summary: fallbackSummary,
      });
      return true;
    }

    // 3c. GET /api/football/matches/:eventId/predictions (Aggregated match predictors & post-settlement tiers)
    const matchPredictionsMatch = pathname.match(
      /^\/api\/football\/matches\/([^/]+)\/predictions$/
    );
    if (method === 'GET' && matchPredictionsMatch) {
      enforceApiRateLimit({
        bucket: 'football_read',
        identityKey: ipKey,
        limit: 90,
        windowMs: 60_000,
      });
      let decodedEventId = '';
      try {
        decodedEventId = decodeURIComponent(matchPredictionsMatch[1]).trim();
      } catch {
        sendJson(res, 400, { ok: false, error: 'معرف المباراة في الرابط غير صالح.' });
        return true;
      }
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(decodedEventId)) {
        sendJson(res, 400, { ok: false, error: 'معرف المباراة غير صالح.' });
        return true;
      }
      const caller = await authenticateCallerOptional(req);
      const result = await readMatchPredictionsSummary(caller, decodedEventId);
      sendJson(res, 200, result);
      return true;
    }

    // 5. POST /api/predictions (Authenticated verified user)
    if (method === 'POST' && pathname === '/api/predictions') {
      const caller = await authenticateCaller(req);
      enforceApiRateLimit({
        bucket: 'football_predictions_write',
        identityKey: `${caller.uid}:${ipKey}`,
        limit: 30,
        windowMs: 60_000,
      });
      const body = await readJsonBody(req, 16 * 1024);
      const input: UpsertPredictionInput = {
        leagueSlug: typeof body.leagueSlug === 'string' ? body.leagueSlug : '',
        eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
        predictionKind: body.predictionKind === 'champion' ? 'champion' : 'match',
        predictedHome: typeof body.predictedHome === 'number' ? body.predictedHome : undefined,
        predictedAway: typeof body.predictedAway === 'number' ? body.predictedAway : undefined,
        championTeamId:
          typeof body.championTeamId === 'string' ? body.championTeamId : undefined,
        championTeamName:
          typeof body.championTeamName === 'string' ? body.championTeamName : undefined,
      };
      const result = await upsertUserPrediction(caller, input);
      sendJson(res, 200, result);
      return true;
    }

    // 6. GET /api/predictions/me (Authenticated verified user)
    if (method === 'GET' && pathname === '/api/predictions/me') {
      const caller = await authenticateCaller(req);
      enforceApiRateLimit({
        bucket: 'football_predictions_read',
        identityKey: caller.uid,
        limit: 60,
        windowMs: 60_000,
      });
      const rawLimit = Number(searchParams.get('limit') || '50');
      const limit = Number.isFinite(rawLimit) ? rawLimit : 50;
      const result = await listUserPredictions(caller, limit);
      sendJson(res, 200, result);
      return true;
    }

    // 7. GET /api/predictions/leaderboard (Authenticated verified user)
    if (method === 'GET' && pathname === '/api/predictions/leaderboard') {
      const caller = await authenticateCaller(req);
      enforceApiRateLimit({
        bucket: 'football_leaderboard_read',
        identityKey: caller.uid,
        limit: 60,
        windowMs: 60_000,
      });
      const leaderboard = await readLeaderboardTop50(caller);
      sendJson(res, 200, { ok: true, ...leaderboard });
      return true;
    }

    // 9. POST /api/predictions/redeem-prize (Authenticated verified user — single atomic Firestore Transaction)
    if (method === 'POST' && pathname === '/api/predictions/redeem-prize') {
      const caller = await authenticateCaller(req);
      enforceApiRateLimit({
        bucket: 'football_prize_redeem',
        identityKey: `${caller.uid}:${ipKey}`,
        limit: 10,
        windowMs: 60_000,
      });
      const result = await redeemPredictionPrize(caller);
      sendJson(res, 200, result);
      return true;
    }

    // 10. POST /api/football/sync (Admin-protected — sync football cache to Firestore)
    if (method === 'POST' && pathname === '/api/football/sync') {
      const caller = await authenticateCaller(req);
      const isAdmin = await isVerifiedAdminCaller(caller);
      if (!isAdmin) {
        sendJson(res, 403, {
          ok: false,
          error: 'صلاحية الإدارة العليا مطلوبة لمزامنة بيانات المباريات.',
        });
        return true;
      }
      enforceApiRateLimit({
        bucket: 'football_admin_sync',
        identityKey: `${caller.uid}:${ipKey}`,
        limit: 12,
        windowMs: 60_000,
      });
      const body = await readJsonBody(req, 32 * 1024);
      const leagueSlugs = Array.isArray(body.leagueSlugs)
        ? body.leagueSlugs.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : undefined;
      const result = await syncFootballCacheToFirestore(caller, {
        leagueSlugs,
        includeStandings: body.includeStandings !== false,
        includeAllLeagues: body.includeAllLeagues === true,
      });
      sendJson(res, 200, result);
      return true;
    }

    // 11. POST /api/football/settle (Admin-protected — settle finished match/champion predictions)
    if (method === 'POST' && pathname === '/api/football/settle') {
      const caller = await authenticateCaller(req);
      const isAdmin = await isVerifiedAdminCaller(caller);
      if (!isAdmin) {
        sendJson(res, 403, {
          ok: false,
          error: 'صلاحية الإدارة العليا مطلوبة لتسوية توقعات المباريات.',
        });
        return true;
      }
      enforceApiRateLimit({
        bucket: 'football_admin_settle',
        identityKey: `${caller.uid}:${ipKey}`,
        limit: 12,
        windowMs: 60_000,
      });
      const body = await readJsonBody(req, 32 * 1024);
      const options: SettlePredictionsOptions = {};
      if (Array.isArray(body.leagueSlugs)) {
        const cleaned = body.leagueSlugs.filter(
          (s): s is string => typeof s === 'string' && s.trim().length > 0
        );
        if (cleaned.length > 0) {
          options.leagueSlugs = cleaned;
        }
      }
      if (body.manualResult && typeof body.manualResult === 'object') {
        const mr = body.manualResult as Record<string, unknown>;
        options.manualResult = {
          leagueSlug: typeof mr.leagueSlug === 'string' ? mr.leagueSlug : '',
          eventId: typeof mr.eventId === 'string' ? mr.eventId : '',
          homeScore: Number(mr.homeScore),
          awayScore: Number(mr.awayScore),
        };
      }
      if (body.manualChampion && typeof body.manualChampion === 'object') {
        const mc = body.manualChampion as Record<string, unknown>;
        options.manualChampion = {
          leagueSlug: typeof mc.leagueSlug === 'string' ? mc.leagueSlug : '',
          championTeamId: typeof mc.championTeamId === 'string' ? mc.championTeamId : '',
          championTeamName: typeof mc.championTeamName === 'string' ? mc.championTeamName : '',
          bonusPoints:
            typeof mc.bonusPoints === 'number' && Number.isFinite(mc.bonusPoints)
              ? mc.bonusPoints
              : undefined,
        };
      }
      const result = await settlePredictions(caller, options);
      sendJson(res, 200, result);
      return true;
    }

    sendJson(res, 405, {
      ok: false,
      error: 'طريقة الطلب غير مدعومة لهذا المسار.',
    });
    return true;
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const retryAfter = (err as { retryAfterSeconds?: number })?.retryAfterSeconds;
    if (status === 429 && typeof retryAfter === 'number') {
      res.setHeader('Retry-After', String(retryAfter));
    }
    if (status >= 500) {
      console.error('[NITRO football API error]', err);
    }
    sendJson(res, status, {
      ok: false,
      error: sanitizeArabicServerError(
        err,
        'تعذر إتمام الطلب في خدمة مباريات كرة القدم والتوقعات حالياً.'
      ),
    });
    return true;
  }
}
