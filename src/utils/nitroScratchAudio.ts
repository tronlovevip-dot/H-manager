const SOUND_MUTE_STORAGE_KEY = 'nitro_scratch_sound_muted_v1';

export type NitroScratchSfxName =
  | 'card_select'
  | 'card_spin'
  | 'scratch'
  | 'loss'
  | 'win'
  | 'copy_code';

/**
 * Independent, autoplay-safe Web Audio API sound engine for NITRO CARDS.
 * - Never initializes/plays audio before first user interaction.
 * - Respects persistent mute setting.
 * - Provides 6 distinct synthesized effects:
 *   1. card_select (تحديد البطاقة)
 *   2. card_spin (التفاف البطاقة في الهواء)
 *   3. scratch (الكشط المعدني)
 *   4. loss (ظهور «حظ أوفر»)
 *   5. win (احتفالية الفوز)
 *   6. copy_code (نسخ الكود)
 */
export class NitroScratchSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private lastScratchAtMs = 0;
  private unlocked = false;

  constructor(initialMuted?: boolean) {
    if (typeof initialMuted === 'boolean') {
      this.muted = initialMuted;
    } else {
      this.muted = readStoredMutePreference();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(nextMuted: boolean): void {
    this.muted = Boolean(nextMuted);
    persistMutePreference(this.muted);
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Unlocks Web Audio strictly inside a user gesture handler.
   */
  unlockFromUserGesture(): boolean {
    this.unlocked = true;
    if (this.muted) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return true;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink/band-tinted foil texture
      data[i] = (lastOut + 0.08 * white) / 1.08;
      lastOut = data[i];
      data[i] *= 2.4;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  playCardSelect(): boolean {
    if (this.muted) return false;
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
    return true;
  }

  /**
   * Smooth airborne card lift + 3D spin whoosh sound effect.
   * Respects mute preference and user-gesture unlock policy.
   */
  playCardSpin(): boolean {
    if (this.muted || !this.unlocked) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const now = ctx.currentTime;

    // 1. Soft airborne whoosh sweep using filtered noise
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.2, now);
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.34);
    filter.frequency.exponentialRampToValueAtTime(680, now + 0.72);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.048, now + 0.14);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);

    src.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.8);

    // 2. Subtle crystalline rising harmonic shimmer as card spins mid-air
    const shimmerNotes = [440, 659.25, 880];
    shimmerNotes.forEach((freq, idx) => {
      const start = now + idx * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, start + 0.18);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.035, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });

    return true;
  }

  playScratch(velocityPx = 12): boolean {
    if (this.muted || !this.unlocked) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastScratchAtMs < 46) return false;
    this.lastScratchAtMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return false;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const clampedVel = Math.max(4, Math.min(48, velocityPx));
    filter.frequency.setValueAtTime(1600 + clampedVel * 48, now);
    filter.Q.setValueAtTime(2.6, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.075);
    return true;
  }

  playLossReveal(): boolean {
    if (this.muted || !this.unlocked) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const now = ctx.currentTime;
    const notes = [392.0, 329.63]; // G4 -> E4 gentle, refined mellow descent
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, start + 0.22);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.085, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.27);
    });
    return true;
  }

  playWinCelebration(): boolean {
    if (this.muted || !this.unlocked) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const now = ctx.currentTime;
    // Radiant C-major 9th ascending celebration chime: C5 -> E5 -> G5 -> B5 -> D6
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const shimmer = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 2, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(idx === notes.length - 1 ? 0.13 : 0.095, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + (idx === notes.length - 1 ? 0.55 : 0.28));

      osc.connect(gain);
      shimmer.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      shimmer.start(start);
      osc.stop(start + 0.58);
      shimmer.stop(start + 0.58);
    });
    return true;
  }

  playCopyCode(): boolean {
    if (this.muted) return false;
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const now = ctx.currentTime;
    [740, 1108.73].forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.12);
    });
    return true;
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}

export function readStoredMutePreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SOUND_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistMutePreference(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
