import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LEAGUE_CATALOG,
  MAX_CACHE_ENTRIES,
  PERIODIC_SYNC_IDLE_MS,
  PERIODIC_SYNC_LIVE_MS,
  fetchJson,
  findCatalogEntry,
  extractCanonicalMatchInfo,
  getPeriodicFootballSyncState,
  resolveServerPeriodicSyncIntervalMs,
  runPeriodicFootballSyncCycle,
  startPeriodicFootballSync,
  stopPeriodicFootballSync,
  __clearLiveFootballCacheForTests,
  __getLiveFootballCacheStatsForTests,
} from './services/liveFootballService.js';
import {
  PREDICTION_ENTRY_FEE,
  PREDICTION_POINTS,
  PREDICTION_REDEEM_THRESHOLD,
  buildPredictionDocId,
  calculatePredictionPoints,
  isPredictionWindowOpen,
} from './services/predictionScoringService.js';
import {
  buildMatchPredictionEntryKey,
  buildPredictionPrizeSystemMessageAr,
  classifyMatchPredictionEntry,
  computeMatchPredictionsSummary,
  mergePendingEntryIntoMatchPredictionsCache,
} from './services/footballFirestoreService';
import {
  encodeFirestoreValue,
  decodeFirestoreValue,
  toFirestoreFields,
  fromFirestoreFields,
} from './firestoreRestCore';

test('LEAGUE_CATALOG exposes all 17 supported ESPN competitions and strict slug lookup', () => {
  assert.equal(LEAGUE_CATALOG.length, 17);
  assert.equal(findCatalogEntry('eng.1')?.name, 'Premier League');
  assert.equal(findCatalogEntry('UEFa.Champions')?.slug, 'uefa.champions');
  assert.equal(findCatalogEntry('ksa.1')?.country, 'Saudi Arabia');
  assert.equal(findCatalogEntry('../etc/passwd'), null);
  assert.equal(findCatalogEntry('unknown.99'), null);
});

test('calculatePredictionPoints awards 3 / 2 / 1 / 0 across exact score, winner, draw, and wrong tiers', () => {
  assert.equal(PREDICTION_ENTRY_FEE, 1);
  assert.equal(PREDICTION_REDEEM_THRESHOLD, 10);
  assert.deepEqual(PREDICTION_POINTS, {
    exactScore: 3,
    correctWinner: 2,
    correctDraw: 1,
    wrong: 0,
  });

  // Exact score -> 3 pts
  const exactWin = calculatePredictionPoints(2, 1, 2, 1);
  assert.equal(exactWin.points, 3);
  assert.equal(exactWin.category, 'exactScore');

  const exactDraw = calculatePredictionPoints(0, 0, 0, 0);
  assert.equal(exactDraw.points, 3);
  assert.equal(exactDraw.category, 'exactScore');

  // Correct winner (non-exact) -> 2 pts
  const winSameDiff = calculatePredictionPoints(2, 1, 3, 2);
  assert.equal(winSameDiff.points, 2);
  assert.equal(winSameDiff.category, 'correctWinner');

  const winAway = calculatePredictionPoints(0, 2, 1, 3);
  assert.equal(winAway.points, 2);
  assert.equal(winAway.category, 'correctWinner');

  const winDiffMargin = calculatePredictionPoints(1, 0, 3, 0);
  assert.equal(winDiffMargin.points, 2);
  assert.equal(winDiffMargin.category, 'correctWinner');

  const outcomeAway = calculatePredictionPoints(1, 2, 0, 4);
  assert.equal(outcomeAway.points, 2);
  assert.equal(outcomeAway.category, 'correctWinner');

  // Correct draw (non-exact) -> 1 pt
  const diffDraw = calculatePredictionPoints(1, 1, 2, 2);
  assert.equal(diffDraw.points, 1);
  assert.equal(diffDraw.category, 'correctDraw');

  // Wrong prediction -> 0 pts
  const wrongFlip = calculatePredictionPoints(2, 1, 1, 2);
  assert.equal(wrongFlip.points, 0);
  assert.equal(wrongFlip.category, 'wrong');

  const wrongDrawVsWin = calculatePredictionPoints(1, 1, 2, 1);
  assert.equal(wrongDrawVsWin.points, 0);
  assert.equal(wrongDrawVsWin.category, 'wrong');

  // Invalid score inputs throw
  assert.throws(() => calculatePredictionPoints(-1, 0, 1, 0));
  assert.throws(() => calculatePredictionPoints(1.5, 0, 1, 0));
  assert.throws(() => calculatePredictionPoints(100, 0, 1, 0));

  // System prize message includes voucher code & confirms redemption details
  const sysMsg = buildPredictionPrizeSystemMessageAr({
    customerName: 'أحمد',
    prizeCode: 'NITRO-998877',
    prizeProfile: 'كرت 1 جيجا',
    redeemedPoints: 12,
  });
  assert.ok(sysMsg.includes('أحمد'));
  assert.ok(sysMsg.includes('NITRO-998877'));
  assert.ok(sysMsg.includes('كرت 1 جيجا'));
  assert.ok(sysMsg.includes('12'));
});

