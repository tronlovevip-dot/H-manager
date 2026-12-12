/**
 * Pure deterministic animation engine for the cybernetic engineer signature.
 * Powers character-by-character quantum cipher decoding, wavefront tracking,
 * kinetic hologram sparks, and reduced-motion fallbacks.
 */

export const CYBER_GLYPH_ALPHABET = '01ΛΨΞΩΔΣ#/<>[]=+-*';

export interface CyberDecodeCell {
  /** Final settled character from the engineer's name */
  targetChar: string;
  /** Currently displayed character (settled or transient cyber glyph) */
  displayChar: string;
  /** Whether this character is a whitespace separator */
  isSpace: boolean;
  /** State of this character relative to the sweeping decode wavefront */
  phase: 'settled' | 'decoding' | 'energized';
}

export interface CyberSparkPoint {
  id: number;
  /** Horizontal percent along the signature stage [0..100] */
  leftPct: number;
  /** Vertical drift offset in px (negative rises upward) */
  offsetY: number;
  /** Visual size in px */
  sizePx: number;
  /** Normalized opacity [0..1] */
  opacity: number;
}

export interface CyberDecodeFrame {
  cells: CyberDecodeCell[];
  /** Normalized horizontal laser scanline position in [0, 1], or -1 when resting */
  beamProgress: number;
  /** True while the active decode wavefront is sweeping across the name */
  isSweeping: boolean;
  /** Ionized micro-sparks emitted along the moving laser wavefront */
  sparks: CyberSparkPoint[];
}

/**
 * Deterministic hash-based glyph picker so unit tests and SSR stay predictable
 * while visual frames appear crisp and non-repetitive.
 */
export function pickCyberGlyph(charIndex: number, stepTick: number): string {
  const safeIdx = Math.abs(Math.trunc(charIndex));
  const safeTick = Math.abs(Math.trunc(stepTick));
  const hash = (safeIdx * 31 + safeTick * 17 + safeIdx * safeTick * 7 + 13) % CYBER_GLYPH_ALPHABET.length;
  return CYBER_GLYPH_ALPHABET[hash] ?? '0';
}

/**
 * Computes deterministic micro-spark particles emitted cleanly behind the laser wavefront.
 */
export function computeCyberSparkPoints(
  beamProgress: number,
  stepTick: number,
  reducedMotion = false
): CyberSparkPoint[] {
  if (reducedMotion || !Number.isFinite(beamProgress) || beamProgress <= 0.02 || beamProgress >= 0.98) {
    return [];
  }

  const count = 5;
  const basePct = beamProgress * 100;
  const sparks: CyberSparkPoint[] = [];

  for (let i = 0; i < count; i++) {
    const seed = (stepTick * 19 + i * 37 + 11) % 100;
    const trail = (i * 2.1) + ((seed % 17) * 0.18);
    const leftPct = Math.max(2, Math.min(98, basePct - trail));
    const wave = Math.sin((stepTick * 0.65) + i * 1.45);
    const offsetY = Math.round((wave * 7 - 2) * 10) / 10;
    const sizePx = i % 2 === 0 ? 2.5 : 1.8;
    const opacity = Math.max(0.25, Math.min(1, 0.95 - i * 0.14));
    sparks.push({ id: i, leftPct, offsetY, sizePx, opacity });
  }

  return sparks;
}

/**
 * Computes a single animation frame for a cybernetic cipher decode sweep.
 *
 * @param name Target engineer display name (e.g. "MOHAMMED TAHA")
 * @param progress Normalized sweep progress in [0, 1] (values < 0 or >= 1 settle all characters)
 * @param stepTick Discrete tick counter controlling glyph scrambling cadence
 * @param reducedMotion If true, immediately returns fully settled characters with no beam
 */
export function computeCyberDecodeFrame(
  name: string,
  progress: number,
  stepTick: number,
  reducedMotion = false
): CyberDecodeFrame {
  const chars = Array.from(name);
  if (chars.length === 0) {
    return { cells: [], beamProgress: -1, isSweeping: false, sparks: [] };
  }

  if (reducedMotion || !Number.isFinite(progress) || progress < 0 || progress >= 1) {
    return {
      cells: chars.map((ch) => ({
        targetChar: ch,
        displayChar: ch,
        isSpace: ch === ' ',
        phase: 'settled',
      })),
      beamProgress: -1,
      isSweeping: false,
      sparks: [],
    };
  }

  // Sweep spans slightly past the last character so the energized tail completes cleanly
  const headPos = progress * (chars.length + 3) - 1;
  const cells: CyberDecodeCell[] = chars.map((ch, idx) => {
    if (ch === ' ') {
      return {
        targetChar: ch,
        displayChar: ch,
        isSpace: true,
        phase: 'settled',
      };
    }

    const delta = idx - headPos;
    // Characters right at/just ahead of the laser head scramble through cyber glyphs
    if (delta >= 0 && delta < 2.2) {
      return {
        targetChar: ch,
        displayChar: pickCyberGlyph(idx, stepTick),
        isSpace: false,
        phase: 'decoding',
      };
    }

    // Characters immediately behind the laser head flash energized as they lock in
    if (delta < 0 && delta > -2.4) {
      return {
        targetChar: ch,
        displayChar: ch,
        isSpace: false,
        phase: 'energized',
      };
    }

    return {
      targetChar: ch,
      displayChar: ch,
      isSpace: false,
      phase: 'settled',
    };
  });

  const clampedBeam = Math.min(1, Math.max(0, progress));
  return {
    cells,
    beamProgress: clampedBeam,
    isSweeping: true,
    sparks: computeCyberSparkPoints(clampedBeam, stepTick, reducedMotion),
  };
}
