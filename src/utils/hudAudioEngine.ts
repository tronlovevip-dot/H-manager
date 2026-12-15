/**
 * NITRO 5G-NET — Expressive Procedural Web Audio HUD Sound Engine
 * Zero Binary Assets (.mp3/.wav free) — 100% GitHub Actions & Android WebView Compatible.
 *
 * Every sound profile is acoustically designed to reflect its exact UI action
 * (never random):
 * - Keypad digits 0-9 follow a crystalline pentatonic harmonic scale.
 * - Speedometer shifts synthesize an ascending turbine boost (acceleration)
 *   or a smooth aerodynamic down-spool (deceleration) scaled by speed percentage.
 * - 3D Carousel rotations produce a spatial holographic glide + focus lock chime.
 * - Stop Google Updates shield toggle emits an ascending barrier lock or release tone.
 * - Biometric login ignition produces a deep power-core thrum + harmonic confirmation.
 */

export type HudSoundEffectId =
  | 'ui-tap'
  | 'nav-tab'
  | 'keypad-digit'
  | 'keypad-delete'
  | 'keypad-clear'
  | 'keypad-paste'
  | 'ignition-engage'
  | 'login-success'
  | 'speed-up'
  | 'speed-down'
  | 'shield-activate'
  | 'shield-deactivate'
  | 'gallery-open'
  | 'gallery-close'
  | 'carousel-glide'
  | 'qr-scan'
  | 'win-fanfare'
  | 'error-alert';

export interface SoundToneStep {
  freqHz: number;
  endFreqHz?: number;
  durationSec: number;
  delaySec?: number;
  type: OscillatorType;
  gain: number;
}

export interface HudSoundRecipe {
  id: HudSoundEffectId;
  descriptionAr: string;
  steps: SoundToneStep[];
}

// Pentatonic Crystalline HUD Frequencies for Digits 0-9 (Expressive & Musical)
const DIGIT_FREQUENCIES_HZ: Record<string, number> = {
  '1': 523.25, // C5
  '2': 587.33, // D5
  '3': 659.25, // E5
  '4': 783.99, // G5
  '5': 880.0,  // A5
  '6': 987.77, // B5
  '7': 1046.5, // C6
  '8': 1174.66, // D6
  '9': 1318.51, // E6
  '0': 493.88, // B4
};

/**
 * Pure deterministic recipe builder for any HUD interaction sound.
 * Decoupled from browser AudioContext so it can be unit-tested via node:test.
 */
