import type {
  AdminCustomerRecord,
  AdminSupportThread,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  PrizeVoucherRecord,
  PublicWinnerEntry,
  WeeklyArchiveCorrectionEntry,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';
import type { DeviceLocationsAggregationResult } from '../services/deviceLocationsService';

const DEFAULT_FALLBACK_NAME = 'مشترك نيترو';

function cleanDisplayName(raw: string | null | undefined): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
}

/**
 * Builds a fast canonical `uid -> fullName` lookup from the latest customer records.
 * Optional `overrides` (e.g., the currently signed-in subscriber's live profile name)
 * take highest precedence when present.
 */
export function buildCustomerNameMap(
  customers: ReadonlyArray<Pick<AdminCustomerRecord, 'uid' | 'fullName'>>,
  overrides?: ReadonlyArray<{ uid?: string | null; fullName?: string | null }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of customers) {
    const uid = typeof c?.uid === 'string' ? c.uid.trim() : '';
    const name = cleanDisplayName(c?.fullName);
    if (uid && name) {
      map.set(uid, name);
    }
  }
  if (overrides) {
    for (const ov of overrides) {
      const uid = typeof ov?.uid === 'string' ? ov.uid.trim() : '';
      const name = cleanDisplayName(ov?.fullName);
      if (uid && name) {
        map.set(uid, name);
      }
    }
  }
  return map;
}

/**
 * Resolves the freshest canonical display name for `uid`, falling back cleanly
 * to `storedName` and then `'مشترك نيترو'`.
 */
export function resolveCanonicalCustomerName(
  uid: string | null | undefined,
  storedName: string | null | undefined,
  nameByUid: ReadonlyMap<string, string>,
  fallback = DEFAULT_FALLBACK_NAME
): string {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (cleanUid) {
    const live = nameByUid.get(cleanUid);
    if (live) return live;
  }
  const stored = cleanDisplayName(storedName);
  return stored || fallback;
}

export function applyCanonicalCustomerNamesToThreads(
  threads: ReadonlyArray<AdminSupportThread>,
  nameByUid: ReadonlyMap<string, string>
): AdminSupportThread[] {
  let anyChanged = false;
  const next = threads.map((t) => {
    const resolved = resolveCanonicalCustomerName(t.uid, t.userName, nameByUid);
    if (resolved === t.userName) return t;
    anyChanged = true;
    return { ...t, userName: resolved };
  });
  return anyChanged ? next : (threads as AdminSupportThread[]);
}

export function applyCanonicalCustomerNamesToWinners(
  winners: ReadonlyArray<GameWinnerRecord>,
  nameByUid: ReadonlyMap<string, string>
): GameWinnerRecord[] {
  let anyChanged = false;
  const next = winners.map((w) => {
    const resolved = resolveCanonicalCustomerName(w.uid, w.userName, nameByUid);
    if (resolved === w.userName) return w;
    anyChanged = true;
    return { ...w, userName: resolved };
  });
  return anyChanged ? next : (winners as GameWinnerRecord[]);
}

export function applyCanonicalCustomerNamesToPublicWinners(
  entries: ReadonlyArray<PublicWinnerEntry>,
  nameByUid: ReadonlyMap<string, string>
): PublicWinnerEntry[] {
  let anyChanged = false;
  const next = entries.map((e) => {
    const resolved = resolveCanonicalCustomerName(e.uid, e.accountName, nameByUid);
    if (resolved === e.accountName) return e;
    anyChanged = true;
    return { ...e, accountName: resolved };
  });
  return anyChanged ? next : (entries as PublicWinnerEntry[]);
}

export function applyCanonicalCustomerNamesToPrizes(
  prizes: ReadonlyArray<PrizeVoucherRecord>,
  nameByUid: ReadonlyMap<string, string>
): PrizeVoucherRecord[] {
  let anyChanged = false;
  const next = prizes.map((p) => {
    if (!p.assignedToUid) return p;
    const live = nameByUid.get(p.assignedToUid.trim());
    if (!live || live === p.assignedToName) return p;
    anyChanged = true;
    return { ...p, assignedToName: live };
  });
  return anyChanged ? next : (prizes as PrizeVoucherRecord[]);
}

