import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOOTBALL_PERIODIC_SYNC_IDLE_MS,
  FOOTBALL_PERIODIC_SYNC_LIVE_MS,
  FOOTBALL_TTL_LEAGUES_MS,
  FOOTBALL_TTL_LIVE_MATCHES_MS,
  FOOTBALL_TTL_MATCHES_MS,
  FOOTBALL_TTL_MATCH_PREDICTIONS_MS,
  FOOTBALL_TTL_STANDINGS_MS,
  clearFootballLocalCache,
  hasLiveOrImminentKickoffMatch,
  readFootballLocalCache,
  resolvePeriodicFootballSyncIntervalMs,
  resolveScoreboardCacheTtlMs,
  writeFootballLocalCache,
  type StorageLike,
} from '../utils/footballCacheStorage';
import type { UserMatchPrediction } from './footballFirestoreService';
import {
  ADEN_TIMEZONE,
  PREDICTION_OPEN_LEAD_MS,
  buildMatchTimingSchedule,
  classifyMatchTimelineEvent,
  computePredictionCountdown,
  formatAdenKickoffTime,
  formatAdenLastUpdated,
  getArabicLeagueName,
  isWinningUserPrediction,
  partitionUserPredictions,
  resolveMatchPredictionStatusBadge,
  translateMatchEventToArabic,
  translateMatchStatLabelToArabic,
  translateMatchStatusToArabic,
} from '../components/football/footballFormatters';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
  };
}

test('Phase 3 localStorage cache enforces exact TTLs (24h leagues, 6h standings, 5m matches, 1m live)', () => {
  assert.equal(FOOTBALL_TTL_LEAGUES_MS, 24 * 60 * 60 * 1000);
  assert.equal(FOOTBALL_TTL_STANDINGS_MS, 6 * 60 * 60 * 1000);
  assert.equal(FOOTBALL_TTL_MATCHES_MS, 5 * 60 * 1000);
  assert.equal(FOOTBALL_TTL_LIVE_MATCHES_MS, 60 * 1000);
  assert.equal(FOOTBALL_TTL_MATCH_PREDICTIONS_MS, 60 * 1000);

  // Live match shrinks scoreboard TTL from 5 minutes to 1 minute
  assert.equal(
    resolveScoreboardCacheTtlMs([{ state: 'pre', completed: false }]),
    FOOTBALL_TTL_MATCHES_MS
  );
  assert.equal(
    resolveScoreboardCacheTtlMs([
      { state: 'pre', completed: false },
      { state: 'in', completed: false },
    ]),
    FOOTBALL_TTL_LIVE_MATCHES_MS
  );

  const mem = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  writeFootballLocalCache('scoreboard_eng.1', { ok: true }, FOOTBALL_TTL_LIVE_MATCHES_MS, t0, mem);

  // Hit before expiry
  const hit = readFootballLocalCache<{ ok: boolean }>('scoreboard_eng.1', t0 + 30_000, mem);
  assert.equal(hit.hit, true);
  if (hit.hit) {
    assert.equal(hit.value.ok, true);
  }

  // Miss at/after expiry
  const miss = readFootballLocalCache<{ ok: boolean }>('scoreboard_eng.1', t0 + 60_001, mem);
  assert.equal(miss.hit, false);

  // Prefix clearing removes matching cache keys cleanly
  writeFootballLocalCache('scoreboard_eng.1', { a: 1 }, FOOTBALL_TTL_MATCHES_MS, t0, mem);
  writeFootballLocalCache('leagues_index', { b: 2 }, FOOTBALL_TTL_LEAGUES_MS, t0, mem);
  clearFootballLocalCache('scoreboard_', mem);
  assert.equal(readFootballLocalCache('scoreboard_eng.1', t0 + 1000, mem).hit, false);
  assert.equal(readFootballLocalCache('leagues_index', t0 + 1000, mem).hit, true);
});

