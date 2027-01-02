import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  NitroScratchCardPublicView,
  NitroScratchCardRecord,
} from '../../types/nitroFeatures';
import {
  resolveAirborneCardTiming,
  resolveNextAirborneCardPhase,
  type AirborneCardPhase,
  type NitroEffectsPerformanceProfile,
} from '../../utils/nitroScratchCanvasLogic';
import type { NitroScratchSoundEngine } from '../../utils/nitroScratchAudio';
import { NitroCardsBrandLogo } from './NitroCardsBrandLogo';

export interface NitroScratchRevealCallbackResult {
  ok: boolean;
  offlineQueued?: boolean;
  cardRecord?: NitroScratchCardRecord;
  diagCode?: string;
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

export function NitroScratchModal({
  card,
  slotNumber,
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

  const timing = useMemo(() => resolveAirborneCardTiming(perf), [perf]);

  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCommitServerRevealRef = useRef(onCommitServerReveal);
  onCommitServerRevealRef.current = onCommitServerReveal;
  const soundEngineRef = useRef(soundEngine);
  soundEngineRef.current = soundEngine;
  const minSpinMsRef = useRef(timing.minSpinMs);
  minSpinMsRef.current = timing.minSpinMs;
  const settleFlipMsRef = useRef(timing.settleFlipMs);
  settleFlipMsRef.current = timing.settleFlipMs;

  const spinSoundPlayedRef = useRef(false);
  const inFlightRevealRef = useRef<{
    cardId: string;
    promise: Promise<NitroScratchRevealCallbackResult>;
  } | null>(null);
  const outcomeEffectsPlayedRef = useRef(Boolean(alreadyRevealedInitial));
  const particleRafRef = useRef<number | null>(null);
  const requestIdRef = useRef(`rev_${card.cardId}_${Date.now().toString(36)}`);

  const [minSpinElapsed, setMinSpinElapsed] = useState(
    Boolean(alreadyRevealedInitial)
  );
  const [settleCompleted, setSettleCompleted] = useState(
    Boolean(alreadyRevealedInitial)
  );
  const [confirmedRecord, setConfirmedRecord] =
    useState<NitroScratchCardRecord | null>(alreadyRevealedInitial);
  const [serverErrorAr, setServerErrorAr] = useState<string | null>(null);
  const [serverDiagCode, setServerDiagCode] = useState<string | null>(null);
  const [lossShakeActive, setLossShakeActive] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const mountedRef = useRef(true);
  const activeTimersRef = useRef<number[]>([]);

  const phase: AirborneCardPhase = resolveNextAirborneCardPhase({
    alreadyRevealedInitial: Boolean(alreadyRevealedInitial),
    hasConfirmedRecord: Boolean(confirmedRecord),
    hasServerError: Boolean(serverErrorAr),
    minSpinElapsed,
    settleCompleted,
  });

  // Lock background page scroll while modal is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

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

    const colors = ['#D4B274', '#F6E3B8', '#C084FC', '#C084FC', '#E2E8F0'];
    const cx = w / 2;
    const cy = h / 2;
    const particles: CelebrationParticle[] = Array.from(
      { length: perf.winParticleCount },
      (_, i) => {
        const angle =
          (Math.PI * 2 * i) / perf.winParticleCount + (Math.random() - 0.5) * 0.25;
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
        p.vy += 0.11;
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

  const clearActiveRevealTimers = useCallback(() => {
    for (const id of activeTimersRef.current) {
      window.clearTimeout(id);
    }
    activeTimersRef.current = [];
  }, []);

  const runServerRevealAttempt = useCallback(
    (isRetry: boolean) => {
      clearActiveRevealTimers();
      if (isRetry) {
        inFlightRevealRef.current = null;
        outcomeEffectsPlayedRef.current = false;
        setServerErrorAr(null);
        setServerDiagCode(null);
        setConfirmedRecord(null);
        setMinSpinElapsed(false);
        setSettleCompleted(false);
      }

      if (!spinSoundPlayedRef.current) {
        spinSoundPlayedRef.current = true;
        soundEngineRef.current.playCardSpin();
      }

      const spinTimer = window.setTimeout(() => {
        if (mountedRef.current) {
          setMinSpinElapsed(true);
        }
      }, minSpinMsRef.current);

      if (
        !inFlightRevealRef.current ||
        inFlightRevealRef.current.cardId !== card.cardId
      ) {
        inFlightRevealRef.current = {
          cardId: card.cardId,
          promise: onCommitServerRevealRef.current(
            card.cardId,
            requestIdRef.current
          ),
        };
      }

      const currentPromise = inFlightRevealRef.current.promise;
      const safetyTimeoutId = window.setTimeout(() => {
        if (!mountedRef.current || inFlightRevealRef.current?.promise !== currentPromise) {
          return;
        }
        setServerErrorAr(
          (prev) =>
            prev ??
            'استغرق تأكيد البطاقة وقتاً أطول من المعتاد. يرجى المحاولة مجدداً.'
        );
      }, 25000);
      activeTimersRef.current = [spinTimer, safetyTimeoutId];

      currentPromise
        .then((res) => {
          window.clearTimeout(safetyTimeoutId);
          if (!mountedRef.current || inFlightRevealRef.current?.promise !== currentPromise) {
            return;
          }
          if (!res.ok || !res.cardRecord) {
            setServerErrorAr(
              res.messageAr || 'تعذر تأكيد البطاقة حالياً. يرجى المحاولة مجدداً.'
            );
            setServerDiagCode(
              typeof res.diagCode === 'string' && res.diagCode.trim()
                ? res.diagCode.trim().slice(0, 32)
                : null
            );
            return;
          }
          setConfirmedRecord(res.cardRecord);
        })
        .catch(() => {
          window.clearTimeout(safetyTimeoutId);
          if (!mountedRef.current || inFlightRevealRef.current?.promise !== currentPromise) {
            return;
          }
          setServerErrorAr('تعذر تأكيد البطاقة حالياً. يرجى المحاولة مجدداً.');
        });
    },
    [card.cardId, clearActiveRevealTimers]
  );

  // Immediately launch airborne spin sound + single-flight authoritative server reveal on mount for hidden cards.
  // Strictly keyed by (alreadyRevealedInitial, card.cardId) and uses refs so parent round updates
  // (e.g. setActiveRound inside onCommitServerReveal) NEVER cancel the spin timer or discard the reveal result.
  useEffect(() => {
    mountedRef.current = true;
    if (!alreadyRevealedInitial) {
      runServerRevealAttempt(false);
    }
    return () => {
      mountedRef.current = false;
      clearActiveRevealTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alreadyRevealedInitial, card.cardId]);

  const handleRetryReveal = () => {
    runServerRevealAttempt(true);
  };

  // Advance SETTLING_REVEAL -> REVEALED right as the 3D flip lands on the front result face
  useEffect(() => {
    if (phase !== 'SETTLING_REVEAL') return;
    const settleTimer = window.setTimeout(() => {
      setSettleCompleted(true);
    }, settleFlipMsRef.current);
    return () => window.clearTimeout(settleTimer);
  }, [phase]);

  // Play outcome audio / celebration burst / gentle loss shake once the card lands on its result face
  useEffect(() => {
    if (phase !== 'REVEALED' || !confirmedRecord || outcomeEffectsPlayedRef.current) {
      return;
    }
    outcomeEffectsPlayedRef.current = true;

    if (confirmedRecord.isWinner) {
      soundEngineRef.current.playWinCelebration();
      launchWinParticles();
    } else {
      soundEngineRef.current.playLossReveal();
      if (!perf.reducedMotion) {
        setLossShakeActive(true);
        const shakeTimer = window.setTimeout(() => setLossShakeActive(false), 380);
        return () => window.clearTimeout(shakeTimer);
      }
    }
  }, [confirmedRecord, launchWinParticles, perf.reducedMotion, phase]);

  const handleCopyPrizeCode = async () => {
    const code = confirmedRecord?.prizeCode;
    if (!code) return;
    soundEngine.playCopyCode();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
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
    const revealedReady =
      confirmedRecord && (phase === 'REVEALED' || phase === 'SETTLING_REVEAL');
    onClose({
      cardId: card.cardId,
      revealedRecord: revealedReady ? confirmedRecord : null,
    });
  };

  const isAirborneSpinning = phase === 'AIRBORNE_SPIN';
  const isSettlingFlip = phase === 'SETTLING_REVEAL';
  const isResultLanded = phase === 'REVEALED';
  const showWinAura = isResultLanded && Boolean(confirmedRecord?.isWinner);

  const isDirectInspection = Boolean(alreadyRevealedInitial);
  const rotorStateClass = isDirectInspection
    ? 'nitro-airborne-state-direct'
    : phase === 'AIRBORNE_SPIN'
    ? 'nitro-airborne-state-spinning'
    : phase === 'SETTLING_REVEAL'
    ? 'nitro-airborne-state-settling'
    : phase === 'ERROR'
    ? 'nitro-airborne-state-error'
    : 'nitro-airborne-state-revealed';

  const rotorTimingVars = {
    '--nitro-spin-cycle': `${timing.spinCycleMs || 560}ms`,
    '--nitro-settle-duration': `${timing.settleFlipMs}ms`,
  } as CSSProperties;

  const modalContent = (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`كشف بطاقة نيترو رقم ${slotNumber}`}
      data-testid="nitro-scratch-modal"
      data-airborne-phase={phase}
      className={`fixed inset-0 z-[90] flex flex-col items-center justify-center nitro-safe-modal overflow-x-hidden overflow-y-auto bg-[#050213]/84 ${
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
      <div className="relative z-30 w-full max-w-[356px] flex items-center justify-between mb-7 sm:mb-8">
        <div className="text-right">
          <div className="text-xs font-black text-purple-200 tracking-wide">
            بطاقة نيترو #{slotNumber}
          </div>
          <div
            data-testid="nitro-airborne-status-text"
            className="text-[11px] text-slate-300"
          >
            {phase === 'AIRBORNE_SPIN'
              ? 'البطاقة تلتف في الهواء...'
              : phase === 'SETTLING_REVEAL'
              ? 'جاري إظهار النتيجة...'
              : phase === 'ERROR'
              ? 'تعذر تأكيد البطاقة حالياً'
              : confirmedRecord?.isWinner
              ? 'تم حفظ الجائزة في حسابك'
              : 'تم تسجيل نتيجة البطاقة'}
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

      {/* Main 3D Airborne Card Stage */}
      <div className="relative z-20 w-full max-w-[324px] sm:max-w-[344px] nitro-modal-card-enter">
        {/* Ambient Orbital Light Rings behind the floating card */}
        <svg
          aria-hidden="true"
          viewBox="0 0 420 420"
          className={`pointer-events-none absolute -inset-x-10 -inset-y-8 w-[calc(100%+5rem)] h-[calc(100%+4rem)] transition-opacity duration-500 ${
            isAirborneSpinning || isSettlingFlip ? 'opacity-85' : 'opacity-45'
          }`}
        >
          <defs>
            <linearGradient id="airborneOrbitGrad" x1="0%" y1="50%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#C084FC" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#C084FC" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#D4B274" stopOpacity="0.78" />
            </linearGradient>
          </defs>
          <ellipse
            cx="210"
            cy="210"
            rx="192"
            ry="118"
            transform="rotate(-16 210 210)"
            fill="none"
            stroke="url(#airborneOrbitGrad)"
            strokeWidth="2"
          />
          <ellipse
            cx="210"
            cy="210"
            rx="172"
            ry="98"
            transform="rotate(14 210 210)"
            fill="none"
            stroke="rgba(216, 180, 254, 0.34)"
            strokeWidth="1.2"
            strokeDasharray="8 6"
          />
        </svg>

        {/* Radiant Win Aura Bloom once landed on a winner */}
        {showWinAura && (
          <div
            aria-hidden="true"
            className="nitro-win-aura pointer-events-none absolute -inset-5 rounded-[34px] bg-[radial-gradient(circle,rgba(212,178,116,0.34)_0%,rgba(192,132,252,0.24)_45%,rgba(139,92,246,0.16)_72%,transparent_100%)] blur-xl"
          />
        )}

        {/* 3D Perspective Viewport */}
        <div
          className={`nitro-airborne-scene relative w-full ${
            lossShakeActive ? 'nitro-loss-shake' : ''
          }`}
        >
          <div
            data-testid="nitro-airborne-card-rotor"
            style={rotorTimingVars}
            className={`nitro-airborne-rotor aspect-[4/5] min-h-[368px] ${rotorStateClass}`}
          >
            {/* FACE A (rotateY 0deg): Luxury NITRO Collector Card Back (unmounted during direct inspection or once result landed/errored for Android WebView compositor safety) */}
            {!isDirectInspection && !isResultLanded && phase !== 'ERROR' && (
            <div
              className="nitro-airborne-face nitro-airborne-face-back nitro-card-shell absolute inset-0 z-10 rounded-[28px] p-4 flex flex-col justify-between overflow-hidden"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-5 top-0 h-[2px] bg-gradient-to-r from-[#C084FC]/85 via-white/75 to-[#D4B274]/75"
              />

              <svg
                aria-hidden="true"
                viewBox="0 0 280 350"
                className="pointer-events-none absolute inset-0 w-full h-full"
              >
                <defs>
                  <linearGradient id="modalBackRing" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#C084FC" />
                    <stop offset="50%" stopColor="#C084FC" />
                    <stop offset="100%" stopColor="#D4B274" />
                  </linearGradient>
                  <radialGradient id="modalBackHalo" cx="50%" cy="48%" r="48%">
                    <stop offset="0%" stopColor="#C084FC" stopOpacity="0.30" />
                    <stop offset="55%" stopColor="#7C3AED" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#070B14" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <rect
                  x="14"
                  y="14"
                  width="252"
                  height="322"
                  rx="20"
                  fill="none"
                  stroke="url(#modalBackRing)"
                  strokeOpacity="0.34"
                  strokeWidth="1.2"
                />
                <circle cx="140" cy="172" r="96" fill="url(#modalBackHalo)" />
                <polygon
                  points="140,86 214,172 140,258 66,172"
                  fill="rgba(11, 15, 36, 0.48)"
                  stroke="url(#modalBackRing)"
                  strokeOpacity="0.65"
                  strokeWidth="1.6"
                />
                <circle
                  cx="140"
                  cy="172"
                  r="52"
                  fill="rgba(7, 10, 26, 0.8)"
                  stroke="url(#modalBackRing)"
                  strokeWidth="1.8"
                />
                <circle
                  cx="140"
                  cy="172"
                  r="42"
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.18)"
                  strokeWidth="1.1"
                  strokeDasharray="6 5"
                />
                <polygon
                  points="146,142 118,176 138,176 130,204 162,168 142,168"
                  fill="#D8B4FE"
                  stroke="#FFFFFF"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
              </svg>

              {perf.enableShimmer && (
                <span
                  aria-hidden="true"
                  className="nitro-foil-sheen-sweep pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 opacity-35"
                />
              )}

              <div className="relative z-10 flex items-center justify-between">
                <NitroCardsBrandLogo size="modal" />
                <span className="text-xs font-mono font-bold text-[#D8B4FE] tabular-nums">
                  #{slotNumber}
                </span>
              </div>

              <div className="relative z-10 flex items-center justify-center pb-1">
                <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-950/65 border border-purple-300/40 text-xs font-extrabold text-purple-100">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-300" />
                  <span>جاري كشف البطاقة...</span>
                </span>
              </div>
            </div>
            )}

            {/* FACE B (rotateY 180deg, or direct front-facing when inspecting already-won card): Authoritative Server Result Face */}
            <div
              className={`nitro-airborne-face ${
                isDirectInspection || isResultLanded || phase === 'ERROR'
                  ? 'nitro-airborne-face-direct z-20 opacity-100 pointer-events-auto'
                  : 'nitro-airborne-face-result z-10'
              } nitro-card-shell absolute inset-0 rounded-[28px] p-4 flex flex-col justify-between overflow-hidden`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-5 top-0 h-[2px] ${
                  confirmedRecord?.isWinner
                    ? 'bg-gradient-to-r from-[#D4B274]/90 via-[#F6E3B8]/85 to-[#C084FC]/85'
                    : 'bg-gradient-to-r from-[#C084FC]/75 via-white/60 to-[#94A3B8]/65'
                }`}
              />

              {/* Result Card Header */}
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <NitroCardsBrandLogo size="modal" />
                  <span className="text-[11px] font-bold text-white/75">
                    · بطائق نيترو
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-purple-200/90 tabular-nums">
                  #{slotNumber}
                </span>
              </div>

              {/* Inner Result Display Stage */}
              <div className="relative z-10 my-auto flex flex-col items-center justify-center text-center px-2 py-3 select-none">
                {serverErrorAr ? (
                  <div className="w-full space-y-3 rounded-2xl bg-slate-950/65 border border-white/12 px-4 py-5">
                    <div className="w-11 h-11 rounded-xl bg-white/[0.07] border border-white/15 flex items-center justify-center mx-auto text-slate-200">
                      <Clock className="w-5 h-5" strokeWidth={1.85} />
                    </div>
                    <p className="text-xs sm:text-[13px] font-semibold text-slate-100 leading-relaxed">
                      {serverErrorAr}
                    </p>
                    {serverDiagCode && (
                      <p
                        dir="ltr"
                        className="text-[11px] font-mono text-slate-400 select-all"
                      >
                        {serverDiagCode}
                      </p>
                    )}
                  </div>
                ) : !confirmedRecord || isAirborneSpinning ? (
                  /* Iridescent Mystery Prism Surface shown cleanly if visible mid-spin */
                  <div className="w-full space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-purple-400/15 border border-purple-300/45 flex items-center justify-center mx-auto text-purple-200 shadow-[0_0_24px_rgba(192,132,252,0.3)]">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <div className="text-xs font-extrabold text-purple-100/90">
                      جاري تأكيد النتيجة من الخادم...
                    </div>
                  </div>
                ) : confirmedRecord.outcome === 'WIN' && confirmedRecord.prizeCode ? (
                  /* WIN WITH REAL DATABASE PRIZE CODE */
                  <div
                    data-testid="nitro-scratch-win-result"
                    className="w-full space-y-3"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300/60 shadow-[0_0_22px_rgba(251,191,36,0.45)] flex items-center justify-center mx-auto text-amber-300">
                      <Gift className="w-6 h-6" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-bold text-amber-200/90">
                        مبروك! ربحت جائزة نيترو
                      </div>
                      <div className="text-base font-black text-white">
                        {confirmedRecord.prizeProfile || 'كرت إنترنت مجاني'}
                      </div>
                    </div>
                    <div
                      dir="ltr"
                      data-testid="nitro-scratch-real-prize-code"
                      className="w-full rounded-xl bg-[#070517]/92 border border-purple-400/55 px-3 py-2.5 font-mono text-base sm:text-lg font-black tracking-widest text-purple-200 select-all shadow-[inset_0_0_16px_rgba(192,132,252,0.16)]"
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
                    className="w-full space-y-3"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-purple-400/18 border border-purple-300/55 shadow-[0_0_22px_rgba(192,132,252,0.4)] flex items-center justify-center mx-auto text-purple-200">
                      <Gift className="w-6 h-6" />
                    </div>
                    <div className="text-sm sm:text-base font-black text-white">
                      مبروك الفوز! ({confirmedRecord.prizeProfile || 'جائزة نيترو'})
                    </div>
                    <p className="text-xs font-bold text-purple-100/95 leading-relaxed bg-[#08051A]/80 border border-purple-400/35 rounded-xl p-3">
                      {confirmedRecord.statusMessageAr}
                    </p>
                  </div>
                ) : (
                  /* LOSS OUTCOME */
                  <div
                    data-testid="nitro-scratch-loss-result"
                    className="w-full space-y-2.5"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-purple-500/14 border border-[#C084FC]/35 flex items-center justify-center mx-auto text-[#D8B4FE]">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <div className="text-base sm:text-lg font-black text-white">
                      حظ أوفر في المرة القادمة
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      يمكنك إغلاق البطاقة لتتلاشى من المجموعة وتجربة بطاقة أخرى.
                    </p>
                  </div>
                )}
              </div>

              {/* Result Card Footer Action */}
              <div className="relative z-10 pt-1">
                {phase === 'ERROR' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="nitro-scratch-retry-btn"
                      onClick={handleRetryReveal}
                      className="flex-1 min-h-[44px] rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      إعادة المحاولة
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-slate-100 text-xs font-bold cursor-pointer transition-colors"
                    >
                      إغلاق
                    </button>
                  </div>
                ) : isResultLanded ? (
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full min-h-[44px] rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-extrabold cursor-pointer transition-colors"
                  >
                    العودة إلى بطائق نيترو
                  </button>
                ) : (
                  <div className="min-h-[44px] flex items-center justify-center text-[11px] font-bold text-purple-100/80">
                    جاري إظهار النتيجة...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Reactive Floating Ground Shadow beneath the airborne card */}
          <div
            aria-hidden="true"
            style={rotorTimingVars}
            className={`nitro-airborne-ground-shadow mx-auto mt-4 h-5 w-[72%] rounded-full blur-md ${
              isAirborneSpinning
                ? 'nitro-airborne-ground-shadow-spinning'
                : isSettlingFlip
                ? 'opacity-55 scale-x-90'
                : 'opacity-75 scale-x-100'
            }`}
          />
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
