import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LEAGUE_CATALOG,
  findCatalogEntry,
  findStaticMatchById,
  getStaticLeagues,
  getStaticScoreboard,
  getStaticStandings,
  readStaticMatchesSnapshot,
  __clearStaticMatchesCacheForTests,
  __setStaticMatchesSnapshotForTests,
} from './services/staticMatchesReader';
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

test('LEAGUE_CATALOG exposes all 17 supported competitions and strict slug lookup', () => {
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

test('staticMatchesReader loads leagues, scoreboards, standings, and match lookups without external football API calls', async () => {
  __clearStaticMatchesCacheForTests();
  try {
    __setStaticMatchesSnapshotForTests({
      version: 1,
      generatedAt: '2026-12-22T15:00:00.000Z',
      source: 'github-actions-cron',
      leagues: LEAGUE_CATALOG,
      matchesByLeague: {
        'esp.1': [
          {
            id: '704812',
            leagueSlug: 'esp.1',
            name: 'Real Madrid at Barcelona',
            shortName: 'RMA @ BAR',
            date: '2026-12-20T18:00:00.000Z',
            dateAden: '2026-12-20 21:00',
            lockAt: '2026-12-20T18:00:00.000Z',
            lockAtMillis: Date.UTC(2026, 11, 20, 18, 0, 0),
            state: 'post',
            completed: true,
            statusDetail: 'FT',
            clock: 'FT',
            homeTeam: { id: '83', name: 'Barcelona', abbreviation: 'BAR', logo: '' },
            awayTeam: { id: '86', name: 'Real Madrid', abbreviation: 'RMA', logo: '' },
            homeScore: 2,
            awayScore: 1,
            venueName: 'Camp Nou',
          },
        ],
      },
      standingsByLeague: {
        'esp.1': {
          leagueSlug: 'esp.1',
          name: 'LaLiga',
          abbreviation: 'LALIGA',
          season: 2026,
          groups: [
            {
              id: 'overall',
              name: 'LaLiga',
              abbreviation: 'Table',
              season: 2026,
              entries: [
                {
                  rank: 1,
                  team: { id: '83', name: 'Barcelona', displayName: 'Barcelona', abbreviation: 'BAR', logo: '' },
                  played: '10',
                  wins: '9',
                  draws: '0',
                  losses: '1',
                  goalsFor: '28',
                  goalsAgainst: '8',
                  goalDiff: '+20',
                  points: '27',
                  note: null,
                },
              ],
            },
          ],
        },
      },
    });

    const leaguesRes = await getStaticLeagues({ kind: 'all' });
    assert.equal(leaguesRes.leagues.length, 17);

    const sb = await getStaticScoreboard('esp.1');
    assert.ok(sb);
    assert.equal(sb.events.length, 1);
    assert.equal(sb.events[0].id, '704812');
    assert.equal(sb.events[0].completed, true);
    assert.equal(sb.events[0].homeScore, 2);
    assert.equal(sb.events[0].awayScore, 1);

    const st = await getStaticStandings('esp.1');
    assert.ok(st);
    assert.equal(st.groups[0].entries[0].points, '27');

    const found = await findStaticMatchById('esp.1', '704812');
    assert.ok(found);
    assert.equal(found.match.homeTeam.name, 'Barcelona');
    assert.equal(found.match.awayTeam.name, 'Real Madrid');
    assert.equal(found.match.lockAtMillis, Date.UTC(2026, 11, 20, 18, 0, 0));
  } finally {
    __clearStaticMatchesCacheForTests();
  }
});

test('staticMatchesReader reads generated public/data/matches.json from disk', async () => {
  __clearStaticMatchesCacheForTests();
  const snapshot = await readStaticMatchesSnapshot();
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.leagues.length, 17);
  assert.ok(typeof snapshot.generatedAt === 'string' && snapshot.generatedAt.length > 0);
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
  assert.match(
    rules,
    /\(resource == null && predictionId\.matches\('\^' \+ request\.auth\.uid \+ '_\.\+\$'\)\)/,
    'predictions allow get must safely allow pre-create existence checks on caller-owned {uid}_{eventId} docs'
  );
  assert.match(
    rules,
    /function isValidUserGameAttemptsFields\(data\)/,
    'firestore.rules must validate attempts/game-pointer updates with action-scoped isValidUserGameAttemptsFields'
  );
  assert.match(
    rules,
    /\(resource != null && existing\(\)\.userId == request\.auth\.uid\)/,
    'predictions and points_ledger allow get must guard existing().userId against resource == null'
  );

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
    serverFootballSrc.includes('prediction_prize_pool'),
    'Redemption must claim directly from prediction_prize_pool'
  );
  assert.ok(
    serverFootballSrc.includes('system_predictions'),
    'Redemption must send an automated system message to customer chat'
  );
  assert.ok(
    serverFootballSrc.includes('match_predictions_'),
    'Server must aggregate per-match predictions into football_cache/match_predictions_{eventId}'
  );
  assert.ok(
    !serverFootballSrc.includes('beginTransactionRest'),
    'Server must use stateless atomic commitRest with currentDocument preconditions instead of :beginTransaction (unsupported for Firebase user ID tokens)'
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

test('server contains zero direct ESPN API calls or legacy periodic sync loops', () => {
  const root = process.cwd();
  const serverFiles = [
    'server.ts',
    'vite.config.ts',
    'server/footballHandler.ts',
    'server/services/footballFirestoreService.ts',
    'server/services/staticMatchesReader.ts',
  ];
  for (const relPath of serverFiles) {
    const content = readFileSync(resolve(root, relPath), 'utf8');
    assert.ok(!content.includes('espn.com'), `${relPath} must not call espn.com at runtime`);
    assert.ok(
      !content.includes('startPeriodicFootballSync'),
      `${relPath} must not run legacy startPeriodicFootballSync`
    );
  }
});

test('prediction writes decouple optional match_predictions cache summary failures and report accurate 403 causes', () => {
  const root = process.cwd();
  const serverFootball = readFileSync(
    resolve(root, 'server/services/footballFirestoreService.ts'),
    'utf8'
  );
  const clientFootball = readFileSync(
    resolve(root, 'src/services/footballFirestoreService.ts'),
    'utf8'
  );

  // Server retries without cacheWriteOp on both update and create
  assert.ok(serverFootball.includes('writes.slice(0, 1)'));
  assert.ok(serverFootball.includes('writes.slice(0, 2)'));
  assert.ok(serverFootball.includes("existingData.docType !== 'match_predictions'"));
  assert.ok(serverFootball.includes('userProbeStatus === 403'));
  assert.ok(serverFootball.includes('تعذر خصم نقطة نيترو بسبب صلاحيات الحساب'));

  // Client direct Firestore fallback retries without cacheRef on permission-denied
  assert.ok(clientFootball.includes('const runDirectTx = (includeCache: boolean) =>'));
  assert.ok(clientFootball.includes('runDirectTx(false)'));
  assert.ok(clientFootball.includes("existingCache.docType === 'match_predictions'"));
});