test('Phase 3 Aden time formatting, Arabic league labels, and prediction status badges match spec', () => {
  assert.equal(ADEN_TIMEZONE, 'Asia/Aden');
  assert.equal(getArabicLeagueName({ slug: 'eng.1', name: 'Premier League' }), 'الدوري الإنجليزي');
  assert.equal(getArabicLeagueName({ slug: 'esp.1', name: 'LaLiga' }), 'الدوري الإسباني');
  assert.equal(getArabicLeagueName({ slug: 'ksa.1', name: 'Saudi Pro League' }), 'الدوري السعودي');
  assert.equal(getArabicLeagueName({ slug: 'uefa.champions', name: 'UCL' }), 'أبطال أوروبا');

  const updatedLabel = formatAdenLastUpdated('2026-12-20T18:00:00.000Z');
  assert.ok(updatedLabel.includes('عدن (UTC+3)'));
  assert.ok(formatAdenKickoffTime('2026-12-20T18:00:00.000Z').length > 3);

  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const openMatch = { completed: false, state: 'pre', lockAtMillis: now + 3_600_000 };
  const startedMatch = { completed: false, state: 'in', lockAtMillis: now - 600_000 };
  const finishedMatch = { completed: true, state: 'post', lockAtMillis: now - 7_200_000 };

  const basePred: UserMatchPrediction = {
    id: 'u_1',
    eventId: '1',
    leagueSlug: 'eng.1',
    predictionKind: 'match',
    predictedHome: 2,
    predictedAway: 1,
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    lockAt: null,
    lockAtMillis: now + 3_600_000,
    settled: false,
    awardedPoints: 0,
    scoringType: 'pending',
    actualHome: null,
    actualAway: null,
  };

  assert.equal(resolveMatchPredictionStatusBadge(openMatch, undefined, now).label, 'مفتوح للتخمين');
  assert.equal(resolveMatchPredictionStatusBadge(openMatch, basePred, now).label, 'توقعك: 2 - 1');
  assert.equal(resolveMatchPredictionStatusBadge(startedMatch, basePred, now).label, 'أُغلق التخمين');

  assert.equal(
    resolveMatchPredictionStatusBadge(
      finishedMatch,
      { ...basePred, settled: true, awardedPoints: 3, scoringType: 'exactScore' },
      now
    ).label,
    '+3 توقع أهداف'
  );
  assert.equal(
    resolveMatchPredictionStatusBadge(
      finishedMatch,
      { ...basePred, settled: true, awardedPoints: 2, scoringType: 'correctWinner' },
      now
    ).label,
    '+2 توقع فوز'
  );
  assert.equal(
    resolveMatchPredictionStatusBadge(
      finishedMatch,
      { ...basePred, settled: true, awardedPoints: 1, scoringType: 'correctDraw' },
      now
    ).label,
    '+1 توقع تعادل'
  );
  assert.equal(
    resolveMatchPredictionStatusBadge(
      finishedMatch,
      { ...basePred, settled: true, awardedPoints: 0, scoringType: 'wrong' },
      now
    ).label,
    '0 خطأ'
  );
});

test('Phase 3 Match Details Fix #1: Goal! is ALWAYS classified first as هدف with green badge (never طرد)', () => {
  const goalEvent = classifyMatchTimelineEvent({
    text: 'Goal! Arsenal 2, Liverpool 1. Bukayo Saka right footed shot from the center of the box.',
    type: { text: 'Goal' },
    scoringPlay: true,
    redCard: false,
  });
  assert.equal(goalEvent.kind, 'goal');
  assert.equal(goalEvent.labelAr, 'هدف');
  assert.ok(goalEvent.badgeClass.includes('emerald'));

  const noisyGoalEvent = classifyMatchTimelineEvent({
    text: 'Goal! Red Star Belgrade 1, AC Milan 0. Scored from close range.',
    type: { text: 'Goal - Header' },
    scoringPlay: false,
    redCard: true,
  });
  assert.equal(noisyGoalEvent.kind, 'goal');
  assert.equal(noisyGoalEvent.labelAr, 'هدف');
  assert.ok(noisyGoalEvent.badgeClass.includes('emerald'));

  const redCardEvent = classifyMatchTimelineEvent({
    text: 'Second yellow card to John Doe for a bad foul.',
    type: { text: 'Red Card' },
    scoringPlay: false,
    redCard: true,
  });
  assert.equal(redCardEvent.kind, 'red_card');
  assert.equal(redCardEvent.labelAr, 'طرد');
});

