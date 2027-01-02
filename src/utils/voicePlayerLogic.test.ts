import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSeekTimeFromClientX,
  createPlayableAudioSource,
  createSingleActiveAudioCoordinator,
  extractPeaksFromAudioSamples,
  formatPlaybackRateLabel,
  generateDeterministicWaveformPeaks,
  generateIdleRecordingBars,
  getNextPlaybackRate,
  isWaveformBarPlayed,
  parseBase64AudioDataUrl,
  resolveSafeAudioDuration,
  sampleAnalyserLevelsToBars,
} from './voicePlayerLogic';

test('playback rate cycles cleanly through 1x -> 1.5x -> 2x -> 1x', () => {
  assert.equal(getNextPlaybackRate(1), 1.5);
  assert.equal(getNextPlaybackRate(1.5), 2);
  assert.equal(getNextPlaybackRate(2), 1);
  assert.equal(formatPlaybackRateLabel(1), '1x');
  assert.equal(formatPlaybackRateLabel(1.5), '1.5x');
  assert.equal(formatPlaybackRateLabel(2), '2x');
});

test('generateDeterministicWaveformPeaks is deterministic per seed and stays in [0.18, 1.0]', () => {
  const a1 = generateDeterministicWaveformPeaks('msg-42', 28);
  const a2 = generateDeterministicWaveformPeaks('msg-42', 28);
  const b1 = generateDeterministicWaveformPeaks('msg-99', 28);

  assert.equal(a1.length, 28);
  assert.deepEqual(a1, a2);
  assert.notDeepEqual(a1, b1);
  for (const h of a1) {
    assert.ok(h >= 0.18 && h <= 1, `bar height ${h} out of range`);
  }
});

test('extractPeaksFromAudioSamples normalizes PCM peaks accurately and handles silence', () => {
  const silence = extractPeaksFromAudioSamples(new Float32Array(256), 24);
  assert.equal(silence.length, 24);
  assert.ok(silence.every((v) => v >= 0.18 && v <= 0.3));

  const samples = new Float32Array(280);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = i < 140 ? 0.1 : 0.9;
  }
  const peaks = extractPeaksFromAudioSamples(samples, 28);
  assert.equal(peaks.length, 28);
  assert.ok(peaks[24] > peaks[2], 'louder tail must produce taller waveform bars');
  assert.ok(peaks.every((v) => v >= 0.18 && v <= 1));
});

test('computeSeekTimeFromClientX clamps safely and isWaveformBarPlayed tracks progress', () => {
  assert.equal(computeSeekTimeFromClientX(150, 100, 200, 20), 5);
  assert.equal(computeSeekTimeFromClientX(50, 100, 200, 20), 0);
  assert.equal(computeSeekTimeFromClientX(400, 100, 200, 20), 20);
  assert.equal(computeSeekTimeFromClientX(150, 100, 200, Number.POSITIVE_INFINITY), 0);

  assert.equal(resolveSafeAudioDuration(Number.POSITIVE_INFINITY, 11), 11);
  assert.equal(resolveSafeAudioDuration(14.2, 11), 14.2);

  assert.equal(isWaveformBarPlayed(0, 28, 0), false);
  assert.equal(isWaveformBarPlayed(0, 28, 0.05), true);
  assert.equal(isWaveformBarPlayed(14, 28, 0.5), false);
  assert.equal(isWaveformBarPlayed(13, 28, 0.5), true);
  assert.equal(isWaveformBarPlayed(27, 28, 1), true);
});

test('live recording analyser sampling and idle fallback stay bounded and reactive', () => {
  const quiet = sampleAnalyserLevelsToBars(new Uint8Array(64), 20);
  const loudBins = new Uint8Array(64).fill(210);
  const loud = sampleAnalyserLevelsToBars(loudBins, 20);

  assert.equal(quiet.length, 20);
  assert.equal(loud.length, 20);
  assert.ok(loud[10] > quiet[10]);
  assert.ok(loud.every((v) => v >= 0.16 && v <= 1));

  const idleA = generateIdleRecordingBars(0.2, 20);
  const idleB = generateIdleRecordingBars(1.1, 20);
  assert.equal(idleA.length, 20);
  assert.notDeepEqual(idleA, idleB);
  assert.ok(idleA.every((v) => v >= 0.16 && v <= 1));
});

