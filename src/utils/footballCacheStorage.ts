// Pure localStorage TTL cache utilities for football data (zero Firebase SDK imports).

export const FOOTBALL_TTL_LEAGUES_MS = 24 * 60 * 60 * 1000; // 24 hours
export const FOOTBALL_TTL_STANDINGS_MS = 6 * 60 * 60 * 1000; // 6 hours
export const FOOTBALL_TTL_MATCHES_MS = 5 * 60 * 1000; // 5 minutes
export const FOOTBALL_TTL_LIVE_MATCHES_MS = 60 * 1000; // 1 minute for live matches
export const FOOTBALL_TTL_LEADERBOARD_MS = 5 * 60 * 1000; // 5 minutes
export const FOOTBALL_TTL_MATCH_DETAIL_MS = 60 * 1000; // 1 minute
export const FOOTBALL_TTL_MATCH_PREDICTIONS_MS = 60 * 1000; // 1 minute

export const FOOTBALL_CACHE_STORAGE_PREFIX = 'nitro_football_cache_v3:';

interface StoredCacheEnvelope<T> {
  value: T;
  storedAt: number;
  expiresAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export function getBrowserFootballStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export const FOOTBALL_PERIODIC_SYNC_LIVE_MS = 60 * 1000; // 1 minute when live or kickoff is imminent
export const FOOTBALL_PERIODIC_SYNC_IDLE_MS = 3 * 60 * 1000; // 3 minutes standard periodic sync
export const FOOTBALL_PERIODIC_SYNC_SECONDARY_TAB_MS = 5 * 60 * 1000; // 5 minutes for standings/leaderboard
export const FOOTBALL_IMMINENT_KICKOFF_LEAD_MS = 5 * 60 * 1000; // 5 minutes before kickoff
export const FOOTBALL_RECENT_KICKOFF_GRACE_MS = 15 * 60 * 1000; // 15 minutes after scheduled kickoff while still 'pre'

export function hasLiveMatchInScoreboard(
  events: ReadonlyArray<{ state: string; completed: boolean }>
): boolean {
  return events.some((ev) => !ev.completed && ev.state === 'in');
}

export function hasLiveOrImminentKickoffMatch(
  events: ReadonlyArray<{
    state: string;
    completed: boolean;
    lockAtMillis?: number | null;
  }>,
  nowMillis: number = Date.now()
): boolean {
  return events.some((ev) => {
    if (ev.completed) return false;
    if (ev.state === 'in') return true;
    if (typeof ev.lockAtMillis === 'number' && Number.isFinite(ev.lockAtMillis) && ev.lockAtMillis > 0) {
      const delta = ev.lockAtMillis - nowMillis;
      if (delta <= FOOTBALL_IMMINENT_KICKOFF_LEAD_MS && delta >= -FOOTBALL_RECENT_KICKOFF_GRACE_MS) {
        return true;
      }
    }
    return false;
  });
}

export function resolveScoreboardCacheTtlMs(
  events: ReadonlyArray<{ state: string; completed: boolean; lockAtMillis?: number | null }>,
  nowMillis: number = Date.now()
): number {
  return hasLiveOrImminentKickoffMatch(events, nowMillis)
    ? FOOTBALL_TTL_LIVE_MATCHES_MS
    : FOOTBALL_TTL_MATCHES_MS;
}

export function resolvePeriodicFootballSyncIntervalMs(
  events: ReadonlyArray<{ state: string; completed: boolean; lockAtMillis?: number | null }>,
  nowMillis: number = Date.now()
): number {
  return hasLiveOrImminentKickoffMatch(events, nowMillis)
    ? FOOTBALL_PERIODIC_SYNC_LIVE_MS
    : FOOTBALL_PERIODIC_SYNC_IDLE_MS;
}

export function readFootballLocalCache<T>(
  cacheKey: string,
  nowMillis: number = Date.now(),
  storage: StorageLike | null = getBrowserFootballStorage()
): { hit: true; value: T; storedAt: number } | { hit: false } {
  if (!storage) return { hit: false };
  try {
    const raw = storage.getItem(`${FOOTBALL_CACHE_STORAGE_PREFIX}${cacheKey}`);
    if (!raw) return { hit: false };
    const parsed = JSON.parse(raw) as StoredCacheEnvelope<T>;
    if (
      !parsed ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.storedAt !== 'number' ||
      nowMillis >= parsed.expiresAt
    ) {
      storage.removeItem(`${FOOTBALL_CACHE_STORAGE_PREFIX}${cacheKey}`);
      return { hit: false };
    }
    return { hit: true, value: parsed.value, storedAt: parsed.storedAt };
  } catch {
    return { hit: false };
  }
}

export function writeFootballLocalCache<T>(
  cacheKey: string,
  value: T,
  ttlMs: number,
  nowMillis: number = Date.now(),
  storage: StorageLike | null = getBrowserFootballStorage()
): void {
  if (!storage || ttlMs <= 0) return;
  try {
    const envelope: StoredCacheEnvelope<T> = {
      value,
      storedAt: nowMillis,
      expiresAt: nowMillis + ttlMs,
    };
    storage.setItem(
      `${FOOTBALL_CACHE_STORAGE_PREFIX}${cacheKey}`,
      JSON.stringify(envelope)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearFootballLocalCache(
  keyPrefix?: string,
  storage: StorageLike | null = getBrowserFootballStorage()
): void {
  if (!storage) return;
  const fullPrefix = `${FOOTBALL_CACHE_STORAGE_PREFIX}${keyPrefix || ''}`;
  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(fullPrefix)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
    } else if (keyPrefix) {
      storage.removeItem(fullPrefix);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}
