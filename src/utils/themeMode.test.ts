import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  THEME_MODE_STORAGE_KEY,
  getThemeColorMeta,
  loadInitialThemeMode,
  normalizeThemeMode,
  persistThemeMode,
  toggleThemeValue,
  type ThemeStorageLike,
} from './themeMode';

function createMemoryStorage(initial: Record<string, string> = {}): ThemeStorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return store.get(key) ?? null;
    },
    setItem(key, value) {
      store.set(key, value);
    },
  };
}

test('normalizeThemeMode defaults safely to dark and accepts light', () => {
  assert.equal(normalizeThemeMode('light'), 'light');
  assert.equal(normalizeThemeMode('dark'), 'dark');
  assert.equal(normalizeThemeMode('invalid'), 'dark');
  assert.equal(normalizeThemeMode(null), 'dark');
});

test('toggleThemeValue alternates cleanly between dark and light', () => {
  assert.equal(toggleThemeValue('dark'), 'light');
  assert.equal(toggleThemeValue('light'), 'dark');
});

test('getThemeColorMeta returns crisp daylight and obsidian hex colors', () => {
  assert.equal(getThemeColorMeta('light'), LIGHT_THEME_COLOR);
  assert.equal(getThemeColorMeta('dark'), DARK_THEME_COLOR);
});

test('loadInitialThemeMode and persistThemeMode round-trip safely', () => {
  const storage = createMemoryStorage();
  assert.equal(loadInitialThemeMode(storage), 'dark');

  persistThemeMode('light', storage);
  assert.equal(storage.getItem(THEME_MODE_STORAGE_KEY), 'light');
  assert.equal(loadInitialThemeMode(storage), 'light');

  persistThemeMode('dark', storage);
  assert.equal(loadInitialThemeMode(storage), 'dark');
});