export function applyCanonicalCustomerNamesToVoucherUsages(
  usages: ReadonlyArray<CustomerVoucherUsageRecord>,
  nameByUid: ReadonlyMap<string, string>
): CustomerVoucherUsageRecord[] {
  let anyChanged = false;
  const next = usages.map((u) => {
    const live = nameByUid.get(u.uid.trim());
    if (!live || live === u.customerName) return u;
    anyChanged = true;
    return { ...u, customerName: live };
  });
  return anyChanged ? next : (usages as CustomerVoucherUsageRecord[]);
}

export function applyCanonicalCustomerNamesToWeeklyArchives(
  archives: ReadonlyArray<WeeklyTopConsumerArchiveRecord>,
  nameByUid: ReadonlyMap<string, string>
): WeeklyTopConsumerArchiveRecord[] {
  let anyChanged = false;
  const next = archives.map((arch) => {
    let archChanged = false;
    const nextWinners = arch.winners.map((w) => {
      const live = nameByUid.get(w.uid.trim());
      if (!live || live === w.customerName) return w;
      archChanged = true;
      return { ...w, customerName: live };
    });
    const nextTop10 = arch.top10.map((entry) => {
      const live = nameByUid.get(entry.uid.trim());
      if (!live || live === entry.customerName) return entry;
      archChanged = true;
      return { ...entry, customerName: live };
    });
    if (!archChanged) return arch;
    anyChanged = true;
    return {
      ...arch,
      winners: nextWinners,
      top10: nextTop10,
    };
  });
  return anyChanged ? next : (archives as WeeklyTopConsumerArchiveRecord[]);
}

export function applyCanonicalCustomerNamesToWeeklyDeliveries(
  deliveries: ReadonlyArray<WeeklyWinnerDeliveryRecord>,
  nameByUid: ReadonlyMap<string, string>
): WeeklyWinnerDeliveryRecord[] {
  let anyChanged = false;
  const next = deliveries.map((d) => {
    const live = nameByUid.get(d.winnerUid.trim());
    if (!live || live === d.winnerName) return d;
    anyChanged = true;
    return { ...d, winnerName: live };
  });
  return anyChanged ? next : (deliveries as WeeklyWinnerDeliveryRecord[]);
}

export function applyCanonicalCustomerNamesToWeeklyPrizeCodes(
  codes: ReadonlyArray<WeeklyPrizeCodeRecord>,
  nameByUid: ReadonlyMap<string, string>
): WeeklyPrizeCodeRecord[] {
  let anyChanged = false;
  const next = codes.map((c) => {
    if (!c.assignedWinnerUid) return c;
    const live = nameByUid.get(c.assignedWinnerUid.trim());
    if (!live || live === c.assignedWinnerName) return c;
    anyChanged = true;
    return { ...c, assignedWinnerName: live };
  });
  return anyChanged ? next : (codes as WeeklyPrizeCodeRecord[]);
}

export function applyCanonicalCustomerNamesToDeviceLocations(
  index: DeviceLocationsAggregationResult | null,
  nameByUid: ReadonlyMap<string, string>
): DeviceLocationsAggregationResult | null {
  if (!index || nameByUid.size === 0) return index;
  let anyChanged = false;
  const nextDevices = index.devices.map((device) => {
    let deviceChanged = false;
    const nextClients = device.connectedClients.map((client) => {
      const live = nameByUid.get(client.customerId.trim());
      if (!live || live === client.displayName) return client;
      deviceChanged = true;
      return { ...client, displayName: live };
    });
    if (!deviceChanged) return device;
    anyChanged = true;
    return { ...device, connectedClients: nextClients };
  });
  if (!anyChanged) return index;
  return {
    ...index,
    devices: nextDevices,
  };
}

/**
 * Updates cached leaderboard entries (`football_cache/leaderboard_top50`) when a
 * customer's canonical name changes.
 */
export function renameCustomerInLeaderboardEntries(
  entries: ReadonlyArray<Record<string, unknown>>,
  uid: string,
  nextName: string
): { changed: boolean; entries: Array<Record<string, unknown>> } {
  const cleanUid = uid.trim();
  const safeName = cleanDisplayName(nextName).slice(0, 80);
  if (!cleanUid || !safeName) {
    return { changed: false, entries: [...entries] };
  }
  let changed = false;
  const nextEntries = entries.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const entryUid = typeof entry.userId === 'string' ? entry.userId.trim() : '';
    if (entryUid !== cleanUid) return entry;
    if (entry.displayName === safeName) return entry;
    changed = true;
    return {
      ...entry,
      displayName: safeName,
    };
  });
  return { changed, entries: nextEntries };
}

