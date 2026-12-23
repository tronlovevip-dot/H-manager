import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ImagePlus,
  Loader2,
  Mic,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../../types/nitroFeatures';
import {
  blobToDataUrl,
  compressSupportImageFile,
  formatAudioDuration,
  normalizeAudioDataUrlMime,
  pickSupportedAudioRecorderMimeType,
  RECOMMENDED_MAX_RECORD_SECONDS,
  type SupportMediaAttachment,
  validateSupportMediaAttachment,
} from '../../utils/supportMediaLogic';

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
        className="block rounded-xl overflow-hidden border border-white/20 dark:border-white/10 cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500"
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
    <div
      data-testid={`support-msg-audio-${message.id}`}
      className="flex flex-col gap-1.5 min-w-[210px] max-w-[260px]"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-bold opacity-85">
        <Mic className="w-3 h-3 shrink-0" />
        <span>رسالة صوتية</span>
        {typeof message.mediaDurationSeconds === 'number' &&
          message.mediaDurationSeconds > 0 && (
            <span className="font-mono tabular-nums">
              · {formatAudioDuration(message.mediaDurationSeconds)}
            </span>
          )}
      </div>
      <audio
        controls
        preload="metadata"
        src={message.mediaDataUrl}
        className="w-full h-9 rounded-lg"
      />
    </div>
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
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const stopStreamAndTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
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
      cancelRecordingRef.current = false;
      startedAtRef.current = Date.now();
      setRecordSeconds(0);
      setPendingMedia(null);
      setIsRecording(true);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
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
          className="rounded-xl hud-subpanel px-3 py-2 flex items-center justify-between gap-2.5"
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
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Mic className="w-4 h-4 text-rose-500 shrink-0" />
              <audio
                controls
                preload="metadata"
                src={pendingMedia.mediaDataUrl}
                className="h-8 flex-1 min-w-[140px]"
              />
              <span className="text-[10px] font-mono text-slate-600 dark:text-[#9CA8C7] shrink-0 tabular-nums">
                {formatAudioDuration(pendingMedia.mediaDurationSeconds)}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setPendingMedia(null)}
            aria-label="إزالة المرفق"
            className="w-8 h-8 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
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
        <div
          data-testid="support-voice-recording-bar"
          className="rounded-xl bg-rose-500/12 dark:bg-rose-500/16 border border-rose-500/40 px-3 py-2 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <span className="text-xs font-black text-rose-700 dark:text-rose-200 tabular-nums">
              جاري التسجيل · {formatAudioDuration(recordSeconds)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => stopRecording(true)}
              aria-label="إلغاء التسجيل الصوتي"
              className="h-9 px-2.5 rounded-lg bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>إلغاء</span>
            </button>
            <button
              type="button"
              onClick={() => stopRecording(false)}
              aria-label="إيقاف وإرفاق التسجيل الصوتي"
              data-testid="support-voice-stop-btn"
              className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>إرفاق</span>
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={isSending || processingImage}
            onClick={() => fileInputRef.current?.click()}
            aria-label="إرفاق صورة"
            data-testid="support-attach-image-btn"
            className={`${btnHeight} w-10 rounded-xl hud-action-tile text-sky-700 dark:text-[#00E5FF] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50`}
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
            className={`${btnHeight} w-10 rounded-xl hud-action-tile text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50`}
          >
            <Mic className="w-4 h-4" />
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
                : 'hud-subpanel text-slate-400 dark:text-slate-400 cursor-not-allowed'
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
