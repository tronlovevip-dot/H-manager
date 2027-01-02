import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ImagePlus,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../../types/nitroFeatures';
import {
  blobToDataUrl,
  compressSupportImageFile,
  evaluateRecordingByteBudget,
  formatAudioDuration,
  normalizeAudioDataUrlMime,
  pickSupportedAudioRecorderMimeType,
  RECOMMENDED_MAX_RECORD_SECONDS,
  type SupportMediaAttachment,
  validateSupportMediaAttachment,
} from '../../utils/supportMediaLogic';
import {
  computeSeekTimeFromClientX,
  createPlayableAudioSource,
  createSingleActiveAudioCoordinator,
  DEFAULT_RECORDING_VISUALIZER_BARS,
  DEFAULT_VOICE_WAVEFORM_BARS,
  extractPeaksFromAudioSamples,
  formatPlaybackRateLabel,
  generateDeterministicWaveformPeaks,
  generateIdleRecordingBars,
  getNextPlaybackRate,
  isWaveformBarPlayed,
  resolveSafeAudioDuration,
  sampleAnalyserLevelsToBars,
  type VoicePlaybackRate,
} from '../../utils/voicePlayerLogic';

const globalVoiceAudioCoordinator = createSingleActiveAudioCoordinator();
const decodedWaveformCache = new Map<string, number[]>();

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function createAudioContextSafe(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

interface LuxuryVoiceAudioPlayerProps {
  audioId: string;
  src: string;
  fallbackDurationSeconds?: number | null;
  showHeader?: boolean;
  compact?: boolean;
  testId?: string;
}

function LuxuryVoiceAudioPlayer({
  audioId,
  src,
  fallbackDurationSeconds,
  showHeader = true,
  compact = false,
  testId,
}: LuxuryVoiceAudioPlayerProps) {
  const instanceId = useId();
  const coordinatorKey = `${audioId}_${instanceId}`;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformTrackRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  // Blob Object URL + raw decoded bytes (avoids Android WebView data: URI failures)
  const playableSource = useMemo(() => createPlayableAudioSource(src), [src]);
  const rawBytesRef = useRef<Uint8Array | null>(playableSource.bytes);
  rawBytesRef.current = playableSource.bytes;

  // Web Audio API fallback engine refs (used seamlessly if native <audio> rejects playback)
  const webAudioCtxRef = useRef<AudioContext | null>(null);
  const webAudioBufferRef = useRef<AudioBuffer | null>(null);
  const webAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const webAudioGainRef = useRef<GainNode | null>(null);
  const webAudioRafRef = useRef<number | null>(null);
  const webAudioStartCtxTimeRef = useRef<number>(0);
  const webAudioOffsetSecRef = useRef<number>(0);
  const usingWebAudioRef = useRef<boolean>(false);

  const barCount = compact ? 24 : DEFAULT_VOICE_WAVEFORM_BARS;
  const fallbackPeaks = useMemo(
    () => generateDeterministicWaveformPeaks(`${audioId}:${src.slice(0, 96)}`, barCount),
    [audioId, src, barCount]
  );

  const [peaks, setPeaks] = useState<number[]>(() => {
    const cached = decodedWaveformCache.get(`${src}:${barCount}`);
    return cached ?? fallbackPeaks;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(() =>
    resolveSafeAudioDuration(0, fallbackDurationSeconds)
  );
  const [playbackRate, setPlaybackRate] = useState<VoicePlaybackRate>(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const playbackRateRef = useRef<VoicePlaybackRate>(playbackRate);
  playbackRateRef.current = playbackRate;
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;

  const stopWebAudioPlayback = useCallback((resetOffset: boolean) => {
    if (webAudioRafRef.current !== null) {
      window.cancelAnimationFrame(webAudioRafRef.current);
      webAudioRafRef.current = null;
    }
    const activeNode = webAudioSourceRef.current;
    if (activeNode) {
      activeNode.onended = null;
      try {
        activeNode.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        activeNode.disconnect();
      } catch {
        // Ignore disconnect error
      }
      webAudioSourceRef.current = null;
    }
    if (resetOffset) {
      webAudioOffsetSecRef.current = 0;
    }
    usingWebAudioRef.current = false;
  }, []);

  // Revoke previous Blob Object URL & reset Web Audio buffer when source changes or unmounts
  useEffect(() => {
    webAudioBufferRef.current = null;
    setPlaybackError(null);
    setCurrentTime(0);
    setIsPlaying(false);
    stopWebAudioPlayback(true);
    return () => {
      stopWebAudioPlayback(true);
      playableSource.revoke();
      if (webAudioCtxRef.current && webAudioCtxRef.current.state !== 'closed') {
        void webAudioCtxRef.current.close().catch(() => undefined);
        webAudioCtxRef.current = null;
      }
    };
  }, [playableSource, stopWebAudioPlayback]);

  // Extract real PCM waveform peaks directly from decoded bytes (works offline & in Android WebView)
  useEffect(() => {
    const cacheKey = `${src}:${barCount}`;
    const cached = decodedWaveformCache.get(cacheKey);
    if (cached) {
      setPeaks(cached);
      return;
    }
    setPeaks(fallbackPeaks);

    if (!src) return;
    let cancelled = false;
    let decodeCtx: AudioContext | null = null;

    void (async () => {
      try {
        let arrayBuffer: ArrayBuffer | null = null;
        if (playableSource.bytes && playableSource.bytes.byteLength > 0) {
          const copy = new Uint8Array(playableSource.bytes.byteLength);
          copy.set(playableSource.bytes);
          arrayBuffer = copy.buffer;
        } else if (typeof fetch !== 'undefined') {
          const res = await fetch(playableSource.url);
          if (!res.ok || cancelled) return;
          arrayBuffer = await res.arrayBuffer();
        }
        if (cancelled || !arrayBuffer || arrayBuffer.byteLength === 0) return;

        decodeCtx = createAudioContextSafe();
        if (!decodeCtx) return;

        const audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
        if (cancelled) return;

        const channelData = audioBuffer.getChannelData(0);
        const extracted = extractPeaksFromAudioSamples(channelData, barCount);
        decodedWaveformCache.set(cacheKey, extracted);
        setPeaks(extracted);

        if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
          setDuration((prev) => (prev > 0 ? prev : audioBuffer.duration));
        }
      } catch {
        // Gracefully retain deterministic waveform fallback
      } finally {
        if (decodeCtx && decodeCtx.state !== 'closed') {
          void decodeCtx.close().catch(() => undefined);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (decodeCtx && decodeCtx.state !== 'closed') {
        void decodeCtx.close().catch(() => undefined);
      }
    };
  }, [src, playableSource, barCount, fallbackPeaks]);

  // Register with single-active coordinator so only one voice message plays at a time
  useEffect(() => {
    return globalVoiceAudioCoordinator.register(coordinatorKey, () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        el.pause();
      }
      if (usingWebAudioRef.current && webAudioCtxRef.current) {
        const elapsed =
          (webAudioCtxRef.current.currentTime - webAudioStartCtxTimeRef.current) *
          playbackRateRef.current;
        webAudioOffsetSecRef.current = Math.max(0, webAudioOffsetSecRef.current + elapsed);
        stopWebAudioPlayback(false);
      }
      setIsPlaying(false);
    });
  }, [coordinatorKey, stopWebAudioPlayback]);

  // Keep both HTML5 <audio> and active Web Audio fallback synchronized on rate & mute changes
  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.playbackRate = playbackRate;
      el.muted = isMuted;
    }
    if (usingWebAudioRef.current && webAudioSourceRef.current && webAudioCtxRef.current) {
      const nowCtx = webAudioCtxRef.current.currentTime;
      // Preserve position smoothly when changing playbackRate mid-stream
      webAudioOffsetSecRef.current = Math.max(
        0,
        webAudioOffsetSecRef.current +
          (nowCtx - webAudioStartCtxTimeRef.current) *
            webAudioSourceRef.current.playbackRate.value
      );
      webAudioStartCtxTimeRef.current = nowCtx;
      webAudioSourceRef.current.playbackRate.value = playbackRate;
    }
    if (webAudioGainRef.current) {
      webAudioGainRef.current.gain.value = isMuted ? 0 : 1;
    }
  }, [playbackRate, isMuted]);

  const effectiveDuration = resolveSafeAudioDuration(duration, fallbackDurationSeconds);
  const progressRatio =
    effectiveDuration > 0 ? Math.max(0, Math.min(1, currentTime / effectiveDuration)) : 0;

  const startWebAudioFromOffset = useCallback(
    async (startSec: number): Promise<boolean> => {
      try {
        let ctx = webAudioCtxRef.current;
        if (!ctx || ctx.state === 'closed') {
          ctx = createAudioContextSafe();
          webAudioCtxRef.current = ctx;
        }
        if (!ctx) return false;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        let audioBuffer = webAudioBufferRef.current;
        if (!audioBuffer) {
          let rawBuf: ArrayBuffer | null = null;
          if (rawBytesRef.current && rawBytesRef.current.byteLength > 0) {
            const copy = new Uint8Array(rawBytesRef.current.byteLength);
            copy.set(rawBytesRef.current);
            rawBuf = copy.buffer;
          } else if (typeof fetch !== 'undefined') {
            const res = await fetch(playableSource.url);
            if (res.ok) {
              rawBuf = await res.arrayBuffer();
            }
          }
          if (!rawBuf || rawBuf.byteLength === 0) return false;
          audioBuffer = await ctx.decodeAudioData(rawBuf.slice(0));
          webAudioBufferRef.current = audioBuffer;
          if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
            setDuration(audioBuffer.duration);
          }
        }

        stopWebAudioPlayback(false);

        const safeOffset =
          startSec >= audioBuffer.duration - 0.08 ? 0 : Math.max(0, startSec);
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.playbackRate.value = playbackRateRef.current;

        const gainNode = ctx.createGain();
        gainNode.gain.value = isMutedRef.current ? 0 : 1;
        source.connect(gainNode);
        gainNode.connect(ctx.destination);

        webAudioSourceRef.current = source;
        webAudioGainRef.current = gainNode;
        webAudioOffsetSecRef.current = safeOffset;
        webAudioStartCtxTimeRef.current = ctx.currentTime;
        usingWebAudioRef.current = true;

        source.onended = () => {
          if (webAudioSourceRef.current !== source) return;
          stopWebAudioPlayback(true);
          setIsPlaying(false);
          setCurrentTime(0);
          globalVoiceAudioCoordinator.release(coordinatorKey);
        };

        source.start(0, safeOffset);
        setIsPlaying(true);
        setPlaybackError(null);

        const trackDuration = audioBuffer.duration;
        const tick = () => {
          if (!usingWebAudioRef.current || !webAudioCtxRef.current) return;
          const elapsed =
            (webAudioCtxRef.current.currentTime - webAudioStartCtxTimeRef.current) *
            playbackRateRef.current;
          const pos = Math.min(trackDuration, webAudioOffsetSecRef.current + elapsed);
          if (!scrubbingRef.current) {
            setCurrentTime(pos);
          }
          webAudioRafRef.current = window.requestAnimationFrame(tick);
        };
        webAudioRafRef.current = window.requestAnimationFrame(tick);
        return true;
      } catch {
        stopWebAudioPlayback(false);
        return false;
      }
    },
    [coordinatorKey, playableSource.url, stopWebAudioPlayback]
  );

  const togglePlay = useCallback(() => {
    setPlaybackError(null);

    // Pause active Web Audio fallback playback if running
    if (usingWebAudioRef.current && webAudioCtxRef.current) {
      const elapsed =
        (webAudioCtxRef.current.currentTime - webAudioStartCtxTimeRef.current) *
        playbackRateRef.current;
      const pausedAt = Math.max(0, webAudioOffsetSecRef.current + elapsed);
      stopWebAudioPlayback(false);
      webAudioOffsetSecRef.current = pausedAt;
      setCurrentTime(pausedAt);
      globalVoiceAudioCoordinator.release(coordinatorKey);
      setIsPlaying(false);
      return;
    }

    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
      globalVoiceAudioCoordinator.release(coordinatorKey);
      setIsPlaying(false);
      return;
    }

    globalVoiceAudioCoordinator.claim(coordinatorKey);

    const runFallback = () => {
      const resumeOffset =
        webAudioOffsetSecRef.current > 0 ? webAudioOffsetSecRef.current : currentTime;
      void startWebAudioFromOffset(resumeOffset).then((ok) => {
        if (!ok) {
          globalVoiceAudioCoordinator.release(coordinatorKey);
          setIsPlaying(false);
          setPlaybackError('تعذر تشغيل التسجيل الصوتي');
        }
      });
    };

    if (!el) {
      runFallback();
      return;
    }

    try {
      if (el.ended || (effectiveDuration > 0 && el.currentTime >= effectiveDuration - 0.08)) {
        el.currentTime = 0;
        setCurrentTime(0);
      }
      el.playbackRate = playbackRate;
      el.muted = isMuted;
      if (el.error || el.readyState === 0) {
        el.load();
      }
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setIsPlaying(true);
            setPlaybackError(null);
          })
          .catch(() => {
            // Retry once after explicit reload if element hadn't finished buffering metadata
            if (el.readyState < 2) {
              try {
                el.load();
              } catch {
                // Ignore load errors
              }
              const retryPromise = el.play();
              if (retryPromise && typeof retryPromise.then === 'function') {
                retryPromise
                  .then(() => {
                    setIsPlaying(true);
                    setPlaybackError(null);
                  })
                  .catch(() => {
                    runFallback();
                  });
                return;
              }
            }
            runFallback();
          });
      } else {
        setIsPlaying(true);
      }
    } catch {
      runFallback();
    }
  }, [
    coordinatorKey,
    currentTime,
    effectiveDuration,
    isMuted,
    playbackRate,
    startWebAudioFromOffset,
    stopWebAudioPlayback,
  ]);

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const track = waveformTrackRef.current;
      const el = audioRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const targetDuration = resolveSafeAudioDuration(
        el ? el.duration : 0,
        effectiveDuration
      );
      if (targetDuration <= 0) return;
      const nextTime = computeSeekTimeFromClientX(
        clientX,
        rect.left,
        rect.width,
        targetDuration
      );
      if (usingWebAudioRef.current) {
        webAudioOffsetSecRef.current = nextTime;
        setCurrentTime(nextTime);
        void startWebAudioFromOffset(nextTime);
        return;
      }
      if (el) {
        try {
          el.currentTime = nextTime;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
      webAudioOffsetSecRef.current = nextTime;
      setCurrentTime(nextTime);
    },
    [effectiveDuration, startWebAudioFromOffset]
  );

  const handleTrackPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture quirks
    }
    seekFromClientX(e.clientX);
  };

  const handleTrackPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    seekFromClientX(e.clientX);
  };

  const handleTrackPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer release quirks
    }
  };

  const handleTrackKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (effectiveDuration <= 0) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      next = Math.min(effectiveDuration, currentTime + 2);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      next = Math.max(0, currentTime - 2);
    }
    if (next === null) return;
    if (usingWebAudioRef.current) {
      webAudioOffsetSecRef.current = next;
      setCurrentTime(next);
      void startWebAudioFromOffset(next);
      return;
    }
    if (el) {
      try {
        el.currentTime = next;
      } catch {
        // Ignore seek errors
      }
    }
    webAudioOffsetSecRef.current = next;
    setCurrentTime(next);
  };

  const handleCycleSpeed = () => {
    setPlaybackRate((prev) => getNextPlaybackRate(prev));
  };

  const handleToggleMute = () => {
    setIsMuted((prev) => !prev);
  };

  return (
    <div
      data-testid={testId}
      className={`flex flex-col gap-1.5 ${
        compact ? 'min-w-0 flex-1' : 'min-w-[238px] max-w-[295px] w-full'
      }`}
    >
      {showHeader && (
        <div className="flex items-center justify-between gap-2 px-1 text-[10.5px] font-bold text-[#334155] dark:text-slate-200/90">
          <div className="inline-flex items-center gap-1.5 min-w-0">
            <Mic className="w-3 h-3 text-[#7C3AED] dark:text-[#C4B5FD] shrink-0" strokeWidth={2} />
            <span>رسالة صوتية</span>
            {effectiveDuration > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                  •
                </span>
                <span className="font-mono text-[10.5px] font-bold text-[#475569] dark:text-slate-300/90 tabular-nums">
                  {formatAudioDuration(effectiveDuration)}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Visually hidden native audio element backed by Blob Object URL (no display:none so WebView loads reliably) */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        src={playableSource.url}
        className="sr-only"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const resolved = resolveSafeAudioDuration(el.duration, fallbackDurationSeconds);
          if (resolved > 0) setDuration(resolved);
        }}
        onDurationChange={(e) => {
          const el = e.currentTarget;
          const resolved = resolveSafeAudioDuration(el.duration, fallbackDurationSeconds);
          if (resolved > 0) setDuration(resolved);
        }}
        onTimeUpdate={(e) => {
          if (!scrubbingRef.current && !usingWebAudioRef.current) {
            setCurrentTime(e.currentTarget.currentTime || 0);
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
          setPlaybackError(null);
        }}
        onPause={() => {
          if (!usingWebAudioRef.current) {
            setIsPlaying(false);
            globalVoiceAudioCoordinator.release(coordinatorKey);
          }
        }}
        onEnded={() => {
          if (!usingWebAudioRef.current) {
            setIsPlaying(false);
            setCurrentTime(0);
            globalVoiceAudioCoordinator.release(coordinatorKey);
          }
        }}
      />

      {/* Recessed Ceramic / Matte Obsidian Audio Capsule */}
      <div
        dir="ltr"
        className={`relative flex items-center rounded-2xl glass-tier-1 glass-specular-edge bg-none! bg-[#E6ECF4]! dark:bg-[#151822]! border-white/75! dark:border-white/[0.06]! shadow-[inset_3px_3px_6px_rgba(163,177,198,0.48),inset_-3px_-3px_6px_rgba(255,255,255,0.92)]! dark:shadow-[inset_3px_3px_7px_rgba(5,7,13,0.82),inset_-2px_-2px_5px_rgba(48,54,74,0.22)]! ${
          compact ? 'gap-1.5 px-2 py-1.5' : 'gap-2 px-2.5 py-2'
        }`}
      >
        {/* Sculpted Royal-Violet Play/Pause Button */}
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'إيقاف مؤقت للرسالة الصوتية' : 'تشغيل الرسالة الصوتية'}
          data-testid={testId ? `${testId}-play-btn` : undefined}
          className={`relative shrink-0 rounded-full p-[1.5px] bg-gradient-to-br from-[#A78BFA] via-[#7C3AED] to-[#5B21B6] dark:from-[#C084FC] dark:via-[#8B5CF6] dark:to-[#6D28D9] transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 ${
            compact ? 'w-8 h-8' : 'w-9 h-9'
          } ${
            isPlaying
              ? 'shadow-[0_4px_14px_-2px_rgba(109,40,217,0.52)] dark:shadow-[0_0_18px_rgba(192,132,252,0.50)]'
              : 'shadow-[0_4px_12px_-3px_rgba(109,40,217,0.40)] dark:shadow-[0_4px_14px_-4px_rgba(192,132,252,0.32)]'
          }`}
        >
          <span className="w-full h-full rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] dark:from-[#2A2248] dark:to-[#181529] flex items-center justify-center text-white">
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-white text-white" strokeWidth={1.8} />
            ) : (
              <Play
                className="w-3.5 h-3.5 fill-white text-white translate-x-[1px]"
                strokeWidth={1.8}
              />
            )}
          </span>
        </button>

        {/* Current Playback Time */}
        <span
          data-testid={testId ? `${testId}-time` : undefined}
          className="text-xs font-semibold text-[#1E2433] dark:text-slate-200 tabular-nums shrink-0 min-w-[30px] text-center select-none"
        >
          {formatAudioDuration(currentTime)}
        </span>

        {/* Interactive Seekable Waveform Progress Bar */}
        <div
          ref={waveformTrackRef}
          role="slider"
          tabIndex={0}
          aria-label="شريط تقدم الرسالة الصوتية"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, Math.round(effectiveDuration))}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatAudioDuration(currentTime)} من ${formatAudioDuration(effectiveDuration)}`}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          onKeyDown={handleTrackKeyDown}
          className={`relative flex-1 h-8 flex items-center justify-between gap-[2px] cursor-pointer touch-none select-none px-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500/60 rounded-lg overflow-hidden ${
            compact ? 'min-w-[44px]' : 'min-w-[68px]'
          }`}
        >
          {peaks.map((peak, idx) => {
            const played = isWaveformBarPlayed(idx, peaks.length, progressRatio);
            const barHeightPx = Math.max(4, Math.round(peak * 24));
            return (
              <span
                key={idx}
                aria-hidden="true"
                style={{ height: `${barHeightPx}px` }}
                className={`w-[2.5px] shrink-0 rounded-full transition-colors duration-150 ${
                  played
                    ? 'bg-gradient-to-t from-[#6D28D9] via-[#7C3AED] to-[#A78BFA] dark:from-[#7C3AED] dark:via-[#A855F7] dark:to-[#C084FC]'
                    : 'bg-[#94A3B8]/65 dark:bg-white/24'
                }`}
              />
            );
          })}
        </div>

        {/* Speed Toggle Pill (1x -> 1.5x -> 2x) */}
        <button
          type="button"
          onClick={handleCycleSpeed}
          aria-label={`سرعة التشغيل ${formatPlaybackRateLabel(playbackRate)}`}
          data-testid={testId ? `${testId}-speed-btn` : undefined}
          className="shrink-0 min-w-[34px] h-6 px-1.5 rounded-full bg-[#EEF2F8] hover:bg-white dark:bg-[#232736] dark:hover:bg-[#2B3042] border border-white/85 dark:border-white/10 shadow-[2px_2px_5px_rgba(163,177,198,0.40),-2px_-2px_5px_rgba(255,255,255,0.88)] dark:shadow-none text-[11px] font-bold text-[#1E2433] dark:text-slate-200 tabular-nums inline-flex items-center justify-center cursor-pointer transition-colors"
        >
          {formatPlaybackRateLabel(playbackRate)}
        </button>

        {/* Refined Thin-Stroke Mute/Volume Toggle */}
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
          data-testid={testId ? `${testId}-mute-btn` : undefined}
          className="shrink-0 w-7 h-7 rounded-full hover:bg-white/75 dark:hover:bg-white/[0.10] text-[#475569] hover:text-[#1E2433] dark:text-slate-300 dark:hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
        >
          {isMuted ? (
            <VolumeX className="w-4 h-4 text-rose-600 dark:text-rose-300" strokeWidth={1.8} />
          ) : (
            <Volume2 className="w-4 h-4" strokeWidth={1.8} />
          )}
        </button>
      </div>

      {playbackError && (
        <span
          role="alert"
          className="px-1 text-[10px] font-semibold text-rose-600 dark:text-rose-300"
        >
          {playbackError}
        </span>
      )}
    </div>
  );
}

interface LuxuryVoiceRecordingBarProps {
  stream: MediaStream | null;
  recordSeconds: number;
  recordedBytes: number;
  onCancel: () => void;
  onAttach: () => void;
}

function LuxuryVoiceRecordingBar({
  stream,
  recordSeconds,
  recordedBytes,
  onCancel,
  onAttach,
}: LuxuryVoiceRecordingBarProps) {
  const budget = evaluateRecordingByteBudget(recordedBytes);
  const [bars, setBars] = useState<number[]>(() =>
    generateIdleRecordingBars(0, DEFAULT_RECORDING_VISUALIZER_BARS)
  );

  useEffect(() => {
    let rafId: number | null = null;
    let audioCtx: AudioContext | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let freqBuffer: Uint8Array<ArrayBuffer> | null = null;
    let cancelled = false;

    if (stream) {
      audioCtx = createAudioContextSafe();
      if (audioCtx) {
        try {
          if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => undefined);
          }
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.78;
          sourceNode = audioCtx.createMediaStreamSource(stream);
          sourceNode.connect(analyser);
          freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        } catch {
          analyser = null;
          freqBuffer = null;
        }
      }
    }

    const startTime = performance.now();
    let lastDraw = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      // Throttle React bar updates to ~24fps for smooth luxury motion with low CPU cost
      if (now - lastDraw >= 42) {
        lastDraw = now;
        if (analyser && freqBuffer) {
          analyser.getByteFrequencyData(freqBuffer);
          const nextBars = sampleAnalyserLevelsToBars(
            freqBuffer,
            DEFAULT_RECORDING_VISUALIZER_BARS
          );
          setBars(nextBars);
        } else {
          const phaseSec = (now - startTime) / 1000;
          setBars(generateIdleRecordingBars(phaseSec, DEFAULT_RECORDING_VISUALIZER_BARS));
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      try {
        sourceNode?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      try {
        analyser?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => undefined);
      }
    };
  }, [stream]);

  return (
    <div
      data-testid="support-voice-recording-bar"
      className="relative overflow-hidden rounded-2xl bg-[#F4EDF1] dark:bg-[#231922] border border-rose-500/28 dark:border-rose-500/35 shadow-[inset_2px_2px_5px_rgba(190,24,93,0.08),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_6px_rgba(7,8,13,0.82)] px-2.5 sm:px-3 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-2.5"
    >
      {/* Subtle ambient radial ruby glow along the RTL right edge near live indicator */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_48%_120%_at_96%_50%,rgba(225,29,72,0.12)_0%,rgba(192,132,252,0.04)_42%,transparent_72%)]"
      />

      {/* Right side (RTL start): Live indicator + Specular Pulse Ring + Status text + Timer */}
      <div className="relative z-10 flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <span className="glass-rec-pulse relative flex h-3 w-3 items-center justify-center shrink-0">
          <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.92)]" />
        </span>

        <div className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs whitespace-nowrap">
          <span className="font-bold text-[#1E2433] dark:text-white">
            {budget.nearLimit ? 'قارب الحد الأقصى' : 'جاري التسجيل'}
          </span>
          <span aria-hidden="true" className="text-rose-500/60 dark:text-rose-300/60">
            ·
          </span>
          <span
            className={`font-mono font-bold tabular-nums ${
              budget.nearLimit ? 'text-amber-700 dark:text-amber-300' : 'text-[#334155] dark:text-slate-200'
            }`}
          >
            {formatAudioDuration(recordSeconds)}
          </span>
          {recordedBytes > 0 && (
            <span
              data-testid="support-voice-recording-size"
              className={`hidden sm:inline font-mono text-[10px] font-bold tabular-nums ${
                budget.nearLimit ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-[#9AA6BD]'
              }`}
            >
              {budget.rawKb}/{budget.maxKb}KB
            </span>
          )}
        </div>
      </div>

      {/* Center: Live Audio Waveform Visualizer */}
      <div
        dir="ltr"
        aria-hidden="true"
        data-testid="support-voice-recording-visualizer"
        className="relative z-10 flex-1 min-w-0 max-w-[168px] h-7 flex items-center justify-center gap-[2px] sm:gap-[2.5px] overflow-hidden"
      >
        {bars.map((level, idx) => {
          const scale = Math.max(0.18, Math.min(1, level));
          return (
            <span
              key={idx}
              style={{ transform: `scaleY(${scale.toFixed(3)})` }}
              className="w-[2.5px] h-6 shrink-0 rounded-full bg-gradient-to-t from-rose-500 via-rose-400/90 to-[#F3D999]/85 origin-center transition-transform duration-75"
            />
          );
        })}
      </div>

      {/* Left side (RTL end): Balanced Cancel & Attach pill buttons */}
      <div className="relative z-10 flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onCancel}
          aria-label="إلغاء التسجيل الصوتي"
          className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-full bg-[#EEF2F8] hover:bg-white dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-white/80 dark:border-white/10 text-[#334155] dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer transition-colors active:scale-95 whitespace-nowrap shadow-[2px_2px_5px_rgba(163,177,198,0.38),-2px_-2px_5px_rgba(255,255,255,0.88)] dark:shadow-none"
        >
          <Trash2 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" strokeWidth={1.6} />
          <span>إلغاء</span>
        </button>
        <button
          type="button"
          onClick={onAttach}
          aria-label="إيقاف وإرفاق التسجيل الصوتي"
          data-testid="support-voice-stop-btn"
          className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full bg-gradient-to-r from-[#8f1d3f] via-[#b82552] to-[#7c1d4c] hover:brightness-110 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_4px_20px_rgba(190,35,85,0.3)] text-white text-[11px] font-bold inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
        >
          <Square className="w-2.5 h-2.5 fill-white text-white rounded-[2px] shrink-0" strokeWidth={1.8} />
          <span>إرفاق</span>
        </button>
      </div>

      {/* Live audio byte-budget hairline progress (GPU scaleX) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-slate-300/60 dark:bg-white/[0.08]"
      >
        <span
          className={`block w-full h-full origin-right transition-transform duration-200 ${
            budget.nearLimit ? 'bg-amber-500' : 'bg-rose-500/85'
          }`}
          style={{ transform: `scaleX(${Math.max(0, Math.min(1, budget.ratio)).toFixed(3)})` }}
        />
      </span>
    </div>
  );
}

interface SupportMessageMediaViewProps {
  message: ChatMessage;
  onOpenImage: (url: string, alt?: string) => void;
}

export function SupportMessageMediaView({
  message,
  onOpenImage,
}: SupportMessageMediaViewProps) {
  if (!message.mediaType || !message.mediaDataUrl) return null;

  if (message.mediaType === 'IMAGE') {
    return (
      <button
        type="button"
        onClick={() => onOpenImage(message.mediaDataUrl!, message.text || 'صورة مرفقة')}
        data-testid={`support-msg-image-${message.id}`}
        aria-label="عرض الصورة بالحجم الكامل"
        className="block rounded-xl overflow-hidden border border-white/20 dark:border-white/10 cursor-pointer focus:outline-none focus:ring-2 focus:ring-purple-500"
      >
        <img
          src={message.mediaDataUrl}
          alt={message.text || 'صورة مرفقة'}
          className="max-w-[230px] max-h-[240px] w-full object-cover block"
          loading="lazy"
        />
      </button>
    );
  }

  return (
    <LuxuryVoiceAudioPlayer
      audioId={message.id}
      src={message.mediaDataUrl}
      fallbackDurationSeconds={message.mediaDurationSeconds}
      showHeader={true}
      testId={`support-msg-audio-${message.id}`}
    />
  );
}

interface SupportImageLightboxProps {
  imageUrl: string | null;
  caption?: string;
  onClose: () => void;
}

export function SupportImageLightbox({
  imageUrl,
  caption,
  onClose,
}: SupportImageLightboxProps) {
  useEffect(() => {
    if (!imageUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [imageUrl, onClose]);

  if (!imageUrl) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="معاينة الصورة المرفقة"
      data-testid="support-image-lightbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-3"
    >
      <div className="w-full max-w-2xl flex items-center justify-end">
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق الصورة"
          className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <img
        src={imageUrl}
        alt={caption || 'صورة مرفقة'}
        className="max-w-full max-h-[75vh] rounded-2xl object-contain border border-white/15 shadow-2xl"
      />
      {caption && caption !== '📷 صورة' && (
        <p className="text-xs font-bold text-white/90 text-center max-w-md px-3">
          {caption}
        </p>
      )}
    </div>
  );
}

interface SupportMediaComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  placeholder: string;
  inputAriaLabel: string;
  inputTestId?: string;
  submitTestId?: string;
  submitLabel?: string;
  isSending: boolean;
  onSend: (payload: {
    text: string;
    media?: SupportMediaAttachment | null;
  }) => Promise<void> | void;
  compact?: boolean;
}

export function SupportMediaComposer({
  draft,
  onDraftChange,
  placeholder,
  inputAriaLabel,
  inputTestId,
  submitTestId,
  submitLabel = 'إرسال',
  isSending,
  onSend,
  compact = false,
}: SupportMediaComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelRecordingRef = useRef(false);
  const startedAtRef = useRef<number>(0);

  const [pendingMedia, setPendingMedia] = useState<SupportMediaAttachment | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [activeRecordingStream, setActiveRecordingStream] = useState<MediaStream | null>(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const recordedBytesRef = useRef(0);
  const autoStoppedForSizeRef = useRef(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const stopStreamAndTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setActiveRecordingStream(null);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore cleanup errors
      }
      stopStreamAndTimer();
    };
  }, []);

  const handleImagePicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    setProcessingImage(true);
    try {
      const compressed = await compressSupportImageFile(file);
      const checked = validateSupportMediaAttachment(compressed);
      if (!checked.ok) {
        setMediaError(checked.error);
        return;
      }
      setPendingMedia(checked.normalized);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'تعذر إرفاق الصورة المختارة.'
      );
    } finally {
      setProcessingImage(false);
    }
  };

  const startRecording = async () => {
    setMediaError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMediaError('التسجيل الصوتي غير مدعوم في هذا المتصفح.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setActiveRecordingStream(stream);
      const mimeType = pickSupportedAudioRecorderMimeType();
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 20000,
        ...(mimeType ? { mimeType } : {}),
      };
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, recorderOptions);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      chunksRef.current = [];
      recordedBytesRef.current = 0;
      autoStoppedForSizeRef.current = false;
      cancelRecordingRef.current = false;
      startedAtRef.current = Date.now();
      setRecordSeconds(0);
      setRecordedBytes(0);
      setPendingMedia(null);
      setIsRecording(true);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          const nextTotal = recordedBytesRef.current + ev.data.size;
          const budget = evaluateRecordingByteBudget(nextTotal);
          if (budget.exceeded) {
            // Stop gracefully BEFORE storing a chunk that would exceed the Base64 cap.
            autoStoppedForSizeRef.current = true;
            try {
              if (recorderRef.current && recorderRef.current.state !== 'inactive') {
                recorderRef.current.stop();
              }
            } catch {
              // Ignore stop errors
            }
            return;
          }
          chunksRef.current.push(ev.data);
          recordedBytesRef.current = nextTotal;
          setRecordedBytes(nextTotal);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelRecordingRef.current;
        const durationSec = Math.max(
          1,
          Math.min(
            RECOMMENDED_MAX_RECORD_SECONDS,
            Math.round((Date.now() - startedAtRef.current) / 1000)
          )
        );
        const rawMime = recorder.mimeType || mimeType || 'audio/webm';
        const blobs = [...chunksRef.current];
        chunksRef.current = [];
        recorderRef.current = null;
        stopStreamAndTimer();
        setIsRecording(false);

        if (wasCancelled || blobs.length === 0) return;

        void (async () => {
          try {
            const combined = new Blob(blobs, { type: rawMime.split(';')[0] || 'audio/webm' });
            const rawDataUrl = await blobToDataUrl(combined);
            const normalizedAudio = normalizeAudioDataUrlMime(
              rawDataUrl,
              rawMime.split(';')[0] || 'audio/webm'
            );
            const check = validateSupportMediaAttachment({
              mediaType: 'AUDIO',
              mediaDataUrl: normalizedAudio.dataUrl,
              mediaMimeType: normalizedAudio.mimeType,
              mediaDurationSeconds: durationSec,
              mediaFileName: `voice_${Date.now()}.webm`,
            });
            if (!check.ok) {
              setMediaError(check.error);
              return;
            }
            setPendingMedia(check.normalized);
            if (autoStoppedForSizeRef.current) {
              setMediaError(
                'تم إيقاف التسجيل تلقائياً عند الحد الأقصى للحجم لتضمن إرساله بنجاح. يمكنك سماعه وإرساله الآن.'
              );
            }
          } catch (err) {
            setMediaError(
              err instanceof Error ? err.message : 'تعذر حفظ التسجيل الصوتي.'
            );
          }
        })();
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= RECOMMENDED_MAX_RECORD_SECONDS) {
          try {
            if (recorderRef.current && recorderRef.current.state !== 'inactive') {
              recorderRef.current.stop();
            }
          } catch {
            // Ignore stop errors
          }
        }
      }, 400);
    } catch {
      stopStreamAndTimer();
      setIsRecording(false);
      setMediaError('تعذر الوصول للميكروفون. تأكد من منح صلاحية التسجيل.');
    }
  };

  const stopRecording = (cancel: boolean) => {
    cancelRecordingRef.current = cancel;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      } else {
        stopStreamAndTimer();
        setIsRecording(false);
      }
    } catch {
      stopStreamAndTimer();
      setIsRecording(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSending || isRecording || processingImage) return;
    if (!draft.trim() && !pendingMedia) return;
    setMediaError(null);
    const mediaToSend = pendingMedia;
    setPendingMedia(null);
    await onSend({ text: draft, media: mediaToSend });
  };

  const canSend =
    (draft.trim().length > 0 || Boolean(pendingMedia)) &&
    !isSending &&
    !isRecording &&
    !processingImage;

  const btnHeight = compact ? 'min-h-[42px]' : 'min-h-[46px]';

  return (
    <div className="space-y-2">
      {mediaError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/12 border border-rose-500/40 px-3 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={() => setMediaError(null)}
            aria-label="إغلاق تنبيه المرفق"
            className="cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {pendingMedia && (
        <div
          data-testid="support-pending-media-preview"
          className="rounded-2xl hud-subpanel px-2.5 py-2 flex items-center justify-between gap-2"
        >
          {pendingMedia.mediaType === 'IMAGE' ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={pendingMedia.mediaDataUrl}
                alt="معاينة الصورة"
                className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
              />
              <span className="text-[11px] font-bold text-slate-800 dark:text-white truncate">
                صورة جاهزة للإرسال
              </span>
            </div>
          ) : (
            <LuxuryVoiceAudioPlayer
              audioId={pendingMedia.mediaFileName || 'pending-voice-preview'}
              src={pendingMedia.mediaDataUrl}
              fallbackDurationSeconds={pendingMedia.mediaDurationSeconds}
              showHeader={false}
              compact={true}
              testId="support-pending-audio-player"
            />
          )}
          <button
            type="button"
            onClick={() => setPendingMedia(null)}
            aria-label="إزالة المرفق"
            className="w-8 h-8 rounded-full bg-[#EEF2F8] hover:bg-rose-500/15 dark:bg-white/[0.06] dark:hover:bg-rose-500/20 border border-white/80 dark:border-white/10 text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleImagePicked(e)}
        data-testid="support-image-file-input"
      />

      {isRecording ? (
        <LuxuryVoiceRecordingBar
          stream={activeRecordingStream}
          recordSeconds={recordSeconds}
          recordedBytes={recordedBytes}
          onCancel={() => stopRecording(true)}
          onAttach={() => stopRecording(false)}
        />
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={isSending || processingImage}
            onClick={() => fileInputRef.current?.click()}
            aria-label="إرفاق صورة"
            data-testid="support-attach-image-btn"
            className={`${btnHeight} w-10 rounded-xl hud-action-tile text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50`}
          >
            {processingImage ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ImagePlus className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            disabled={isSending || processingImage}
            onClick={() => void startRecording()}
            aria-label="تسجيل رسالة صوتية"
            data-testid="support-record-voice-btn"
            className={`${btnHeight} w-10 rounded-xl bg-[#EEF2F8] dark:bg-[#232736] border border-white/80 dark:border-white/[0.07] shadow-[3px_3px_7px_rgba(163,177,198,0.40),-3px_-3px_7px_rgba(255,255,255,0.92)] dark:shadow-[3px_3px_7px_rgba(7,8,13,0.72),-2px_-2px_5px_rgba(255,255,255,0.03)] text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50 active:scale-95 transition-transform`}
          >
            <Mic className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder={pendingMedia ? 'أضف تعليقاً (اختياري)...' : placeholder}
            aria-label={inputAriaLabel}
            data-testid={inputTestId}
            className={`flex-1 min-w-0 ${btnHeight} rounded-xl hud-input-chassis px-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none`}
          />

          <button
            type="submit"
            disabled={!canSend}
            aria-label="إرسال الرسالة"
            data-testid={submitTestId}
            className={`${btnHeight} px-3.5 sm:px-4 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-black cursor-pointer whitespace-nowrap shrink-0 ${
              canSend
                ? 'hud-cta-primary'
                : 'hud-subpanel text-slate-500 dark:text-[#9AA6BD] cursor-not-allowed opacity-75'
            }`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">{submitLabel}</span>
          </button>
        </form>
      )}
    </div>
  );
}
