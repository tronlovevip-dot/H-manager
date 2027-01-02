import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Clock,
  Gift,
  Loader2,
  Megaphone,
  Pause,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AdCampaign,
  AdPlacement,
  AdRewardClaimResult,
} from '../../types/nitroFeatures';
import {
  fetchCachedAdMedia,
  recordAdDailyStatEvent,
  startServerAdWatchSession,
  verifyAndClaimServerAdReward,
} from '../../services/adSystemService';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
  computeRemainingAdSeconds,
  createForegroundWatchTracker,
  formatAdPlaybackErrorMessage,
  getAdPlacementDurationSeconds,
  isPlaybackRateValid,
  stepForegroundWatchTracker,
  type ForegroundWatchTrackerState,
} from '../../utils/adSystemLogic';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';

interface AdDisplayOverlayProps {
  ad: AdCampaign | null;
  placement: AdPlacement;
  sessionId: string;
  voucherCode?: string;
  onClose: () => void;
  onRewardClaimed: (result: AdRewardClaimResult) => void;
  onDailyLimitReached?: (messageAr: string) => void;
}

export function AdDisplayOverlay({
  ad,
  placement,
  sessionId,
  voucherCode = '',
  onClose,
  onRewardClaimed,
  onDailyLimitReached,
}: AdDisplayOverlayProps) {
  const [playableMediaUrl, setPlayableMediaUrl] = useState<string>('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [isVideoPaused, setIsVideoPaused] = useState(false);
  const [videoProgressPct, setVideoProgressPct] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [watchedSeconds, setWatchedSeconds] = useState(0);
  const [isForeground, setIsForeground] = useState(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [claiming, setClaiming] = useState(false);
  const [claimedToast, setClaimedToast] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<'pending' | 'ready' | 'blocked'>('pending');
  const [sessionErrorMsg, setSessionErrorMsg] = useState<string | null>(null);

  const trackerRef = useRef<ForegroundWatchTrackerState>(
    createForegroundWatchTracker(true)
  );
  const claimLockRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const maxVideoTimeRef = useRef(0);
  const playbackRateValidRef = useRef(true);
  const statRecordedForSessionRef = useRef<string>('');
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const isMandatory = ad?.requirementMode === 'MANDATORY';
  const isFullScreen = Boolean(ad && (isMandatory || placement === 'WHEEL'));

  const requiredDuration = ad
    ? getAdPlacementDurationSeconds(ad, placement)
    : 10;

  // 1. Register Server Watch Session + Load & Cache Media + Record Real Impression
  useEffect(() => {
    if (!ad) {
      setPlayableMediaUrl('');
      return;
    }

    let cancelled = false;
    let revokeUrl: string | null = null;
    claimLockRef.current = false;
    playbackRateValidRef.current = true;
    setClaimedToast(null);
    setClaiming(false);
    setIsMuted(true);
    setIsVideoPaused(false);
    setVideoProgressPct(0);
    maxVideoTimeRef.current = 0;
    setSessionErrorMsg(null);
    setSessionState(isMandatory ? 'pending' : 'ready');

    const initialVisible =
      typeof document === 'undefined' || document.visibilityState === 'visible';
    trackerRef.current = createForegroundWatchTracker(initialVisible);
    setRemainingSeconds(requiredDuration);
    setWatchedSeconds(0);

    async function initSessionAndMedia() {
      if (!ad) return;

      if (isMandatory) {
        try {
          const startRes = await startServerAdWatchSession({
            ad,
            sessionId,
            placement,
            voucherCode,
          });
          if (cancelled) return;
          if (!startRes.ok) {
            const msg =
              startRes.messageAr ||
              (startRes.dailyLimitReached
                ? AD_DAILY_LIMIT_EXHAUSTED_AR
                : 'تعذر التحقق من صلاحية الإعلان على الخادم.');
            setSessionErrorMsg(msg);
            setSessionState('blocked');
            if (startRes.dailyLimitReached) {
              onDailyLimitReached?.(msg);
            }
            return;
          }
          setSessionState('ready');
          // Reset foreground tracker from the exact moment server session became ready
          const visibleNow =
            typeof document === 'undefined' ||
            document.visibilityState === 'visible';
          trackerRef.current = createForegroundWatchTracker(visibleNow);
        } catch (err) {
          if (cancelled) return;
          setSessionErrorMsg(
            formatAdPlaybackErrorMessage(
              err,
              'تعذر بدء جلسة التحقق من الإعلان على الخادم.'
            )
          );
          setSessionState('blocked');
          return;
        }
      }

      if (ad.adType === 'TEXT' || !ad.mediaUrl) {
        if (statRecordedForSessionRef.current !== sessionId) {
          statRecordedForSessionRef.current = sessionId;
          await recordAdDailyStatEvent({ ad, viewsDelta: 1 });
        }
        return;
      }

      setMediaLoading(true);
      try {
        const res = await fetchCachedAdMedia(ad.mediaUrl, ad.fileSizeBytes);
        if (cancelled) {
          if (res.revokeAfterUse && res.playableUrl) {
            URL.revokeObjectURL(res.playableUrl);
          }
          return;
        }
        if (res.revokeAfterUse) {
          revokeUrl = res.playableUrl;
        }
        setPlayableMediaUrl(res.playableUrl);

        if (statRecordedForSessionRef.current !== sessionId) {
          statRecordedForSessionRef.current = sessionId;
          await recordAdDailyStatEvent({
            ad,
            viewsDelta: 1,
            actualDownloadDelta: res.cacheHit ? 0 : 1,
            downloadedBytesDelta: res.cacheHit ? 0 : res.bytesTransferred,
          });
        }
      } catch (err) {
        if (cancelled) return;
        setSessionErrorMsg(
          formatAdPlaybackErrorMessage(
            err,
            'تعذر تحميل محتوى الإعلان من السحابة، يرجى المحاولة لاحقاً.'
          )
        );
        setSessionState('blocked');
      } finally {
        if (!cancelled) setMediaLoading(false);
      }
    }

    void initSessionAndMedia();

    return () => {
      cancelled = true;
      if (revokeUrl) {
        URL.revokeObjectURL(revokeUrl);
      }
    };
  }, [ad, sessionId, requiredDuration, isMandatory, placement, voucherCode, onDailyLimitReached]);

  // 2. Visibility Listener — pauses timer & video immediately if tab/app is backgrounded
  useEffect(() => {
    function handleVisibility() {
      const visible = document.visibilityState === 'visible';
      setIsForeground(visible);
      trackerRef.current = stepForegroundWatchTracker(
        trackerRef.current,
        Date.now(),
        visible,
        mediaLoading || sessionState !== 'ready'
      );
      if (!visible && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsVideoPaused(true);
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [mediaLoading, sessionState]);

  // 3. Complete Helper (triggers server-verified claim for MANDATORY or stat for OPTIONAL)
  async function finalizeAdCompletion(
    finalWatchedSecs: number,
    videoDurationSecs: number = 0
  ) {
    if (!ad || claimLockRef.current || sessionState !== 'ready') return;
    claimLockRef.current = true;

    if (ad.requirementMode === 'MANDATORY' && ad.rewardAttempts > 0) {
      setClaiming(true);
      try {
        const res = await verifyAndClaimServerAdReward({
          ad,
          sessionId,
          placement,
          voucherCode,
          watchedSeconds:
            ad.adType === 'VIDEO'
              ? Math.max(1, finalWatchedSecs)
              : Math.max(requiredDuration, finalWatchedSecs),
          requiredSeconds: requiredDuration,
          videoDurationSeconds: videoDurationSecs,
          mediaCompleted: true,
          playbackSpeedValid: playbackRateValidRef.current,
        });
        if (res.claimed) {
          setClaimedToast(res.messageAr);
          onRewardClaimed(res);
          if (closeTimerRef.current !== null) {
            window.clearTimeout(closeTimerRef.current);
          }
          closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            onClose();
          }, 1300);
        } else if (res.dailyLimitReached) {
          setSessionErrorMsg(res.messageAr || AD_DAILY_LIMIT_EXHAUSTED_AR);
          setSessionState('blocked');
          onDailyLimitReached?.(res.messageAr || AD_DAILY_LIMIT_EXHAUSTED_AR);
        } else {
          setSessionErrorMsg(
            res.messageAr || 'لم يتم اعتماد مكافأة الإعلان من الخادم.'
          );
          setSessionState('blocked');
        }
      } catch (err) {
        setSessionErrorMsg(
          formatAdPlaybackErrorMessage(
            err,
            'تعذر التحقق من مكافأة الإعلان على الخادم.'
          )
        );
        setSessionState('blocked');
      } finally {
        setClaiming(false);
      }
    } else {
      await recordAdDailyStatEvent({ ad, completedDelta: 1 });
      onClose();
    }
  }

  // 4. Accurate Foreground Countdown Loop for TEXT and IMAGE ads
  useEffect(() => {
    if (
      !ad ||
      ad.adType === 'VIDEO' ||
      mediaLoading ||
      sessionState !== 'ready'
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      const visible = document.visibilityState === 'visible';
      trackerRef.current = stepForegroundWatchTracker(
        trackerRef.current,
        Date.now(),
        visible,
        false
      );
      const status = computeRemainingAdSeconds(
        trackerRef.current.accumulatedMs,
        requiredDuration
      );
      setWatchedSeconds(status.watchedSeconds);
      setRemainingSeconds(status.remainingSeconds);

      if (status.isTimerComplete && !claimLockRef.current) {
        window.clearInterval(timer);
        void finalizeAdCompletion(status.watchedSeconds);
      }
    }, 250);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad, mediaLoading, requiredDuration, sessionId, sessionState]);

  async function handleSkipOrDismiss() {
    if (!ad) {
      onClose();
      return;
    }
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (!claimLockRef.current && sessionState !== 'blocked') {
      await recordAdDailyStatEvent({ ad, skippedDelta: 1 });
    }
    onClose();
  }

  useHardwareBackHandler(
    Boolean(ad) && (!isMandatory || sessionState === 'blocked'),
    () => {
      void handleSkipOrDismiss();
    },
    BACK_PRIORITY_MODAL
  );

  // Lock page scrolling while a full-screen ad is open
  useEffect(() => {
    if (!ad || !isFullScreen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [ad, isFullScreen]);

  const cardBody = ad ? (
    <div
      data-testid={
        isFullScreen ? 'mandatory-fullscreen-ad-card' : 'floating-ad-overlay-card'
      }
      className={`rounded-[24px] hud-glass-panel border-purple-500/45 dark:border-[#C084FC]/50 relative overflow-hidden shadow-[0_24px_65px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_65px_-10px_rgba(0,0,0,0.92)] ${
        isFullScreen ? 'p-4 sm:p-6 space-y-4 w-full' : 'p-3.5 sm:p-4 space-y-3'
      }`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-purple-500/12 dark:bg-[#C084FC]/15 border border-purple-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
            <Megaphone className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-black text-slate-900 dark:text-white truncate">
              {ad.title}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-[#9CA8C7] flex items-center gap-1.5">
              <span>{isMandatory ? 'إعلان بمكافأة' : 'إعلان اختياري'}</span>
              {isMandatory && ad.rewardAttempts > 0 && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#A9833C]/16 dark:bg-[#D4B274]/20 text-[#7A591F] dark:text-[#E8C98F] font-black">
                  <Gift className="w-2.5 h-2.5" />+{ad.rewardAttempts}{' '}
                  {ad.rewardAttempts === 1 ? 'نقطة نيترو' : 'نقاط نيترو'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Countdown or Optional / Blocked Dismiss */}
        <div className="flex items-center gap-1.5 shrink-0">
          {ad.adType !== 'VIDEO' && sessionState === 'ready' && (
            <span
              data-testid="ad-countdown-badge"
              className="px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-black/45 border border-slate-900/10 dark:border-white/[0.12] text-[10.5px] font-mono font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 tabular-nums"
            >
              <Clock className="w-3 h-3" />
              <span>{remainingSeconds}ث</span>
            </span>
          )}
          {(!isMandatory || sessionState === 'blocked') && (
            <button
              type="button"
              onClick={() => void handleSkipOrDismiss()}
              data-testid="ad-optional-close-btn"
              aria-label="إغلاق الإعلان"
              className="w-8 h-8 rounded-lg hud-action-tile flex items-center justify-center text-slate-700 dark:text-white hover:bg-rose-500/15 dark:hover:bg-rose-500/25 hover:text-rose-700 dark:hover:text-rose-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Blocked / Daily Limit Reached / Server Error View */}
      {sessionState === 'blocked' ? (
        <div
          data-testid="ad-session-blocked-notice"
          className="rounded-2xl bg-amber-500/12 dark:bg-amber-500/15 border border-amber-500/40 dark:border-amber-400/45 p-5 text-center space-y-3"
        >
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mx-auto text-amber-600 dark:text-amber-300">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-xs sm:text-sm font-black text-amber-900 dark:text-amber-100 leading-relaxed">
            {sessionErrorMsg || AD_DAILY_LIMIT_EXHAUSTED_AR}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl hud-action-tile text-xs font-black text-slate-800 dark:text-white cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      ) : (
        <>
          {/* Foreground Pause Warning */}
          {!isForeground && (
            <div className="rounded-lg bg-amber-500/12 dark:bg-amber-500/15 border border-amber-500/35 dark:border-amber-400/35 px-2.5 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-200 text-center">
              توقف العداد مؤقتاً — عد إلى النافذة لاستكمال المشاهدة
            </div>
          )}

          {/* Mandatory Full-Screen Enforcement Notice */}
          {isMandatory && (
            <div className="rounded-xl bg-[#A9833C]/12 dark:bg-[#D4B274]/14 border border-[#A9833C]/35 dark:border-[#D4B274]/40 px-3 py-1.5 text-[11px] font-black text-[#7A591F] dark:text-[#E8C98F] text-center">
              مشاهدة إلزامية بكامل الشاشة — لا يمكن تخطي الشاشة قبل انتهاء العرض والتحقق من الخادم
            </div>
          )}

          {/* Ad Media Body */}
          {sessionState === 'pending' || mediaLoading ? (
            <div
              className={`rounded-xl bg-slate-100/90 dark:bg-black/40 border border-slate-200/80 dark:border-transparent flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-[#9CA8C7] ${
                isFullScreen ? 'h-56 sm:h-64' : 'h-36'
              }`}
            >
              <Loader2 className="w-5 h-5 animate-spin text-purple-600 dark:text-[#C084FC]" />
              <span>جاري التحقق وتجهيز محتوى الإعلان...</span>
            </div>
          ) : ad.adType === 'TEXT' ? (
            <div
              className={`rounded-xl hud-subpanel text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap ${
                isFullScreen
                  ? 'p-5 sm:p-6 text-sm sm:text-base min-h-[160px] flex items-center justify-center text-center'
                  : 'p-3.5 text-xs sm:text-sm'
              }`}
            >
              {ad.textContent}
            </div>
          ) : ad.adType === 'IMAGE' ? (
            <div className="space-y-2">
              {playableMediaUrl && (
                <img
                  src={playableMediaUrl}
                  alt={ad.title}
                  onError={() => {
                    setSessionErrorMsg(
                      'تعذر تحميل صورة الإعلان من السحابة حالياً. يمكنك إغلاق النافذة والمحاولة لاحقاً.'
                    );
                    setSessionState('blocked');
                  }}
                  className={`w-full object-contain rounded-xl bg-slate-900/5 dark:bg-black/55 ${
                    isFullScreen ? 'max-h-[58vh] min-h-[220px]' : 'max-h-52'
                  }`}
                />
              )}
              {ad.textContent && (
                <p className="text-xs text-slate-600 dark:text-[#9CA8C7] text-center">
                  {ad.textContent}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden bg-black">
                {playableMediaUrl && (
                  <video
                    ref={videoRef}
                    src={playableMediaUrl}
                    autoPlay
                    playsInline
                    muted={isMuted}
                    controls={!isFullScreen}
                    disablePictureInPicture
                    onError={() => {
                      setSessionErrorMsg(
                        'تعذر تشغيل فيديو الإعلان من السحابة حالياً. يمكنك إغلاق النافذة والمحاولة لاحقاً.'
                      );
                      setSessionState('blocked');
                    }}
                    onPlay={() => setIsVideoPaused(false)}
                    onPause={() => setIsVideoPaused(true)}
                    onRateChange={(e) => {
                      const v = e.currentTarget;
                      if (!isPlaybackRateValid(v.playbackRate)) {
                        v.playbackRate = 1;
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget;
                      if (!isPlaybackRateValid(v.playbackRate)) {
                        v.playbackRate = 1;
                      }
                      if (v.currentTime > maxVideoTimeRef.current + 1.2 && isFullScreen) {
                        v.currentTime = maxVideoTimeRef.current;
                        return;
                      }
                      if (v.currentTime > maxVideoTimeRef.current) {
                        maxVideoTimeRef.current = v.currentTime;
                      }
                      setWatchedSeconds(Math.floor(v.currentTime));
                      if (v.duration > 0) {
                        setVideoProgressPct(
                          Math.min(100, Math.round((v.currentTime / v.duration) * 100))
                        );
                      }
                    }}
                    onSeeking={(e) => {
                      if (
                        isFullScreen &&
                        e.currentTarget.currentTime > maxVideoTimeRef.current + 0.5
                      ) {
                        e.currentTarget.currentTime = maxVideoTimeRef.current;
                      }
                    }}
                    onEnded={() => {
                      const vDuration = Math.round(videoRef.current?.duration || 0);
                      const finalSecs = Math.round(
                        videoRef.current?.duration || watchedSeconds || 1
                      );
                      void finalizeAdCompletion(finalSecs, vDuration);
                    }}
                    className={`w-full object-contain ${
                      isFullScreen ? 'max-h-[58vh] min-h-[220px]' : 'max-h-52'
                    }`}
                  />
                )}

                {/* Video Mute / Unmute + Play/Pause Controls */}
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <button
                    type="button"
                    onClick={() => {
                      if (!videoRef.current) return;
                      if (videoRef.current.paused) {
                        void videoRef.current.play();
                      } else {
                        videoRef.current.pause();
                      }
                    }}
                    className="pointer-events-auto h-7 px-2 rounded-lg bg-black/70 border border-white/15 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    {isVideoPaused ? (
                      <>
                        <Play className="w-3 h-3" />
                        <span>تشغيل</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3" />
                        <span>إيقاف مؤقت</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    data-testid="ad-video-mute-btn"
                    className="pointer-events-auto h-7 px-2 rounded-lg bg-black/70 border border-white/15 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    {isMuted ? (
                      <>
                        <VolumeX className="w-3 h-3 text-amber-300" />
                        <span>صامت</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3 text-[#C084FC]" />
                        <span>الصوت مفعل</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              {isFullScreen && (
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-black/50 overflow-hidden">
                  <div
                    style={{ width: `${videoProgressPct}%` }}
                    className="h-full bg-gradient-to-r from-[#7C3AED] to-[#7C3AED] dark:from-[#C084FC] dark:to-[#A855F7] transition-all"
                  />
                </div>
              )}
              {ad.textContent && (
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] text-center">
                  {ad.textContent}
                </p>
              )}
            </div>
          )}

          {/* Reward Claimed Feedback or Mandatory Wait Hint */}
          {claimedToast ? (
            <div
              data-testid="ad-reward-claimed-banner"
              className="rounded-xl bg-emerald-500/15 dark:bg-emerald-500/20 border border-emerald-500/40 dark:border-emerald-400/50 px-3 py-2 text-xs font-black text-emerald-700 dark:text-emerald-200 flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
              <span>{claimedToast}</span>
            </div>
          ) : (
            isMandatory && (
              <div className="flex items-center justify-center gap-2 pt-0.5 text-[10.5px]">
                <span className="text-slate-600 dark:text-[#9CA8C7] text-center">
                  {claiming
                    ? 'جاري التحقق من الخادم وإضافة نقاط نيترو لرصيدك...'
                    : 'المشاهدة الإلزامية مطلوبة حتى انتهاء العداد للتحقق واستلام المكافأة'}
                </span>
              </div>
            )
          )}
        </>
      )}
    </div>
  ) : null;

  if (!ad) return null;

  // WHEEL ads and MANDATORY ads take over full viewport to prevent bypass
  if (isFullScreen) {
    const fullScreenStage = (
      <div
        data-testid="mandatory-fullscreen-ad-modal"
        role="dialog"
        aria-modal="true"
        aria-label={ad.title}
        dir="rtl"
        className="fixed inset-0 z-[9999] bg-slate-100/95 dark:bg-[#040712]/95 backdrop-blur-2xl flex items-center justify-center nitro-safe-modal sm:p-6 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28 }}
          className="w-full max-w-2xl my-auto"
        >
          {cardBody}
        </motion.div>
      </div>
    );
    return typeof document !== 'undefined'
      ? createPortal(fullScreenStage, document.body)
      : fullScreenStage;
  }

  return (
    <AnimatePresence>
      {ad && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => void handleSkipOrDismiss()}
            className="fixed inset-0 z-20 bg-black/25 pointer-events-auto"
            aria-hidden="true"
          />

          <motion.aside
            aria-label="نافذة إعلان متحركة"
            initial={{ opacity: 0, x: -90, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -90, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="fixed nitro-safe-floating-ad left-3 sm:left-4 w-[min(390px,calc(100vw-24px))] z-30 pointer-events-auto"
          >
            {cardBody}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
