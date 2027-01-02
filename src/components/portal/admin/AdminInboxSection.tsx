import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  CheckCheck,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  ThreadStatusFilter,
} from '../../../types/nitroFeatures';
import {
  filterAdminSupportThreads,
  resolveAdminInboxTargetThread,
  supportDeliveryStatusLabelAr,
} from '../../../utils/adminHubLogic';
import { getEffectiveThreadUnreadByAdmin } from '../../../utils/adminManagementLogic';
import {
  buildSupportMessagePreviewText,
  evaluateTripleTap,
  normalizeHiddenThreadUid,
  type SupportMediaAttachment,
} from '../../../utils/supportMediaLogic';
import {
  SupportImageLightbox,
  SupportMediaComposer,
  SupportMessageMediaView,
} from '../SupportMediaComponents';
import {
  computeAdminChatViewportFrame,
  isMobileChatViewportWidth,
  shouldAutoScrollChatToBottom,
  type AdminChatViewportFrame,
} from '../../../utils/adminInboxViewportLogic';
import {
  BACK_PRIORITY_MODAL,
  useHardwareBackHandler,
} from '../../../utils/hardwareBackNavigation';
import {
  DEFAULT_SUPPORT_ADMIN_NAME,
  formatSupportAdminSenderLabel,
  normalizeSupportAdminDisplayName,
} from '../../../utils/supportProfileLogic';

interface AdminInboxSectionProps {
  threads: AdminSupportThread[];
  customers?: AdminCustomerRecord[];
  adminDisplayName?: string;
  selectedChatTarget?: {
    uid: string;
    userName: string;
    userPhone: string;
  } | null;
  openHiddenModalToken?: number;
  onClearChatTarget?: () => void;
  onSelectThread: (uid: string) => void;
  onNavigateToCustomer?: (uid: string) => void;
  onSetThreadHidden?: (params: {
    uid: string;
    isHidden: boolean;
    userName?: string;
    userPhone?: string;
  }) => Promise<void> | void;
  onUpdateThreadStatus: (
    uid: string,
    status: 'OPEN' | 'RESOLVED' | 'PENDING_SYNC'
  ) => Promise<void> | void;
  onSendReply: (params: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    text: string;
    media?: SupportMediaAttachment | null;
  }) => Promise<void> | void;
}

const THREAD_FILTERS: Array<{ id: ThreadStatusFilter; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'UNREAD', label: 'غير مقروء' },
  { id: 'PENDING', label: 'بانتظار الرد' },
  { id: 'RESOLVED', label: 'تمت المعالجة' },
];