/**
 * Resolves the latest weekly winner showcase names against canonical finalized archives
 * (matching by `weekId` when available) or direct previous-name replacement.
 */
export function resolveCanonicalWeeklyShowcase(
  showcase: WeeklyWinnerShowcaseConfig,
  canonicalArchives: ReadonlyArray<WeeklyTopConsumerArchiveRecord>,
  fallbackReplace?: { prevName?: string; nextName?: string }
): WeeklyWinnerShowcaseConfig {
  if (!showcase || showcase.winners.length === 0) return showcase;

  if (showcase.weekId) {
    const matched = canonicalArchives.find(
      (a) => a.weekId === showcase.weekId && a.status === 'FINALIZED' && a.winners.length > 0
    );
    if (matched) {
      let changed = matched.winners.length !== showcase.winners.length;
      const nextWinners = matched.winners.map((w, idx) => {
        const cleanName = cleanDisplayName(w.customerName).slice(0, 80) || DEFAULT_FALLBACK_NAME;
        if (!changed && showcase.winners[idx]?.customerName !== cleanName) {
          changed = true;
        }
        return {
          customerName: cleanName,
          totalBytes: Math.max(0, Math.round(w.totalBytes || 0)),
        };
      });
      if (changed) {
        return {
          ...showcase,
          winners: nextWinners,
        };
      }
      return showcase;
    }
  }

  const prevClean = cleanDisplayName(fallbackReplace?.prevName);
  const nextClean = cleanDisplayName(fallbackReplace?.nextName).slice(0, 80);
  if (prevClean && nextClean && prevClean !== nextClean) {
    let changed = false;
    const nextWinners = showcase.winners.map((w) => {
      if (cleanDisplayName(w.customerName) !== prevClean) return w;
      changed = true;
      return { ...w, customerName: nextClean };
    });
    if (changed) {
      return {
        ...showcase,
        winners: nextWinners,
      };
    }
  }

  return showcase;
}

/**
 * Replaces a matching winner display name inside a public showcase payload
 * (preserving weekId, dates, tie flag, visibility, and totalBytes).
 * Returns the exact same reference when no entry matches.
 */
export function replaceWinnerNameInShowcase(
  showcase: WeeklyWinnerShowcaseConfig | null | undefined,
  prevName: string | null | undefined,
  nextName: string | null | undefined
): WeeklyWinnerShowcaseConfig | null {
  if (!showcase || showcase.winners.length === 0) return showcase ?? null;
  const prevClean = cleanDisplayName(prevName).toLowerCase();
  const nextClean = cleanDisplayName(nextName).slice(0, 80);
  if (!prevClean || !nextClean) return showcase;

  let changed = false;
  const nextWinners = showcase.winners.map((w) => {
    const curNorm = cleanDisplayName(w.customerName).toLowerCase();
    if (curNorm !== prevClean) return w;
    if (cleanDisplayName(w.customerName) === nextClean) return w;
    changed = true;
    return { ...w, customerName: nextClean };
  });

  if (!changed) return showcase;
  return {
    ...showcase,
    winners: nextWinners,
  };
}

const MAX_WEEKLY_CORRECTION_LOGS = 200;

/**
 * Applies canonical customer name updates to a finalized weekly archive AND appends
 * an audited `correctionLogs` entry so `correction_count` increments strictly,
 * satisfying Firestore's immutable archive update rule (`correction_count > existing`).
 * Returns the exact same object reference when no name changed (idempotent no-op).
 */
