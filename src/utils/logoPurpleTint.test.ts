import test from 'node:test';
import assert from 'node:assert/strict';
import { remapCyanPixelToPurple } from './logoPurpleTint';

test('remapCyanPixelToPurple converts bright cyan and turquoise into Luminous Purple while preserving magenta and white', () => {
  // Electric cyan (#00E5FF) -> purple/lavender (high R and B, lower G)
  const [cr, cg, cb] = remapCyanPixelToPurple(0, 229, 255);
  assert.ok(cr >= 150, `Expected elevated purple red channel, got ${cr}`);
  assert.ok(cb >= 210, `Expected strong purple blue channel, got ${cb}`);
  assert.ok(cr > cg, `Expected purple red (${cr}) > green (${cg})`);

  // Pure magenta/pink (#EC4899) remains unchanged
  const [mr, mg, mb] = remapCyanPixelToPurple(236, 72, 153);
  assert.deepEqual([mr, mg, mb], [236, 72, 153]);

  // Crisp white (#FFFFFF) remains unchanged
  const [wr, wg, wb] = remapCyanPixelToPurple(255, 255, 255);
  assert.deepEqual([wr, wg, wb], [255, 255, 255]);
});
