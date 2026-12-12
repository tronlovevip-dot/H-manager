import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHudSoundRecipe,
  classifyElementInteractionSound,
} from './hudAudioEngine';

test('buildHudSoundRecipe produces ascending musical pitch for keypad digits 1..9', () => {
  const r1 = buildHudSoundRecipe('keypad-digit', { digit: '1' });
  const r5 = buildHudSoundRecipe('keypad-digit', { digit: '5' });
  const r9 = buildHudSoundRecipe('keypad-digit', { digit: '9' });

  assert.ok(r1.steps[0].freqHz < r5.steps[0].freqHz);
  assert.ok(r5.steps[0].freqHz < r9.steps[0].freqHz);
});

test('buildHudSoundRecipe scales speed-up frequency higher than speed-down', () => {
  const up = buildHudSoundRecipe('speed-up', { speedLevelPercent: 100 });
  const down = buildHudSoundRecipe('speed-down', { speedLevelPercent: 20 });

  const upMain = up.steps[1];
  const downMain = down.steps[0];
  assert.ok((upMain.endFreqHz ?? 0) > upMain.freqHz, 'speed-up should ascend in pitch');
  assert.ok((downMain.endFreqHz ?? 0) < downMain.freqHz, 'speed-down should descend in pitch');
});

test('classifyElementInteractionSound maps UI elements to expressive non-random sound effects', () => {
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'tactical-key-7' }),
    { effectId: 'keypad-digit', digit: '7' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'tactical-key-backspace' }),
    { effectId: 'keypad-delete' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'tactical-key-paste' }),
    { effectId: 'keypad-paste' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'fingerprint-login-btn' }),
    { effectId: 'ignition-engage' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'data-saver-toggle', ariaChecked: 'false' }),
    { effectId: 'shield-activate' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'data-saver-toggle', ariaChecked: 'true' }),
    { effectId: 'shield-deactivate' }
  );
  assert.deepEqual(
    classifyElementInteractionSound({ testId: 'carousel-next-btn' }),
    { effectId: 'carousel-glide' }
  );
});
