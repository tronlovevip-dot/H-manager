import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchDirectFootballScoreboard,
  fetchDirectFootballStandings,
  fetchDirectMatchDetailsSummary,
  getFallbackFootballLeagues,
} from './footballDirectFallback';

test('getFallbackFootballLeagues returns non-empty ordered catalog including eng.1 and uefa.champions', () => {
  const leagues = getFallbackFootballLeagues();
  assert.ok(leagues.length >= 10);
  assert.equal(leagues[0].slug, 'eng.1');
  assert.ok(leagues.some((l) => l.slug === 'uefa.champions'));
  assert.ok(leagues.some((l) => l.slug === 'ksa.1'));
});

test('fetchDirectFootballScoreboard normalizes live soccer JSON into FootballMatchItem[]', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        events: [
          {
            id: '401878739',
            name: 'Ipswich Town at Brighton & Hove Albion',
            shortName: 'IPS @ BHA',
            date: '2026-12-20T14:00Z',
            status: {
              displayClock: "90'+5'",
              type: { state: 'post', completed: true, shortDetail: 'FT' },
            },
            competitions: [
              {
                venue: { fullName: 'American Express Stadium' },
                competitors: [
                  {
                    homeAway: 'home',
                    score: '4',
                    team: {
                      id: '331',
                      displayName: 'Brighton & Hove Albion',
                      abbreviation: 'BHA',
                      logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/331.png',
                    },
                  },
                  {
                    homeAway: 'away',
                    score: '0',
                    team: {
                      id: '373',
                      displayName: 'Ipswich Town',
                      abbreviation: 'IPS',
                      logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/373.png',
                    },
                  },
                ],
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  const res = await fetchDirectFootballScoreboard('eng.1', mockFetch);
  assert.ok(res);
  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].id, '401878739');
  assert.equal(res.events[0].homeTeam.name, 'Brighton & Hove Albion');
  assert.equal(res.events[0].homeScore, 4);
  assert.equal(res.events[0].awayScore, 0);
  assert.equal(res.events[0].completed, true);
  assert.equal(res.events[0].venueName, 'American Express Stadium');
});

test('fetchDirectFootballStandings normalizes groups and rows', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        children: [
          {
            id: '1',
            name: '2026-27 English Premier League',
            abbreviation: '2026-2027',
            standings: {
              season: 2026,
              entries: [
                {
                  team: {
                    id: '359',
                    displayName: 'Arsenal',
                    abbreviation: 'ARS',
                    logos: [{ href: 'https://a.espncdn.com/i/teamlogos/soccer/500/359.png' }],
                  },
                  stats: [
                    { name: 'rank', displayValue: '1' },
                    { name: 'gamesPlayed', displayValue: '16' },
                    { name: 'wins', displayValue: '11' },
                    { name: 'ties', displayValue: '4' },
                    { name: 'losses', displayValue: '1' },
                    { name: 'pointsFor', displayValue: '28' },
                    { name: 'pointsAgainst', displayValue: '14' },
                    { name: 'pointDifferential', displayValue: '+14' },
                    { name: 'points', displayValue: '37' },
                  ],
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  const res = await fetchDirectFootballStandings('eng.1', mockFetch);
  assert.ok(res);
  assert.equal(res.season, 2026);
  assert.equal(res.groups.length, 1);
  assert.equal(res.groups[0].entries[0].team.displayName, 'Arsenal');
  assert.equal(res.groups[0].entries[0].points, '37');
});

test('fetchDirectMatchDetailsSummary normalizes keyEvents, commentary, boxscore, and gameInfo', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        keyEvents: [
          {
            id: 'e1',
            type: { text: 'Goal', type: 'goal' },
            text: 'Goal! 1-0',
            scoringPlay: true,
            clock: { displayValue: "23'", value: 1380 },
          },
        ],
        commentary: [{ id: 'c1', text: 'Kickoff', time: { displayValue: "1'", value: 60 } }],
        boxscore: { teams: [{ team: { displayName: 'Brighton' }, statistics: [] }] },
        gameInfo: { venue: { fullName: 'American Express Stadium' } },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  const res = await fetchDirectMatchDetailsSummary('eng.1', '401878739', mockFetch);
  assert.ok(res);
  assert.equal(res.keyEvents.length, 1);
  assert.equal(res.keyEvents[0].scoringPlay, true);
  assert.equal(res.commentary.length, 1);
  assert.equal(res.boxscore.teams?.length, 1);
  assert.equal(res.gameInfo?.venue?.fullName, 'American Express Stadium');
});
