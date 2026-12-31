export type PreloadTargetId =
  | 'profile'
  | 'admin'
  | 'consumption'
  | 'rewards'
  | 'more'
  | 'settings'
  | 'chat'
  | 'luck-games'
  | 'match-predictions'
  | 'voucher-protection';

export interface RolePreloadContext {
  isAuthenticated: boolean;
  isAdmin: boolean;
}

/**
 * Computes the ordered list of lazy route chunks that should be silently warmed
 * during browser idle time for the active session role.
 * Keeping the queue strictly role-scoped avoids wasting bandwidth/CPU on chunks
 * the current user cannot access (e.g., guests never prefetch Admin or subscriber hubs).
 */
export function getIdlePreloadTargets(
  context: RolePreloadContext
): PreloadTargetId[] {
  if (!context.isAuthenticated) {
    return ['profile'];
  }
  if (context.isAdmin) {
    return ['admin', 'profile'];
  }
  return [
    'consumption',
    'rewards',
    'more',
    'voucher-protection',
    'settings',
    'chat',
    'profile',
  ];
}

export interface IdlePrefetchOptions {
  initialDelayMs?: number;
  stepDelayMs?: number;
  respectSaveData?: boolean;
}

/**
 * Schedules a sequence of chunk preloaders to run one-by-one during browser idle
 * slices after initial paint, preventing any main-thread contention during startup.
 * Returns a cancel function for React effect cleanup.
 */
export function scheduleIdlePrefetch(
  tasks: ReadonlyArray<() => Promise<unknown> | void>,
  options: IdlePrefetchOptions = {}
): () => void {
  if (typeof window === 'undefined' || tasks.length === 0) {
    return () => {};
  }

  const respectSaveData = options.respectSaveData ?? true;
  if (respectSaveData) {
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (conn?.saveData) {
      return () => {};
    }
  }

  const initialDelayMs = Math.max(0, options.initialDelayMs ?? 350);
  const stepDelayMs = Math.max(0, options.stepDelayMs ?? 120);

  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const win = window as Window & {
    requestIdleCallback?: (
      cb: () => void,
      opts?: { timeout: number }
    ) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  const runTaskAt = (index: number) => {
    if (cancelled || index >= tasks.length) return;

    const execute = () => {
      if (cancelled) return;
      try {
        const result = tasks[index]?.();
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          void (result as Promise<unknown>).catch(() => undefined);
        }
      } catch {
        // Ignore speculative prefetch errors; real render retries via lazyWithRetry
      }
      if (!cancelled && index + 1 < tasks.length) {
        timerId = window.setTimeout(() => runTaskAt(index + 1), stepDelayMs);
      }
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(execute, { timeout: 1500 });
    } else {
      execute();
    }
  };

  timerId = window.setTimeout(() => runTaskAt(0), initialDelayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
      idleId = null;
    }
  };
}

/**
 * Jumps scroll position immediately to the top of the viewport on section/tab changes,
 * explicitly bypassing `html { scroll-behavior: smooth }` so new sections appear crisp
 * and instantaneous without fighting a 300-500ms smooth-scroll animation.
 */
export function scrollToTopInstant(): void {
  if (typeof window === 'undefined') return;
  if (window.scrollY <= 0 && (document.documentElement?.scrollTop ?? 0) <= 0) {
    return;
  }
  try {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: 'instant' as ScrollBehavior,
    });
  } catch {
    window.scrollTo(0, 0);
  }
}

export interface TtlMemoryCache<K, V> {
  get: (key: K, nowMs?: number) => { value: V; isFresh: boolean } | null;
  set: (key: K, value: V, nowMs?: number) => void;
  invalidate: (key?: K) => void;
}

/**
 * Lightweight bounded in-memory SWR cache so returning to previously visited sections
 * renders immediately with zero loading-skeleton flash while refreshing silently in background.
 */
export function createTtlMemoryCache<K, V>(
  ttlMs: number,
  maxEntries = 16
): TtlMemoryCache<K, V> {
  const safeTtlMs = Math.max(1000, ttlMs);
  const safeMaxEntries = Math.max(1, maxEntries);
  const store = new Map<K, { value: V; savedAt: number }>();

  return {
    get(key: K, nowMs: number = Date.now()) {
      const hit = store.get(key);
      if (!hit) return null;
      return {
        value: hit.value,
        isFresh: nowMs - hit.savedAt <= safeTtlMs,
      };
    },
    set(key: K, value: V, nowMs: number = Date.now()) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= safeMaxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, { value, savedAt: nowMs });
    },
    invalidate(key?: K) {
      if (key === undefined) {
        store.clear();
      } else {
        store.delete(key);
      }
    },
  };
}