function formatTime(millis: number): string {
  try {
    return new Date(millis).toLocaleTimeString('ar-YE', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminInboxSection({
  threads,
  customers = [],
  adminDisplayName = DEFAULT_SUPPORT_ADMIN_NAME,
  selectedChatTarget,
  openHiddenModalToken = 0,
  onClearChatTarget,
  onSelectThread,
  onNavigateToCustomer,
  onSetThreadHidden,
  onUpdateThreadStatus,
  onSendReply,
}: AdminInboxSectionProps) {
  const [selectedUid, setSelectedUid] = useState<string>(
    () => selectedChatTarget?.uid ?? ''
  );
  const [activeHiddenUid, setActiveHiddenUid] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ThreadStatusFilter>('ALL');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [hiddenBusyUid, setHiddenBusyUid] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption?: string;
  } | null>(null);
  const sendingRef = useRef(false);

  // Secret triple-tap hidden conversations modal state
  const tapTimestampsRef = useRef<number[]>([]);
  const [hiddenModalOpen, setHiddenModalOpen] = useState(false);
  const [hiddenSearch, setHiddenSearch] = useState('');
  const [newHiddenMode, setNewHiddenMode] = useState<'list' | 'pick' | 'custom'>('list');
  const [customHiddenName, setCustomHiddenName] = useState('');
  const [customHiddenPhone, setCustomHiddenPhone] = useState('');
  const [customHiddenError, setCustomHiddenError] = useState<string | null>(null);

  // Mobile keyboard & visualViewport synchronization for active conversation
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerFocusedRef = useRef(false);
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

  useEffect(() => {
    if (openHiddenModalToken > 0) {
      setHiddenModalOpen(true);
      setNewHiddenMode('list');
    }
  }, [openHiddenModalToken]);

  useEffect(() => {
    if (!hiddenModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHiddenModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hiddenModalOpen]);

  const effectiveThreads = useMemo(() => {
    if (!selectedChatTarget) return threads;
    if (threads.some((t) => t.uid === selectedChatTarget.uid)) return threads;
    return [resolveAdminInboxTargetThread(threads, selectedChatTarget), ...threads];
  }, [threads, selectedChatTarget]);

  const visibleThreads = useMemo(
    () =>
      filterAdminSupportThreads({
        threads: effectiveThreads,
        searchQuery,
        statusFilter,
        includeHidden: false,
      }),
    [effectiveThreads, searchQuery, statusFilter]
  );

  const hiddenThreads = useMemo(
    () =>
      effectiveThreads
        .filter((t) => t.isHidden)
        .sort((a, b) => b.updatedAtMillis - a.updatedAtMillis),
    [effectiveThreads]
  );

  const pickableForHiding = useMemo(() => {
    const q = hiddenSearch.trim().toLowerCase();
    const visibleExisting = effectiveThreads
      .filter((t) => !t.isHidden)
      .map((t) => ({
        uid: t.uid,
        name: t.userName,
        phone: t.userPhone,
        source: 'thread' as const,
      }));
    const existingUids = new Set(effectiveThreads.map((t) => t.uid));
    const extraCustomers = customers
      .filter((c) => !c.isDeleted && !existingUids.has(c.uid))
      .map((c) => ({
        uid: c.uid,
        name: c.fullName || 'مشترك نيترو',
        phone: c.phone || '',
        source: 'customer' as const,
      }));
    const combined = [...visibleExisting, ...extraCustomers];
    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.uid.toLowerCase().includes(q)
    );
  }, [effectiveThreads, customers, hiddenSearch]);

  useEffect(() => {
    if (!selectedChatTarget?.uid) return;
    const matched = threads.find((t) => t.uid === selectedChatTarget.uid);
    if (matched?.isHidden) {
      setActiveHiddenUid(matched.uid);
    } else {
      setActiveHiddenUid(null);
      setSelectedUid(selectedChatTarget.uid);
    }
    setStatusFilter('ALL');
    setSearchQuery('');
    onSelectThread(selectedChatTarget.uid);
  }, [selectedChatTarget?.uid, threads, onSelectThread]);

  const activeThread = useMemo(() => {
    if (activeHiddenUid) {
      return (
        effectiveThreads.find((t) => t.uid === activeHiddenUid) ?? null
      );
    }
    if (!selectedUid) return null;
    return (
      effectiveThreads.find((t) => t.uid === selectedUid && !t.isHidden) ?? null
    );
  }, [activeHiddenUid, effectiveThreads, selectedUid]);

  const activeThreadUnreadCount = activeThread
    ? getEffectiveThreadUnreadByAdmin(activeThread)
    : 0;

  useEffect(() => {
    if (!activeThread || activeThreadUnreadCount <= 0) return;
    onSelectThread(activeThread.uid);
  }, [activeThread?.uid, activeThreadUnreadCount, onSelectThread]);

  function handleHeaderTripleTap() {
    const res = evaluateTripleTap(tapTimestampsRef.current, Date.now());
    tapTimestampsRef.current = res.nextTimestamps;
    if (res.triggered) {
      setHiddenModalOpen(true);
      setNewHiddenMode('list');
      setCustomHiddenError(null);
    }
  }

  function handleSelect(uid: string) {
    setActiveHiddenUid(null);
    setSelectedUid(uid);
    if (onClearChatTarget && selectedChatTarget?.uid !== uid) {
      onClearChatTarget();
    }
    onSelectThread(uid);
  }

  const handleBackToList = useCallback(() => {
    setActiveHiddenUid(null);
    setSelectedUid('');
    onClearChatTarget?.();
  }, [onClearChatTarget]);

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

      // Update resting baseline height when viewport grows (keyboard closed / orientation change)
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

  // Sync mobile full-viewport chat sheet with visualViewport / soft keyboard
  useEffect(() => {
    if (!activeThread || typeof window === 'undefined') return;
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
  }, [activeThread?.uid, syncViewportFrame]);

  // Prevent background page scroll while mobile full-viewport chat is active
  useEffect(() => {
    if (!activeThread || !isMobileViewport || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeThread?.uid, isMobileViewport]);

  // Always anchor to the newest bottom messages when opening a thread
  useEffect(() => {
    if (!activeThread) return;
    const raf = window.requestAnimationFrame(() => scrollMessagesToBottom(false));
    const timer = window.setTimeout(() => scrollMessagesToBottom(false), 120);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [activeThread?.uid, scrollMessagesToBottom]);

  // Keep bottom messages anchored when new messages arrive or admin sends a reply
  const activeMessagesCount = activeThread?.messages.length ?? 0;
  const lastActiveMessageId =
    activeThread && activeThread.messages.length > 0
      ? activeThread.messages[activeThread.messages.length - 1]?.id
      : '';
  useEffect(() => {
    if (!activeThread || activeMessagesCount === 0) return;
    const container = messagesScrollRef.current;
    if (!container) return;
    const lastMsg = activeThread.messages[activeThread.messages.length - 1];
    const shouldScroll =
      Boolean(lastMsg?.isAdmin) ||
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
  }, [activeThread?.uid, activeMessagesCount, lastActiveMessageId, scrollMessagesToBottom]);

  useHardwareBackHandler(
    Boolean(activeThread) && !hiddenModalOpen && !lightboxImage,
    handleBackToList,
    BACK_PRIORITY_MODAL
  );

  function handleOpenHiddenThread(uid: string) {
    setActiveHiddenUid(uid);
    setHiddenModalOpen(false);
    onSelectThread(uid);
  }

  async function handleToggleHide(params: {
    uid: string;
    isHidden: boolean;
    userName?: string;
    userPhone?: string;
  }) {
    if (!onSetThreadHidden || hiddenBusyUid) return;
    setHiddenBusyUid(params.uid);
    try {
      await onSetThreadHidden(params);
      if (!params.isHidden && activeHiddenUid === params.uid) {
        setActiveHiddenUid(null);
        setSelectedUid(params.uid);
      } else if (params.isHidden && selectedUid === params.uid) {
        setSelectedUid('');
      }
    } finally {
      setHiddenBusyUid(null);
    }
  }

  async function handleCreateCustomHiddenThread(e: FormEvent) {
    e.preventDefault();
    const cleanName = customHiddenName.trim();
    if (cleanName.length < 2) {
      setCustomHiddenError('يرجى إدخال اسم لا يقل عن حرفين.');
      return;
    }
    setCustomHiddenError(null);
    const uid = normalizeHiddenThreadUid(cleanName);
    const cleanPhone = customHiddenPhone.trim().slice(0, 20);
    await handleToggleHide({
      uid,
      isHidden: true,
      userName: cleanName,
      userPhone: cleanPhone,
    });
    setCustomHiddenName('');
    setCustomHiddenPhone('');
    setActiveHiddenUid(uid);
    setHiddenModalOpen(false);
  }

  async function submitReply(
    text: string,
    fromDraft = false,
    media?: SupportMediaAttachment | null
  ) {
    const clean = buildSupportMessagePreviewText({
      text,
      mediaType: media?.mediaType,
      mediaDurationSeconds: media?.mediaDurationSeconds,
    });
    if (!clean || !activeThread || sending || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    if (fromDraft) {
      setReplyText('');
    }
    try {
      await onSendReply({
        customerUid: activeThread.uid,
        customerName: activeThread.userName,
        customerPhone: activeThread.userPhone,
        text: clean,
        media: media ?? null,
      });
    } catch {
      if (fromDraft && text.trim()) {
        setReplyText((prev) => (prev ? prev : text));
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleToggleThreadStatus() {
    if (!activeThread || statusBusy) return;
    setStatusBusy(true);
    try {
      await onUpdateThreadStatus(
        activeThread.uid,
        activeThread.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED'
      );
    } finally {
      setStatusBusy(false);
    }
  }

  return (
    <div className="space-y-3.5" data-testid="admin-inbox-section">
      {/* Threads Selector + Filters + Search (Shown first until a customer is selected) */}
      {!activeThread && (
        <div
          data-testid="admin-inbox-list-view"
          className="relative rounded-[22px] hud-glass-panel nn-surface-smoked p-3.5 sm:p-4 space-y-3 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-hairline-top-gold" />
          <div className="flex items-center justify-between text-xs font-black text-slate-900 dark:text-[#F4F6FA]">
            <span
              onClick={handleHeaderTripleTap}
              data-testid="admin-inbox-title-trigger"
              className="inline-flex items-center gap-1.5 select-none cursor-default"
            >
              <MessageSquare className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
              <span>صندوق رسائل الدعم ({visibleThreads.length})</span>
            </span>
            <span className="nn-eyebrow text-[10px] text-amber-700 dark:text-[#D4B274]">
              MT CONCIERGE DESK
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {THREAD_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap cursor-pointer border ${
                  statusFilter === f.id
                    ? 'bg-purple-500/14 dark:bg-[#C084FC]/14 border-purple-500/45 dark:border-[#C084FC]/45 text-purple-800 dark:text-[#C084FC]'
                    : 'bg-slate-100/90 dark:bg-white/[0.04] border-slate-300/80 dark:border-white/[0.08] text-slate-600 dark:text-[#9AA5BC]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-[#9AA5BC] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم العميل، UID، أو محتوى الرسالة..."
              aria-label="بحث في صندوق الدعم"
              className="w-full h-9 pr-9 pl-3 rounded-xl nn-input-shell text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none"
            />
          </div>

          {visibleThreads.length === 0 ? (
            <div className="text-xs text-slate-600 dark:text-[#9AA5BC] text-center py-8">
              لا توجد محادثات دعم مطابقة للتصفية الحالية.
            </div>
          ) : (
            <div className="space-y-2 max-h-[65vh] overflow-y-auto pe-1">
              {visibleThreads.map((thread) => {
                const effectiveUnread = getEffectiveThreadUnreadByAdmin(thread);
                const hasUnread = effectiveUnread > 0;
                return (
                  <button
                    key={thread.uid}
                    type="button"
                    onClick={() => handleSelect(thread.uid)}
                    data-testid={`admin-thread-${thread.uid}`}
                    className={`w-full p-3 rounded-2xl text-right flex items-center justify-between gap-2.5 cursor-pointer transition-all border ${
                      hasUnread
                        ? 'bg-amber-500/10 dark:bg-[#D4B274]/12 border-amber-500/40 dark:border-[#D4B274]/45'
                        : 'nn-surface-midnight hover:border-purple-500/35 dark:hover:border-[#C084FC]/35'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                          hasUnread
                            ? 'bg-amber-500/14 dark:bg-[#D4B274]/18 border-amber-500/40 dark:border-[#D4B274]/45 text-amber-700 dark:text-[#E8CFA0]'
                            : 'bg-purple-500/10 dark:bg-[#C084FC]/12 border-purple-500/30 dark:border-[#C084FC]/30 text-purple-700 dark:text-[#C084FC]'
                        }`}
                      >
                        <User className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                            {thread.userName}
                          </span>
                          <span dir="ltr" className="text-[9.5px] font-mono text-slate-500 dark:text-[#7E8AA4]">
                            {thread.uid.slice(0, 10)}
                          </span>
                          {thread.status === 'RESOLVED' && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 dark:bg-emerald-500/20 text-[9px] font-black text-emerald-700 dark:text-emerald-300">
                              مكتملة
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[11px] truncate ${
                            hasUnread
                              ? 'font-bold text-slate-800 dark:text-slate-100'
                              : 'text-slate-600 dark:text-[#9AA5BC]'
                          }`}
                        >
                          {thread.lastMessage || 'لا توجد رسائل بعد'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="text-[9.5px] font-mono text-slate-500 dark:text-[#7E8AA4]">
                        {formatTime(thread.updatedAtMillis)}
                      </span>
                      {hasUnread && (
                        <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-amber-600 dark:bg-[#D4B274] text-white dark:text-[#151822] text-[10px] font-black flex items-center justify-center tabular-nums">
                          {effectiveUnread}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Expanded Active Conversation & Reply Box */}
      {activeThread && (() => {
        const useMobileFixedSheet = isMobileViewport;
        const chatBody = (
          <div
            dir="rtl"
            data-testid="admin-inbox-chat-view"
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
                ? `fixed inset-x-0 z-50 flex flex-col overflow-hidden bg-[#EBF0F6] dark:bg-[#1B1E28] ${
                    activeThread.isHidden
                      ? 'border-t-2 border-amber-500/55 dark:border-[#D4B274]/55'
                      : ''
                  }`
                : `relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 space-y-3 overflow-hidden flex flex-col ${
                    activeThread.isHidden
                      ? 'border border-amber-500/45 dark:border-[#D4B274]/45'
                      : ''
                  }`
            }
          >
            {!useMobileFixedSheet && (
              <span aria-hidden="true" className="nn-hairline-top-cyan" />
            )}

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
              {activeThread.isHidden && (
                <div className="rounded-xl bg-amber-500/12 dark:bg-[#D4B274]/14 border border-amber-500/35 dark:border-[#D4B274]/40 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-black text-amber-800 dark:text-[#E8CFA0]">
                    <Lock className="w-3.5 h-3.5" />
                    <span>محادثة مخفية</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onSetThreadHidden && (
                      <button
                        type="button"
                        disabled={hiddenBusyUid === activeThread.uid}
                        onClick={() =>
                          void handleToggleHide({
                            uid: activeThread.uid,
                            isHidden: false,
                            userName: activeThread.userName,
                            userPhone: activeThread.userPhone,
                          })
                        }
                        className="h-7 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>إظهار بالصندوق</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleBackToList}
                      className="h-7 px-2 rounded-lg nn-header-chip text-slate-600 dark:text-[#9AA5BC] font-bold cursor-pointer"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`flex items-center justify-between gap-2 ${
                  useMobileFixedSheet
                    ? ''
                    : 'pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    data-testid="inbox-back-to-list-btn"
                    aria-label="العودة إلى قائمة العملاء"
                    className="w-9 h-9 rounded-xl nn-header-chip text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ArrowRight className="w-4 h-4 ltr:rotate-180" />
                  </button>
                  <div className="min-w-0">
                    {onNavigateToCustomer && !activeThread.uid.startsWith('hidden_') ? (
                      <button
                        type="button"
                        onClick={() => onNavigateToCustomer(activeThread.uid)}
                        data-testid="inbox-active-customer-link"
                        title="الانتقال إلى حساب العميل"
                        className="text-xs sm:text-sm font-black text-purple-700 dark:text-[#C084FC] hover:underline inline-flex items-center gap-1.5 cursor-pointer max-w-full text-right"
                      >
                        <span className="truncate">{activeThread.userName}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      </button>
                    ) : (
                      <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate">
                        {activeThread.userName}
                      </div>
                    )}
                    <div
                      dir="ltr"
                      className="text-[10.5px] font-mono text-purple-700 dark:text-[#93C5FD] text-right truncate"
                    >
                      {activeThread.userPhone || '—'} · {activeThread.uid}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => void handleToggleThreadStatus()}
                  className={`h-8 px-2.5 rounded-xl text-[10.5px] font-black border inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 ${
                    activeThread.status === 'RESOLVED'
                      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                      : 'nn-header-chip text-amber-800 dark:text-[#E8CFA0]'
                  }`}
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>
                    {activeThread.status === 'RESOLVED'
                      ? 'إعادة فتح المحادثة'
                      : 'تمييز كمكتملة'}
                  </span>
                </button>
              </div>
            </div>

            <div
              ref={messagesScrollRef}
              data-testid="admin-inbox-messages-scroll"
              className={
                useMobileFixedSheet
                  ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-2'
                  : 'space-y-2 min-h-[140px] max-h-[58dvh] overflow-y-auto overscroll-contain pe-1 flex-1'
              }
            >
              {activeThread.messages.length === 0 ? (
                <div className="text-xs text-slate-600 dark:text-[#9AA5BC] text-center py-10">
                  لا توجد رسائل محملة في هذه المحادثة بعد.
                </div>
              ) : (
                activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.isAdmin ? 'items-start' : 'items-end'
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-1.5 ${
                        msg.isAdmin
                          ? 'bg-[#FAF5EA] dark:bg-[#2B2620] border border-amber-400/42 dark:border-[#D4B274]/42 text-[#1E2433] dark:text-[#F4F6FA] rounded-tr-sm shadow-[4px_4px_10px_rgba(163,177,198,0.32),-3px_-3px_8px_rgba(255,255,255,0.82)] dark:shadow-[4px_4px_12px_rgba(7,8,13,0.72)]'
                          : 'bg-[#EAE6FB] dark:bg-[#2A2342] border border-violet-300/70 dark:border-[#8B5CF6]/42 text-[#1E2433] dark:text-[#F4F6FA] rounded-tl-sm shadow-[4px_4px_10px_rgba(163,177,198,0.34),-3px_-3px_8px_rgba(255,255,255,0.82)] dark:shadow-[4px_4px_12px_rgba(7,8,13,0.72)]'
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
                          {msg.isAdmin && <ShieldCheck className="w-3 h-3" />}
                          <span>
                            {msg.isAdmin
                              ? formatSupportAdminSenderLabel(adminDisplayName)
                              : activeThread.userName}
                          </span>
                        </span>
                        <span className="text-slate-500 dark:text-[#9AA5BC] font-mono tabular-nums">
                          {formatTime(msg.timestampMillis)}
                        </span>
                      </div>
                      <SupportMessageMediaView
                        message={msg}
                        onOpenImage={(url, caption) =>
                          setLightboxImage({ url, caption })
                        }
                      />
                      {(!msg.mediaType ||
                        (msg.text !== '📷 صورة' &&
                          !msg.text.startsWith('🎤 رسالة صوتية'))) && (
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      )}
                      <div className="text-[9px] text-slate-500 dark:text-[#9CA8C7] text-left">
                        {supportDeliveryStatusLabelAr(msg.deliveryStatus)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} aria-hidden="true" className="h-0.5 shrink-0" />
            </div>

            {/* Reply Composer with Image & Voice Recording */}
            <div
              data-testid="admin-inbox-composer-dock"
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
                draft={replyText}
                onDraftChange={setReplyText}
                placeholder={`اكتب رد ${normalizeSupportAdminDisplayName(adminDisplayName)} لـ ${activeThread.userName}...`}
                inputAriaLabel="كتابة رد الإدارة"
                inputTestId="admin-reply-input"
                submitTestId="admin-reply-submit"
                submitLabel="رد"
                isSending={sending}
                compact
                onSend={({ text, media }) => submitReply(text, true, media)}
              />
            </div>
          </div>
        );

        if (useMobileFixedSheet && typeof document !== 'undefined' && document.body) {
          return createPortal(chatBody, document.body);
        }
        return chatBody;
      })()}

      {/* Secret Hidden Conversations Modal (Triple-Tap Trigger) */}
      {hiddenModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hidden-chats-modal-title"
          data-testid="hidden-chats-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHiddenModalOpen(false);
          }}
          className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
        >
          <div className="w-full max-w-md rounded-[24px] hud-glass-panel p-4 sm:p-5 space-y-3.5 max-h-[86vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-amber-500/16 border border-amber-500/40 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h4
                    id="hidden-chats-modal-title"
                    className="text-sm font-black text-slate-900 dark:text-white truncate"
                  >
                    المحادثات المخفية ({hiddenThreads.length})
                  </h4>
                  <p className="text-[10.5px] font-bold text-slate-500 dark:text-[#9CA8C7] truncate">
                    إدارة الرسائل الخاصة المخفية من صندوق الدعم
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHiddenModalOpen(false)}
                aria-label="إغلاق نافذة المحادثات المخفية"
                data-testid="close-hidden-chats-modal-btn"
                className="w-9 h-9 rounded-xl hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setNewHiddenMode('list')}
                className={`h-8 rounded-xl text-[10.5px] font-black border cursor-pointer ${
                  newHiddenMode === 'list'
                    ? 'hud-tab-active border-purple-500/50 dark:border-[#C084FC]/50'
                    : 'hud-subpanel text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                المخفية ({hiddenThreads.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewHiddenMode('pick');
                  setHiddenSearch('');
                }}
                data-testid="hidden-tab-pick-btn"
                className={`h-8 rounded-xl text-[10.5px] font-black border cursor-pointer ${
                  newHiddenMode === 'pick'
                    ? 'hud-tab-active border-purple-500/50 dark:border-[#C084FC]/50'
                    : 'hud-subpanel text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                إخفاء محادثة
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewHiddenMode('custom');
                  setCustomHiddenError(null);
                }}
                data-testid="hidden-tab-new-btn"
                className={`h-8 rounded-xl text-[10.5px] font-black border inline-flex items-center justify-center gap-1 cursor-pointer ${
                  newHiddenMode === 'custom'
                    ? 'hud-tab-active border-purple-500/50 dark:border-[#C084FC]/50'
                    : 'hud-subpanel text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>جديدة</span>
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pe-0.5">
              {newHiddenMode === 'list' && (
                hiddenThreads.length === 0 ? (
                  <div className="rounded-2xl hud-subpanel p-6 text-center space-y-2">
                    <EyeOff className="w-6 h-6 mx-auto text-slate-400 dark:text-[#9CA8C7]" />
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      لا توجد محادثات مخفية حالياً.
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#9CA8C7]">
                      يمكنك إخفاء أي محادثة موجودة أو إنشاء محادثة مخفية جديدة من التبويبات بالأعلى.
                    </p>
                  </div>
                ) : (
                  hiddenThreads.map((ht) => (
                    <div
                      key={ht.uid}
                      data-testid={`hidden-thread-item-${ht.uid}`}
                      className="rounded-2xl hud-subpanel p-3 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenHiddenThread(ht.uid)}
                        className="flex-1 min-w-0 text-right cursor-pointer"
                      >
                        <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                          {ht.userName}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                          {ht.lastMessage || 'اضغط لفتح المحادثة'}
                        </p>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onNavigateToCustomer && !ht.uid.startsWith('hidden_') && (
                          <button
                            type="button"
                            onClick={() => {
                              setHiddenModalOpen(false);
                              onNavigateToCustomer(ht.uid);
                            }}
                            aria-label={`فتح حساب ${ht.userName}`}
                            className="h-8 w-8 rounded-lg hud-action-tile text-purple-700 dark:text-[#C084FC] flex items-center justify-center cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onSetThreadHidden && (
                          <button
                            type="button"
                            disabled={hiddenBusyUid === ht.uid}
                            onClick={() =>
                              void handleToggleHide({
                                uid: ht.uid,
                                isHidden: false,
                                userName: ht.userName,
                                userPhone: ht.userPhone,
                              })
                            }
                            data-testid={`unhide-thread-btn-${ht.uid}`}
                            className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>إظهار</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )
              )}

              {newHiddenMode === 'pick' && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={hiddenSearch}
                      onChange={(e) => setHiddenSearch(e.target.value)}
                      placeholder="ابحث عن محادثة أو عميل لإخفائه..."
                      className="w-full h-9 pr-9 pl-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                  {pickableForHiding.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-[#9CA8C7] text-center py-4">
                      لا توجد نتائج متاحة للإخفاء.
                    </div>
                  ) : (
                    pickableForHiding.map((item) => (
                      <div
                        key={item.uid}
                        className="rounded-xl hud-subpanel px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {item.name}
                          </div>
                          <div
                            dir="ltr"
                            className="text-[10px] font-mono text-slate-500 dark:text-[#9CA8C7] text-right truncate"
                          >
                            {item.phone || item.uid.slice(0, 12)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={hiddenBusyUid === item.uid}
                          onClick={() =>
                            void handleToggleHide({
                              uid: item.uid,
                              isHidden: true,
                              userName: item.name,
                              userPhone: item.phone,
                            })
                          }
                          data-testid={`hide-thread-btn-${item.uid}`}
                          className="h-8 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>إخفاء</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {newHiddenMode === 'custom' && (
                <form
                  onSubmit={(e) => void handleCreateCustomHiddenThread(e)}
                  className="rounded-2xl hud-subpanel p-3.5 space-y-2.5"
                >
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                      اسم المحادثة المخفية
                    </span>
                    <input
                      type="text"
                      value={customHiddenName}
                      onChange={(e) => setCustomHiddenName(e.target.value)}
                      placeholder="مثال: متابعة خاصة - أبو محمد"
                      data-testid="new-hidden-chat-name-input"
                      className="w-full h-10 rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                      رقم الهاتف (اختياري)
                    </span>
                    <input
                      type="tel"
                      dir="ltr"
                      value={customHiddenPhone}
                      onChange={(e) => setCustomHiddenPhone(e.target.value)}
                      placeholder="77XXXXXXX"
                      className="w-full h-10 rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                    />
                  </label>
                  {customHiddenError && (
                    <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">
                      {customHiddenError}
                    </p>
                  )}
                  <button
                    type="submit"
                    data-testid="create-hidden-chat-submit-btn"
                    className="w-full min-h-[42px] rounded-xl hud-cta-primary text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة وفتح المحادثة المخفية</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <SupportImageLightbox
        imageUrl={lightboxImage?.url ?? null}
        caption={lightboxImage?.caption}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
}