test('isPredictionWindowOpen enforces strict UTC server deadline Date.now() < lockAt', () => {
  const lockAt = Date.UTC(2026, 11, 25, 19, 0, 0);
  assert.equal(isPredictionWindowOpen(lockAt, lockAt - 1), true);
  assert.equal(isPredictionWindowOpen(lockAt, lockAt), false);
  assert.equal(isPredictionWindowOpen(lockAt, lockAt + 1000), false);
  assert.equal(isPredictionWindowOpen(0, lockAt), false);
  assert.equal(buildPredictionDocId('user123', '704812'), 'user123_704812');
});

test('fetchJson deduplicates concurrent in-flight ESPN requests and cleans up after completion', async () => {
  __clearLiveFootballCacheForTests();
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;

  try {
    globalThis.fetch = (async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify({ ok: true, hit: fetchCount }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const url = 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?test=dedup';
    const [r1, r2, r3] = await Promise.all([
      fetchJson(url, 30_000),
      fetchJson(url, 30_000),
      fetchJson(url, 30_000),
    ]);

    assert.equal(fetchCount, 1);
    assert.deepEqual(r1, { ok: true, hit: 1 });
    assert.deepEqual(r2, { ok: true, hit: 1 });
    assert.deepEqual(r3, { ok: true, hit: 1 });
    assert.equal(__getLiveFootballCacheStatsForTests().inFlightSize, 0);

    // Subsequent call hits cache without triggering fetch
    const r4 = await fetchJson(url, 30_000);
    assert.equal(fetchCount, 1);
    assert.deepEqual(r4, { ok: true, hit: 1 });
  } finally {
    globalThis.fetch = originalFetch;
    __clearLiveFootballCacheForTests();
  }
});

test('liveFootballService cache enforces MAX_CACHE_ENTRIES = 200 and evicts oldest entries', async () => {
  __clearLiveFootballCacheForTests();
  assert.equal(MAX_CACHE_ENTRIES, 200);
  const originalFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      return new Response(JSON.stringify({ url }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const total = MAX_CACHE_ENTRIES + 5;
    for (let i = 0; i < total; i++) {
      await fetchJson(`https://site.api.espn.com/test/item-${i}`, 60_000);
    }

    const stats = __getLiveFootballCacheStatsForTests();
    assert.equal(stats.cacheSize, MAX_CACHE_ENTRIES);
    assert.equal(stats.keys.includes('https://site.api.espn.com/test/item-0'), false);
    assert.equal(stats.keys.includes('https://site.api.espn.com/test/item-4'), false);
    assert.equal(stats.keys.includes('https://site.api.espn.com/test/item-5'), true);
    assert.equal(stats.keys.includes(`https://site.api.espn.com/test/item-${total - 1}`), true);
  } finally {
    globalThis.fetch = originalFetch;
    __clearLiveFootballCacheForTests();
  }
});

test('extractCanonicalMatchInfo normalizes completed flag, kickoff lockAtMillis, and scores', () => {
  const sampleEvent = {
    id: '704812',
    date: '2026-12-20T18:00:00Z',
    name: 'Real Madrid at Barcelona',
    shortName: 'RMA @ BAR',
    status: {
      displayClock: 'FT',
      type: { state: 'post', completed: true, shortDetail: 'FT' },
    },
    competitions: [
      {
        competitors: [
          { homeAway: 'home', id: '83', score: '2', team: { id: '83', displayName: 'Barcelona', abbreviation: 'BAR' } },
          { homeAway: 'away', id: '86', score: '1', team: { id: '86', displayName: 'Real Madrid', abbreviation: 'RMA' } },
        ],
      },
    ],
  };

  const info = extractCanonicalMatchInfo(sampleEvent, 'esp.1');
  assert.equal(info.eventId, '704812');
  assert.equal(info.completed, true);
  assert.equal(info.state, 'post');
  assert.equal(info.lockAtMillis, Date.UTC(2026, 11, 20, 18, 0, 0));
  assert.equal(info.homeTeam.name, 'Barcelona');
  assert.equal(info.awayTeam.name, 'Real Madrid');
  assert.equal(info.homeScore, 2);
  assert.equal(info.awayScore, 1);
});

test('Firestore REST encoding/decoding round-trips nested mapValue and arrayValue cleanly', () => {
  const complexDoc = {
    docType: 'scoreboard',
    leagueSlug: 'eng.1',
    eventsCount: 1,
    emptyList: [],
    emptyMap: {},
    events: [
      {
        id: '9001',
        completed: false,
        homeScore: null,
        homeTeam: { id: '359', name: 'Arsenal' },
      },
    ],
  };

  const fields = toFirestoreFields(complexDoc);
  const decoded = fromFirestoreFields(
    fields as unknown as Record<string, Record<string, unknown>>
  );
  assert.deepEqual(decoded, complexDoc);
  assert.deepEqual(decodeFirestoreValue(encodeFirestoreValue([1, 'a', true]) as Record<string, unknown>), [
    1,
    'a',
    true,
  ]);
});

test('firestore.rules enforces football_cache, predictions lockAt/settled, and points_ledger immutability', () => {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/football_cache\/\{cacheId\}/);
  assert.match(rules, /match \/predictions\/\{predictionId\}/);
  assert.match(rules, /match \/football_profiles\/\{userId\}/);
  assert.match(rules, /match \/points_ledger\/\{entryId\}/);
  assert.match(rules, /request\.time < incoming\(\)\.lockAt/);
  assert.match(rules, /request\.time < existing\(\)\.lockAt/);
  assert.match(rules, /incoming\(\)\.settled == false/);
  assert.match(rules, /incoming\(\)\.awardedPoints == 0/);
  assert.match(rules, /allow update, delete: if false;/);
  assert.match(rules, /data\.remaining_game_attempts <= 1000000/);

  const serverFootballSrc = readFileSync(
    resolve(process.cwd(), 'server/services/footballFirestoreService.ts'),
    'utf8'
  );
  assert.ok(
    serverFootballSrc.includes("fieldPaths: ['remaining_game_attempts']"),
    'Prediction entry fee / refund transactions must atomically update users/{userId}.remaining_game_attempts'
  );
  assert.ok(
    serverFootballSrc.includes('redeemPredictionPrize'),
    'Server must expose atomic redeemPredictionPrize transaction'
  );
  assert.ok(
    serverFootballSrc.includes('game_prize_pool'),
    'Redemption must claim directly from game_prize_pool'
  );
  assert.ok(
    serverFootballSrc.includes('system_predictions'),
    'Redemption must send an automated system message to customer chat'
  );
  assert.ok(
    serverFootballSrc.includes('match_predictions_'),
    'Server must aggregate per-match predictions into football_cache/match_predictions_{eventId}'
  );

  const handlerSrc = readFileSync(resolve(process.cwd(), 'server/footballHandler.ts'), 'utf8');
  assert.ok(
    handlerSrc.includes('/api/football/matches/') && handlerSrc.includes('readMatchPredictionsSummary'),
    'Server must expose GET /api/football/matches/:eventId/predictions'
  );
});

test('per-match predictions aggregation classifies exactScore (+3), win (+2), draw (+1), wrong (-1), and dedupes pre-lock edits', () => {
  assert.deepEqual(classifyMatchPredictionEntry('pending', false), {
    status: 'pending',
    tier: 'pending',
    pointsDelta: 0,
  });
  assert.deepEqual(classifyMatchPredictionEntry('exactScore', true), {
    status: 'settled',
    tier: 'exactScore',
    pointsDelta: 3,
  });
  assert.deepEqual(classifyMatchPredictionEntry('correctWinner', true), {
    status: 'settled',
    tier: 'win',
    pointsDelta: 2,
  });
  assert.deepEqual(classifyMatchPredictionEntry('correctDraw', true), {
    status: 'settled',
    tier: 'draw',
    pointsDelta: 1,
  });
  assert.deepEqual(classifyMatchPredictionEntry('wrong', true), {
    status: 'settled',
    tier: 'wrong',
    pointsDelta: -1,
  });

  const keyA = buildMatchPredictionEntryKey('704812', 'userA');
  const keyB = buildMatchPredictionEntryKey('704812', 'userB');
  assert.equal(keyA.length, 12);
  assert.notEqual(keyA, keyB);
  assert.ok(!keyA.includes('userA'));

  const first = mergePendingEntryIntoMatchPredictionsCache({
    existingEntries: [],
    entryKey: keyA,
    displayName: 'أحمد',
    predictedHome: 2,
    predictedAway: 1,
  });
  assert.equal(first.summary.total, 1);
  assert.equal(first.summary.pendingCount, 1);

  // Editing same user's prediction updates in place without duplicating
  const edited = mergePendingEntryIntoMatchPredictionsCache({
    existingEntries: first.entries,
    entryKey: keyA,
    displayName: 'أحمد',
    predictedHome: 3,
    predictedAway: 1,
  });
  assert.equal(edited.summary.total, 1);
  assert.equal(edited.entries[0].predictedHome, 3);

  // Second subscriber appends cleanly
  const second = mergePendingEntryIntoMatchPredictionsCache({
    existingEntries: edited.entries,
    entryKey: keyB,
    displayName: 'سالم',
    predictedHome: 1,
    predictedAway: 1,
  });
  assert.equal(second.summary.total, 2);
  assert.equal(second.summary.pendingCount, 2);

  const settledSummary = computeMatchPredictionsSummary([
    { tier: 'exactScore' },
    { tier: 'win' },
    { tier: 'win' },
    { tier: 'draw' },
    { tier: 'wrong' },
  ]);
  assert.deepEqual(settledSummary, {
    total: 5,
    exactCount: 1,
    winCount: 2,
    drawCount: 1,
    lostCount: 1,
    pendingCount: 0,
  });
});

test('server periodic football sync runs automatically without admin credentials and adapts cadence for live matches', async () => {
  __clearLiveFootballCacheForTests();
  const originalFetch = globalThis.fetch;
  let requestedUrls: string[] = [];

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      const isLiveLeague = url.includes('/eng.1/');
      return new Response(
        JSON.stringify({
          leagues: [{ id: '1', name: 'League' }],
          events: [
            {
              id: isLiveLeague ? 'live-101' : 'pre-202',
              date: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
              name: 'Team A vs Team B',
              shortName: 'A vs B',
              status: {
                displayClock: isLiveLeague ? "42'" : '',
                type: {
                  state: isLiveLeague ? 'in' : 'pre',
                  completed: false,
                  shortDetail: isLiveLeague ? "42'" : 'Scheduled',
                },
              },
              competitions: [{ competitors: [] }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // 1. Run automatic sync cycle with zero admin auth
    const cycleRes = await runPeriodicFootballSyncCycle({
      leagueSlugs: ['eng.1', 'esp.1'],
      includeStandings: false,
    });
    assert.equal(cycleRes.ok, true);
    assert.equal(cycleRes.skipped, false);
    assert.equal(cycleRes.syncedLeagues, 2);
    assert.equal(cycleRes.matchesCount, 2);
    assert.equal(cycleRes.nextIntervalMs, PERIODIC_SYNC_LIVE_MS);
    assert.ok(requestedUrls.some((u) => u.includes('/eng.1/scoreboard')));
    assert.ok(requestedUrls.some((u) => u.includes('/esp.1/scoreboard')));

    // 2. Idle cadence when no matches are live or imminent
    const now = Date.UTC(2026, 11, 21, 18, 0, 0);
    assert.equal(
      resolveServerPeriodicSyncIntervalMs(
        [{ state: 'pre', completed: false, lockAtMillis: now + 3 * 60 * 60 * 1000 }],
        now
      ),
      PERIODIC_SYNC_IDLE_MS
    );

    // 3. Idempotent start & clean stop
    const started = startPeriodicFootballSync({
      leagueSlugs: ['eng.1'],
      initialDelayMs: 60_000,
    });
    assert.equal(started.active, true);
    assert.equal(getPeriodicFootballSyncState().active, true);
    stopPeriodicFootballSync();
    assert.equal(getPeriodicFootballSyncState().active, false);
  } finally {
    globalThis.fetch = originalFetch;
    __clearLiveFootballCacheForTests();
  }
});
