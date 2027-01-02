export const WELCOME_DURATION_MS = 30_000;
export const WELCOME_STORAGE_PREFIX = 'nitro_post_login_welcome_v1';

export type AuthUiState =
  | 'logged_out'
  | 'just_connected_welcome'
  | 'connected_steady';

export interface PersistedWelcomeRecord {
  voucherCode: string;
  welcomedAt: number;
  welcomeDismissed: boolean;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  key?: (index: number) => string | null;
  length?: number;
}

function normalizeKeyCode(voucherCode: string): string {
  return voucherCode.trim().toLowerCase() || '__active__';
}

export function getWelcomeStorageKey(voucherCode: string): string {
  return `${WELCOME_STORAGE_PREFIX}:${normalizeKeyCode(voucherCode)}`;
}

export function getBrowserSessionStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readWelcomeRecord(
  storage: StorageLike | null | undefined,
  voucherCode: string
): PersistedWelcomeRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(getWelcomeStorageKey(voucherCode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWelcomeRecord>;
    if (
      typeof parsed?.voucherCode !== 'string' ||
      typeof parsed?.welcomedAt !== 'number' ||
      !Number.isFinite(parsed.welcomedAt) ||
      typeof parsed?.welcomeDismissed !== 'boolean'
    ) {
      return null;
    }
    return {
      voucherCode: parsed.voucherCode,
      welcomedAt: parsed.welcomedAt,
      welcomeDismissed: parsed.welcomeDismissed,
    };
  } catch {
    return null;
  }
}

export function writeWelcomeRecord(
  storage: StorageLike | null | undefined,
  record: PersistedWelcomeRecord
): void {
  if (!storage) return;
  try {
    storage.setItem(
      getWelcomeStorageKey(record.voucherCode),
      JSON.stringify(record)
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function recordFreshLoginWelcome(
  storage: StorageLike | null | undefined,
  voucherCode: string,
  nowMillis: number = Date.now()
): PersistedWelcomeRecord {
  const cleanCode = voucherCode.trim();
  const record: PersistedWelcomeRecord = {
    voucherCode: cleanCode,
    welcomedAt: nowMillis,
    welcomeDismissed: false,
  };
  writeWelcomeRecord(storage, record);
  return record;
}

export function markWelcomeDismissed(
  storage: StorageLike | null | undefined,
  voucherCode: string,
  nowMillis: number = Date.now()
): PersistedWelcomeRecord {
  const existing = readWelcomeRecord(storage, voucherCode);
  const next: PersistedWelcomeRecord = {
    voucherCode: existing?.voucherCode || voucherCode.trim(),
    welcomedAt: existing?.welcomedAt ?? nowMillis,
    welcomeDismissed: true,
  };
  writeWelcomeRecord(storage, next);
  return next;
}

export function clearWelcomeRecord(
  storage: StorageLike | null | undefined,
  voucherCode?: string
): void {
  if (!storage) return;
  try {
    if (voucherCode) {
      storage.removeItem(getWelcomeStorageKey(voucherCode));
    }
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(`${WELCOME_STORAGE_PREFIX}:`)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        storage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function computeAuthUiState(params: {
  isConnected: boolean;
  voucherCode?: string | null;
  record: PersistedWelcomeRecord | null;
  nowMillis?: number;
  durationMs?: number;
}): { state: AuthUiState; remainingMs: number } {
  if (!params.isConnected) {
    return { state: 'logged_out', remainingMs: 0 };
  }

  const record = params.record;
  if (!record || record.welcomeDismissed) {
    return { state: 'connected_steady', remainingMs: 0 };
  }

  const activeCode = (params.voucherCode ?? '').trim().toLowerCase();
  const recordCode = record.voucherCode.trim().toLowerCase();
  if (activeCode && recordCode && activeCode !== recordCode) {
    return { state: 'connected_steady', remainingMs: 0 };
  }

  const now = params.nowMillis ?? Date.now();
  const duration = params.durationMs ?? WELCOME_DURATION_MS;
  const elapsed = now - record.welcomedAt;
  if (elapsed < 0 || elapsed >= duration) {
    return { state: 'connected_steady', remainingMs: 0 };
  }

  return {
    state: 'just_connected_welcome',
    remainingMs: Math.max(0, duration - elapsed),
  };
}
