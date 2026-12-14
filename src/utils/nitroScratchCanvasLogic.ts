export const DEFAULT_SCRATCH_REVEAL_THRESHOLD = 0.55;
export const MIN_DRAG_DISTANCE_FOR_SERVER_REVEAL_PX = 18;
export const MIN_STROKE_POINTS_FOR_COMPLETE_REVEAL = 4;

export interface ScratchPoint {
  x: number;
  y: number;
}

export interface NitroEffectsPerformanceProfile {
  reducedMotion: boolean;
  lowPowerMode: boolean;
  winParticleCount: number;
  shatterShardCount: number;
  enableShimmer: boolean;
  enableBackdropBlur: boolean;
}

/**
 * Computes an adaptive effects profile respecting OS `prefers-reduced-motion`,
 * user light-effects toggle, and low/mid-tier mobile hardware heuristics.
 */
export function resolveNitroEffectsPerformanceProfile(params: {
  prefersReducedMotion?: boolean;
  userLowEffectsToggle?: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
}): NitroEffectsPerformanceProfile {
  const reducedMotion = Boolean(params.prefersReducedMotion);
  const lowHardware =
    (typeof params.hardwareConcurrency === 'number' &&
      params.hardwareConcurrency > 0 &&
      params.hardwareConcurrency <= 4) ||
    (typeof params.deviceMemoryGb === 'number' &&
      params.deviceMemoryGb > 0 &&
      params.deviceMemoryGb <= 4);
  const lowPowerMode = Boolean(params.userLowEffectsToggle) || lowHardware;

  if (reducedMotion) {
    return {
      reducedMotion: true,
      lowPowerMode: true,
      winParticleCount: 0,
      shatterShardCount: 0,
      enableShimmer: false,
      enableBackdropBlur: true,
    };
  }

  if (lowPowerMode) {
    return {
      reducedMotion: false,
      lowPowerMode: true,
      winParticleCount: 22,
      shatterShardCount: 12,
      enableShimmer: false,
      enableBackdropBlur: false,
    };
  }

  return {
    reducedMotion: false,
    lowPowerMode: false,
    winParticleCount: 44,
    shatterShardCount: 20,
    enableShimmer: true,
    enableBackdropBlur: true,
  };
}

/**
 * Interpolates intermediate brush stamps along a pointer segment so fast finger swipes
 * carve smooth continuous scratch strokes without dotted gaps.
 */
export function interpolateScratchPoints(
  from: ScratchPoint,
  to: ScratchPoint,
  stepPx = 6
): ScratchPoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const safeStep = Math.max(2, stepPx);
  if (dist <= safeStep) {
    return [to];
  }
  const steps = Math.min(48, Math.ceil(dist / safeStep));
  const out: ScratchPoint[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    out.push({
      x: from.x + dx * t,
      y: from.y + dy * t,
    });
  }
  return out;
}

/**
 * O(brushCells) coverage tracker that avoids expensive full-canvas `getImageData`
 * scans on every pointermove, preserving 60fps on mid-range Android devices.
 * Also enforces anti-tap-cheat: a single click/tap alone cannot complete reveal.
 */
export class ScratchCoverageTracker {
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  readonly revealThreshold: number;
  private readonly cells: Uint8Array;
  private scratchedCells = 0;
  private totalDragDistancePx = 0;
  private strokeEventsCount = 0;
  private lastPoint: ScratchPoint | null = null;

  constructor(params: {
    width: number;
    height: number;
    cols?: number;
    rows?: number;
    revealThreshold?: number;
  }) {
    this.width = Math.max(1, params.width);
    this.height = Math.max(1, params.height);
    this.cols = Math.max(8, Math.min(48, Math.floor(params.cols ?? 24)));
    this.rows = Math.max(8, Math.min(64, Math.floor(params.rows ?? 32)));
    this.revealThreshold = Math.max(
      0.2,
      Math.min(0.95, params.revealThreshold ?? DEFAULT_SCRATCH_REVEAL_THRESHOLD)
    );
    this.cells = new Uint8Array(this.cols * this.rows);
  }

  beginStroke(point: ScratchPoint): void {
    this.lastPoint = { x: point.x, y: point.y };
  }

  endStroke(): void {
    this.lastPoint = null;
  }

