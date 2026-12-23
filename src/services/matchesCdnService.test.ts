import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FALLBACK_LEAGUE_CATALOG,
  buildLocalMatchesFallbackUrl,
  buildMatchesCdnUrl,
  clearStaticMatchesCdnCache,
  fetchStaticMatchesSnapshot,
  getStaticCdnMatchDetailsSummary,
  getStaticCdnScoreboard,
  getStaticCdnStandings,
} from './matchesCdnService';

const SAMPLE_SNAPSHOT = {
  version: 1,
  generatedAt: '2026-12-22T15:00:00.000Z',
  source: 'github-actions-cron',
  leagues: FALLBACK_LEAGUE_CATALOG,
  matchesByLeague: {
    'eng.1': [
      {
        id: '704812',
        leagueSlug: 'eng.1',
        name: 'Arsenal vs Chelsea',
        shortName: 'ARS vs CHE',
        date: '2026-12-22T18:00:00.000Z',
        dateAden: '2026-12-22 21:00',
        lockAt: '2026-12-22T18:00:00.000Z',
        lockAtMillis: Date.UTC(2026, 11, 22, 18, 0, 0),
        state: 'pre',
        completed: false,
        statusDetail: 'Scheduled',
        clock: '',
        homeTeam: { id: '359', name: 'Arsenal', abbreviation: 'ARS', logo: '' },
        awayTeam: { id: '363', name: 'Chelsea', abbreviation: 'CHE', logo: '' },
        homeScore: null,
        awayScore: null,
        venueName: 'Emirates Stadium',
      },
    ],
  },
  standingsByLeague: {
    'eng.1': {
      leagueSlug: 'eng.1',
      name: 'Premier League',
      abbreviation: 'EPL',
      season: 2026,
      groups: [
        {
          id: 'overall',
          name: 'Premier League',
          abbreviation: 'Table',
          season: 2026,
          entries: [
            {
              rank: 1,
              team: { id: '359', name: 'Arsenal', displayName: 'Arsenal', abbreviation: 'ARS', logo: '' },
              played: '10',
              wins: '8',
              draws: '1',
              losses: '1',
              goalsFor: '22',
              goalsAgainst: '7',
              goalDiff: '+15',
              points: '25',
              note: null,
            },
          ],
        },
      ],
    },
  },
};

test('matchesCdnService reads from jsDelivr CDN and caches in memory', async () => {
  clearStaticMatchesCdnCache();
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify(SAMPLE_SNAPSHOT), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    assert.ok(buildMatchesCdnUrl().startsWith('https://cdn.jsdelivr.net/gh/'));
    assert.ok(buildMatchesCdnUrl().includes('/public/data/matches.json'));
    assert.equal(buildLocalMatchesFallbackUrl(), './data/matches.json');

    const sb = await getStaticCdnScoreboard('eng.1');
    assert.ok(sb);
    assert.equal(sb.events.length, 1);
    assert.equal(sb.events[0].id, '704812');
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].startsWith('https://cdn.jsdelivr.net/gh/'));

    // Second call uses in-memory cache (zero additional fetch)
    const st = await getStaticCdnStandings('eng.1');
    assert.ok(st);
    assert.equal(st.groups[0].entries[0].points, '25');
    assert.equal(calledUrls.length, 1);

    const detail = await getStaticCdnMatchDetailsSummary('eng.1', '704812');
    assert.ok(detail);
    assert.equal(detail.gameInfo?.venue?.fullName, 'Emirates Stadium');
  } finally {
    globalThis.fetch = originalFetch;
    clearStaticMatchesCdnCache();
  }
});

test('matchesCdnService falls back seamlessly to ./data/matches.json when jsDelivr is unreachable', async () => {
  clearStaticMatchesCdnCache();
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('cdn.jsdelivr.net')) {
        throw new Error('CDN offline');
      }
      return new Response(JSON.stringify(SAMPLE_SNAPSHOT), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const snap = await fetchStaticMatchesSnapshot({ forceRefresh: true });
    assert.ok(snap);
    assert.equal(snap.leagues.length, 17);
    assert.equal(calledUrls.length, 2);
    assert.ok(calledUrls[0].includes('cdn.jsdelivr.net'));
    assert.equal(calledUrls[1], './data/matches.json');
  } finally {
    globalThis.fetch = originalFetch;
    clearStaticMatchesCdnCache();
  }
});