test('Arabic match details translation and live schedule/countdown math work accurately', () => {
  const goalAr = translateMatchEventToArabic({
    text: 'Goal! Arsenal 2, Liverpool 1. Bukayo Saka right footed shot from the centre of the box to the bottom left corner. Assisted by Martin Odegaard.',
    scoringPlay: true,
  });
  assert.ok(goalAr.includes('هدف!'));
  assert.ok(goalAr.includes('تسديدة بالقدم اليمنى'));
  assert.ok(goalAr.includes('بتمريرة حاسمة من'));

  const subAr = translateMatchEventToArabic({
    text: 'Substitution, Arsenal. Leandro Trossard replaces Gabriel Martinelli.',
    substitution: true,
  });
  assert.ok(subAr.includes('تبديل في صفوف Arsenal'));
  assert.ok(subAr.includes('دخول Leandro Trossard'));

  const yellowAr = translateMatchEventToArabic({
    text: 'Declan Rice is shown the yellow card for a bad foul.',
    yellowCard: true,
  });
  assert.ok(yellowAr.includes('بطاقة صفراء للاعب Declan Rice'));
  assert.ok(yellowAr.includes('تدخل عنيف'));

  assert.equal(translateMatchStatLabelToArabic('possessionPct', 'Possession'), 'نسبة الاستحواذ');
  assert.equal(translateMatchStatLabelToArabic('shotsOnTarget', 'Shots on Target'), 'التسديدات على المرمى');
  assert.equal(translateMatchStatLabelToArabic('wonCorners', 'Corners'), 'الركنيات');
  assert.equal(translateMatchStatusToArabic('FT'), 'نهاية المباراة');
  assert.equal(translateMatchStatusToArabic('HT'), 'استراحة ما بين الشوطين');

  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const kickoff = now + (1 * 86400 + 2 * 3600 + 35 * 60 + 42) * 1000;
  const schedule = buildMatchTimingSchedule(
    {
      date: new Date(kickoff).toISOString(),
      lockAt: new Date(kickoff).toISOString(),
      lockAtMillis: kickoff,
      completed: false,
      state: 'pre',
    },
    now
  );
  assert.equal(schedule.kickoffMillis, kickoff);
  assert.equal(schedule.predictionEndMillis, kickoff);
  assert.equal(schedule.predictionStartMillis, kickoff - PREDICTION_OPEN_LEAD_MS);
  assert.equal(schedule.countdown.expired, false);
  assert.equal(schedule.countdown.days, 1);
  assert.equal(schedule.countdown.hours, 2);
  assert.equal(schedule.countdown.minutes, 35);
  assert.equal(schedule.countdown.seconds, 42);
  assert.ok(schedule.countdown.compactAr.includes('1 يوم'));

  const closedCountdown = computePredictionCountdown(now - 5000, false, now);
  assert.equal(closedCountdown.expired, true);
  assert.equal(closedCountdown.compactAr, 'انتهى وقت التخمين');
});

