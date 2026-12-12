import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Gauge,
  Play,
  RotateCcw,
  Square,
  Wifi,
} from 'lucide-react';
import {
  describeSpeedGaugeArc,
  formatMbpsDisplay,
  runRealSpeedTest,
  type SpeedTestProgress,
} from '../utils/speedTestEngine';

interface RealSpeedTestPanelProps {
  planName?: string;
  controlledState?: SpeedTestProgress;
  onControlledStartOrStop?: () => void;
  displayMode?: 'full' | 'gauge-only' | 'controls-only';
}

export const INITIAL_SPEED_TEST_STATE: SpeedTestProgress = {
  phase: 'idle',
  progressPercent: 0,
  liveMbps: 0,
  pingMs: null,
  jitterMs: null,
  downloadMbps: null,
  uploadMbps: null,
  samples: [],
  serverLabel: 'فحص الاتصال المباشر',
  quality: null,
};

function getPhaseLabel(phase: SpeedTestProgress['phase']): string {
  switch (phase) {
    case 'ping':
      return 'قياس الاستجابة...';
    case 'download':
      return 'فحص سرعة التحميل...';
    case 'upload':
      return 'فحص سرعة الرفع...';
    case 'complete':
      return 'اكتمل الفحص';
    case 'error':
      return 'تعذر إتمام الفحص';
    default:
      return 'جاهز للفحص';
  }
}