  /**
   * Records a pointer move along the scratch surface and marks touched coverage cells.
   * Returns current coverage ratio [0..1], cumulative drag distance, and threshold flags.
   */
  recordDragTo(
    point: ScratchPoint,
    brushRadiusPx: number
  ): {
    coverage: number;
    totalDragDistancePx: number;
    shouldRequestServerReveal: boolean;
    hasReachedRevealThreshold: boolean;
    segmentDistancePx: number;
  } {
    const prev = this.lastPoint;
    if (!prev) {
      this.lastPoint = { x: point.x, y: point.y };
      return {
        coverage: this.getCoverage(),
        totalDragDistancePx: this.totalDragDistancePx,
        shouldRequestServerReveal: false,
        hasReachedRevealThreshold: false,
        segmentDistancePx: 0,
      };
    }

    const segmentDistancePx = Math.hypot(point.x - prev.x, point.y - prev.y);
    if (segmentDistancePx < 1) {
      return {
        coverage: this.getCoverage(),
        totalDragDistancePx: this.totalDragDistancePx,
        shouldRequestServerReveal:
          this.totalDragDistancePx >= MIN_DRAG_DISTANCE_FOR_SERVER_REVEAL_PX,
        hasReachedRevealThreshold: this.hasReachedRevealThreshold(),
        segmentDistancePx: 0,
      };
    }

    this.totalDragDistancePx += segmentDistancePx;
    this.strokeEventsCount += 1;

    const samples = interpolateScratchPoints(prev, point, Math.max(4, brushRadiusPx * 0.4));
    for (const p of samples) {
      this.markCircle(p.x, p.y, brushRadiusPx);
    }

    this.lastPoint = { x: point.x, y: point.y };

    return {
      coverage: this.getCoverage(),
      totalDragDistancePx: this.totalDragDistancePx,
      shouldRequestServerReveal:
        this.totalDragDistancePx >= MIN_DRAG_DISTANCE_FOR_SERVER_REVEAL_PX,
      hasReachedRevealThreshold: this.hasReachedRevealThreshold(),
      segmentDistancePx,
    };
  }

  private markCircle(cx: number, cy: number, radiusPx: number): void {
    const cellW = this.width / this.cols;
    const cellH = this.height / this.rows;
    const minCol = Math.max(0, Math.floor((cx - radiusPx) / cellW));
    const maxCol = Math.min(this.cols - 1, Math.floor((cx + radiusPx) / cellW));
    const minRow = Math.max(0, Math.floor((cy - radiusPx) / cellH));
    const maxRow = Math.min(this.rows - 1, Math.floor((cy + radiusPx) / cellH));
    const rSq = radiusPx * radiusPx;

    for (let row = minRow; row <= maxRow; row++) {
      const cellCenterY = (row + 0.5) * cellH;
      const dy = cellCenterY - cy;
      for (let col = minCol; col <= maxCol; col++) {
        const idx = row * this.cols + col;
        if (this.cells[idx] === 1) continue;
        const cellCenterX = (col + 0.5) * cellW;
        const dx = cellCenterX - cx;
        if (dx * dx + dy * dy <= rSq) {
          this.cells[idx] = 1;
          this.scratchedCells += 1;
        }
      }
    }
  }

  getCoverage(): number {
    return this.scratchedCells / this.cells.length;
  }

  getTotalDragDistancePx(): number {
    return this.totalDragDistancePx;
  }

  /**
   * Enforces that a single tap can NEVER satisfy reveal completion:
   * requires genuine cumulative finger drag AND >= revealThreshold coverage.
   */
  hasReachedRevealThreshold(): boolean {
    return (
      this.strokeEventsCount >= MIN_STROKE_POINTS_FOR_COMPLETE_REVEAL &&
      this.totalDragDistancePx >= MIN_DRAG_DISTANCE_FOR_SERVER_REVEAL_PX * 2 &&
      this.getCoverage() >= this.revealThreshold
    );
  }
}

export interface LossShatterShard {
  id: number;
  startXPercent: number;
  startYPercent: number;
  dxPx: number;
  dyPx: number;
  rotateDeg: number;
  sizePx: number;
  delayMs: number;
  color: string;
}

/**
 * Generates deterministic luminous shatter shards for loss-card disintegration.
 * Strictly reserved for LOSS cards upon closing — never used on winning cards.
 */
