export const VOICE_PLAYBACK_RATES = [1, 1.5, 2] as const;
export type VoicePlaybackRate = (typeof VOICE_PLAYBACK_RATES)[number];

export const DEFAULT_VOICE_WAVEFORM_BARS = 28;
export const DEFAULT_RECORDING_VISUALIZER_BARS = 20;

export function getNextPlaybackRate(current: number): VoicePlaybackRate {
  const idx = VOICE_PLAYBACK_RATES.findIndex((rate) => Math.abs(rate - current) < 0.05);
  if (idx === -1) return VOICE_PLAYBACK_RATES[0];
  return VOICE_PLAYBACK_RATES[(idx + 1) % VOICE_PLAYBACK_RATES.length];
}

export function formatPlaybackRateLabel(rate: number): string {
  if (Math.abs(rate - 1.5) < 0.05) return '1.5x';
  if (Math.abs(rate - 2) < 0.05) return '2x';
  return '1x';
}

function hashSeedString(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Generates deterministic, natural speech-like waveform bar heights in [0.18, 1.0]
 * so each voice message gets a unique organic signature immediately (and as fallback if decoding fails).
 */
export function generateDeterministicWaveformPeaks(
  seed: string,
  barCount: number = DEFAULT_VOICE_WAVEFORM_BARS
): number[] {
  const safeCount = Math.max(8, Math.min(64, Math.floor(barCount)));
  let state = hashSeedString(seed || 'nitro-voice') || 1337;
  const raw: number[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    // Mulberry32-style deterministic PRNG step
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rand = ((t ^ (t >>> 14)) >>> 0) / 4294967296;

    // Gentle speech cadence envelope (tapered edges + conversational peaks)
    const norm = i / Math.max(1, safeCount - 1);
    const edgeEnvelope = 0.55 + 0.45 * Math.sin(norm * Math.PI);
    const syllableWave = 0.68 + 0.32 * Math.abs(Math.sin(norm * Math.PI * 3.4 + rand * 0.9));
    const value = 0.2 + rand * 0.8 * edgeEnvelope * syllableWave;
    raw.push(value);
  }

  // Soft 3-point smoothing for sleek organic contour
  return raw.map((val, idx) => {
    const prev = raw[idx - 1] ?? val;
    const next = raw[idx + 1] ?? val;
    const smoothed = prev * 0.2 + val * 0.6 + next * 0.2;
    return Number(Math.max(0.18, Math.min(1, smoothed)).toFixed(3));
  });
}

/**
 * Extracts normalized waveform bar heights in [0.18, 1.0] from decoded PCM audio samples.
 */
export function extractPeaksFromAudioSamples(
  samples: ArrayLike<number>,
  barCount: number = DEFAULT_VOICE_WAVEFORM_BARS
): number[] {
  const safeCount = Math.max(8, Math.min(64, Math.floor(barCount)));
  const total = samples.length;
  if (total === 0) {
    return Array.from({ length: safeCount }, () => 0.24);
  }

  const blockSize = Math.max(1, Math.floor(total / safeCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0;

  for (let i = 0; i < safeCount; i += 1) {
    const start = Math.min(total - 1, i * blockSize);
    const end = i === safeCount - 1 ? total : Math.min(total, start + blockSize);
    const stride = Math.max(1, Math.floor((end - start) / 64));
    let sumSq = 0;
    let count = 0;

    for (let j = start; j < end; j += stride) {
      const sample = Math.abs(samples[j] || 0);
      sumSq += sample * sample;
      count += 1;
    }

    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    rawPeaks.push(rms);
    if (rms > maxPeak) maxPeak = rms;
  }

  if (maxPeak <= 0.0001) {
    return Array.from({ length: safeCount }, () => 0.22);
  }

  return rawPeaks.map((rms) => {
    const normalized = Math.pow(rms / maxPeak, 0.72);
    return Number(Math.max(0.18, Math.min(1, 0.18 + normalized * 0.82)).toFixed(3));
  });
}

export function resolveSafeAudioDuration(
  elementDuration: number,
  fallbackSeconds?: number | null
): number {
  if (Number.isFinite(elementDuration) && elementDuration > 0) {
    return elementDuration;
  }
  const fallback = Number(fallbackSeconds ?? 0);
  if (Number.isFinite(fallback) && fallback > 0) {
    return fallback;
  }
  return 0;
}

export function computeSeekTimeFromClientX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  duration: number
): number {
  if (!Number.isFinite(duration) || duration <= 0 || rectWidth <= 0) {
    return 0;
  }
  const ratio = Math.max(0, Math.min(1, (clientX - rectLeft) / rectWidth));
  return Number((ratio * duration).toFixed(3));
}

export function isWaveformBarPlayed(
  barIndex: number,
  totalBars: number,
  progressRatio: number
): boolean {
  if (totalBars <= 0 || !Number.isFinite(progressRatio) || progressRatio <= 0) {
    return false;
  }
  const clamped = Math.max(0, Math.min(1, progressRatio));
  if (clamped >= 0.995) return true;
  return (barIndex + 0.5) / totalBars <= clamped;
}

/**
 * Maps Web Audio AnalyserNode byte frequency bins (0..255) into symmetrical sleek visualizer bar heights [0.16, 1.0].
 */
export function sampleAnalyserLevelsToBars(
  frequencyData: ArrayLike<number>,
  barCount: number = DEFAULT_RECORDING_VISUALIZER_BARS
): number[] {
  const safeCount = Math.max(8, Math.min(48, Math.floor(barCount)));
  const len = frequencyData.length;
  if (len === 0) {
    return Array.from({ length: safeCount }, () => 0.18);
  }

  // Focus on vocal frequency spectrum (roughly lower 60% of FFT bins)
  const usableBins = Math.max(safeCount, Math.floor(len * 0.6));
  const half = Math.ceil(safeCount / 2);
  const centerIdx = (safeCount - 1) / 2;

  return Array.from({ length: safeCount }, (_, idx) => {
    const distFromCenter = Math.abs(idx - centerIdx);
    const binNorm = Math.min(0.99, distFromCenter / Math.max(1, half));
    const binIndex = Math.min(len - 1, Math.floor(binNorm * (usableBins - 1)));
    const nextBin = Math.min(len - 1, binIndex + 1);
    const level = ((frequencyData[binIndex] || 0) + (frequencyData[nextBin] || 0)) / 510;
    const boosted = Math.pow(Math.min(1, level * 1.35), 0.78);
    return Number(Math.max(0.16, Math.min(1, 0.16 + boosted * 0.84)).toFixed(3));
  });
}

/**
 * Smooth gentle idle waveform animation fallback when AnalyserNode is unavailable.
 */
export function generateIdleRecordingBars(
  phaseSeconds: number,
  barCount: number = DEFAULT_RECORDING_VISUALIZER_BARS
): number[] {
  const safeCount = Math.max(8, Math.min(48, Math.floor(barCount)));
  const center = (safeCount - 1) / 2;
  return Array.from({ length: safeCount }, (_, idx) => {
    const dist = Math.abs(idx - center) / Math.max(1, center);
    const envelope = 1 - dist * 0.55;
    const wave =
      0.5 +
      0.32 * Math.sin(phaseSeconds * 4.2 + idx * 0.65) +
      0.18 * Math.cos(phaseSeconds * 2.7 - idx * 0.42);
    const height = 0.18 + Math.max(0, wave) * 0.68 * envelope;
    return Number(Math.max(0.16, Math.min(0.95, height)).toFixed(3));
  });
}

/**
 * Lightweight single-active playback coordinator so only one voice message plays at a time.
 */
export function createSingleActiveAudioCoordinator() {
  let activeId: string | null = null;
  const pauseCallbacks = new Map<string, () => void>();

  return {
    register(id: string, pauseFn: () => void) {
      pauseCallbacks.set(id, pauseFn);
      return () => {
        pauseCallbacks.delete(id);
        if (activeId === id) {
          activeId = null;
        }
      };
    },
    claim(id: string) {
      if (activeId && activeId !== id) {
        const prevPause = pauseCallbacks.get(activeId);
        prevPause?.();
      }
      activeId = id;
    },
    release(id: string) {
      if (activeId === id) {
        activeId = null;
      }
    },
    getActiveId() {
      return activeId;
    },
  };
}

export interface ParsedBase64Audio {
  mimeType: string;
  bytes: Uint8Array;
}

/**
 * Decodes a `data:audio/...;base64,...` (or audio-only `data:video/webm;base64,...`) URL
 * synchronously into raw bytes without relying on `fetch("data:...")`, which can fail
 * in Android WebView or strict CSP contexts.
 */
export function parseBase64AudioDataUrl(rawSrc: string): ParsedBase64Audio | null {
  const trimmed = (rawSrc || '').trim();
  if (!trimmed.toLowerCase().startsWith('data:')) return null;

  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) return null;

  const header = trimmed.slice(5, commaIdx).trim();
  if (!/;base64$/i.test(header) && !/;base64;/i.test(header)) {
    return null;
  }

  const rawMime = header.split(';')[0]?.trim().toLowerCase() || 'audio/webm';
  const normalizedMime = rawMime.startsWith('video/webm')
    ? 'audio/webm'
    : rawMime.startsWith('audio/')
      ? rawMime
      : 'audio/webm';

  const base64Body = trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!base64Body) return null;

  try {
    if (typeof atob === 'function') {
      const binary = atob(base64Body);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { mimeType: normalizedMime, bytes };
    }
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(base64Body, 'base64');
      return { mimeType: normalizedMime, bytes: new Uint8Array(buf) };
    }
    return null;
  } catch {
    return null;
  }
}