export function buildHudSoundRecipe(
  effectId: HudSoundEffectId,
  options?: { digit?: string; speedLevelPercent?: number }
): HudSoundRecipe {
  switch (effectId) {
    case 'keypad-digit': {
      const d = options?.digit ?? '5';
      const baseFreq = DIGIT_FREQUENCIES_HZ[d] ?? 659.25;
      return {
        id: 'keypad-digit',
        descriptionAr: `نغمة مفتاح رقمي (${d})`,
        steps: [
          {
            freqHz: baseFreq,
            endFreqHz: baseFreq * 1.03,
            durationSec: 0.065,
            type: 'sine',
            gain: 0.14,
          },
          {
            freqHz: baseFreq * 2,
            durationSec: 0.035,
            type: 'triangle',
            gain: 0.05,
          },
        ],
      };
    }

    case 'keypad-delete':
      return {
        id: 'keypad-delete',
        descriptionAr: 'نغمة حذف رقم تراجعية',
        steps: [
          {
            freqHz: 540,
            endFreqHz: 320,
            durationSec: 0.08,
            type: 'triangle',
            gain: 0.13,
          },
        ],
      };

    case 'keypad-clear':
      return {
        id: 'keypad-clear',
        descriptionAr: 'نغمة تصفير الخانات بالكامل',
        steps: [
          {
            freqHz: 620,
            endFreqHz: 420,
            durationSec: 0.07,
            type: 'triangle',
            gain: 0.12,
          },
          {
            freqHz: 410,
            endFreqHz: 240,
            durationSec: 0.09,
            delaySec: 0.055,
            type: 'sine',
            gain: 0.12,
          },
        ],
      };

    case 'keypad-paste':
      return {
        id: 'keypad-paste',
        descriptionAr: 'نغمة لصق ذكي متصاعدة',
        steps: [
          { freqHz: 587.33, durationSec: 0.055, delaySec: 0, type: 'sine', gain: 0.12 },
          { freqHz: 783.99, durationSec: 0.06, delaySec: 0.045, type: 'sine', gain: 0.13 },
          { freqHz: 1046.5, durationSec: 0.09, delaySec: 0.09, type: 'triangle', gain: 0.14 },
        ],
      };

    case 'speed-up': {
      const pct = Math.max(20, Math.min(100, options?.speedLevelPercent ?? 60));
      const startFreq = 260 + pct * 2.4;
      const peakFreq = startFreq * (1.42 + pct / 280);
      return {
        id: 'speed-up',
        descriptionAr: 'نغمة تسارع توربيني للعداد',
        steps: [
          {
            freqHz: startFreq * 0.5,
            endFreqHz: peakFreq * 0.5,
            durationSec: 0.18,
            type: 'sawtooth',
            gain: 0.07,
          },
          {
            freqHz: startFreq,
            endFreqHz: peakFreq,
            durationSec: 0.19,
            type: 'triangle',
            gain: 0.15,
          },
          {
            freqHz: peakFreq * 1.25,
            durationSec: 0.11,
            delaySec: 0.1,
            type: 'sine',
            gain: 0.12,
          },
        ],
      };
    }

    case 'speed-down': {
      const pct = Math.max(20, Math.min(100, options?.speedLevelPercent ?? 35));
      const startFreq = 640 + pct * 1.8;
      const lowFreq = Math.max(210, startFreq * 0.56);
      return {
        id: 'speed-down',
        descriptionAr: 'نغمة تباطؤ وتوفير للعداد',
        steps: [
          {
            freqHz: startFreq,
            endFreqHz: lowFreq,
            durationSec: 0.17,
            type: 'sine',
            gain: 0.14,
          },
          {
            freqHz: startFreq * 0.5,
            endFreqHz: lowFreq * 0.5,
            durationSec: 0.16,
            type: 'triangle',
            gain: 0.08,
          },
        ],
      };
    }

    case 'shield-activate':
      return {
        id: 'shield-activate',
        descriptionAr: 'تفعيل درع إيقاف تحديثات جوجل',
        steps: [
          { freqHz: 523.25, durationSec: 0.07, delaySec: 0, type: 'triangle', gain: 0.13 },
          { freqHz: 659.25, durationSec: 0.07, delaySec: 0.055, type: 'triangle', gain: 0.14 },
          { freqHz: 987.77, durationSec: 0.13, delaySec: 0.11, type: 'sine', gain: 0.15 },
        ],
      };

    case 'shield-deactivate':
      return {
        id: 'shield-deactivate',
        descriptionAr: 'إيقاف درع تحديثات جوجل',
        steps: [
          { freqHz: 783.99, durationSec: 0.065, delaySec: 0, type: 'sine', gain: 0.12 },
          { freqHz: 493.88, durationSec: 0.11, delaySec: 0.055, type: 'triangle', gain: 0.12 },
        ],
      };

    case 'ignition-engage':
      return {
        id: 'ignition-engage',
        descriptionAr: 'تشغيل بصمة الدخول النيترو',
        steps: [
          {
            freqHz: 140,
            endFreqHz: 290,
            durationSec: 0.18,
            type: 'sawtooth',
            gain: 0.09,
          },
          {
            freqHz: 523.25,
            endFreqHz: 880,
            durationSec: 0.16,
            delaySec: 0.04,
            type: 'sine',
            gain: 0.14,
          },
        ],
      };

    case 'login-success':
      return {
        id: 'login-success',
        descriptionAr: 'نجاح الاتصال وتسجيل الدخول',
        steps: [
          { freqHz: 523.25, durationSec: 0.08, delaySec: 0, type: 'sine', gain: 0.13 },
          { freqHz: 659.25, durationSec: 0.08, delaySec: 0.065, type: 'sine', gain: 0.14 },
          { freqHz: 783.99, durationSec: 0.09, delaySec: 0.13, type: 'sine', gain: 0.15 },
          { freqHz: 1046.5, durationSec: 0.18, delaySec: 0.195, type: 'triangle', gain: 0.16 },
        ],
      };

    case 'gallery-open':
      return {
        id: 'gallery-open',
        descriptionAr: 'فتح معرض القائمة ثلاثي الأبعاد',
        steps: [
          {
            freqHz: 340,
            endFreqHz: 760,
            durationSec: 0.14,
            type: 'sine',
            gain: 0.12,
          },
          {
            freqHz: 987.77,
            durationSec: 0.09,
            delaySec: 0.08,
            type: 'triangle',
            gain: 0.11,
          },
        ],
      };

    case 'gallery-close':
      return {
        id: 'gallery-close',
        descriptionAr: 'إغلاق معرض القائمة',
        steps: [
          {
            freqHz: 680,
            endFreqHz: 320,
            durationSec: 0.12,
            type: 'sine',
            gain: 0.11,
          },
        ],
      };

    case 'carousel-glide':
      return {
        id: 'carousel-glide',
        descriptionAr: 'تمرير ثلاثي الأبعاد بين التبويبات',
        steps: [
          {
            freqHz: 440,
            endFreqHz: 740,
            durationSec: 0.095,
            type: 'sine',
            gain: 0.12,
          },
          {
            freqHz: 880,
            durationSec: 0.055,
            delaySec: 0.05,
            type: 'triangle',
            gain: 0.09,
          },
        ],
      };

    case 'nav-tab':
      return {
        id: 'nav-tab',
        descriptionAr: 'تبديل التبويب الرئيسي',
        steps: [
          {
            freqHz: 587.33,
            endFreqHz: 783.99,
            durationSec: 0.075,
            type: 'sine',
            gain: 0.12,
          },
        ],
      };

    case 'qr-scan':
      return {
        id: 'qr-scan',
        descriptionAr: 'تفعيل ماسح الكيو آر',
        steps: [
          { freqHz: 880, durationSec: 0.05, delaySec: 0, type: 'sine', gain: 0.12 },
          { freqHz: 1174.66, durationSec: 0.07, delaySec: 0.045, type: 'sine', gain: 0.13 },
        ],
      };

    case 'win-fanfare':
      return {
        id: 'win-fanfare',
        descriptionAr: 'نغمة الفوز بكرت هدية',
        steps: [
          { freqHz: 523.25, durationSec: 0.09, delaySec: 0, type: 'triangle', gain: 0.14 },
          { freqHz: 659.25, durationSec: 0.09, delaySec: 0.08, type: 'triangle', gain: 0.14 },
          { freqHz: 783.99, durationSec: 0.09, delaySec: 0.16, type: 'triangle', gain: 0.15 },
          { freqHz: 1046.5, durationSec: 0.22, delaySec: 0.24, type: 'sine', gain: 0.17 },
        ],
      };

    case 'error-alert':
      return {
        id: 'error-alert',
        descriptionAr: 'تنبيه خطأ أو كرت غير صالح',
        steps: [
          { freqHz: 240, endFreqHz: 195, durationSec: 0.09, delaySec: 0, type: 'sawtooth', gain: 0.11 },
          { freqHz: 205, endFreqHz: 155, durationSec: 0.12, delaySec: 0.095, type: 'sawtooth', gain: 0.12 },
        ],
      };

    case 'ui-tap':
    default:
      return {
        id: 'ui-tap',
        descriptionAr: 'نقرة تفاعلية رقمية ناعمة',
        steps: [
          {
            freqHz: 660,
            endFreqHz: 790,
            durationSec: 0.048,
            type: 'sine',
            gain: 0.1,
          },
        ],
      };
  }
}