export function buildLossShatterShards(count: number): LossShatterShard[] {
  const safeCount = Math.max(0, Math.min(28, Math.floor(count)));
  const palette = ['#00E5FF', '#A855F7', '#E2E8F0', '#38BDF8', '#C084FC'];
  const shards: LossShatterShard[] = [];
  for (let i = 0; i < safeCount; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const angle = ((i * 137.508) % 360) * (Math.PI / 180);
    const radius = 34 + (i % 5) * 14;
    shards.push({
      id: i,
      startXPercent: 14 + col * 24 + ((i % 3) - 1) * 4,
      startYPercent: 12 + (row % 5) * 19,
      dxPx: Math.round(Math.cos(angle) * radius),
      dyPx: Math.round(Math.sin(angle) * radius - 10),
      rotateDeg: ((i % 2 === 0 ? 1 : -1) * (45 + (i % 6) * 28)),
      sizePx: 6 + (i % 4) * 3,
      delayMs: (i % 6) * 22,
      color: palette[i % palette.length],
    });
  }
  return shards;
}

/**
 * Only display the full-grid loading spinner when no 6-card round is mounted yet.
 * Prevents the visible 6-card deck from flashing/unmounting during background syncs.
 */
export function shouldShowScratchGridSpinner(params: {
  isLoadingRound: boolean;
  hasActiveRound: boolean;
}): boolean {
  return Boolean(params.isLoadingRound) && !params.hasActiveRound;
}

/**
 * Builds a deterministic comparison signature for customer gifts so identical
 * merged fetches never trigger redundant React state / parent re-render loops.
 */
export function buildPrizeSignatureList(
  prizes: ReadonlyArray<{
    prizeDeliveryId: string;
    status: string;
    hiddenByCustomer?: boolean;
    prizeCode?: string;
  }>
): string {
  return prizes
    .map(
      (p) =>
        `${p.prizeDeliveryId}:${p.status}:${p.hiddenByCustomer ? 1 : 0}:${p.prizeCode ?? ''}`
    )
    .join('|');
}

export type AirborneCardPhase =
  | 'AIRBORNE_SPIN'
  | 'SETTLING_REVEAL'
  | 'REVEALED'
  | 'ERROR';

export interface AirborneCardTimingProfile {
  /** Minimum mid-air spin duration before flipping to the confirmed result face. */
  minSpinMs: number;
  /** Duration of the smooth deceleration + landing flip onto the result face. */
  settleFlipMs: number;
  /** Single full 360deg Y-axis spin cycle duration while airborne. */
  spinCycleMs: number;
  /** Loss card fade-out & luminous shatter duration on the grid after closing. */
  dissolveFadeMs: number;
}

/**
 * Computes responsive 3D airborne card flip timings tailored to reduced-motion,
 * light-effects mode, and full flagship hardware.
 */
export function resolveAirborneCardTiming(
  perf: Pick<NitroEffectsPerformanceProfile, 'reducedMotion' | 'lowPowerMode'>
): AirborneCardTimingProfile {
  if (perf.reducedMotion) {
    return {
      minSpinMs: 140,
      settleFlipMs: 160,
      spinCycleMs: 0,
      dissolveFadeMs: 260,
    };
  }
  if (perf.lowPowerMode) {
    return {
      minSpinMs: 820,
      settleFlipMs: 520,
      spinCycleMs: 620,
      dissolveFadeMs: 680,
    };
  }
  return {
    minSpinMs: 1120,
    settleFlipMs: 640,
    spinCycleMs: 560,
    dissolveFadeMs: 720,
  };
}

/**
 * Pure state-transition resolver for the 3D airborne card reveal modal.
 * Guarantees an unconfirmed card NEVER reveals prematurely before BOTH the server
 * commits the outcome AND the minimum airborne spin window finishes.
 */
export function resolveNextAirborneCardPhase(params: {
  alreadyRevealedInitial: boolean;
  hasConfirmedRecord: boolean;
  hasServerError: boolean;
  minSpinElapsed: boolean;
  settleCompleted: boolean;
}): AirborneCardPhase {
  if (params.alreadyRevealedInitial) return 'REVEALED';
  if (params.hasServerError) return 'ERROR';
  if (!params.hasConfirmedRecord || !params.minSpinElapsed) {
    return 'AIRBORNE_SPIN';
  }
  if (!params.settleCompleted) {
    return 'SETTLING_REVEAL';
  }
  return 'REVEALED';
}