export interface PlayableAudioSource {
  url: string;
  bytes: Uint8Array | null;
  mimeType: string;
  isObjectUrl: boolean;
  revoke: () => void;
}

/**
 * Converts large `data:audio/...` URLs into in-memory `Blob` Object URLs so
 * Android WebView, mobile Chrome, and Safari play voice recordings reliably.
 */
export function createPlayableAudioSource(rawSrc: string): PlayableAudioSource {
  const trimmed = (rawSrc || '').trim();
  const parsed = parseBase64AudioDataUrl(trimmed);
  if (!parsed) {
    return {
      url: trimmed,
      bytes: null,
      mimeType: 'audio/webm',
      isObjectUrl: false,
      revoke: () => undefined,
    };
  }

  if (
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    try {
      const copy = new Uint8Array(parsed.bytes.byteLength);
      copy.set(parsed.bytes);
      const blob = new Blob([copy.buffer], { type: parsed.mimeType });
      const objectUrl = URL.createObjectURL(blob);
      return {
        url: objectUrl,
        bytes: parsed.bytes,
        mimeType: parsed.mimeType,
        isObjectUrl: true,
        revoke: () => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // Ignore revoke errors
          }
        },
      };
    } catch {
      // Fall back to original data URL if Blob/ObjectURL fails
    }
  }

  return {
    url: trimmed,
    bytes: parsed.bytes,
    mimeType: parsed.mimeType,
    isObjectUrl: false,
    revoke: () => undefined,
  };
}

