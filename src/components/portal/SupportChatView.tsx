import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Headset,
  RotateCcw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import type {
  ChatMessage,
  SupportInboxNotificationRecord,
} from '../../types/nitroFeatures';
import { supportDeliveryStatusLabelAr } from '../../utils/adminHubLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  buildSupportMessagePreviewText,
  type SupportMediaAttachment,
} from '../../utils/supportMediaLogic';
import {
  SupportImageLightbox,
  SupportMediaComposer,
  SupportMessageMediaView,
} from './SupportMediaComponents';

interface SupportChatViewProps {
  messages: ChatMessage[];
  isCloudSynced: boolean;
  isSending: boolean;
  onSendMessage: (
    text: string,
    media?: SupportMediaAttachment | null
  ) => Promise<void> | void;
  onRetryMessage?: (message: ChatMessage) => Promise<void> | void;
  supportInboxNotices?: SupportInboxNotificationRecord[];
  onMarkSupportNoticeRead?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissSupportNotice?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissAllSupportNotices?: (notices: SupportInboxNotificationRecord[]) => Promise<void> | void;
}

function formatMessageTime(millis: number): string {
  try {
    return new Intl.DateTimeFormat('ar-YE', {
      numberingSystem: 'latn',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(millis));
  } catch {
    return '';
  }
}

export function SupportChatView({
  messages,
  isCloudSynced,
  isSending,
  onSendMessage,
  onRetryMessage,
  supportInboxNotices = [],
  onMarkSupportNoticeRead,
  onDismissSupportNotice,
  onDismissAllSupportNotices,
}: SupportChatViewProps) {
  const [draft, setDraft] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption?: string;
  } | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const endRef = useRef<HTMLDivElement | null>(null);
  const visibleNotices = supportInboxNotices.filter(
    (notice) => !notice.isRead && !dismissedIds.has(notice.id)
  );
  const handleDismissNotice = async (notice: SupportInboxNotificationRecord) => {
    AndroidBridge.haptic('light');
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(notice.id);
      return next;
    });
    if (onDismissSupportNotice) {
      await onDismissSupportNotice(notice);
    } else if (onMarkSupportNoticeRead) {
      await onMarkSupportNoticeRead(notice);
    }
  };
  const handleDismissAll = async () => {
    AndroidBridge.haptic('light');
    const targets = visibleNotices;
    if (targets.length === 0) return;
    setDismissedIds((prev) => {
      const next = new Set(prev);
      for (const n of targets) next.add(n.id);
      return next;
    });
    if (onDismissAllSupportNotices) {
      await onDismissAllSupportNotices(targets);
    } else {
      for (const n of targets) {
        if (onDismissSupportNotice) {
          await onDismissSupportNotice(n);
        } else if (onMarkSupportNoticeRead) {
          await onMarkSupportNoticeRead(n);
        }
      }
    }
  };

  // Track real browser/WebView connectivity so offline state is distinct from local mode.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const sendingRef = useRef(false);

  async function submitText(
    raw: string,
    fromDraft = false,
    media?: SupportMediaAttachment | null
  ) {
    const clean = buildSupportMessagePreviewText({
      text: raw,
      mediaType: media?.mediaType,
      mediaDurationSeconds: media?.mediaDurationSeconds,
    });
    if (!clean || isSending || sendingRef.current) return;
    sendingRef.current = true;
    AndroidBridge.haptic('light');
    if (fromDraft) {
      setDraft('');
    }
    try {
      await onSendMessage(clean, media ?? null);
    } catch {
      if (fromDraft && raw.trim()) {
        setDraft((prev) => (prev ? prev : raw));
      }
    } finally {
      sendingRef.current = false;
    }
  }

  return (
    <div className="space-y-3" data-testid="support-chat-view">
      <section className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-3.5 flex items-center justify-between gap-3 overflow-hidden">
        <div className="nn-hairline-top-cyan" />
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#00D9F5]/12 border border-sky-500/35 dark:border-[#00D9F5]/30 flex items-center justify-center text-sky-700 dark:text-[#00D9F5] shrink-0">
            <Headset className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="nn-eyebrow text-sky-700/80 dark:text-[#00D9F5]/80">
              CONCIERGE DESK
            </div>
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F7FB] truncate">
              الدعم الفني المباشر
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-[#8E9BB0] truncate">
              {isCloudSynced
                ? 'متصل بمركز الإدارة MT · قناة محادثة خاصة بحسابك'
                : 'وضع محلي · تحفظ رسائلك وتُزامن عند التوصيل بمركز MT'}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
            !isOnline
              ? 'text-rose-700 dark:text-rose-300'
              : isCloudSynced
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-amber-700 dark:text-[#EAD2A2]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              !isOnline
                ? 'bg-rose-500 dark:bg-rose-400'
                : isCloudSynced
                ? 'bg-emerald-500 dark:bg-emerald-400 animate-pulse'
                : 'bg-amber-500 dark:bg-[#D4B274]'
            }`}
          />
          <span>{!isOnline ? 'غير متصل' : isCloudSynced ? 'متصل' : 'محلي'}</span>
        </span>
      </section>

      {!isOnline && (
        <div
          role="status"
          data-testid="support-offline-banner"
          className="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-[11px] font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>لا يوجد اتصال بالإنترنت حالياً — تُحفظ رسائلك وتُرسل تلقائياً فور عودة الاتصال.</span>
        </div>
      )}

      {visibleNotices.length > 0 && (
        <section
          data-testid="nitro-support-inbox-notices"
          className="relative overflow-hidden rounded-[22px] hud-glass-panel nn-membership-card p-3.5 space-y-2.5"
        >
          <div className="nn-hairline-top-gold" />
          <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-[#F4F7FB]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-[#EAD2A2]" />
              <span>إشعارات NITRO SUPPORT</span>
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0] tabular-nums">
                {visibleNotices.length} إشعار
              </span>
              {visibleNotices.length > 1 && (
                <button
                  type="button"
                  data-testid="nitro-support-inbox-clear-all-btn"
                  onClick={() => void handleDismissAll()}
                  className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-[11px] font-black text-amber-800 dark:text-[#EAD2A2] cursor-pointer"
                >
                  إخفاء الكل
                </button>
              )}
            </div>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {visibleNotices.map((notice) => (
              <div
                key={notice.id}
                className="rounded-xl nn-surface-midnight p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-black text-amber-800 dark:text-[#EAD2A2]">
                  <span>{notice.titleAr}</span>
                  <span className="text-slate-500 dark:text-[#8E9BB0] tabular-nums">
                    {formatMessageTime(notice.createdAtMillis)}
                  </span>
                </div>
                <p className="text-xs text-slate-800 dark:text-[#CBD5E1] leading-relaxed">
                  {notice.bodyAr}
                </p>
                <button
                  type="button"
                  data-testid={`nitro-support-notice-dismiss-${notice.id}`}
                  onClick={() => void handleDismissNotice(notice)}
                  className="min-h-[38px] px-3 rounded-xl nn-btn-secondary text-[11px] font-black cursor-pointer"
                >
                  تمت القراءة وإخفاء
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="relative rounded-[26px] hud-glass-panel nn-surface-smoked p-3.5 sm:p-4 flex flex-col gap-3 min-h-[300px] h-[min(56dvh,540px)] max-h-[540px] overflow-hidden">
        <div
          className="flex-1 overflow-y-auto space-y-2.5 pe-1"
          aria-live="polite"
          aria-label="سجل رسائل الدعم الفني"
        >
          {messages.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4 space-y-2">
              <Headset className="w-8 h-8 text-sky-600 dark:text-[#00D9F5]" />
              <div className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
                مرحباً بك في دعم نيترو
              </div>
              <p className="text-xs text-slate-600 dark:text-[#8E9BB0] max-w-xs leading-relaxed">
                اكتب استفسارك حول الكروت أو الباقات وسيصل إلى مركز الإدارة MT وتصلك الردود هنا مباشرة.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isCustomer = !msg.isAdmin;
              const statusLabel = supportDeliveryStatusLabelAr(msg.deliveryStatus);
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isCustomer ? 'items-start' : 'items-end'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed space-y-1 ${
                      isCustomer
                        ? 'bg-sky-500/12 dark:bg-[#00D9F5]/12 border border-sky-400/40 dark:border-[#00D9F5]/35 text-slate-900 dark:text-[#F4F7FB] rounded-tr-sm shadow-[0_6px_18px_-10px_rgba(0,217,245,0.22)]'
                        : 'bg-amber-500/10 dark:bg-[#D4B274]/12 border border-amber-400/40 dark:border-[#D4B274]/35 text-slate-900 dark:text-[#F4F7FB] rounded-tl-sm shadow-[0_6px_18px_-10px_rgba(212,178,116,0.22)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[10px] font-extrabold">
                      {msg.isAdmin ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-[#EAD2A2]">
                          <ShieldCheck className="w-3 h-3" />
                          <span>الإدارة MT</span>
                        </span>
                      ) : (
                        <span className="text-sky-700 dark:text-[#00D9F5]">أنت</span>
                      )}
                      <span className="text-slate-500 dark:text-[#8E9BB0] tabular-nums">
                        {formatMessageTime(msg.timestampMillis)}
                      </span>
                    </div>
                    <SupportMessageMediaView
                      message={msg}
                      onOpenImage={(url, caption) => setLightboxImage({ url, caption })}
                    />
                    {(!msg.mediaType ||
                      (msg.text !== '📷 صورة' && !msg.text.startsWith('🎤 رسالة صوتية'))) && (
                      <p className="whitespace-pre-wrap break-words font-medium">
                        {msg.text}
                      </p>
                    )}
                    {isCustomer && (
                      <div className="flex items-center justify-end gap-1.5 text-[9.5px] text-slate-500 dark:text-[#8E9BB0]">
                        {msg.deliveryStatus === 'READ' ? (
                          <CheckCheck className="w-3 h-3 text-sky-600 dark:text-[#00D9F5]" />
                        ) : msg.deliveryStatus === 'PENDING_SEND' ? (
                          <Clock className="w-3 h-3 text-amber-600 dark:text-[#EAD2A2]" />
                        ) : (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                        )}
                        <span>{statusLabel}</span>
                        {msg.deliveryStatus === 'PENDING_SEND' && onRetryMessage && (
                          <button
                            type="button"
                            data-testid={`support-retry-msg-${msg.id}`}
                            disabled={retryingId === msg.id || isSending}
                            onClick={async () => {
                              AndroidBridge.haptic('light');
                              setRetryingId(msg.id);
                              try {
                                await onRetryMessage(msg);
                              } finally {
                                setRetryingId((curr) => (curr === msg.id ? null : curr));
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/12 px-1.5 py-0.5 text-[9.5px] font-black text-amber-800 dark:text-[#EAD2A2] hover:bg-amber-500/20 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw
                              className={`w-2.5 h-2.5 ${retryingId === msg.id ? 'animate-spin' : ''}`}
                            />
                            <span>إعادة الإرسال</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <div className="pt-2.5 editorial-divider">
          <SupportMediaComposer
            draft={draft}
            onDraftChange={setDraft}
            placeholder="اكتب رسالتك لفريق الدعم..."
            inputAriaLabel="اكتب رسالتك لفريق الدعم"
            submitLabel="إرسال"
            isSending={isSending}
            onSend={({ text, media }) => submitText(text, true, media)}
          />
        </div>
      </section>

      <SupportImageLightbox
        imageUrl={lightboxImage?.url ?? null}
        caption={lightboxImage?.caption}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
}
