import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEspnMatchSummaryUrl,
  hasEspnSummaryRichData,
  normalizeEspnMatchSummaryPayload,
} from './espnMatchSummaryNormalizer';

test('buildEspnMatchSummaryUrl validates slug and eventId strictly against SSRF/path injection', () => {
  assert.equal(
    buildEspnMatchSummaryUrl('eng.1', '704682'),
    'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary?event=704682'
  );
  assert.equal(
    buildEspnMatchSummaryUrl('uefa.champions', '720111'),
    'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/summary?event=720111'
  );
  assert.equal(buildEspnMatchSummaryUrl('../admin', '704682'), null);
  assert.equal(buildEspnMatchSummaryUrl('eng.1', '704682&evil=1'), null);
  assert.equal(buildEspnMatchSummaryUrl('http://127.0.0.1', '123'), null);
  assert.equal(buildEspnMatchSummaryUrl('eng.1', ''), null);
});

test('normalizeEspnMatchSummaryPayload extracts keyEvents, commentary, venue and aligns home/away boxscore stats', () => {
  const rawEspnPayload = {
    header: {
      competitions: [
        {
          competitors: [
            { id: 'home-1', homeAway: 'home', team: { id: 'home-1', displayName: 'Arsenal' } },
            { id: 'away-2', homeAway: 'away', team: { id: 'away-2', displayName: 'Chelsea' } },
          ],
        },
      ],
    },
    keyEvents: [
      {
        id: 'ev-1',
        type: { id: '138', text: 'Goal', type: 'goal' },
        text: 'Goal! Arsenal 1, Chelsea 0.',
        clock: { value: 1440, displayValue: "24'" },
        period: { number: 1 },
        homeScore: 1,
        awayScore: 0,
        scoringPlay: true,
        team: { id: 'home-1', displayName: 'Arsenal' },
      },
      {
        id: 'ev-2',
        type: { id: '94', text: 'Yellow Card', type: 'yellow-card' },
        text: 'Yellow Card for Chelsea defender.',
        clock: { value: 2700, displayValue: "45'" },
        period: { number: 1 },
        yellowCard: true,
        team: { id: 'away-2', displayName: 'Chelsea' },
      },
    ],
    commentary: [
      {
        id: 'c-1',
        text: 'Kickoff!',
        time: { displayValue: "1'", value: 60 },
      },
    ],
    boxscore: {
      teams: [
        // Deliberately reversed (away first, home second) to verify Home=index 0 alignment
        {
          homeAway: 'away',
          team: { id: 'away-2', displayName: 'Chelsea' },
          statistics: [
            { name: 'possessionPct', label: 'Possession', displayValue: '42%' },
            { name: 'totalShots', label: 'Shots', displayValue: '8' },
          ],
        },
        {
          homeAway: 'home',
          team: { id: 'home-1', displayName: 'Arsenal' },
          statistics: [
            { name: 'possessionPct', label: 'Possession', displayValue: '58%' },
            { name: 'totalShots', label: 'Shots', displayValue: '14' },
          ],
        },
      ],
    },
    gameInfo: {
      venue: { fullName: 'Emirates Stadium' },
      attendance: 60120,
    },
  };

  const normalized = normalizeEspnMatchSummaryPayload(rawEspnPayload, {
    venueName: 'Fallback Venue',
    updatedAt: '2026-12-23T12:00:00.000Z',
  });

  assert.ok(normalized);
  assert.equal(hasEspnSummaryRichData(normalized), true);
  assert.equal(normalized.keyEvents.length, 2);
  assert.equal(normalized.keyEvents[0].scoringPlay, true);
  assert.equal(normalized.keyEvents[0].clock?.displayValue, "24'");
  assert.equal(normalized.keyEvents[1].yellowCard, true);
  assert.equal(normalized.commentary.length, 1);
  assert.equal(normalized.gameInfo?.venue?.fullName, 'Emirates Stadium');
  assert.equal(normalized.gameInfo?.attendance, 60120);
  // Home team (Arsenal) must be aligned at index 0
  assert.equal(normalized.boxscore.teams?.[0]?.team?.id, 'home-1');
  assert.equal(normalized.boxscore.teams?.[0]?.statistics?.[0]?.displayValue, '58%');
  assert.equal(normalized.boxscore.teams?.[1]?.team?.id, 'away-2');
  assert.equal(normalized.boxscore.teams?.[1]?.statistics?.[0]?.displayValue, '42%');
});

test('normalizeEspnMatchSummaryPayload returns null for non-summary objects and uses fallback venue when missing', () => {
  assert.equal(normalizeEspnMatchSummaryPayload(null), null);
  assert.equal(normalizeEspnMatchSummaryPayload({ ok: false }), null);

  const preMatch = normalizeEspnMatchSummaryPayload(
    { header: { competitions: [] }, keyEvents: [], boxscore: { teams: [] } },
    { venueName: 'King Fahd Stadium', updatedAt: '2026-12-23T12:00:00.000Z' }
  );
  assert.ok(preMatch);
  assert.equal(hasEspnSummaryRichData(preMatch), false);
  assert.equal(preMatch.gameInfo?.venue?.fullName, 'King Fahd Stadium');
});