test('Phase 3 architectural contract: getDoc only (no onSnapshot), no direct ESPN in src, Arabic match details + schedule + countdown & admin mini-panel', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');

  const fsService = fs.readFileSync(
    path.join(srcRoot, 'services/footballFirestoreService.ts'),
    'utf8'
  );
  assert.ok(fsService.includes('getDoc('));
  assert.ok(!fsService.includes('onSnapshot'));
  assert.ok(!fsService.includes('espn.com'));
  assert.ok(fsService.includes('football_cache'));
  assert.ok(fsService.includes('leagues_index'));
  assert.ok(fsService.includes('leaderboard_top50'));
  assert.ok(fsService.includes('points_ledger'));

  const modalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/football/MatchDetailsModal.tsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes('flex-row items-center justify-between'));
  assert.ok(modalSrc.includes('w-full text-right'));
  assert.ok(modalSrc.includes('classifyMatchTimelineEvent'));
  assert.ok(modalSrc.includes('translateMatchEventToArabic'));
  assert.ok(modalSrc.includes('translateMatchStatLabelToArabic'));
  assert.ok(modalSrc.includes('وقت بدء المباراة'));
  assert.ok(modalSrc.includes('وقت بدء التخمين'));
  assert.ok(modalSrc.includes('وقت انتهاء التخمين'));
  assert.ok(modalSrc.includes('عداد انتهاء التخمين'));
  assert.ok(modalSrc.includes('match-details-tab-predictions'));
  assert.ok(modalSrc.includes('match-predictions-filter-bar'));
  assert.ok(modalSrc.includes('توقع أهداف (+3)'));
  assert.ok(modalSrc.includes('توقع فوز (+2)'));
  assert.ok(modalSrc.includes('توقع تعادل (+1)'));
  assert.ok(modalSrc.includes('خسر (-1)'));
  assert.ok(modalSrc.includes('قيد الانتظار'));
  assert.ok(modalSrc.includes('مخفي حتى بداية المباراة'));
  assert.ok(modalSrc.includes('لا توجد توقعات مسجّلة لهذه المباراة بعد'));

  const arenaSrc = fs.readFileSync(
    path.join(srcRoot, 'components/football/FootballPredictionsArena.tsx'),
    'utf8'
  );
  assert.ok(arenaSrc.includes('رجوع إلى هدايا نيترو'));
  assert.ok(arenaSrc.includes('المباريات والتوقعات'));
  assert.ok(arenaSrc.includes('جدول الترتيب'));
  assert.ok(arenaSrc.includes('المتصدرون وسجل نقاطي'));
  assert.ok(arenaSrc.includes("'تسجيل'"));
  assert.ok(arenaSrc.includes('إعادة المحاولة'));
  assert.ok(arenaSrc.includes('بدء المباراة'));
  assert.ok(arenaSrc.includes('بدء التخمين'));
  assert.ok(arenaSrc.includes('انتهاء التخمين'));
  assert.ok(arenaSrc.includes('عداد انتهاء التخمين'));
  assert.ok(arenaSrc.includes('predictions-external-top-bar'));
  assert.ok(arenaSrc.includes('predictions-hero-form'));
  assert.ok(
    arenaSrc.indexOf('predictions-external-top-bar') <
      arenaSrc.indexOf('predictions-hero-form'),
    'External top bar (back/points/refresh) must sit outside and above the video form'
  );
  assert.ok(
    arenaSrc.includes('/assets/aistudio/Picsart_26-12-24_06-47-52-094_a7a7e1a4.jpg')
  );
  assert.ok(arenaSrc.includes('predictions-form-bg-image'));
  assert.equal(arenaSrc.includes('<video'), false, 'Hero video must be removed');
  assert.equal(
    arenaSrc.includes('predictions-form-bg-video'),
    false,
    'Old video test id must be removed'
  );
  assert.equal(
    />\s*توقعات المباريات\s*<\/h2>/.test(arenaSrc),
    false,
    'Redundant h2 "توقعات المباريات" must be removed because it is baked into the artwork'
  );
  assert.ok(
    arenaSrc.indexOf('prediction-prize-redemption-panel') <
      arenaSrc.indexOf('</header>'),
    'Redemption panel must sit integrated inside the predictions hero image card'
  );
  assert.ok(arenaSrc.includes('predictions-form-bottom-data'));
  assert.ok(arenaSrc.includes('INITIAL_VISIBLE_LEAGUES = 3'));
  assert.ok(arenaSrc.includes('عرض المزيد'));
  assert.ok(arenaSrc.includes('عرض أقل'));
  assert.ok(arenaSrc.includes('نقطة نيترو'));
  assert.ok(arenaSrc.includes('نقاط التوقعات'));
  assert.ok(arenaSrc.includes('نقاط الصدارة'));
  assert.ok(arenaSrc.includes('استبدال بكرت من الجوائز'));
  assert.ok(arenaSrc.includes('redeem-prediction-prize-btn'));
  assert.ok(arenaSrc.includes('redeemed-prize-result-card'));

  const rewardsHubSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/RewardsHubView.tsx'),
    'utf8'
  );
  assert.ok(rewardsHubSrc.includes('رصيد نقاط نيترو'));
  assert.ok(rewardsHubSrc.includes('نقاط التوقعات'));
  assert.ok(!rewardsHubSrc.includes('محاولة بطائق'));

  const nitroCardsSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );
  assert.ok(nitroCardsSrc.includes('نقاط نيترو المتاحة'));
  assert.ok(!nitroCardsSrc.includes('المحاولات المتاحة'));

  assert.equal(
    fs.existsSync(path.join(srcRoot, 'components/football/FootballAdminMiniPanel.tsx')),
    false,
    'FootballAdminMiniPanel.tsx must be permanently removed'
  );
  assert.ok(!arenaSrc.includes('FootballAdminMiniPanel'));
  assert.ok(!fsService.includes('adminSyncFootballFromEspn'));
  assert.ok(!fsService.includes('adminSettleFootballPredictions'));
  const handlerSrc = fs.readFileSync(path.join(process.cwd(), 'server/footballHandler.ts'), 'utf8');
  assert.ok(handlerSrc.includes('isVerifiedAdminCaller'));
  assert.ok(!handlerSrc.includes('/api/predictions/settle'));
});