test('single-active audio coordinator pauses previous player when a new one starts', () => {
  const coordinator = createSingleActiveAudioCoordinator();
  let pausedA = 0;
  let pausedB = 0;

  const unregA = coordinator.register('a', () => {
    pausedA += 1;
  });
  const unregB = coordinator.register('b', () => {
    pausedB += 1;
  });

  coordinator.claim('a');
  assert.equal(coordinator.getActiveId(), 'a');
  assert.equal(pausedA, 0);

  coordinator.claim('b');
  assert.equal(coordinator.getActiveId(), 'b');
  assert.equal(pausedA, 1);
  assert.equal(pausedB, 0);

  coordinator.release('b');
  assert.equal(coordinator.getActiveId(), null);

  unregA();
  unregB();
});

test('SupportMediaComponents implements Luxury Voice Player & Recording Capsule without native <audio controls>', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/portal/SupportMediaComponents.tsx'),
    'utf8'
  );
  // No native browser audio controls anywhere
  assert.equal(/\<audio[\s\S]{0,120}\bcontrols\b/.test(src), false);
  // Required Arabic copy preserved
  assert.ok(src.includes('رسالة صوتية'));
  assert.ok(src.includes('جاري التسجيل'));
  assert.ok(src.includes('إلغاء'));
  assert.ok(src.includes('إرفاق'));
  // Luxury obsidian liquid-glass capsule styles & controls
  assert.ok(src.includes('glass-tier-1 glass-specular-edge'));
  assert.ok(src.includes('border-rose-500/28'));
  assert.ok(src.includes('dir="ltr"'));
  assert.ok(src.includes('tabular-nums'));
  assert.ok(src.includes('from-[#8f1d3f] via-[#b82552] to-[#7c1d4c]'));
  assert.ok(src.includes('createAnalyser'));
  // Hardened playback: Blob Object URL + playsInline + Web Audio fallback + inline error state
  assert.ok(src.includes('createPlayableAudioSource'));
  assert.ok(src.includes('playsInline'));
  assert.ok(src.includes('decodeAudioData'));
  assert.ok(src.includes('تعذر تشغيل التسجيل الصوتي'));
});

test('parseBase64AudioDataUrl decodes standard, spaced-codec, video/webm, and whitespace payloads', () => {
  const sampleBytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
  const b64 = Buffer.from(sampleBytes).toString('base64');

  const standard = parseBase64AudioDataUrl(`data:audio/webm;base64,${b64}`);
  assert.ok(standard);
  assert.equal(standard.mimeType, 'audio/webm');
  assert.deepEqual(Array.from(standard.bytes), Array.from(sampleBytes));

  const spacedCodec = parseBase64AudioDataUrl(
    `data:audio/webm; codecs=opus;base64,${b64.slice(0, 4)}\n${b64.slice(4)}`
  );
  assert.ok(spacedCodec);
  assert.equal(spacedCodec.mimeType, 'audio/webm');
  assert.deepEqual(Array.from(spacedCodec.bytes), Array.from(sampleBytes));

  const videoWebm = parseBase64AudioDataUrl(`data:video/webm;codecs=opus;base64,${b64}`);
  assert.ok(videoWebm);
  assert.equal(videoWebm.mimeType, 'audio/webm');
  assert.deepEqual(Array.from(videoWebm.bytes), Array.from(sampleBytes));

  assert.equal(parseBase64AudioDataUrl('https://example.com/voice.webm'), null);
  assert.equal(parseBase64AudioDataUrl('data:audio/webm,not-base64'), null);
  assert.equal(parseBase64AudioDataUrl(''), null);
});

test('createPlayableAudioSource creates revocable Blob Object URL for data URIs and passes through http URLs', () => {
  const b64 = Buffer.from([1, 2, 3, 4]).toString('base64');
  const source = createPlayableAudioSource(`data:audio/ogg;codecs=opus;base64,${b64}`);
  assert.equal(source.mimeType, 'audio/ogg');
  assert.ok(source.bytes);
  assert.equal(source.bytes.byteLength, 4);
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    assert.equal(source.isObjectUrl, true);
    assert.ok(source.url.startsWith('blob:'));
  }
  assert.doesNotThrow(() => source.revoke());

  const remote = createPlayableAudioSource('https://cdn.example.com/audio.mp3');
  assert.equal(remote.isObjectUrl, false);
  assert.equal(remote.url, 'https://cdn.example.com/audio.mp3');
  assert.equal(remote.bytes, null);
});

