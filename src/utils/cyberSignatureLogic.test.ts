import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CYBER_GLYPH_ALPHABET,
  computeCyberDecodeFrame,
  computeCyberSparkPoints,
  pickCyberGlyph,
} from './cyberSignatureLogic';

test('pickCyberGlyph always returns a valid single glyph from the cyber alphabet', () => {
  for (let i = 0; i < 20; i++) {
    for (let t = 0; t < 10; t++) {
      const glyph = pickCyberGlyph(i, t);
      assert.equal(glyph.length, 1);
      assert.ok(CYBER_GLYPH_ALPHABET.includes(glyph));
    }
  }
});

test('computeCyberDecodeFrame settles completely when resting or reducedMotion is enabled', () => {
  const restFrame = computeCyberDecodeFrame('MOHAMMED TAHA', -1, 4, false);
  assert.equal(restFrame.isSweeping, false);
  assert.equal(restFrame.beamProgress, -1);
  assert.equal(restFrame.sparks.length, 0);
  assert.equal(restFrame.cells.map((c) => c.displayChar).join(''), 'MOHAMMED TAHA');
  assert.ok(restFrame.cells.every((c) => c.phase === 'settled'));

  const reducedFrame = computeCyberDecodeFrame('MOHAMMED TAHA', 0.45, 7, true);
  assert.equal(reducedFrame.isSweeping, false);
  assert.equal(reducedFrame.beamProgress, -1);
  assert.equal(reducedFrame.sparks.length, 0);
  assert.equal(reducedFrame.cells.map((c) => c.displayChar).join(''), 'MOHAMMED TAHA');
});

test('computeCyberDecodeFrame produces active decoding + energized trail + sparks while preserving spaces', () => {
  const midFrame = computeCyberDecodeFrame('MOHAMMED TAHA', 0.5, 3, false);
  assert.equal(midFrame.isSweeping, true);
  assert.equal(midFrame.beamProgress, 0.5);
  assert.equal(midFrame.cells.length, 'MOHAMMED TAHA'.length);
  assert.equal(midFrame.sparks.length, 5);
  assert.ok(midFrame.sparks.every((s) => s.leftPct >= 2 && s.leftPct <= 98 && s.opacity > 0));

  // Whitespace at index 8 must never scramble
  assert.equal(midFrame.cells[8].isSpace, true);
  assert.equal(midFrame.cells[8].displayChar, ' ');

  const hasDecoding = midFrame.cells.some((c) => c.phase === 'decoding');
  const hasEnergized = midFrame.cells.some((c) => c.phase === 'energized');
  assert.ok(hasDecoding, 'Expected at least one character in decoding state mid-sweep');
  assert.ok(hasEnergized, 'Expected at least one character in energized lock-in state mid-sweep');
});

test('computeCyberSparkPoints respects boundaries and reducedMotion', () => {
  assert.equal(computeCyberSparkPoints(0, 2, false).length, 0);
  assert.equal(computeCyberSparkPoints(1, 2, false).length, 0);
  assert.equal(computeCyberSparkPoints(0.5, 2, true).length, 0);
  assert.equal(computeCyberSparkPoints(0.4, 2, false).length, 5);
});

test('computeCyberDecodeFrame settles cleanly at progress >= 1 and handles empty input', () => {
  const doneFrame = computeCyberDecodeFrame('MOHAMMED TAHA', 1, 9, false);
  assert.equal(doneFrame.isSweeping, false);
  assert.equal(doneFrame.sparks.length, 0);
  assert.equal(doneFrame.cells.map((c) => c.displayChar).join(''), 'MOHAMMED TAHA');

  const emptyFrame = computeCyberDecodeFrame('', 0.5, 2, false);
  assert.deepEqual(emptyFrame, { cells: [], beamProgress: -1, isSweeping: false, sparks: [] });
});