/**
 * Pure semantic classifier that inspects an interactive DOM element's attributes
 * (testId, role, ariaChecked) and maps it to an expressive HUD sound effect.
 */
export function classifyElementInteractionSound(meta: {
  testId?: string;
  role?: string;
  ariaChecked?: string | null;
  textContent?: string;
}): { effectId: HudSoundEffectId; digit?: string } {
  const testId = (meta.testId ?? '').toLowerCase();
  const role = (meta.role ?? '').toLowerCase();

  if (testId.startsWith('tactical-key-')) {
    const suffix = testId.replace('tactical-key-', '');
    if (/^\d$/.test(suffix)) {
      return { effectId: 'keypad-digit', digit: suffix };
    }
    if (suffix.startsWith('letter-')) {
      const ch = suffix.replace('letter-', '').slice(0, 1);
      if (ch) return { effectId: 'keypad-digit', digit: ch };
    }
    if (suffix === 'backspace') return { effectId: 'keypad-delete' };
    if (suffix === 'clear') return { effectId: 'keypad-clear' };
    if (suffix === 'paste') return { effectId: 'keypad-paste' };
  }

  if (testId === 'fingerprint-login-btn') {
    return { effectId: 'ignition-engage' };
  }

  if (testId === 'open-qr-scanner-btn') {
    return { effectId: 'qr-scan' };
  }

  if (testId === 'data-saver-toggle' || role === 'switch') {
    // Before toggle completes, aria-checked reflects current state; clicking flips it
    const currentlyChecked = meta.ariaChecked === 'true';
    return {
      effectId: currentlyChecked ? 'shield-deactivate' : 'shield-activate',
    };
  }

  if (testId === 'side-drawer-trigger') {
    return { effectId: 'gallery-open' };
  }

  if (testId === 'close-3d-drawer-btn') {
    return { effectId: 'gallery-close' };
  }

  if (
    testId.startsWith('carousel-tab-') ||
    testId.startsWith('carousel-dot-') ||
    testId === 'carousel-prev-btn' ||
    testId === 'carousel-next-btn'
  ) {
    return { effectId: 'carousel-glide' };
  }

  if (testId.startsWith('bottom-nav-') || role === 'tab') {
    return { effectId: 'nav-tab' };
  }

  return { effectId: 'ui-tap' };
}

