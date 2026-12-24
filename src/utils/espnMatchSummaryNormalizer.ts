import type {
  MatchBoxscoreTeam,
  MatchDetailsSummary,
  MatchTimelineEvent,
} from '../services/footballFirestoreService';

const ESPN_SOCCER_SUMMARY_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const SLUG_REGEX = /^[a-z0-9._-]{2,40}$/;
const EVENT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidEspnLeagueSlug(slug: string): boolean {
  return SLUG_REGEX.test(slug.trim().toLowerCase());
}

export function isValidEspnEventId(eventId: string): boolean {
  return EVENT_ID_REGEX.test(eventId.trim());
}

export function buildEspnMatchSummaryUrl(slug: string, eventId: string): string | null {
  const cleanSlug = slug.trim().toLowerCase();
  const cleanEventId = eventId.trim();
  if (!isValidEspnLeagueSlug(cleanSlug) || !isValidEspnEventId(cleanEventId)) {
    return null;
  }
  return `${ESPN_SOCCER_SUMMARY_BASE}/${encodeURIComponent(cleanSlug)}/summary?event=${encodeURIComponent(cleanEventId)}`;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function parseOptionalNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeKeyEvents(rawEvents: unknown): MatchTimelineEvent[] {
  if (!Array.isArray(rawEvents)) return [];
  const results: MatchTimelineEvent[] = [];

  for (let i = 0; i < rawEvents.length; i += 1) {
    const item = asRecord(rawEvents[i]);
    if (!item) continue;

    const rawType = asRecord(item.type);
    const rawClock = asRecord(item.clock);
    const rawPeriod = asRecord(item.period);
    const rawTeam = asRecord(item.team);

    const text =
      (typeof item.text === 'string' && item.text.trim()) ||
      (typeof item.shortText === 'string' && item.shortText.trim()) ||
      (typeof rawType?.text === 'string' && rawType.text.trim()) ||
      '';
    const altText =
      typeof item.alternativeText === 'string' && item.alternativeText.trim()
        ? item.alternativeText.trim()
        : undefined;

    const typeTextLower = String(rawType?.text || rawType?.type || '').toLowerCase();
    const isYellowCard =
      typeof item.yellowCard === 'boolean'
        ? item.yellowCard
        : typeTextLower.includes('yellow card');
    const isRedCard =
      typeof item.redCard === 'boolean'
        ? item.redCard
        : typeTextLower.includes('red card');
    const isSubstitution =
      typeof item.substitution === 'boolean'
        ? item.substitution
        : typeTextLower.includes('substitution');
    const isPenalty =
      typeof item.penaltyKick === 'boolean'
        ? item.penaltyKick
        : typeTextLower.includes('penalty');
    const isOwnGoal =
      typeof item.ownGoal === 'boolean'
        ? item.ownGoal
        : typeTextLower.includes('own goal');

    const clockDisplay =
      typeof rawClock?.displayValue === 'string' ? rawClock.displayValue.trim() : '';
    const clockValue = parseOptionalNumber(rawClock?.value) ?? undefined;
    const periodNum = parseOptionalNumber(rawPeriod?.number) ?? undefined;

    results.push({
      id: String(item.id || `key-${i}`),
      type: rawType
        ? {
            id: typeof rawType.id === 'string' ? rawType.id : undefined,
            text: typeof rawType.text === 'string' ? rawType.text : undefined,
            type: typeof rawType.type === 'string' ? rawType.type : undefined,
          }
        : undefined,
      text,
      alternativeText: altText,
      homeScore: parseOptionalNumber(item.homeScore),
      awayScore: parseOptionalNumber(item.awayScore),
      period: periodNum !== undefined ? { number: periodNum } : undefined,
      clock:
        clockDisplay || clockValue !== undefined
          ? {
              displayValue: clockDisplay || undefined,
              value: clockValue,
            }
          : undefined,
      scoringPlay: Boolean(item.scoringPlay),
      yellowCard: isYellowCard,
      redCard: isRedCard,
      substitution: isSubstitution,
      penaltyKick: isPenalty,
      ownGoal: isOwnGoal,
      team: rawTeam
        ? {
            id: typeof rawTeam.id === 'string' ? rawTeam.id : undefined,
            displayName:
              typeof rawTeam.displayName === 'string' ? rawTeam.displayName : undefined,
            name: typeof rawTeam.name === 'string' ? rawTeam.name : undefined,
          }
        : null,
    });
  }

  return results;
}

function normalizeCommentary(rawCommentary: unknown): MatchDetailsSummary['commentary'] {
  if (!Array.isArray(rawCommentary)) return [];
  const results: MatchDetailsSummary['commentary'] = [];

  for (let i = 0; i < rawCommentary.length; i += 1) {
    const item = asRecord(rawCommentary[i]);
    if (!item) continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const rawTime = asRecord(item.time);
    const rawPlay = asRecord(item.play);
    const rawType = asRecord(rawPlay?.type) || asRecord(item.type);

    results.push({
      id: String(item.id || item.sequence || `commentary-${i}`),
      text,
      time: rawTime
        ? {
            displayValue:
              typeof rawTime.displayValue === 'string' ? rawTime.displayValue.trim() : '',
            value: parseOptionalNumber(rawTime.value) ?? undefined,
          }
        : undefined,
      type: rawType
        ? {
            text: typeof rawType.text === 'string' ? rawType.text : undefined,
            type: typeof rawType.type === 'string' ? rawType.type : undefined,
          }
        : undefined,
      scoringPlay: Boolean(item.scoringPlay || rawPlay?.scoringPlay),
    });
  }

  return results;
}

function extractHomeAwayIds(rawRoot: Record<string, unknown>): {
  homeId: string | null;
  awayId: string | null;
} {
  const header = asRecord(rawRoot.header);
  const competitions = Array.isArray(header?.competitions) ? header.competitions : [];
  const firstComp = asRecord(competitions[0]);
  const competitors = Array.isArray(firstComp?.competitors) ? firstComp.competitors : [];

  let homeId: string | null = null;
  let awayId: string | null = null;
  for (const comp of competitors) {
    const rec = asRecord(comp);
    if (!rec) continue;
    const team = asRecord(rec.team);
    const id = String(team?.id || rec.id || '').trim();
    if (!id) continue;
    if (rec.homeAway === 'home') homeId = id;
    if (rec.homeAway === 'away') awayId = id;
  }
  return { homeId, awayId };
}

function normalizeBoxscoreTeams(rawRoot: Record<string, unknown>): MatchBoxscoreTeam[] {
  const boxscore = asRecord(rawRoot.boxscore);
  const rawTeams = Array.isArray(boxscore?.teams) ? boxscore.teams : [];
  if (rawTeams.length === 0) return [];

  const mapped: Array<{ homeAway?: string; entry: MatchBoxscoreTeam }> = [];
  for (const item of rawTeams) {
    const rec = asRecord(item);
    if (!rec) continue;
    const teamRec = asRecord(rec.team);
    const rawStats = Array.isArray(rec.statistics) ? rec.statistics : [];
    const statistics = rawStats
      .map((st) => asRecord(st))
      .filter((st): st is Record<string, unknown> => st !== null)
      .map((st) => ({
        name: typeof st.name === 'string' ? st.name : undefined,
        label:
          typeof st.label === 'string'
            ? st.label
            : typeof st.displayName === 'string'
            ? st.displayName
            : undefined,
        displayValue:
          typeof st.displayValue === 'string'
            ? st.displayValue
            : st.value !== undefined && st.value !== null
            ? String(st.value)
            : '—',
      }))
      .filter((st) => Boolean(st.name || st.label));

    mapped.push({
      homeAway: typeof rec.homeAway === 'string' ? rec.homeAway.toLowerCase() : undefined,
      entry: {
        team: teamRec
          ? {
              id: typeof teamRec.id === 'string' ? teamRec.id : undefined,
              displayName:
                typeof teamRec.displayName === 'string' ? teamRec.displayName : undefined,
              name: typeof teamRec.name === 'string' ? teamRec.name : undefined,
              logo: typeof teamRec.logo === 'string' ? teamRec.logo : undefined,
            }
          : undefined,
        statistics,
      },
    });
  }

  if (mapped.length === 2) {
    const { homeId, awayId } = extractHomeAwayIds(rawRoot);
    const homeIdx = mapped.findIndex(
      (m) =>
        m.homeAway === 'home' ||
        (homeId !== null && m.entry.team?.id === homeId)
    );
    const awayIdx = mapped.findIndex(
      (m) =>
        m.homeAway === 'away' ||
        (awayId !== null && m.entry.team?.id === awayId)
    );
    if (homeIdx === 1 && (awayIdx === 0 || awayIdx === -1)) {
      return [mapped[1].entry, mapped[0].entry];
    }
  }

  return mapped.map((m) => m.entry);
}

export function normalizeEspnMatchSummaryPayload(
  raw: unknown,
  fallback?: {
    venueName?: string | null;
    updatedAt?: string | null;
  }
): MatchDetailsSummary | null {
  const root = asRecord(raw);
  if (!root) return null;

  // Verify response resembles an ESPN match summary payload
  const hasKnownSection =
    Array.isArray(root.keyEvents) ||
    Array.isArray(root.commentary) ||
    asRecord(root.boxscore) !== null ||
    asRecord(root.gameInfo) !== null ||
    asRecord(root.header) !== null;
  if (!hasKnownSection) return null;

  const keyEvents = normalizeKeyEvents(root.keyEvents);
  const commentary = normalizeCommentary(root.commentary);
  const teams = normalizeBoxscoreTeams(root);

  const rawGameInfo = asRecord(root.gameInfo);
  const rawVenue = asRecord(rawGameInfo?.venue);
  const rawAddress = asRecord(rawVenue?.address);
  const venueFullName =
    (typeof rawVenue?.fullName === 'string' && rawVenue.fullName.trim()) ||
    (typeof fallback?.venueName === 'string' && fallback.venueName.trim()) ||
    '';
  const attendance = parseOptionalNumber(rawGameInfo?.attendance) ?? undefined;

  const gameInfo: MatchDetailsSummary['gameInfo'] = {};
  if (venueFullName) {
    gameInfo.venue = {
      fullName: venueFullName,
      ...(rawAddress
        ? {
            address: {
              city: typeof rawAddress.city === 'string' ? rawAddress.city : undefined,
              country: typeof rawAddress.country === 'string' ? rawAddress.country : undefined,
            },
          }
        : {}),
    };
  }
  if (attendance !== undefined && attendance > 0) {
    gameInfo.attendance = attendance;
  }

  return {
    keyEvents,
    commentary,
    boxscore: { teams },
    gameInfo,
    updatedAt: fallback?.updatedAt || new Date().toISOString(),
  };
}

export function hasEspnSummaryRichData(summary: MatchDetailsSummary | null | undefined): boolean {
  if (!summary) return false;
  if (Array.isArray(summary.keyEvents) && summary.keyEvents.length > 0) return true;
  if (Array.isArray(summary.commentary) && summary.commentary.length > 0) return true;
  const teams = summary.boxscore?.teams;
  if (
    Array.isArray(teams) &&
    teams.some((t) => Array.isArray(t.statistics) && t.statistics.length > 0)
  ) {
    return true;
  }
  return false;
}