export function RealSpeedTestPanel({
  planName,
  controlledState,
  onControlledStartOrStop,
  displayMode = 'full',
}: RealSpeedTestPanelProps) {
  const [internalState, setInternalState] = useState<SpeedTestProgress>(
    INITIAL_SPEED_TEST_STATE
  );
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const state = controlledState ?? internalState;
  const isRunning =
    state.phase === 'ping' || state.phase === 'download' || state.phase === 'upload';

  async function handleInternalStartOrStop() {
    if (isRunning) {
      abortRef.current?.abort();
      abortRef.current = null;
      setInternalState((prev) => ({
        ...prev,
        phase: 'idle',
        progressPercent: 0,
      }));
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await runRealSpeedTest(controller.signal, (update) => {
        if (!controller.signal.aborted) {
          setInternalState(update);
        }
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setInternalState((prev) => ({
        ...prev,
        phase: 'error',
        errorMessage: 'تعذر الاتصال بخادم القياس، حاول مجدداً',
      }));
    }
  }

  const handleStartOrStop = onControlledStartOrStop ?? handleInternalStartOrStop;

  const displayedMbps =
    state.phase === 'complete'
      ? state.downloadMbps ?? 0
      : state.phase === 'upload'
        ? state.uploadMbps ?? state.liveMbps
        : state.phase === 'download'
          ? state.liveMbps
          : state.downloadMbps ?? 0;

  const gauge = describeSpeedGaugeArc(displayedMbps, 100);
  const maxSample = Math.max(1, ...(state.samples.length > 0 ? state.samples : [1]));

  const showGauge = displayMode === 'full' || displayMode === 'gauge-only';
  const showControls = displayMode === 'full' || displayMode === 'controls-only';

  return (
    <section
      className="rounded-[24px] bg-white/90 dark:bg-white/[0.04] backdrop-blur-xl border border-slate-200/90 dark:border-white/[0.08] shadow-[0_16px_38px_-18px_rgba(15,23,42,0.14)] dark:shadow-[0_18px_42px_-20px_rgba(0,0,0,0.85)] text-slate-900 dark:text-white p-4 sm:p-5 space-y-3.5 relative overflow-hidden flex flex-col justify-between"
      aria-label={
        displayMode === 'gauge-only'
          ? 'مقياس سرعة الاتصال المباشر'
          : 'فحص سرعة الإنترنت الحقيقي'
      }
      data-testid={
        displayMode === 'gauge-only' ? 'speed-display-gauge-card' : 'real-speed-test'
      }
      data-phase={state.phase}
    >
      {/* HUD Cockpit Top Bar */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
            <Gauge className="w-4 h-4 text-violet-600 dark:text-[#C084FC] shrink-0" />
            <span>
              {displayMode === 'gauge-only'
                ? 'سرعة الاتصال والفحص'
                : displayMode === 'controls-only'
                  ? 'أداة ونتائج فحص السرعة'
                  : 'فحص سرعة الإنترنت'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#9CA8C7] mt-0.5 truncate">
            <span>{state.serverLabel}</span>
            {planName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate text-violet-700 dark:text-[#C4B5FD]">
                  {planName}
                </span>
              </>
            )}
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-bold whitespace-nowrap shrink-0 ${
            isRunning
              ? 'bg-violet-500/15 dark:bg-[#7C3AED]/25 border-violet-500/45 dark:border-[#C084FC]/60 text-violet-800 dark:text-[#F3E8FF] shadow-[0_0_12px_rgba(124,58,237,0.22)] dark:shadow-[0_0_14px_rgba(168,85,247,0.45)]'
              : state.phase === 'complete'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/18 border-emerald-500/40 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                : state.phase === 'error'
                  ? 'bg-rose-500/12 dark:bg-rose-500/18 border-rose-500/40 dark:border-rose-400/50 text-rose-700 dark:text-rose-300'
                  : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isRunning
                ? 'bg-fuchsia-500 dark:bg-[#E879F9] animate-pulse'
                : state.phase === 'complete'
                  ? 'bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_6px_#34d399]'
                  : state.phase === 'error'
                    ? 'bg-rose-500 dark:bg-rose-400'
                    : 'bg-slate-400 dark:bg-[#64748B]'
            }`}
          />
          <span>{getPhaseLabel(state.phase)}</span>
        </span>
      </div>

      {/* Digital HUD Speedometer Arc */}
      {showGauge && (
        <div className="relative flex flex-col items-center justify-center pt-1">
          <svg
            viewBox="0 0 240 165"
            className="w-full max-w-[240px] h-auto overflow-visible"
            role="img"
            aria-label={`مقياس السرعة: ${formatMbpsDisplay(displayedMbps)} ميجابت في الثانية`}
          >
            <defs>
              <linearGradient
                id={`speedArcDownloadGrad-${displayMode}`}
                x1="0%"
                y1="100%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#6366F1" />
                <stop offset="52%" stopColor="#8B5CF6" />
                <stop offset="100%" stopColor="#E879F9" />
              </linearGradient>
              <linearGradient
                id={`speedArcUploadGrad-${displayMode}`}
                x1="0%"
                y1="100%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#8B5CF6" />
              </linearGradient>
              <filter
                id={`speedHudNeonGlow-${displayMode}`}
                x="-25%"
                y="-25%"
                width="150%"
                height="150%"
              >
                <feGaussianBlur stdDeviation="2.6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <path
              d={gauge.trackPath}
              fill="none"
              stroke="var(--hud-gauge-track-strong)"
              strokeWidth="11"
              strokeLinecap="round"
            />

            <path
              d={gauge.trackPath}
              fill="none"
              stroke={
                state.phase === 'upload'
                  ? `url(#speedArcUploadGrad-${displayMode})`
                  : `url(#speedArcDownloadGrad-${displayMode})`
              }
              strokeWidth="11"
              strokeLinecap="round"
              filter={`url(#speedHudNeonGlow-${displayMode})`}
              strokeDasharray={gauge.arcLength}
              strokeDashoffset={gauge.dashOffset}
              className="transition-[stroke-dashoffset] duration-200 ease-out"
            />

            {gauge.ticks.map((tick) => (
              <g key={tick.value}>
                <line
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke="var(--hud-gauge-tick)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <text
                  x={tick.labelX}
                  y={tick.labelY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="fill-slate-500 dark:fill-[#9CA8C7] text-[8.5px] font-mono font-bold"
                >
                  {tick.value}
                </text>
              </g>
            ))}

            {displayedMbps > 0 && (
              <g>
                <circle
                  cx={gauge.tipX}
                  cy={gauge.tipY}
                  r="8.5"
                  fill={state.phase === 'upload' ? '#3B82F6' : '#A855F7'}
                  fillOpacity="0.28"
                />
                <circle
                  cx={gauge.tipX}
                  cy={gauge.tipY}
                  r="4.2"
                  fill={state.phase === 'upload' ? '#60A5FA' : '#C084FC'}
                  stroke="var(--hud-dot-stroke)"
                  strokeWidth="1.6"
                />
              </g>
            )}
          </svg>

          <div className="absolute inset-x-0 top-[64px] flex flex-col items-center text-center pointer-events-none">
            <div
              dir="ltr"
              data-testid={displayMode === 'gauge-only' ? 'speed-gauge-mbps' : 'speed-live-mbps'}
              className="text-[30px] font-black font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none drop-shadow-[0_2px_10px_rgba(124,58,237,0.18)] dark:drop-shadow-[0_0_18px_rgba(168,85,247,0.65)]"
            >
              {state.phase === 'idle' && state.downloadMbps === null
                ? '0.0'
                : formatMbpsDisplay(displayedMbps)}
            </div>
            <div className="text-[11px] font-mono font-bold text-blue-700 dark:text-[#93C5FD] mt-1">
              Mbps
            </div>
            {state.quality && state.phase === 'complete' && (
              <div className="mt-1 px-2.5 py-0.5 rounded-full bg-emerald-500/12 dark:bg-emerald-500/18 border border-emerald-500/40 dark:border-emerald-400/45 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                {state.quality.label}
              </div>
            )}
          </div>

          {/* Neon Equalizer Waveform Strip */}
          <div
            className="w-full h-7 flex items-end justify-center gap-1 px-2 mt-1"
            aria-hidden="true"
          >
            {Array.from({ length: 18 }).map((_, idx) => {
              const sampleVal = state.samples[idx];
              const heightPct =
                sampleVal !== undefined
                  ? Math.max(18, Math.min(100, Math.round((sampleVal / maxSample) * 100)))
                  : isRunning
                    ? 18
                    : 12;
              return (
                <span
                  key={idx}
                  className={`flex-1 max-w-[10px] rounded-t-sm transition-all duration-150 ${
                    sampleVal !== undefined
                      ? state.phase === 'upload'
                        ? 'bg-[#3B82F6] dark:bg-[#60A5FA] shadow-[0_0_8px_rgba(59,130,246,0.45)] dark:shadow-[0_0_8px_rgba(96,165,250,0.65)]'
                        : 'bg-gradient-to-t from-[#7C3AED] to-[#E879F9] shadow-[0_0_8px_rgba(124,58,237,0.45)] dark:shadow-[0_0_8px_rgba(168,85,247,0.65)]'
                      : 'bg-slate-200 dark:bg-white/10'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>

          {displayMode === 'gauge-only' && (
            <div className="w-full pt-3 mt-3 border-t border-slate-200/80 dark:border-white/[0.08] grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.025] border border-slate-200/80 dark:border-white/[0.06] py-2 px-2">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  السرعة المحددة
                </div>
                <div className="text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD] truncate mt-0.5">
                  {planName || 'الافتراضية'}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.025] border border-slate-200/80 dark:border-white/[0.06] py-2 px-2">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  الاستجابة (Ping)
                </div>
                <div
                  dir="ltr"
                  className="text-xs font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5"
                >
                  {state.pingMs !== null ? `${state.pingMs} ms` : '--'}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {showControls && (
        <>
          {isRunning && (
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#E879F9] via-[#A855F7] to-[#60A5FA] shadow-[0_0_10px_rgba(168,85,247,0.55)] transition-all duration-200"
                style={{ width: `${state.progressPercent}%` }}
              />
            </div>
          )}

          {state.errorMessage && (
            <div className="text-xs font-bold text-rose-700 dark:text-rose-300 text-center bg-rose-500/12 dark:bg-rose-500/15 border border-rose-500/35 rounded-xl py-2 px-3">
              {state.errorMessage}
            </div>
          )}

          {/* Telemetry Metrics Strip */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl bg-slate-50/90 dark:bg-white/[0.03] backdrop-blur-md border border-slate-200/80 dark:border-white/[0.08] py-2.5 px-1.5">
              <div className="inline-flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                <ArrowDownToLine className="w-3 h-3 text-blue-600 dark:text-[#60A5FA]" />
                <span>التحميل</span>
              </div>
              <div
                dir="ltr"
                data-testid="speed-download-val"
                className="text-xs sm:text-sm font-black font-mono text-blue-700 dark:text-[#93C5FD] tabular-nums mt-0.5"
              >
                {state.downloadMbps !== null
                  ? `${formatMbpsDisplay(state.downloadMbps)} Mbps`
                  : '--'}
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50/90 dark:bg-white/[0.03] backdrop-blur-md border border-slate-200/80 dark:border-white/[0.08] py-2.5 px-1.5">
              <div className="inline-flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                <ArrowUpFromLine className="w-3 h-3 text-violet-600 dark:text-[#C084FC]" />
                <span>الرفع</span>
              </div>
              <div
                dir="ltr"
                data-testid="speed-upload-val"
                className="text-xs sm:text-sm font-black font-mono text-violet-700 dark:text-[#E9D5FF] tabular-nums mt-0.5"
              >
                {state.uploadMbps !== null
                  ? `${formatMbpsDisplay(state.uploadMbps)} Mbps`
                  : '--'}
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50/90 dark:bg-white/[0.03] backdrop-blur-md border border-slate-200/80 dark:border-white/[0.08] py-2.5 px-1.5">
              <div className="inline-flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                <Wifi className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>الاستجابة</span>
              </div>
              <div
                dir="ltr"
                data-testid="speed-ping-val"
                className="text-xs sm:text-sm font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5"
              >
                {state.pingMs !== null ? `${state.pingMs} ms` : '--'}
              </div>
              {state.jitterMs !== null && (
                <div className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                  تذبذب {Math.round(state.jitterMs)} ms
                </div>
              )}
            </div>
          </div>

          {/* Speed Test Action Button (Start / Retest / Stop) */}
          <button
            type="button"
            onClick={handleStartOrStop}
            data-testid="speed-test-trigger"
            className={`w-full min-h-[48px] rounded-2xl font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-all ${
              isRunning
                ? 'hud-cta-danger text-rose-700 dark:text-rose-200'
                : 'hud-cta-primary'
            }`}
          >
            {isRunning ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>إيقاف الفحص</span>
              </>
            ) : state.phase === 'complete' ? (
              <>
                <RotateCcw className="w-4 h-4" />
                <span>إعادة الفحص</span>
              </>
            ) : (
              <>
                {state.phase === 'error' ? (
                  <Activity className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                <span>بدء فحص السرعة</span>
              </>
            )}
          </button>
        </>
      )}
    </section>
  );
}