class HudAudioSynthesizer {
  private ctx: AudioContext | null = null;
  private lastPlayedAtMs = 0;
  private globalListenerInstalled = false;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public play(
    effectId: HudSoundEffectId,
    options?: { digit?: string; speedLevelPercent?: number; force?: boolean }
  ): void {
    if (!this.enabled) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!options?.force && nowMs - this.lastPlayedAtMs < 24) {
      return;
    }
    this.lastPlayedAtMs = nowMs;

    const ctx = this.getContext();
    if (!ctx) return;

    const recipe = buildHudSoundRecipe(effectId, options);
    const baseTime = ctx.currentTime;

    for (const step of recipe.steps) {
      try {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        const filter = ctx.createBiquadFilter();

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2800, baseTime);

        const startAt = baseTime + (step.delaySec ?? 0);
        const stopAt = startAt + step.durationSec;

        osc.type = step.type;
        osc.frequency.setValueAtTime(Math.max(40, step.freqHz), startAt);
        if (step.endFreqHz && step.endFreqHz !== step.freqHz) {
          osc.frequency.exponentialRampToValueAtTime(
            Math.max(40, step.endFreqHz),
            stopAt
          );
        }

        // Click-free precision envelope
        gainNode.gain.setValueAtTime(0.0001, startAt);
        gainNode.gain.linearRampToValueAtTime(step.gain, startAt + 0.008);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

        osc.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(ctx.destination);

        osc.start(startAt);
        osc.stop(stopAt + 0.005);
      } catch {
        // Ignore transient AudioContext scheduling errors
      }
    }
  }

  public playKeypadDigit(digit: string): void {
    this.play('keypad-digit', { digit, force: true });
  }

  public playSpeedShift(
    direction: 'acceleration' | 'deceleration' | 'steady' | 'neutral',
    levelPercent: number
  ): void {
    const effectId: HudSoundEffectId =
      direction === 'deceleration' ? 'speed-down' : 'speed-up';
    this.play(effectId, { speedLevelPercent: levelPercent, force: true });
  }

  /**
   * Installs a global pointerdown listener so every button, tab, switch, or link
   * across the entire app automatically emits its semantic HUD sound if a more
   * specific handler hasn't already played within the last 28ms.
   */
  public installGlobalInteractionSounds(): void {
    if (typeof window === 'undefined' || this.globalListenerInstalled) return;
    this.globalListenerInstalled = true;

    window.addEventListener(
      'pointerdown',
      (ev) => {
        const target = ev.target as HTMLElement | null;
        if (!target) return;
        const interactive = target.closest(
          'button, a, [role="button"], [role="switch"], [role="tab"]'
        ) as HTMLElement | null;
        if (!interactive) return;
        if ((interactive as HTMLButtonElement).disabled) return;

        // Skip if a dedicated handler will play or just played
        const testId = interactive.getAttribute('data-testid') ?? '';
        const role = interactive.getAttribute('role') ?? '';
        const ariaChecked = interactive.getAttribute('aria-checked');

        const classified = classifyElementInteractionSound({
          testId,
          role,
          ariaChecked,
          textContent: interactive.textContent ?? '',
        });

        this.play(classified.effectId, { digit: classified.digit });
      },
      { passive: true }
    );
  }
}

export const HudAudio = new HudAudioSynthesizer();
