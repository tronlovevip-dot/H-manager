import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Gift,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  ChatMessage,
  SupportInboxNotificationRecord,
} from '../../types/nitroFeatures';
import { supportDeliveryStatusLabelAr } from '../../utils/adminHubLogic';
import {
  computeAdminChatViewportFrame,
  isMobileChatViewportWidth,
  shouldAutoScrollChatToBottom,
  type AdminChatViewportFrame,
} from '../../utils/adminInboxViewportLogic';
import { AndroidBridge } from '../../utils/androidBridge';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../utils/hardwareBackNavigation';
import {
  buildSupportMessagePreviewText,
  type SupportMediaAttachment,
} from '../../utils/supportMediaLogic';
import {
  SupportImageLightbox,
  SupportMediaComposer,
  SupportMessageMediaView,
} from './SupportMediaComponents';
import {
  extractWelcomeGiftCodeFromMessage,
  isWelcomeSystemMessage,
} from '../../utils/welcomePrizeDeliveryLogic';
import {
  DEFAULT_SUPPORT_ADMIN_NAME,
  formatSupportAdminSenderLabel,
  formatSupportChatSubtitle,
  formatSupportConnectionBadge,
  formatSupportEmptyPrompt,
} from '../../utils/supportProfileLogic';

interface SupportChatViewProps {
  messages: ChatMessage[];
  isCloudSynced: boolean;
  isSending: boolean;
  supportAdminName?: string;
  onSendMessage: (
    text: string,
    media?: SupportMediaAttachment | null
  ) => Promise<void> | void;
  onRetryMessage?: (message: ChatMessage) => Promise<void> | void;
  onBack?: () => void;
  supportInboxNotices?: SupportInboxNotificationRecord[];
  onMarkSupportNoticeRead?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissSupportNotice?: (notice: SupportInboxNotificationRecord) => Promise<void> | void;
  onDismissAllSupportNotices?: (notices: SupportInboxNotificationRecord[]) => Promise<void> | void;
  onOpenDiagnostics?: () => void;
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
  supportAdminName = DEFAULT_SUPPORT_ADMIN_NAME,
  onSendMessage,
  onRetryMessage,
  onBack,
  supportInboxNotices = [],
  onMarkSupportNoticeRead,
  onDismissSupportNotice,
  onDismissAllSupportNotices,
  onOpenDiagnostics,
}: SupportChatViewProps) {
  const [draft, setDraft] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [copiedCodeMsgId, setCopiedCodeMsgId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption?: string;
  } | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyWelcomeCode = useCallback(async (msgId: string, code: string) => {
    AndroidBridge.haptic('light');
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedCodeMsgId(msgId);
      if (typeof window !== 'undefined') {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedCodeMsgId((curr) => (curr === msgId ? null : curr));
        }, 2200);
      }
    }
  }, []);

  // Mobile keyboard & visualViewport synchronization matching AdminInboxSection
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerFocusedRef = useRef(false);
  const sendingRef = useRef(false);
  const baselineHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 844
  );
  const prevKeyboardOpenRef = useRef(false);

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isMobileChatViewportWidth(window.innerWidth) : false
  );
  const [viewportFrame, setViewportFrame] = useState<AdminChatViewportFrame>(() => {
    if (typeof window === 'undefined') {
      return {
        isKeyboardOpen: false,
        keyboardInsetPx: 0,
        topPx: 0,
        heightPx: 640,
        bottomSafeAreaActive: true,
      };
    }
    const vv = window.visualViewport;
    return computeAdminChatViewportFrame({
      layoutHeight: window.innerHeight,
      viewportHeight: vv?.height ?? window.innerHeight,
      viewportOffsetTop: vv?.offsetTop ?? 0,
      baselineHeight: window.innerHeight,
      isInputFocused: false,
    });
  });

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

  const scrollMessagesToBottom = useCallback((smooth = false) => {
    const container = messagesScrollRef.current;
    if (!container) return;
    if (smooth && typeof container.scrollTo === 'function') {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, []);

  const syncViewportFrame = useCallback(
    (forceScrollOnKeyboardOpen = false) => {
      if (typeof window === 'undefined') return;
      const mobile = isMobileChatViewportWidth(window.innerWidth);
      setIsMobileViewport(mobile);

      const vv = window.visualViewport;
      const layoutHeight = window.innerHeight;
      const viewportHeight = vv?.height ?? layoutHeight;
      const viewportOffsetTop = vv?.offsetTop ?? 0;

      if (!composerFocusedRef.current && viewportHeight >= baselineHeightRef.current - 20) {
        baselineHeightRef.current = Math.max(layoutHeight, viewportHeight);
      } else if (layoutHeight > baselineHeightRef.current) {
        baselineHeightRef.current = layoutHeight;
      }

      const nextFrame = computeAdminChatViewportFrame({
        layoutHeight,
        viewportHeight,
        viewportOffsetTop,
        baselineHeight: baselineHeightRef.current,
        isInputFocused: composerFocusedRef.current,
      });

      const keyboardJustOpened =
        nextFrame.isKeyboardOpen && !prevKeyboardOpenRef.current;
      prevKeyboardOpenRef.current = nextFrame.isKeyboardOpen;
      setViewportFrame(nextFrame);

      const container = messagesScrollRef.current;
      if (container) {
        const shouldScroll = shouldAutoScrollChatToBottom({
          reason:
            keyboardJustOpened || forceScrollOnKeyboardOpen
              ? 'keyboard-opened'
              : 'viewport-resized',
          scrollTop: container.scrollTop,
          scrollHeight: container.scrollHeight,
          clientHeight: container.clientHeight,
        });
        if (shouldScroll) {
          window.requestAnimationFrame(() => scrollMessagesToBottom(false));
        }
      }
    },
    [scrollMessagesToBottom]
  );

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

  // Sync mobile full-viewport chat sheet with visualViewport / soft keyboard (same as AdminInboxSection)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    syncViewportFrame(false);

    const vv = window.visualViewport;
    const onResizeOrScroll = () => syncViewportFrame(false);

    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('orientationchange', onResizeOrScroll);
    vv?.addEventListener('resize', onResizeOrScroll);
    vv?.addEventListener('scroll', onResizeOrScroll);

    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('orientationchange', onResizeOrScroll);
      vv?.removeEventListener('resize', onResizeOrScroll);
      vv?.removeEventListener('scroll', onResizeOrScroll);
    };
  }, [syncViewportFrame]);

  // Prevent background page scroll while mobile full-viewport chat sheet is open
  useEffect(() => {
    if (!isMobileViewport || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileViewport]);

  // Always anchor to the newest bottom messages when opening support chat
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => scrollMessagesToBottom(false));
    const timer = window.setTimeout(() => scrollMessagesToBottom(false), 120);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [scrollMessagesToBottom]);

  // Keep bottom messages anchored when new messages arrive or customer sends a message
  const lastMessageId = messages.length > 0 ? messages[messages.length - 1]?.id ?? '' : '';
  useEffect(() => {
    if (messages.length === 0) return;
    const container = messagesScrollRef.current;
    if (!container) return;
    const lastMsg = messages[messages.length - 1];
    const shouldScroll =
      Boolean(lastMsg && !lastMsg.isAdmin) ||
      shouldAutoScrollChatToBottom({
        reason: 'messages-changed',
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
      });
    if (shouldScroll) {
      const raf = window.requestAnimationFrame(() => scrollMessagesToBottom(false));
      return () => window.cancelAnimationFrame(raf);
    }
  }, [messages.length, lastMessageId, scrollMessagesToBottom]);

  const handleBackAction = useCallback(() => {
    AndroidBridge.haptic('light');
    onBack?.();
  }, [onBack]);

  useHardwareBackHandler(
    Boolean(onBack) && !lightboxImage,
    handleBackAction,
    BACK_PRIORITY_MODAL
  );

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

  const useMobileFixedSheet = isMobileViewport;

  const chatBody = (
    <div
      dir="rtl"
      data-testid="support-chat-view"
      data-mobile-sheet={useMobileFixedSheet ? 'true' : 'false'}
      data-keyboard-open={viewportFrame.isKeyboardOpen ? 'true' : 'false'}
      data-noir-scope={useMobileFixedSheet ? 'true' : undefined}
      style={
        useMobileFixedSheet
          ? {
              top: `${viewportFrame.topPx}px`,
              height: `${viewportFrame.heightPx}px`,
            }
          : undefined
      }
      className={
        useMobileFixedSheet
          ? 'fixed inset-x-0 z-50 flex flex-col overflow-hidden bg-[#EBF0F6] dark:bg-[#1B1E28]'
          : 'relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden flex flex-col'
      }
    >
      {!useMobileFixedSheet && (
        <span aria-hidden="true" className="nn-hairline-top-cyan" />
      )}

      {/* Header matching AdminInboxSection conversation top bar */}
      <div
        className={
          useMobileFixedSheet
            ? 'shrink-0 bg-[#EEF2F8]/95 dark:bg-[#202431]/95 backdrop-blur-xl border-b border-white/75 dark:border-white/[0.06] shadow-[0_6px_18px_-10px_rgba(30,36,51,0.16)] dark:shadow-[0_8px_20px_-10px_rgba(5,7,13,0.72)] px-3.5 pb-2.5 space-y-2'
            : 'shrink-0 space-y-2.5'
        }
        style={
          useMobileFixedSheet
            ? {
                paddingTop: 'max(var(--nitro-safe-top, 0px), 10px)',
              }
            : undefined
        }
      >
        <div
          className={`flex items-center justify-between gap-2 ${
            useMobileFixedSheet
              ? ''
              : 'pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={handleBackAction}
                data-testid="support-chat-back-btn"
                aria-label="العودة إلى الرئيسية"
                className="w-9 h-9 rounded-xl nn-header-chip text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer shrink-0"
              >
                <ArrowRight className="w-4 h-4 ltr:rotate-180" />
              </button>
            )}
            <span className="w-9 h-9 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/12 border border-purple-500/35 dark:border-[#C084FC]/30 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
              <MessageSquare className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate inline-flex items-center gap-1.5 max-w-full">
                <span className="truncate">الدعم الفني المباشر</span>
              </div>
              <div
                data-testid="support-chat-admin-subtitle"
                className="text-[10px] sm:text-[10.5px] leading-tight font-semibold text-violet-700 dark:text-[#C4B5FD]"
              >
                {formatSupportChatSubtitle({
                  displayName: supportAdminName,
                  isCloudSynced,
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenDiagnostics && (
              <button
                type="button"
                data-testid="support-open-diagnostics-btn"
                onClick={() => {
                  AndroidBridge.haptic('light');
                  onOpenDiagnostics();
                }}
                aria-label="فحص الاتصال"
                title="فحص الاتصال"
                className="h-8 px-2.5 rounded-xl nn-header-chip text-[10.5px] font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Wifi className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">فحص الاتصال</span>
              </button>
            )}
            <span
              data-testid="support-connection-status"
              className={`h-8 px-2.5 rounded-xl text-[10.5px] font-black border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                !isOnline
                  ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                  : isCloudSynced
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                  : 'nn-header-chip text-amber-800 dark:text-[#E8CFA0]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {formatSupportConnectionBadge({
                  isOnline,
                  isCloudSynced,
                  displayName: supportAdminName,
                })}
              </span>
            </span>
          </div>
        </div>

        {!isOnline && (
          <div
            role="status"
            data-testid="support-offline-banner"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2"
          >
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>لا يوجد اتصال بالإنترنت حالياً — تُحفظ رسائلك وتُرسل تلقائياً فور عودة الاتصال.</span>
          </div>
        )}

        {visibleNotices.length > 0 && (
          <section
            data-testid="nitro-support-inbox-notices"
            className="relative overflow-hidden rounded-2xl border border-amber-500/35 dark:border-[#D4B274]/40 bg-amber-500/10 dark:bg-[#D4B274]/10 p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-900 dark:text-[#F4F7FB]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-[#EAD2A2]" />
                <span>إشعارات NITRO SUPPORT</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-[#9AA5BC] tabular-nums">
                  {visibleNotices.length} إشعار
                </span>
                {visibleNotices.length > 1 && (
                  <button
                    type="button"
                    data-testid="nitro-support-inbox-clear-all-btn"
                    onClick={() => void handleDismissAll()}
                    className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/18 hover:bg-amber-500/28 text-[11px] font-black text-amber-800 dark:text-[#EAD2A2] cursor-pointer"
                  >
                    إخفاء الكل
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {visibleNotices.map((notice) => (
                <div
                  key={notice.id}
                  className="rounded-xl nn-surface-midnight p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-black text-amber-800 dark:text-[#EAD2A2]">
                    <span>{notice.titleAr}</span>
                    <span className="text-slate-500 dark:text-[#8E9BB0] font-mono tabular-nums">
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
                    className="min-h-[34px] px-3 rounded-lg nn-btn-secondary text-[11px] font-black cursor-pointer"
                  >
                    تمت القراءة وإخفاء
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Scrollable Messages Feed matching AdminInboxSection */}
      <div
        ref={messagesScrollRef}
        data-testid="support-chat-messages-scroll"
        aria-live="polite"
        aria-label="سجل رسائل الدعم الفني"
        className={
          useMobileFixedSheet
            ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-2'
            : 'space-y-2 min-h-[300px] h-[min(56dvh,540px)] max-h-[58dvh] overflow-y-auto overscroll-contain pe-1 flex-1'
        }
      >
        {messages.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4 space-y-2">
            <MessageSquare className="w-8 h-8 text-purple-600 dark:text-[#C084FC]" />
            <div className="text-sm font-black text-slate-900 dark:text-[#F4F7FB]">
              مرحباً بك في دعم نيترو
            </div>
            <p className="text-xs text-slate-600 dark:text-[#9AA5BC] max-w-xs leading-relaxed">
              {formatSupportEmptyPrompt(supportAdminName)}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isCustomer = !msg.isAdmin;
            const isWelcomeMsg = isWelcomeSystemMessage(msg);
            const welcomePrizeCode = extractWelcomeGiftCodeFromMessage(msg.text, msg);
            const isCodeCopied = copiedCodeMsgId === msg.id;
            const statusLabel = supportDeliveryStatusLabelAr(msg.deliveryStatus);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isCustomer ? 'items-start' : 'items-end'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-1.5 ${
                    isCustomer
                      ? 'bg-[#EAE6FB] dark:bg-[#2A2342] border border-violet-300/70 dark:border-[#8B5CF6]/42 text-[#1E2433] dark:text-[#F4F6FA] rounded-tr-sm shadow-[4px_4px_10px_rgba(163,177,198,0.34),-3px_-3px_8px_rgba(255,255,255,0.82)] dark:shadow-[4px_4px_12px_rgba(7,8,13,0.72)]'
                      : 'bg-[#FAF5EA] dark:bg-[#2B2620] border border-amber-400/42 dark:border-[#D4B274]/42 text-[#1E2433] dark:text-[#F4F6FA] rounded-tl-sm shadow-[4px_4px_10px_rgba(163,177,198,0.32),-3px_-3px_8px_rgba(255,255,255,0.82)] dark:shadow-[4px_4px_12px_rgba(7,8,13,0.72)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-[10px] font-bold">
                    <span
                      className={
                        msg.isAdmin
                          ? 'text-amber-800 dark:text-[#E8CFA0] inline-flex items-center gap-1'
                          : 'text-purple-700 dark:text-[#C084FC]'
                      }
                    >
                      {isWelcomeMsg ? (
                        <Gift className="w-3 h-3" />
                      ) : msg.isAdmin ? (
                        <ShieldCheck className="w-3 h-3" />
                      ) : null}
                      <span>
                        {isWelcomeMsg
                          ? 'هدية ترحيب نيترو'
                          : msg.isAdmin
                            ? formatSupportAdminSenderLabel(supportAdminName)
                            : 'أنت'}
                      </span>
                    </span>
                    <span className="text-slate-500 dark:text-[#9AA5BC] font-mono tabular-nums">
                      {formatMessageTime(msg.timestampMillis)}
                    </span>
                  </div>
                  <SupportMessageMediaView
                    message={msg}
                    onOpenImage={(url, caption) => setLightboxImage({ url, caption })}
                  />
                  {(!msg.mediaType ||
                    (msg.text !== '📷 صورة' && !msg.text.startsWith('🎤 رسالة صوتية'))) && (
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  )}
                  {welcomePrizeCode && (
                    <div
                      data-testid="welcome-gift-code-card"
                      className="rounded-xl border border-amber-500/40 dark:border-[#D4B274]/45 bg-white/75 dark:bg-[#0A0F1C]/80 px-2.5 py-2 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[9.5px] font-bold text-amber-800 dark:text-[#EAD2A2]">
                          كود الجائزة الجاهز للتفعيل
                        </div>
                        <div
                          dir="ltr"
                          className="text-sm font-black font-mono tracking-wider text-slate-900 dark:text-[#F8FAFC] select-all truncate"
                        >
                          {welcomePrizeCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="welcome-gift-copy-btn"
                        aria-label="نسخ كود الجائزة"
                        onClick={() => void handleCopyWelcomeCode(msg.id, welcomePrizeCode)}
                        className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/45 text-[11px] font-black text-amber-900 dark:text-[#F6E2B8] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {isCodeCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ الكود</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                  {isCustomer ? (
                    <div className="flex items-center justify-end gap-1.5 text-[9px] text-slate-500 dark:text-[#9CA8C7]">
                      {msg.deliveryStatus === 'READ' ? (
                        <CheckCheck className="w-3 h-3 text-purple-600 dark:text-[#C084FC]" />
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
                  ) : (
                    <div className="text-[9px] text-slate-500 dark:text-[#9CA8C7] text-left">
                      {statusLabel}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} aria-hidden="true" className="h-0.5 shrink-0" />
      </div>

      {/* Pinned Compact Composer Dock matching AdminInboxSection */}
      <div
        data-testid="support-chat-composer-dock"
        onFocusCapture={() => {
          composerFocusedRef.current = true;
          syncViewportFrame(true);
          window.setTimeout(() => syncViewportFrame(true), 180);
          window.setTimeout(() => scrollMessagesToBottom(false), 320);
        }}
        onBlurCapture={() => {
          composerFocusedRef.current = false;
          window.setTimeout(() => syncViewportFrame(false), 120);
        }}
        className={
          useMobileFixedSheet
            ? 'shrink-0 bg-[#EEF2F8]/95 dark:bg-[#202431]/95 backdrop-blur-xl border-t border-white/80 dark:border-white/[0.06] shadow-[0_-6px_18px_-10px_rgba(30,36,51,0.16)] dark:shadow-[0_-8px_20px_-10px_rgba(5,7,13,0.72)] px-3 pt-2.5'
            : 'shrink-0'
        }
        style={
          useMobileFixedSheet
            ? {
                paddingBottom: viewportFrame.bottomSafeAreaActive
                  ? 'max(var(--nitro-safe-bottom, 0px), 12px)'
                  : '8px',
              }
            : undefined
        }
      >
        <SupportMediaComposer
          draft={draft}
          onDraftChange={setDraft}
          placeholder="اكتب رسالتك لفريق الدعم..."
          inputAriaLabel="اكتب رسالتك لفريق الدعم"
          inputTestId="customer-support-input"
          submitTestId="customer-support-submit"
          submitLabel="إرسال"
          isSending={isSending}
          compact
          onSend={({ text, media }) => submitText(text, true, media)}
        />
      </div>

      <SupportImageLightbox
        imageUrl={lightboxImage?.url ?? null}
        caption={lightboxImage?.caption}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );

  if (useMobileFixedSheet && typeof document !== 'undefined' && document.body) {
    return createPortal(chatBody, document.body);
  }
  return chatBody;
}
