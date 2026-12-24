import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Headset,
  ShieldCheck,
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
  supportInboxNotices?: SupportInboxNotificationRecord[];
  onMarkSupportNoticeRead?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissSupportNotice?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissAllSupportNotices?: (notices: SupportInboxNotificationRecord[]) => Promise<void> | void;
}

function formatMessageTime(millis: number): string {
  try {
    return new Date(millis).toLocaleTimeString('ar-YE', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SupportChatView({
  messages,
  isCloudSynced,
  isSending,
  onSendMessage,
  supportInboxNotices = [],
  onMarkSupportNoticeRead,
  onDismissSupportNotice,
  onDismissAllSupportNotices,
}: SupportChatViewProps) {
  const [draft, setDraft] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption?: string;
  } | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const autoDismissedRef = useRef<Set<string>>(new Set());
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

  // System support notices disappear immediately upon opening the chat
  useEffect(() => {
    const pending = supportInboxNotices.filter(
      (n) => !n.isRead && !autoDismissedRef.current.has(n.id)
    );
    if (pending.length === 0) return;
    for (const n of pending) {
      autoDismissedRef.current.add(n.id);
    }
    setDismissedIds((prev) => {
      const next = new Set(prev);
      for (const n of pending) next.add(n.id);
      return next;
    });
    void (async () => {
      if (onDismissAllSupportNotices) {
        await onDismissAllSupportNotices(pending);
      } else {
        for (const n of pending) {
          if (onDismissSupportNotice) {
            await onDismissSupportNotice(n);
          } else if (onMarkSupportNoticeRead) {
            await onMarkSupportNoticeRead(n);
          }
        }
      }
    })();
  }, [
    supportInboxNotices,
    onDismissAllSupportNotices,
    onDismissSupportNotice,
    onMarkSupportNoticeRead,
  ]);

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
      <section className="rounded-[22px] hud-glass-panel p-3.5 flex items-center justify-between gap-3 overflow-hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF] shrink-0">
            <Headset className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
              الدعم الفني المباشر
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
              {isCloudSynced
                ? 'متصل بمركز الإدارة MT · قناة محادثة خاصة بحسابك'
                : 'وضع محلي · تحفظ رسائلك وتُزامن عند التوصيل بمركز MT'}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
            isCloudSynced ? 'text-emerald-700 dark:text-emerald-300' : 'text-violet-700 dark:text-[#C4B5FD]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isCloudSynced ? 'bg-emerald-500 dark:bg-emerald-400 animate-pulse' : 'bg-violet-500 dark:bg-[#A855F7]'
            }`}
          />
          <span>{isCloudSynced ? 'متصل' : 'محلي'}</span>
        </span>
      </section>

      {visibleNotices.length > 0 && (
        <section
          data-testid="nitro-support-inbox-notices"
          className="rounded-[22px] hud-glass-panel border border-amber-500/35 dark:border-amber-400/35 p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-white">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-300" />
              <span>إشعارات NITRO SUPPORT</span>
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {visibleNotices.length} إشعار
              </span>
              {visibleNotices.length > 1 && (
                <button
                  type="button"
                  data-testid="nitro-support-inbox-clear-all-btn"
                  onClick={() => void handleDismissAll()}
                  className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-[11px] font-black text-amber-800 dark:text-amber-200 cursor-pointer"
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
                className="rounded-xl hud-subpanel border border-slate-900/10 dark:border-white/[0.08] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-black text-amber-800 dark:text-amber-300">
                  <span>{notice.titleAr}</span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatMessageTime(notice.createdAtMillis)}
                  </span>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                  {notice.bodyAr}
                </p>
                <button
                  type="button"
                  data-testid={`nitro-support-notice-dismiss-${notice.id}`}
                  onClick={() => void handleDismissNotice(notice)}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-[11px] font-black text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  تمت القراءة وإخفاء
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-[26px] hud-glass-panel p-3.5 sm:p-4 flex flex-col gap-3 min-h-[340px] max-h-[440px] overflow-hidden">
        <div
          className="flex-1 overflow-y-auto space-y-2.5 pe-1"
          aria-live="polite"
          aria-label="سجل رسائل الدعم الفني"
        >
          {messages.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4 space-y-2">
              <Headset className="w-8 h-8 text-violet-600 dark:text-[#C4B5FD]" />
              <div className="text-sm font-black text-slate-900 dark:text-white">
                مرحباً بك في دعم نيترو
              </div>
              <p className="text-xs text-slate-600 dark:text-[#9CA8C7] max-w-xs leading-relaxed">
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
                        ? 'bg-violet-500/12 dark:bg-[#8B5CF6]/20 border border-violet-400/45 dark:border-[#C084FC]/45 text-slate-900 dark:text-white rounded-tr-sm shadow-[0_6px_18px_-10px_rgba(124,58,237,0.22)] dark:shadow-[0_0_18px_-10px_rgba(168,85,247,0.45)]'
                        : 'bg-sky-500/12 dark:bg-[#3B82F6]/16 border border-sky-400/45 dark:border-[#60A5FA]/45 text-slate-900 dark:text-white rounded-tl-sm shadow-[0_6px_18px_-10px_rgba(37,99,235,0.22)] dark:shadow-[0_0_18px_-10px_rgba(96,165,250,0.4)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[10px] font-extrabold">
                      {msg.isAdmin ? (
                        <span className="inline-flex items-center gap-1 text-blue-700 dark:text-[#93C5FD]">
                          <ShieldCheck className="w-3 h-3" />
                          <span>الإدارة MT</span>
                        </span>
                      ) : (
                        <span className="text-violet-700 dark:text-[#E9D5FF]">أنت</span>
                      )}
                      <span className="text-slate-500 dark:text-[#9CA8C7] tabular-nums">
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
                      <div className="flex items-center justify-end gap-1 text-[9.5px] text-slate-500 dark:text-[#9CA8C7]">
                        {msg.deliveryStatus === 'READ' ? (
                          <CheckCheck className="w-3 h-3 text-sky-600 dark:text-[#00E5FF]" />
                        ) : msg.deliveryStatus === 'PENDING_SEND' ? (
                          <Clock className="w-3 h-3 text-amber-600 dark:text-amber-300" />
                        ) : (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                        )}
                        <span>{statusLabel}</span>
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
