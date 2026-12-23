import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractSmartVoucherCode,
  resolveClipboardPasteOutcome,
} from './predictiveIntelligenceLogic';
import {
  applyTacticalKeypadAction,
  getTacticalLetterRows,
  toggleTacticalKeypadMode,
  toggleTacticalLetterCase,
} from './hudThemeLogic';
import { mapVoucherKeyEventToAction } from './hudMotionAndUxLogic';
import { classifyElementInteractionSound } from './hudAudioEngine';

test('extractSmartVoucherCode and resolveClipboardPasteOutcome strictly paste clipboard codes with case preservation and zero saved/QR fallback', () => {
  assert.equal(extractSmartVoucherCode('  aB94kL2m  '), 'aB94kL2m');
  assert.equal(
    extractSmartVoucherCode('رقم الكرت الخاص بك: aB94kL2m فئة 500 ريال'),
    'aB94kL2m'
  );
  assert.equal(
    extractSmartVoucherCode('http://10.0.0.1/login?username=xY99Zq12&dst=home'),
    'xY99Zq12'
  );

  const okDirect = resolveClipboardPasteOutcome({ text: 'AbC12345', status: 'ok' });
  assert.equal(okDirect.ok, true);
  assert.equal(okDirect.code, 'AbC12345');

  const emptyResult = resolveClipboardPasteOutcome({ text: '', status: 'empty' });
  assert.equal(emptyResult.ok, false);
  assert.equal(emptyResult.code, '');
  assert.ok(emptyResult.feedbackAr.includes('الحافظة فارغة'));

  const deniedResult = resolveClipboardPasteOutcome({ text: '', status: 'denied' });
  assert.equal(deniedResult.ok, false);
  assert.equal(deniedResult.code, '');
  assert.ok(deniedResult.feedbackAr.includes('تعذر قراءة الحافظة'));

  const noCodeResult = resolveClipboardPasteOutcome({ text: 'مرحبا بك في نيترو', status: 'ok' });
  assert.equal(noCodeResult.ok, false);
  assert.equal(noCodeResult.code, '');
});

test('Tactical keypad mode switch, small/CAPITAL letter rows, and case-preserving entry work end-to-end', () => {
  assert.equal(toggleTacticalKeypadMode('numbers'), 'letters');
  assert.equal(toggleTacticalKeypadMode('letters'), 'numbers');

  assert.equal(toggleTacticalLetterCase('lower'), 'upper');
  assert.equal(toggleTacticalLetterCase('upper'), 'lower');

  const lowerRows = getTacticalLetterRows('lower');
  assert.equal(lowerRows.row1.length, 10);
  assert.equal(lowerRows.row2.length, 9);
  assert.equal(lowerRows.row3.length, 7);
  assert.equal(
    [...lowerRows.row1, ...lowerRows.row2, ...lowerRows.row3].join(''),
    'qwertyuiopasdfghjklzxcvbnm'
  );

  const upperRows = getTacticalLetterRows('upper');
  assert.equal(
    [...upperRows.row1, ...upperRows.row2, ...upperRows.row3].join(''),
    'QWERTYUIOPASDFGHJKLZXCVBNM'
  );

  // Typing mixed lowercase + uppercase + digits preserves exact case
  let value = '';
  for (const ch of ['a', 'B', '9', 'z', 'K', '2']) {
    value = applyTacticalKeypadAction(value, { type: 'digit', digit: ch }, 12).nextValue;
  }
  assert.equal(value, 'aB9zK2');

  // Hardware keyboard accepts letters when allowLetters is enabled and ignores by default
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'a', allowLetters: true }), {
    type: 'digit',
    digit: 'a',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'Z', allowLetters: true }), {
    type: 'digit',
    digit: 'Z',
  });
  assert.deepEqual(mapVoucherKeyEventToAction({ key: 'a' }), {
    type: 'ignore',
  });

  // Sound classification supports tactical letter keys
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'tactical-key-letter-k' }),
    { effectId: 'keypad-digit', digit: 'k' }
  );
});

test('AndroidBridge.readClipboardText prefers native Android ClipboardManager and falls back cleanly on Web', async () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {
      AndroidBridge: {
        readClipboardText: () => '  NtR9081a  ',
      },
    };
    const { AndroidBridge } = await import('./androidBridge');
    const nativeRes = await AndroidBridge.readClipboardText();
    assert.deepEqual(nativeRes, { text: 'NtR9081a', status: 'ok' });

    (globalThis as Record<string, unknown>).window = {
      AndroidBridge: {
        readClipboardText: () => '   ',
      },
    };
    const nativeEmpty = await AndroidBridge.readClipboardText();
    assert.deepEqual(nativeEmpty, { text: '', status: 'empty' });
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

test('VoucherCommandDeck and Android Kotlin bridge contracts enforce strict clipboard paste and letter/case keypad controls', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const androidRoot = path.resolve(
    process.cwd(),
    'app/src/main/java/com/nitro/hotspot'
  );

  const deck = fs.readFileSync(
    path.join(srcRoot, 'components/portal/VoucherCommandDeck.tsx'),
    'utf8'
  );
  // Regression guard: paste handler must never silently substitute savedCards[0] or quickSuggestion
  assert.ok(!deck.includes('const fallbackCode = quickSuggestion?.code ?? savedCards[0]?.username'));
  assert.ok(deck.includes('AndroidBridge.readClipboardText()'));
  assert.ok(deck.includes('resolveClipboardPasteOutcome'));
  assert.equal(deck.split('data-testid="tactical-key-mode-toggle"').length - 1, 1);
  assert.ok(deck.includes('tactical-key-case-toggle'));
  assert.ok(!deck.includes('tactical-key-case-label'));
  assert.ok(deck.includes('tactical-letters-pad'));
  assert.ok(deck.includes('tactical-numbers-pad'));

  const systemBridge = fs.readFileSync(
    path.join(androidRoot, 'utils/AndroidSystemBridge.kt'),
    'utf8'
  );
  assert.ok(systemBridge.includes('fun readFromClipboard'));

  const webBridge = fs.readFileSync(
    path.join(androidRoot, 'web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridge.includes('fun readClipboardText'));
});