test('Automatic periodic match sync adapts interval for live/imminent matches and runs silently without admin approval', () => {
  const now = Date.UTC(2026, 11, 21, 18, 0, 0);

  // Far-future or completed matches use standard 3-minute periodic interval
  assert.equal(
    resolvePeriodicFootballSyncIntervalMs(
      [
        { state: 'pre', completed: false, lockAtMillis: now + 2 * 60 * 60 * 1000 },
        { state: 'post', completed: true, lockAtMillis: now - 3 * 60 * 60 * 1000 },
      ],
      now
    ),
    FOOTBALL_PERIODIC_SYNC_IDLE_MS
  );

  // Live match uses fast 1-minute periodic interval
  assert.equal(
    resolvePeriodicFootballSyncIntervalMs(
      [{ state: 'in', completed: false, lockAtMillis: now - 20 * 60 * 1000 }],
      now
    ),
    FOOTBALL_PERIODIC_SYNC_LIVE_MS
  );

  // Match kicking off within 5 minutes switches to fast 1-minute sync automatically
  assert.equal(
    hasLiveOrImminentKickoffMatch(
      [{ state: 'pre', completed: false, lockAtMillis: now + 3 * 60 * 1000 }],
      now
    ),
    true
  );
  assert.equal(
    resolvePeriodicFootballSyncIntervalMs(
      [{ state: 'pre', completed: false, lockAtMillis: now + 3 * 60 * 1000 }],
      now
    ),
    FOOTBALL_PERIODIC_SYNC_LIVE_MS
  );

  // Match that just passed scheduled kickoff while still marked 'pre' also triggers fast sync
  assert.equal(
    resolvePeriodicFootballSyncIntervalMs(
      [{ state: 'pre', completed: false, lockAtMillis: now - 4 * 60 * 1000 }],
      now
    ),
    FOOTBALL_PERIODIC_SYNC_LIVE_MS
  );

  // Verify static matches.json CDN architecture: no live polling loops and no runtime espn.com calls
  const rootDir = process.cwd();
  const arenaSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/football/FootballPredictionsArena.tsx'),
    'utf8'
  );
  assert.ok(!arenaSrc.includes('resolvePeriodicFootballSyncIntervalMs'));
  assert.ok(arenaSrc.includes('تحديث تلقائي كل 15 دقيقة'));

  const modalSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/football/MatchDetailsModal.tsx'),
    'utf8'
  );
  assert.ok(!modalSrc.includes('FOOTBALL_PERIODIC_SYNC_LIVE_MS'));

  const cdnServiceSrc = fs.readFileSync(
    path.join(rootDir, 'src/services/matchesCdnService.ts'),
    'utf8'
  );
  assert.ok(cdnServiceSrc.includes('cdn.jsdelivr.net/gh/'));
  assert.ok(cdnServiceSrc.includes('./data/matches.json'));
  assert.ok(!cdnServiceSrc.includes('espn.com'));

  const serverSrc = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  assert.ok(!serverSrc.includes('startPeriodicFootballSync'));

  const viteSrc = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
  assert.ok(!viteSrc.includes('startPeriodicFootballSync'));

  assert.ok(fs.existsSync(path.join(rootDir, 'public/data/matches.json')));
  assert.ok(fs.existsSync(path.join(rootDir, '.github/workflows/update-matches.yml')));
});

