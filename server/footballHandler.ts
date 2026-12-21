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
  type AuthenticatedCaller,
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
  type ManualChampionOverride,
  type ManualResultOverride,
  type SettlePredictionsOptions,
  type UpsertPredictionInput,
} from './services/footballFirestoreService';
import { getMatchSummary } from './services/liveFootballService.js';

async function requireAdminCaller(req: IncomingMessage): Promise<AuthenticatedCaller> {
  const caller = await authenticateCaller(req);
  const isAdmin = await isVerifiedAdminCaller(caller);
  if (!isAdmin) {
    throw Object.assign(new Error('هذا الإجراء مخصص لحساب الإدارة فقط.'), { status: 403 });
  }
  return caller;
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

    // 3b. GET /api/football/match/:slug/:eventId (Match details, timeline & stats via server)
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
      const summary = await getMatchSummary(slug, eventId);
      if (!summary) {
        sendJson(res, 404, {
          ok: false,
          error: 'تفاصيل هذه المباراة غير متوفرة حالياً.',
        });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        leagueSlug: slug,
        eventId,
        summary: {
          keyEvents: Array.isArray(summary.keyEvents) ? summary.keyEvents : [],
          commentary: Array.isArray(summary.commentary) ? summary.commentary : [],
          boxscore: summary.boxscore || { teams: [] },
          gameInfo: summary.gameInfo || {},
          updatedAt: summary.meta?.lastSyncedAt || new Date().toISOString(),
        },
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

    // 4. POST /api/football/sync (Admin-only)
    if (method === 'POST' && pathname === '/api/football/sync') {
      const adminCaller = await requireAdminCaller(req);
      enforceApiRateLimit({
        bucket: 'football_admin_sync',
        identityKey: adminCaller.uid,
        limit: 10,
        windowMs: 60_000,
      });
      const body = await readJsonBody(req, 32 * 1024);
      const leagueSlugs = Array.isArray(body.leagueSlugs)
        ? body.leagueSlugs.filter((item): item is string => typeof item === 'string')
        : undefined;
      const includeStandings =
        typeof body.includeStandings === 'boolean' ? body.includeStandings : true;
      const includeAllLeagues = body.includeAllLeagues === true;

      const summary = await syncFootballCacheToFirestore(adminCaller, {
        leagueSlugs,
        includeStandings,
        includeAllLeagues,
      });
      sendJson(res, 200, summary);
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

    // 8. POST /api/predictions/settle (Admin-only, transactional + manual fallback)
    if (method === 'POST' && pathname === '/api/predictions/settle') {
      const adminCaller = await requireAdminCaller(req);
      enforceApiRateLimit({
        bucket: 'football_admin_settle',
        identityKey: adminCaller.uid,
        limit: 10,
        windowMs: 60_000,
      });
      const body = await readJsonBody(req, 32 * 1024);

      const options: SettlePredictionsOptions = {};
      if (Array.isArray(body.leagueSlugs)) {
        options.leagueSlugs = body.leagueSlugs.filter(
          (item): item is string => typeof item === 'string'
        );
      }
      if (body.manualResult && typeof body.manualResult === 'object') {
        const mr = body.manualResult as Record<string, unknown>;
        options.manualResult = {
          leagueSlug: typeof mr.leagueSlug === 'string' ? mr.leagueSlug : '',
          eventId: typeof mr.eventId === 'string' ? mr.eventId : '',
          homeScore: typeof mr.homeScore === 'number' ? mr.homeScore : -1,
          awayScore: typeof mr.awayScore === 'number' ? mr.awayScore : -1,
          homeTeamName: typeof mr.homeTeamName === 'string' ? mr.homeTeamName : undefined,
          awayTeamName: typeof mr.awayTeamName === 'string' ? mr.awayTeamName : undefined,
        } satisfies ManualResultOverride;
      }
      if (body.manualChampion && typeof body.manualChampion === 'object') {
        const mc = body.manualChampion as Record<string, unknown>;
        options.manualChampion = {
          leagueSlug: typeof mc.leagueSlug === 'string' ? mc.leagueSlug : '',
          championTeamId: typeof mc.championTeamId === 'string' ? mc.championTeamId : '',
          championTeamName: typeof mc.championTeamName === 'string' ? mc.championTeamName : '',
          bonusPoints: typeof mc.bonusPoints === 'number' ? mc.bonusPoints : undefined,
        } satisfies ManualChampionOverride;
      }

      const result = await settlePredictions(adminCaller, options);
      sendJson(res, 200, result);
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
