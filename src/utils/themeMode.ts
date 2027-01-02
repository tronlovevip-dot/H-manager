export type ThemeMode = 'light' | 'dark';

export const THEME_MODE_STORAGE_KEY = 'nitro_theme_mode_v1';
export const LIGHT_THEME_COLOR = '#EBF0F6';
export const DARK_THEME_COLOR = '#1B1E28';

export interface ThemeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function normalizeThemeMode(raw: unknown): ThemeMode {
  return raw === 'dark' ? 'dark' : 'light';
}

export function getThemeColorMeta(mode: ThemeMode): string {
  return mode === 'light' ? LIGHT_THEME_COLOR : DARK_THEME_COLOR;
}

export function toggleThemeValue(current: ThemeMode): ThemeMode {
  return current === 'light' ? 'dark' : 'light';
}

export function loadInitialThemeMode(storage?: ThemeStorageLike | null): ThemeMode {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return 'light';
  try {
    const saved = target.getItem(THEME_MODE_STORAGE_KEY);
    return normalizeThemeMode(saved);
  } catch {
    return 'light';
  }
}

export function persistThemeMode(
  mode: ThemeMode,
  storage?: ThemeStorageLike | null
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    return;
  }
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = mode === 'dark';
  const canvasBg = isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  const inkColor = isDark ? '#F4F6FB' : '#1E2433';
  const schemeValue = isDark ? 'only dark' : 'only light';

  root.classList.toggle('dark', isDark);
  root.setAttribute('data-theme', mode);
  root.style.colorScheme = schemeValue;
  root.style.backgroundColor = canvasBg;
  root.style.color = inkColor;

  if (document.body) {
    document.body.style.backgroundColor = 'transparent';
    document.body.style.color = inkColor;
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', getThemeColorMeta(mode));
  }

  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) {
    metaScheme.setAttribute('content', schemeValue);
  }

  if (typeof window !== 'undefined') {
    try {
      window.AndroidBridge?.setSystemBarTheme?.(mode);
    } catch {
      // Ignore native bridge theme errors
    }
  }
}