test('Club match forms are borderless/colorless in a 2-column grid and My Predictions tab partitions selected, won, and lost predictions', () => {
  const samplePredictions: UserMatchPrediction[] = [
    {
      id: 'p-pending-late',
      eventId: 'ev-late',
      leagueSlug: 'eng.1',
      predictionKind: 'match',
      predictedHome: 2,
      predictedAway: 1,
      homeTeamName: 'آرسنال',
      awayTeamName: 'تشيلسي',
      lockAt: '2026-12-25T18:00:00Z',
      lockAtMillis: Date.UTC(2026, 11, 25, 18, 0, 0),
      settled: false,
      awardedPoints: 0,
      scoringType: 'pending',
      actualHome: null,
      actualAway: null,
    },
    {
      id: 'p-pending-soon',
      eventId: 'ev-soon',
      leagueSlug: 'esp.1',
      predictionKind: 'match',
      predictedHome: 1,
      predictedAway: 0,
      homeTeamName: 'ريال مدريد',
      awayTeamName: 'برشلونة',
      lockAt: '2026-12-23T18:00:00Z',
      lockAtMillis: Date.UTC(2026, 11, 23, 18, 0, 0),
      settled: false,
      awardedPoints: 0,
      scoringType: 'pending',
      actualHome: null,
      actualAway: null,
    },
    {
      id: 'p-won',
      eventId: 'ev-won',
      leagueSlug: 'ksa.1',
      predictionKind: 'match',
      predictedHome: 2,
      predictedAway: 0,
      homeTeamName: 'الهلال',
      awayTeamName: 'النصر',
      lockAt: '2026-12-20T18:00:00Z',
      lockAtMillis: Date.UTC(2026, 11, 20, 18, 0, 0),
      settled: true,
      awardedPoints: 3,
      scoringType: 'exactScore',
      actualHome: 2,
      actualAway: 0,
      settledAt: '2026-12-20T20:15:00Z',
    },
    {
      id: 'p-lost',
      eventId: 'ev-lost',
      leagueSlug: 'ita.1',
      predictionKind: 'match',
      predictedHome: 3,
      predictedAway: 1,
      homeTeamName: 'إنتر',
      awayTeamName: 'ميلان',
      lockAt: '2026-12-19T18:00:00Z',
      lockAtMillis: Date.UTC(2026, 11, 19, 18, 0, 0),
      settled: true,
      awardedPoints: 0,
      scoringType: 'wrong',
      actualHome: 0,
      actualAway: 1,
      settledAt: '2026-12-19T20:15:00Z',
    },
  ];

  assert.equal(isWinningUserPrediction(samplePredictions[2]), true);
  assert.equal(isWinningUserPrediction(samplePredictions[3]), false);
  assert.equal(isWinningUserPrediction(samplePredictions[0]), false);

  const grouped = partitionUserPredictions(samplePredictions);
  assert.deepEqual(
    grouped.selectedPending.map((p) => p.eventId),
    ['ev-soon', 'ev-late']
  );
  assert.deepEqual(
    grouped.won.map((p) => p.eventId),
    ['ev-won']
  );
  assert.deepEqual(
    grouped.lost.map((p) => p.eventId),
    ['ev-lost']
  );

  const arenaSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/football/FootballPredictionsArena.tsx'),
    'utf8'
  );
  // 1. Borderless 20% black translucent club cards, 2 per row, with collapsible timing details button
  assert.ok(arenaSrc.includes('data-testid="matches-club-grid"'));
  assert.ok(arenaSrc.includes('grid grid-cols-2'));
  assert.ok(arenaSrc.includes('bg-black/20 rounded-[18px] border-0 shadow-none'));
  assert.ok(arenaSrc.includes('data-testid={`toggle-match-schedule-btn-${match.id}`}'));
  assert.ok(arenaSrc.includes('isScheduleExpanded &&'));

  // 2. My Predictions tab with selected above won & lost
  assert.ok(arenaSrc.includes('data-testid="predictions-tab-my-predictions"'));
  assert.ok(arenaSrc.includes('توقعاتي'));
  assert.ok(arenaSrc.includes('data-testid="my-predictions-selected-section"'));
  assert.ok(arenaSrc.includes('data-testid="my-predictions-won-section"'));
  assert.ok(arenaSrc.includes('data-testid="my-predictions-lost-section"'));
  assert.ok(
    arenaSrc.indexOf('my-predictions-selected-section') <
      arenaSrc.indexOf('my-predictions-won-section') &&
      arenaSrc.indexOf('my-predictions-won-section') <
        arenaSrc.indexOf('my-predictions-lost-section'),
    'Selected predictions must appear above won and lost predictions'
  );

  // 3. Matches tab shows 'تسجيل', hides predicted matches, and edits happen only inside My Predictions tab
  assert.ok(arenaSrc.includes('const unpredictedFilteredMatches = useMemo'));
  assert.ok(arenaSrc.includes('unpredictedFilteredMatches.map'));
  assert.ok(arenaSrc.includes("data-testid=\"matches-all-predicted-empty\""));
  assert.ok(arenaSrc.includes('data-testid={`edit-my-prediction-btn-${pred.eventId}`}'));
  assert.ok(arenaSrc.includes('data-testid={`edit-prediction-form-${pred.eventId}`}'));
  assert.ok(arenaSrc.includes('data-testid={`save-edited-prediction-btn-${pred.eventId}`}'));
  assert.ok(arenaSrc.includes('data-testid={`cancel-edit-prediction-btn-${pred.eventId}`}'));
  const matchesTabStart = arenaSrc.indexOf("activeTab === 'matches' &&");
  const myPredsTabStart = arenaSrc.indexOf("activeTab === 'my-predictions' &&");
  assert.ok(matchesTabStart !== -1 && myPredsTabStart > matchesTabStart);
  const matchesTabCode = arenaSrc.slice(matchesTabStart, myPredsTabStart);
  assert.equal(
    matchesTabCode.includes('تعديل التوقع'),
    false,
    'Matches tab must not show تعديل التوقع before predicting; editing belongs inside My Predictions tab'
  );
  const myPredsTabCode = arenaSrc.slice(
    myPredsTabStart,
    arenaSrc.indexOf("activeTab === 'standings' &&", myPredsTabStart)
  );
  assert.ok(
    myPredsTabCode.includes('تعديل التوقع'),
    'My Predictions tab must allow editing pending predictions'
  );
});

