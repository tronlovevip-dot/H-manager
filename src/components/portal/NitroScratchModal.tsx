import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Hand,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  NitroScratchCardPublicView,
  NitroScratchCardRecord,
} from '../../types/nitroFeatures';
import {
  DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  interpolateScratchPoints,
  ScratchCoverageTracker,
  type NitroEffectsPerformanceProfile,
  type ScratchPoint,
} from '../../utils/nitroScratchCanvasLogic';
import type { NitroScratchSoundEngine } from '../../utils/nitroScratchAudio';

export interface NitroScratchRevealCallbackResult {
  ok: boolean;
  offlineQueued?: boolean;
  cardRecord?: NitroScratchCardRecord;
  messageAr: string;
}

interface NitroScratchModalProps {
  card: NitroScratchCardPublicView;
  slotNumber: number;
  revealThreshold?: number;
  perf: NitroEffectsPerformanceProfile;
  soundEngine: NitroScratchSoundEngine;
  onCommitServerReveal: (
    cardId: string,
    requestId: string
  ) => Promise<NitroScratchRevealCallbackResult>;
  onClose: (params: {
    cardId: string;
    revealedRecord: NitroScratchCardRecord | null;
  }) => void;
}

interface CelebrationParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  rotation: number;
  vr: number;
  shape: 'rect' | 'circle' | 'diamond';
}

