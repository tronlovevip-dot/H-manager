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

test('normalizeThemeMode defaults safely to light and accepts dark', () => {
  assert.equal(normalizeThemeMode('light'), 'light');
  assert.equal(normalizeThemeMode('dark'), 'dark');
  assert.equal(normalizeThemeMode('invalid'), 'light');
  assert.equal(normalizeThemeMode(null), 'light');
});

test('toggleThemeValue alternates cleanly between dark and light', () => {
  assert.equal(toggleThemeValue('dark'), 'light');
  assert.equal(toggleThemeValue('light'), 'dark');
});

test('getThemeColorMeta returns crisp daylight ceramic and obsidian-charcoal hex colors', () => {
  assert.equal(getThemeColorMeta('light'), LIGHT_THEME_COLOR);
  assert.equal(getThemeColorMeta('dark'), DARK_THEME_COLOR);
});

test('loadInitialThemeMode and persistThemeMode round-trip safely', () => {
  const storage = createMemoryStorage();
  assert.equal(loadInitialThemeMode(storage), 'light');

  persistThemeMode('dark', storage);
  assert.equal(storage.getItem(THEME_MODE_STORAGE_KEY), 'dark');
  assert.equal(loadInitialThemeMode(storage), 'dark');

  persistThemeMode('light', storage);
  assert.equal(loadInitialThemeMode(storage), 'light');
});