test('Match predictions regression fixes: rules source, prize pool limit(5), 17-league settlement, strict predictionPoints, sorting, and accurate labels', () => {
  const rootDir = process.cwd();
  const rulesSrc = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(
    rulesSrc.includes("'matches_json_auto'"),
    'firestore.rules must permit matches_json_auto in admin-only points_ledger settlement entries'
  );

  const clientServiceSrc = fs.readFileSync(
    path.join(rootDir, 'src/services/footballFirestoreService.ts'),
    'utf8'
  );
  const prizeQueryIdx = clientServiceSrc.indexOf("collection(db, 'prediction_prize_pool')");
  assert.ok(prizeQueryIdx !== -1);
  const prizeQuerySnippet = clientServiceSrc.slice(prizeQueryIdx, prizeQueryIdx + 160);
  assert.ok(
    prizeQuerySnippet.includes('limit(5)'),
    'Direct Firestore prediction_prize_pool query must use limit(5) to satisfy firestore.rules <= 5'
  );
  assert.equal(
    prizeQuerySnippet.includes('limit(10)'),
    false,
    'Direct Firestore prediction_prize_pool query must not use limit(10)'
  );
  assert.ok(
    clientServiceSrc.includes('const sortedEvents = sortMergedFootballMatches(cdnScoreboard.events);'),
    'Single-league scoreboard reads must sort live and upcoming matches ahead of finished ones'
  );
  assert.ok(
    clientServiceSrc.includes('const summaryAligned = prevEntries.length === prevSummaryTotal;'),
    'Direct Firestore prediction cache update must enforce summary alignment on both web and Android'
  );

  const serverServiceSrc = fs.readFileSync(
    path.join(rootDir, 'server/services/footballFirestoreService.ts'),
    'utf8'
  );
  assert.ok(
    serverServiceSrc.includes('LEAGUE_CATALOG.map((item) => item.slug)'),
    'Automatic settlement Mode C must scan all supported leagues when leagueSlugs is omitted'
  );
  assert.ok(
    serverServiceSrc.includes('if (eventSettled > 0)'),
    'Automatic settlement Mode C should only rebuild match_predictions cache when new predictions were settled'
  );

  const arenaSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/football/FootballPredictionsArena.tsx'),
    'utf8'
  );
  assert.ok(arenaSrc.includes('{entry.outcomeCount} فوز · {entry.goalDiffCount} تعادل'));
  assert.equal(arenaSrc.includes('{entry.goalDiffCount} فرق'), false);
  assert.ok(arenaSrc.includes('خُسرت نقطة الدخول'));
  assert.ok(arenaSrc.includes("role={feedbackBanner.type === 'error' ? 'alert' : 'status'}"));

  const historySrc = fs.readFileSync(
    path.join(rootDir, 'src/components/portal/PointsHistoryLeaderboardView.tsx'),
    'utf8'
  );
  assert.ok(historySrc.includes('{entry.outcomeCount} فوز · {entry.goalDiffCount} تعادل'));
  assert.equal(historySrc.includes('{entry.goalDiffCount} فرق'), false);

  // Deep audit regression checks
  assert.equal(
    serverServiceSrc.includes(': previousTotalPoints;'),
    false,
    'Settlement must never fall back predictionPoints to previousTotalPoints'
  );
  assert.ok(
    clientServiceSrc.includes('if (Date.now() >= parsedLockAt)'),
    'Direct prediction submission must reject locked matches before starting a transaction'
  );
  assert.ok(
    clientServiceSrc.includes('const canIncludeInCache = filtered.length < 300;'),
    'Direct prediction cache merge must not silently drop the 301st entry'
  );
  assert.ok(
    arenaSrc.includes('void loadStandings(effectiveStandingsSlug, true);'),
    'Standings refresh and retry buttons must use effectiveStandingsSlug'
  );
  assert.equal(
    arenaSrc.includes('void loadStandings(selectedSlug, true)'),
    false,
    'Standings buttons must not pass invalid selectedSlug "all"'
  );
  assert.ok(
    arenaSrc.includes('hiddenPredictedEventIds'),
    'FootballPredictionsArena must track hiddenPredictedEventIds so a match card disappears immediately on prediction save'
  );
  const hubSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/portal/RewardsHubView.tsx'),
    'utf8'
  );
  const savedIdx = hubSrc.indexOf('const handlePredictionSaved = useCallback');
  assert.ok(savedIdx !== -1);
  assert.ok(
    hubSrc.slice(savedIdx, savedIdx + 900).includes('rewardsProfileCache.set(userUid'),
    'handlePredictionSaved must update rewardsProfileCache so predicted match boxes do not reappear within 60s'
  );
});

