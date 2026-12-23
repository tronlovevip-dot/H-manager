import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  REWARDS_HUB_SECTIONS,
  filterScoreboardMatches,
  formatMatchCountdownAr,
  formatScoringCategoryAr,
  isMatchOpenForPrediction,
} from './rewardsHubConfig';

test('REWARDS_HUB_SECTIONS exposes extensible Nitro Cards and Match Predictions cards', () => {
  assert.ok(REWARDS_HUB_SECTIONS.length >= 2);

  const cards = REWARDS_HUB_SECTIONS.find((s) => s.id === 'nitro-cards');
  assert.ok(cards);
  assert.equal(cards.title, 'بطائق نيترو');
  assert.equal(cards.targetView, 'nitro-cards');
  assert.ok(cards.subtitle.includes('جرب حظك'));

  const predictions = REWARDS_HUB_SECTIONS.find((s) => s.id === 'match-predictions');
  assert.ok(predictions);
  assert.equal(predictions.title, 'توقعات المباريات');
  assert.equal(predictions.targetView, 'match-predictions');
  assert.ok(predictions.subtitle.includes('10 نقاط'));
});

test('Match lock checking, Arabic countdowns, scoring labels, and match filters work accurately', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const openMatch = { completed: false, state: 'pre', lockAtMillis: now + 90 * 60_000 };
  const liveMatch = { completed: false, state: 'in', lockAtMillis: now - 10 * 60_000 };
  const finishedMatch = { completed: true, state: 'post', lockAtMillis: now - 120 * 60_000 };

  assert.equal(isMatchOpenForPrediction(openMatch, now), true);
  assert.equal(isMatchOpenForPrediction(liveMatch, now), false);
  assert.equal(isMatchOpenForPrediction(finishedMatch, now), false);

  assert.equal(formatMatchCountdownAr(now + 135 * 60_000, now), 'يغلق خلال 2س 15د');
  assert.equal(formatMatchCountdownAr(now + 25 * 60_000, now), 'يغلق خلال 25 دقيقة');
  assert.equal(formatMatchCountdownAr(now - 1000, now), 'أُغلق التوقع');

  assert.equal(formatScoringCategoryAr('exactScore').label, 'توقع أهداف (+3)');
  assert.equal(formatScoringCategoryAr('correctWinner').label, 'توقع فوز (+2)');
  assert.equal(formatScoringCategoryAr('correctDraw').label, 'توقع تعادل (+1)');
  assert.equal(formatScoringCategoryAr('prizeRedemption').label, 'استبدال بكرت من الجوائز');
  assert.equal(formatScoringCategoryAr('wrong').label, 'لم يصب (0)');

  const all = [openMatch, liveMatch, finishedMatch];
  assert.equal(filterScoreboardMatches(all, 'all', now).length, 3);
  assert.equal(filterScoreboardMatches(all, 'open', now).length, 1);
  assert.equal(filterScoreboardMatches(all, 'live', now).length, 1);
  assert.equal(filterScoreboardMatches(all, 'finished', now).length, 1);
});

test('Phase 2 UI contract: BottomNavBar adds هدايا نيترو, RewardsHub renders totalPoints & back buttons, and src never calls ESPN directly', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');

  const bottomNav = fs.readFileSync(
    path.join(srcRoot, 'components/portal/BottomNavBar.tsx'),
    'utf8'
  );
  // 5 subscriber tabs: home, usage-analytics, rewards (هدايا نيترو), more, settings (standalone games icon removed)
  assert.ok(bottomNav.includes("id: 'home'"));
  assert.ok(bottomNav.includes("id: 'usage-analytics'"));
  assert.ok(!bottomNav.includes("id: 'games'"));
  assert.ok(bottomNav.includes("id: 'rewards', label: 'هدايا نيترو'"));
  assert.ok(bottomNav.includes("id: 'more'"));
  assert.ok(bottomNav.includes("id: 'settings'"));

  const rewardsHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/RewardsHubView.tsx'),
    'utf8'
  );
  assert.ok(rewardsHub.includes('rewards-total-points-value'));
  assert.equal(rewardsHub.includes('هدايا نيترو · ربح النقاط'), false);
  assert.equal(rewardsHub.includes('rewards-open-history-btn'), false);
  assert.ok(rewardsHub.includes('grid grid-cols-2 gap-2.5 sm:gap-4'));
  assert.ok(rewardsHub.includes('rewards-back-btn'));
  assert.ok(rewardsHub.includes('REWARDS_HUB_SECTIONS'));
  assert.ok(rewardsHub.includes('LuckGamesView'));
  assert.ok(rewardsHub.includes('MatchPredictionsView'));

  const matchView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/MatchPredictionsView.tsx'),
    'utf8'
  );
  assert.ok(matchView.includes('rewards-back-btn'));
  assert.ok(matchView.includes('رجوع'));

  const historyView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/PointsHistoryLeaderboardView.tsx'),
    'utf8'
  );
  assert.ok(historyView.includes('rewards-back-btn'));
  assert.ok(historyView.includes('سجل النقاط والمتصدرين'));

  // Zero direct ESPN calls in frontend football service
  const clientService = fs.readFileSync(
    path.join(srcRoot, 'services/footballFirestoreService.ts'),
    'utf8'
  );
  assert.ok(!clientService.includes('espn.com'));
  assert.ok(clientService.includes('/api/football/'));
});