export function applyAuditedCustomerRenameToWeeklyArchive(
  archive: WeeklyTopConsumerArchiveRecord,
  nameByUid: ReadonlyMap<string, string>,
  actorUid: string,
  nowMillis = Date.now(),
  reason = 'تحديث الاسم الرسمي للعميل'
): WeeklyTopConsumerArchiveRecord {
  if (!archive || archive.status !== 'FINALIZED') return archive;

  let changed = false;
  const previousWinnerNames = archive.winners.map((w) => w.customerName);
  const nextWinners = archive.winners.map((w) => {
    const live = cleanDisplayName(nameByUid.get(w.uid.trim())).slice(0, 80);
    if (!live || live === w.customerName) return w;
    changed = true;
    return { ...w, customerName: live };
  });
  const nextTop10 = archive.top10.map((entry) => {
    const live = cleanDisplayName(nameByUid.get(entry.uid.trim())).slice(0, 80);
    if (!live || live === entry.customerName) return entry;
    changed = true;
    return { ...entry, customerName: live };
  });

  if (!changed) return archive;

  const existingLogs = Array.isArray(archive.correctionLogs)
    ? archive.correctionLogs
    : [];
  const winnerUids = nextWinners.map((w) => w.uid);
  const newWinnerNames = nextWinners.map((w) => w.customerName);
  const topBytes = nextWinners[0]?.totalBytes ?? archive.top10[0]?.totalBytes ?? 0;

  const entry: WeeklyArchiveCorrectionEntry = {
    id: `rename-${nowMillis}-${Math.max(1, existingLogs.length + 1)}`,
    correctedAtMillis: nowMillis,
    actorUid: actorUid.trim() || 'mt-admin',
    reason: reason.trim().slice(0, 180) || 'تحديث الاسم الرسمي للعميل',
    previousWinnerUids: winnerUids,
    previousWinnerNames,
    previousTopBytes: topBytes,
    newWinnerUids: winnerUids,
    newWinnerNames,
    newTopBytes: topBytes,
    previousTotalWeeklyBytes: archive.totalWeeklyBytes,
    newTotalWeeklyBytes: archive.totalWeeklyBytes,
  };

  const nextLogs = [...existingLogs, entry].slice(-MAX_WEEKLY_CORRECTION_LOGS);

  return {
    ...archive,
    winners: nextWinners,
    top10: nextTop10,
    correctionLogs: nextLogs,
    updatedByUid: actorUid.trim() || 'mt-admin',
    updatedAtMillis: nowMillis,
  };
}

/**
 * Returns true when the public Home screen weekly winner showcase is missing,
 * points to a different weekId, or has stale winner display names / bytes
 * compared to the canonical latest finalized archive.
 */
export function doesWeeklyShowcaseNeedNameSync(
  showcase: WeeklyWinnerShowcaseConfig | null | undefined,
  latestFinalizedArchive: WeeklyTopConsumerArchiveRecord | null | undefined
): boolean {
  if (
    !latestFinalizedArchive ||
    latestFinalizedArchive.status !== 'FINALIZED' ||
    latestFinalizedArchive.winners.length === 0
  ) {
    return false;
  }
  if (!showcase || showcase.weekId !== latestFinalizedArchive.weekId) {
    return true;
  }
  const expected = latestFinalizedArchive.winners.slice(0, 5);
  if (showcase.winners.length !== expected.length) {
    return true;
  }
  for (let i = 0; i < expected.length; i += 1) {
    const expName =
      cleanDisplayName(expected[i].customerName).slice(0, 80) || DEFAULT_FALLBACK_NAME;
    const curName = cleanDisplayName(showcase.winners[i]?.customerName).slice(0, 80);
    if (curName !== expName) return true;
    const expBytes = Math.max(0, Math.round(expected[i].totalBytes || 0));
    const curBytes = Math.max(0, Math.round(showcase.winners[i]?.totalBytes || 0));
    if (curBytes !== expBytes) return true;
  }
  return false;
}

export function resolvePortalPublicWinnersList(params: {
  cloudPublicWinners: ReadonlyArray<PublicWinnerEntry>;
  gameWinners: ReadonlyArray<GameWinnerRecord>;
  customers: ReadonlyArray<Pick<AdminCustomerRecord, 'uid' | 'fullName'>>;
  currentUserUid?: string | null;
  currentUserName?: string | null;
}): Array<GameWinnerRecord | PublicWinnerEntry> {
  const nameMap = buildCustomerNameMap(params.customers, [
    { uid: params.currentUserUid, fullName: params.currentUserName },
  ]);
  if (params.cloudPublicWinners.length > 0) {
    return applyCanonicalCustomerNamesToPublicWinners(
      params.cloudPublicWinners,
      nameMap
    );
  }
  return applyCanonicalCustomerNamesToWinners(
    params.gameWinners.filter(
      (w) => w.gameType === 'NITRO_CARDS' || w.gameType === 'WHEEL'
    ),
    nameMap
  );
}