function drawRoundedCapsule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMetallicFoilLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);

  // 1. Brushed Metallic Silver Chrome Surface framed subtly by teal & violet edge tint
  const silverBase = ctx.createLinearGradient(0, 0, width, height);
  silverBase.addColorStop(0, '#E2E8F0');
  silverBase.addColorStop(0.24, '#94A3B8');
  silverBase.addColorStop(0.5, '#F8FAFC');
  silverBase.addColorStop(0.76, '#CBD5E1');
  silverBase.addColorStop(1, '#64748B');
  ctx.fillStyle = silverBase;
  ctx.fillRect(0, 0, width, height);

  // Soft Mint-Teal (top-left) and Amethyst Violet (bottom-right) reflective metallic tint
  const tealReflect = ctx.createRadialGradient(
    width * 0.1,
    height * 0.1,
    6,
    width * 0.15,
    height * 0.15,
    width * 0.62
  );
  tealReflect.addColorStop(0, 'rgba(45, 212, 191, 0.36)');
  tealReflect.addColorStop(1, 'rgba(45, 212, 191, 0)');
  ctx.fillStyle = tealReflect;
  ctx.fillRect(0, 0, width, height);

  const violetReflect = ctx.createRadialGradient(
    width * 0.9,
    height * 0.9,
    6,
    width * 0.88,
    height * 0.88,
    width * 0.65
  );
  violetReflect.addColorStop(0, 'rgba(139, 92, 246, 0.4)');
  violetReflect.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = violetReflect;
  ctx.fillRect(0, 0, width, height);

  // 2. Crisp Diagonal Brushed Chrome Sheen & Metallic Micro-Grain
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.25;
  for (let offset = -height; offset < width + height; offset += 9) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + height * 0.65, height);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 1;
  for (let offset = -height + 4; offset < width + height; offset += 9) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + height * 0.65, height);
    ctx.stroke();
  }

  // Subtle concentric cosmic NITRO energy arcs across foil
  ctx.save();
  ctx.translate(width / 2, height * 0.44);
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 56, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 38, Math.PI * 1.2, Math.PI * 1.8);
  ctx.stroke();

  // Etched NITRO Bolt Icon in center
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(4, -22);
  ctx.lineTo(-14, 3);
  ctx.lineTo(-2, 3);
  ctx.lineTo(-7, 22);
  ctx.lineTo(15, -3);
  ctx.lineTo(3, -3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Crisp subtle NITRO watermark row
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  ctx.font = '900 13px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NITRO HOTSPOT', width / 2, height * 0.16);
  ctx.restore();

  // 3. Sleek Metallic Corner Fold Reflection (top-right subtle curl hint)
  ctx.save();
  const foldSize = 34;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.beginPath();
  ctx.moveTo(width - foldSize, 0);
  ctx.lineTo(width, foldSize);
  ctx.lineTo(width, 0);
  ctx.closePath();
  ctx.fill();

  const curlGrad = ctx.createLinearGradient(width - foldSize, 0, width, foldSize);
  curlGrad.addColorStop(0, '#FFFFFF');
  curlGrad.addColorStop(1, '#94A3B8');
  ctx.fillStyle = curlGrad;
  ctx.beginPath();
  ctx.moveTo(width - foldSize, 0);
  ctx.quadraticCurveTo(width - foldSize + 6, foldSize - 6, width, foldSize);
  ctx.lineTo(width - foldSize + 10, foldSize - 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. Glowing Neon Mint-Cyan Arabic CTA Capsule matching reference capsule light
  const pillW = Math.min(182, width * 0.62);
  const pillH = 38;
  const pillX = (width - pillW) / 2;
  const pillY = height * 0.72;

  ctx.save();
  ctx.shadowColor = 'rgba(45, 212, 191, 0.85)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = 'rgba(11, 45, 58, 0.94)';
  drawRoundedCapsule(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#5EEAD4';
  ctx.stroke();

  ctx.shadowBlur = 6;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 14px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('اكشط بإصبعك', width / 2, pillY + pillH / 2 + 1);
  ctx.restore();

  ctx.restore();
}

export function NitroScratchModal({
  card,
  slotNumber,
  revealThreshold = DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  perf,
  soundEngine,
  onCommitServerReveal,
  onClose,
}: NitroScratchModalProps) {
  const [alreadyRevealedInitial] = useState<NitroScratchCardRecord | null>(() =>
    card.status === 'REVEALED'
      ? {
          cardId: card.cardId,
          cardIndex: card.cardIndex,
          roundId: '',
          uid: '',
          createdAtMillis: card.revealedAtMillis,
          revealedAtMillis: card.revealedAtMillis,
          outcome: card.outcome,
          isWinner: card.isWinner,
          prizeId: card.prizeId,
          prizeProfile: card.prizeProfile,
          prizeCode: card.prizeCode,
          maskedPrizeCode: card.maskedPrizeCode,
          attemptConsumed: card.attemptConsumed,
          revealRequestId: `inspect_${card.cardId}`,
          statusMessageAr: card.statusMessageAr,
        }
      : null
  );

  const foilCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef<ScratchCoverageTracker | null>(null);
  const lastCanvasPtRef = useRef<ScratchPoint | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const serverRequestStartedRef = useRef(false);
  const revealCompletedRef = useRef(Boolean(alreadyRevealedInitial));
  const particleRafRef = useRef<number | null>(null);
  const requestIdRef = useRef(`rev_${card.cardId}_${Date.now().toString(36)}`);

  const [coveragePercent, setCoveragePercent] = useState(
    alreadyRevealedInitial ? 100 : 0
  );
  const [foilCleared, setFoilCleared] = useState(Boolean(alreadyRevealedInitial));
  const [isScratching, setIsScratching] = useState(false);
  const [isCommittingServer, setIsCommittingServer] = useState(false);
  const [confirmedRecord, setConfirmedRecord] =
    useState<NitroScratchCardRecord | null>(alreadyRevealedInitial);
  const [serverErrorAr, setServerErrorAr] = useState<string | null>(null);
  const [lossShakeActive, setLossShakeActive] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Lock background page scroll while modal is open so scratching never scrolls the viewport
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Initialize high-DPI metallic foil canvas & clean up resources on unmount
  useEffect(() => {
    if (alreadyRevealedInitial) return;
    const canvas = foilCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(260, Math.round(rect.width || 320));
    const cssH = Math.max(220, Math.round(rect.height || 256));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMetallicFoilLayer(ctx, cssW, cssH);
    }

    trackerRef.current = new ScratchCoverageTracker({
      width: cssW,
      height: cssH,
      cols: 24,
      rows: 26,
      revealThreshold,
    });

    return () => {
      // Release GPU/canvas backing store immediately on unmount to prevent memory leaks
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      trackerRef.current = null;
      lastCanvasPtRef.current = null;
    };
  }, [alreadyRevealedInitial, revealThreshold]);

  // Trigger lightweight celebration particles on WIN
  const launchWinParticles = useCallback(() => {
    if (perf.winParticleCount <= 0) return;
    const canvas = particleCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width || window.innerWidth));
    const h = Math.max(400, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ['#FBBF24', '#FDE68A', '#A855F7', '#00E5FF', '#38BDF8'];
    const cx = w / 2;
    const cy = h / 2;
    const particles: CelebrationParticle[] = Array.from(
      { length: perf.winParticleCount },
      (_, i) => {
        const angle = (Math.PI * 2 * i) / perf.winParticleCount + (Math.random() - 0.5) * 0.25;
        const speed = 2.6 + Math.random() * 5.2;
        return {
          x: cx + (Math.random() - 0.5) * 40,
          y: cy + (Math.random() - 0.5) * 40,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.8,
          size: 4 + Math.random() * 5,
          color: colors[i % colors.length],
          alpha: 1,
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.24,
          shape: i % 3 === 0 ? 'diamond' : i % 3 === 1 ? 'rect' : 'circle',
        };
      }
    );

    const startTime = performance.now();
    const maxDurationMs = 1900;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, w, h);

      let alive = 0;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.11; // gentle gravity
        p.vx *= 0.985;
        p.rotation += p.vr;
        p.alpha = Math.max(0, 1 - elapsed / maxDurationMs);
        if (p.alpha <= 0.02) continue;
        alive += 1;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'diamond') {
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.65);
          ctx.lineTo(p.size * 0.5, 0);
          ctx.lineTo(0, p.size * 0.65);
          ctx.lineTo(-p.size * 0.5, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        }
        ctx.restore();
      }

      if (alive > 0 && elapsed < maxDurationMs) {
        particleRafRef.current = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        particleRafRef.current = null;
      }
    };

    particleRafRef.current = requestAnimationFrame(tick);
  }, [perf.winParticleCount]);

  // Clean up particle canvas & RAF on unmount
  useEffect(() => {
    const pCanvas = particleCanvasRef.current;
    return () => {
      if (particleRafRef.current !== null) {
        cancelAnimationFrame(particleRafRef.current);
        particleRafRef.current = null;
      }
      if (pCanvas) {
        pCanvas.width = 0;
        pCanvas.height = 0;
      }
    };
  }, []);

  // Finalize reveal celebration / loss cue once BOTH threshold reached AND server confirmed
  const finalizeVisualOutcome = useCallback(
    (record: NitroScratchCardRecord) => {
      if (revealCompletedRef.current) return;
      revealCompletedRef.current = true;
      setFoilCleared(true);
      setCoveragePercent(100);

      if (record.isWinner) {
        soundEngine.playWinCelebration();
        launchWinParticles();
      } else {
        soundEngine.playLossReveal();
        if (!perf.reducedMotion) {
          setLossShakeActive(true);
          window.setTimeout(() => setLossShakeActive(false), 380);
        }
      }
    },
    [launchWinParticles, perf.reducedMotion, soundEngine]
  );

  // If server responds after user already scratched past threshold, complete reveal immediately
  useEffect(() => {
    if (
      confirmedRecord &&
      !revealCompletedRef.current &&
      trackerRef.current?.hasReachedRevealThreshold()
    ) {
      finalizeVisualOutcome(confirmedRecord);
    }
  }, [confirmedRecord, finalizeVisualOutcome]);

  const triggerServerRevealOnce = useCallback(async () => {
    if (serverRequestStartedRef.current) return;
    serverRequestStartedRef.current = true;
    setIsCommittingServer(true);
    setServerErrorAr(null);

    const res = await onCommitServerReveal(card.cardId, requestIdRef.current);
    setIsCommittingServer(false);

    if (!res.ok || !res.cardRecord) {
      setServerErrorAr(res.messageAr);
      if (res.offlineQueued) {
        // Offline queued: keep foil locked from showing any unconfirmed win
        return;
      }
      return;
    }

    setConfirmedRecord(res.cardRecord);
  }, [card.cardId, onCommitServerReveal]);

  const getLocalCanvasPoint = (
    e: ReactPointerEvent<HTMLCanvasElement>
  ): ScratchPoint | null => {
    const canvas = foilCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const eraseScratchPath = (from: ScratchPoint, to: ScratchPoint, brushRadius: number) => {
    const canvas = foilCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const points = interpolateScratchPoints(from, to, 5);
    for (const pt of points) {
      const grad = ctx.createRadialGradient(
        pt.x,
        pt.y,
        brushRadius * 0.45,
        pt.x,
        pt.y,
        brushRadius
      );
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(0.75, 'rgba(0,0,0,0.92)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, brushRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (foilCleared || serverErrorAr) return;
    e.preventDefault();
    soundEngine.unlockFromUserGesture();
    const pt = getLocalCanvasPoint(e);
    if (!pt || !trackerRef.current) return;

    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without capture support
    }
    setIsScratching(true);
    trackerRef.current.beginStroke(pt);
    lastCanvasPtRef.current = pt;
    // Notice: a single tap does NOT erase the card or call server reveal!
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (
      foilCleared ||
      serverErrorAr ||
      activePointerIdRef.current !== e.pointerId ||
      !trackerRef.current
    ) {
      return;
    }
    e.preventDefault();
    const pt = getLocalCanvasPoint(e);
    const prev = lastCanvasPtRef.current;
    if (!pt || !prev) return;

    const brushRadius = 24;
    const step = trackerRef.current.recordDragTo(pt, brushRadius);
    if (step.segmentDistancePx < 1) return;

    eraseScratchPath(prev, pt, brushRadius);
    lastCanvasPtRef.current = pt;
    soundEngine.playScratch(step.segmentDistancePx);

    const pct = Math.min(99, Math.round(step.coverage * 100));
    setCoveragePercent(pct);

    if (step.shouldRequestServerReveal && !serverRequestStartedRef.current) {
      void triggerServerRevealOnce();
    }

    if (step.hasReachedRevealThreshold && confirmedRecord) {
      finalizeVisualOutcome(confirmedRecord);
    }
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    setIsScratching(false);
    trackerRef.current?.endStroke();
    lastCanvasPtRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleCopyPrizeCode = async () => {
    const code = confirmedRecord?.prizeCode;
    if (!code) return;
    soundEngine.playCopyCode();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback copy via temporary input if clipboard API restricted
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2600);
  };

  const handleCloseModal = () => {
    onClose({
      cardId: card.cardId,
      revealedRecord: foilCleared ? confirmedRecord : null,
    });
  };

  const showWinAura = foilCleared && Boolean(confirmedRecord?.isWinner);
  const thresholdPct = Math.round(revealThreshold * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`كشط بطاقة نيترو رقم ${slotNumber}`}
      data-testid="nitro-scratch-modal"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center nitro-safe-modal overflow-x-hidden overflow-y-auto bg-[#050213]/82 ${
        perf.enableBackdropBlur ? 'backdrop-blur-md' : ''
      }`}
    >
      {/* Dedicated lightweight celebration particles canvas (non-blocking) */}
      <canvas
        ref={particleCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full z-10"
      />

      {/* Top instruction / status bar */}
      <div className="relative z-20 w-full max-w-[376px] flex items-center justify-between mb-3">
        <div className="text-right">
          <div className="text-xs font-black text-teal-200 tracking-wide">
            بطاقة نيترو #{slotNumber}
          </div>
          <div className="text-[11px] text-slate-300">
            {foilCleared
              ? confirmedRecord?.isWinner
                ? 'تم حفظ الجائزة في حسابك'
                : 'تم تسجيل نتيجة البطاقة'
              : 'اسحب بإصبعك للكشط'}
          </div>
        </div>

        <button
          type="button"
          data-testid="nitro-scratch-close-btn"
          onClick={handleCloseModal}
          className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/20 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
          <span>إغلاق</span>
        </button>
      </div>

      {/* Main Zoomed Card Stage with Orbital Teal & Violet Energy Rings */}
      <div className="relative z-20 w-full max-w-[372px]">
        {/* Cosmic Orbital Energy Swirls behind the zoomed card */}
        <svg
          aria-hidden="true"
          viewBox="0 0 460 340"
          className="pointer-events-none absolute -inset-x-10 -inset-y-8 w-[calc(100%+5rem)] h-[calc(100%+4rem)] opacity-75"
        >
          <defs>
            <linearGradient id="modalOrbitTeal" x1="0%" y1="50%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.85" />
              <stop offset="50%" stopColor="#06B6D4" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#A855F7" stopOpacity="0.8" />
            </linearGradient>
          </defs>
          <ellipse
            cx="230"
            cy="170"
            rx="212"
            ry="108"
            transform="rotate(-14 230 170)"
            fill="none"
            stroke="url(#modalOrbitTeal)"
            strokeWidth="2.2"
          />
          <ellipse
            cx="230"
            cy="170"
            rx="192"
            ry="94"
            transform="rotate(-9 230 170)"
            fill="none"
            stroke="rgba(45, 212, 191, 0.35)"
            strokeWidth="1.2"
            strokeDasharray="10 6"
          />
        </svg>

        {/* Radiant Win Light Spread Bloom */}
        {showWinAura && (
          <div
            aria-hidden="true"
            className="nitro-win-aura pointer-events-none absolute -inset-4 rounded-[34px] bg-[radial-gradient(circle,rgba(251,191,36,0.34)_0%,rgba(45,212,191,0.28)_45%,rgba(168,85,247,0.22)_72%,transparent_100%)] blur-xl"
          />
        )}

        <div
          className={`nitro-modal-card-enter nitro-card-shell relative w-full rounded-[26px] p-3.5 sm:p-4 flex flex-col gap-2.5 overflow-hidden ${
            lossShakeActive ? 'nitro-loss-shake' : ''
          }`}
        >
          {/* Card Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                dir="ltr"
                className="text-sm font-black tracking-[0.2em] text-teal-100 drop-shadow-[0_0_10px_rgba(45,212,191,0.75)]"
              >
                NITRO
              </span>
              <span className="text-[11px] font-bold text-white/80">
                · بطائق نيترو
              </span>
            </div>
            {!foilCleared && (
              <span
                data-testid="nitro-scratch-progress-text"
                className="text-[11px] font-mono font-bold text-teal-100 tabular-nums"
              >
                {coveragePercent}% / {thresholdPct}%
              </span>
            )}
          </div>

          {/* Interactive Scratch Surface Container (matches card aspect ratio) */}
          <div className="relative w-full aspect-[5/4] min-h-[250px] shrink-0 rounded-2xl overflow-hidden border border-teal-200/45 bg-gradient-to-br from-[#133C46] via-[#1C1A43] to-[#3B186E] shadow-inner">
            {/* UNDERLAY: Confirmed Server Outcome ONLY (strictly mystery prism until confirmed!) */}
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center select-none">
              {serverErrorAr ? (
                <div className="space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/45 flex items-center justify-center mx-auto text-amber-300">
                    <Clock className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-amber-200 leading-relaxed">
                    {serverErrorAr}
                  </p>
                </div>
              ) : !foilCleared || !confirmedRecord ? (
                <div className="space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-teal-500/20 border border-teal-300/40 flex items-center justify-center mx-auto text-teal-200">
                    {isCommittingServer ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <Sparkles className="w-6 h-6" />
                    )}
                  </div>
                  <div className="text-xs font-extrabold text-teal-100/90">
                    {isCommittingServer
                      ? 'جاري تأكيد النتيجة من الخادم...'
                      : `استمر بالكشط حتى ${thresholdPct}% لكشف النتيجة`}
                  </div>
                </div>
              ) : confirmedRecord.outcome === 'WIN' && confirmedRecord.prizeCode ? (
                /* WIN WITH REAL DATABASE PRIZE CODE */
                <div
                  data-testid="nitro-scratch-win-result"
                  className="w-full space-y-2.5 animate-fade-in"
                >
                  <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/60 shadow-[0_0_20px_rgba(251,191,36,0.45)] flex items-center justify-center mx-auto text-amber-300">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-bold text-amber-200/90">
                      مبروك! ربحت جائزة نيترو
                    </div>
                    <div className="text-sm sm:text-base font-black text-white">
                      {confirmedRecord.prizeProfile || 'كرت إنترنت مجاني'}
                    </div>
                  </div>
                  <div
                    dir="ltr"
                    data-testid="nitro-scratch-real-prize-code"
                    className="w-full rounded-xl bg-[#090418]/90 border border-cyan-400/55 px-3 py-2.5 font-mono text-base sm:text-lg font-black tracking-widest text-cyan-200 select-all shadow-[inset_0_0_16px_rgba(0,229,255,0.16)]"
                  >
                    {confirmedRecord.prizeCode}
                  </div>
                  <button
                    type="button"
                    data-testid="nitro-scratch-copy-code-btn"
                    onClick={() => void handleCopyPrizeCode()}
                    className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_22px_-8px_rgba(251,191,36,0.75)] active:scale-[0.98] transition-transform"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>تم نسخ الكود بنجاح</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>نسخ الكود</span>
                      </>
                    )}
                  </button>
                </div>
              ) : confirmedRecord.outcome === 'PENDING_STOCK' ? (
                /* LEGITIMATE WIN QUEUED FOR RESTOCK — ZERO FAKE CODE */
                <div
                  data-testid="nitro-scratch-pending-stock-result"
                  className="w-full space-y-2.5"
                >
                  <div className="w-11 h-11 rounded-2xl bg-cyan-400/18 border border-cyan-300/55 shadow-[0_0_20px_rgba(0,229,255,0.4)] flex items-center justify-center mx-auto text-cyan-200">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-black text-white">
                    مبروك الفوز! ({confirmedRecord.prizeProfile || 'جائزة نيترو'})
                  </div>
                  <p className="text-xs font-bold text-cyan-100/95 leading-relaxed bg-[#090418]/75 border border-cyan-400/35 rounded-xl p-3">
                    {confirmedRecord.statusMessageAr}
                  </p>
                </div>
              ) : (
                /* LOSS OUTCOME */
                <div
                  data-testid="nitro-scratch-loss-result"
                  className="w-full space-y-2"
                >
                  <div className="w-11 h-11 rounded-2xl bg-violet-500/15 border border-violet-300/35 flex items-center justify-center mx-auto text-violet-200">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="text-base font-black text-white">
                    حظ أوفر في المرة القادمة
                  </div>
                  <p className="text-[11.5px] text-violet-200/85 leading-relaxed">
                    يمكنك إغلاق البطاقة وتجربة بطاقة أخرى من المجموعة.
                  </p>
                </div>
              )}
            </div>

            {/* OVERLAY: Real HTML5 Canvas Destination-Out Metallic Foil */}
            {!alreadyRevealedInitial && (
              <canvas
                ref={foilCanvasRef}
                data-testid="nitro-scratch-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUpOrCancel}
                onPointerCancel={handlePointerUpOrCancel}
                className={`absolute inset-0 w-full h-full touch-none select-none transition-opacity duration-300 ${
                  foilCleared
                    ? 'opacity-0 pointer-events-none'
                    : 'opacity-100 cursor-grab active:cursor-grabbing'
                }`}
              />
            )}
          </div>

          {/* Subtle Instructional Footer Cue */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-cyan-100/85">
            {!foilCleared ? (
              <div className="flex items-center gap-1.5">
                <Hand className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span>
                  {isScratching
                    ? 'واصل السحب لإزالة الطبقة المعدنية...'
                    : 'اسحب بإصبعك للكشط'}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleCloseModal}
                className="w-full min-h-[44px] rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-extrabold cursor-pointer transition-colors"
              >
                العودة إلى بطائق نيترو
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
