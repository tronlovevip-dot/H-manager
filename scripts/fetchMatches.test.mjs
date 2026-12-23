import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  HIGHLIGHT_SLUGS,
  LEAGUE_CATALOG,
  buildDateRangeParam,
  buildMatchesSnapshot,
  formatAdenDateTime,
  normalizeEspnEventToMatch,
  normalizeEspnStandings,
  selectCalendarMatchDates,
} from './fetch-matches.mjs';

test('fetch-matches catalog covers all 17 leagues, formats Aden timestamps, and selects single-day calendar matchdays', () => {
  assert.equal(LEAGUE_CATALOG.length, 17);
  assert.equal(HIGHLIGHT_SLUGS.length, 7);
  assert.equal(formatAdenDateTime('2026-12-22T18:30:00.000Z'), '2026-12-22 21:30');
  assert.equal(formatAdenDateTime('2026-12-22T22:15:00.000Z'), '2026-12-23 01:15');
  assert.equal(formatAdenDateTime('invalid-date'), '');

  const range = buildDateRangeParam(new Date('2026-12-22T12:00:00.000Z'), 1, 6);
  assert.equal(range, '20261221-20261228');

  const selected = selectCalendarMatchDates(
    [
      '2026-12-15T08:00Z',
      '2026-12-21T08:00Z',
      '2026-12-26T08:00Z',
      '2026-12-27T08:00Z',
      '2026-12-29T08:00Z',
    ],
    new Date('2026-12-22T16:00:00.000Z')
  );
  assert.deepEqual(selected, ['20261221', '20261226', '20261227', '20261229']);
});

test('normalizeEspnEventToMatch preserves match IDs, UTC lockAtMillis, Aden time, and scores', () => {
  const raw = {
    id: '704812',
    date: '2026-12-22T18:00:00Z',
    name: 'Real Madrid at Barcelona',
    shortName: 'RMA @ BAR',
    competitions: [
      {
        date: '2026-12-22T18:00:00Z',
        venue: { fullName: 'Estadi Olimpic' },
        status: {
          displayClock: 'FT',
          type: { state: 'post', completed: true, shortDetail: 'FT' },
        },
        competitors: [
          {
            homeAway: 'home',
            id: '83',
            score: '2',
            team: { id: '83', displayName: 'Barcelona', abbreviation: 'BAR', logo: 'https://img.test/bar.png' },
          },
          {
            homeAway: 'away',
            id: '86',
            score: '1',
            team: { id: '86', displayName: 'Real Madrid', abbreviation: 'RMA', logo: 'https://img.test/rma.png' },
          },
        ],
      },
    ],
  };

  const match = normalizeEspnEventToMatch(raw, 'esp.1');
  assert.ok(match);
  assert.equal(match.id, '704812');
  assert.equal(match.leagueSlug, 'esp.1');
  assert.equal(match.lockAtMillis, Date.UTC(2026, 11, 22, 18, 0, 0));
  assert.equal(match.dateAden, '2026-12-22 21:00');
  assert.equal(match.completed, true);
  assert.equal(match.state, 'post');
  assert.equal(match.homeScore, 2);
  assert.equal(match.awayScore, 1);
  assert.equal(match.homeTeam.name, 'Barcelona');
  assert.equal(match.awayTeam.name, 'Real Madrid');
  assert.equal(match.venueName, 'Estadi Olimpic');
});

test('normalizeEspnStandings and buildMatchesSnapshot produce compact schema without secrets', () => {
  const standings = normalizeEspnStandings(
    {
      name: 'Premier League',
      abbreviation: 'EPL',
      season: 2026,
      children: [
        {
          id: 'overall',
          name: 'Premier League',
          abbreviation: 'Table',
          standings: {
            season: 2026,
            entries: [
              {
                team: { id: '359', name: 'Arsenal', displayName: 'Arsenal', abbreviation: 'ARS', logo: 'https://img.test/ars.png' },
                stats: [
                  { name: 'rank', displayValue: '1' },
                  { name: 'gamesPlayed', displayValue: '10' },
                  { name: 'wins', displayValue: '8' },
                  { name: 'ties', displayValue: '1' },
                  { name: 'losses', displayValue: '1' },
                  { name: 'pointsFor', displayValue: '24' },
                  { name: 'pointsAgainst', displayValue: '7' },
                  { name: 'pointDifferential', displayValue: '+17' },
                  { name: 'points', displayValue: '25' },
                ],
              },
            ],
          },
        },
      ],
    },
    LEAGUE_CATALOG[0]
  );

  assert.ok(standings);
  assert.equal(standings.leagueSlug, 'eng.1');
  assert.equal(standings.groups.length, 1);
  assert.equal(standings.groups[0].entries[0].points, '25');

  const snapshot = buildMatchesSnapshot({
    matchesByLeague: { 'eng.1': [] },
    standingsByLeague: { 'eng.1': standings },
    generatedAt: '2026-12-22T15:00:00.000Z',
  });
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.leagues.length, 17);
  assert.ok(!JSON.stringify(snapshot).includes('FOOTBALL_API_KEY'));
});

test('GitHub Actions workflows for OTA web release and 15-minute matches cron are properly configured', () => {
  const root = process.cwd();
  const otaWorkflow = fs.readFileSync(
    path.join(root, '.github/workflows/ota-web-release.yml'),
    'utf8'
  );
  assert.ok(otaWorkflow.includes('ota-latest'));
  assert.ok(otaWorkflow.includes('update.zip'));
  assert.ok(otaWorkflow.includes('version.json'));
  assert.ok(otaWorkflow.includes('npm run build'));

  const matchesWorkflow = fs.readFileSync(
    path.join(root, '.github/workflows/update-matches.yml'),
    'utf8'
  );
  assert.ok(matchesWorkflow.includes('*/15 * * * *'));
  assert.ok(matchesWorkflow.includes('workflow_dispatch'));
  assert.ok(matchesWorkflow.includes('node scripts/fetch-matches.mjs'));
  assert.ok(matchesWorkflow.includes('secrets.FOOTBALL_API_KEY'));
  assert.ok(matchesWorkflow.includes('public/data/matches.json'));
  assert.ok(matchesWorkflow.includes('github-actions[bot]'));
});
