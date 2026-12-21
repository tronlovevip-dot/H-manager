import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCheck,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import type {
  AdminSupportThread,
  ThreadStatusFilter,
} from '../../../types/nitroFeatures';
import {
  filterAdminSupportThreads,
  resolveAdminInboxTargetThread,
  supportDeliveryStatusLabelAr,
} from '../../../utils/adminHubLogic';

interface AdminInboxSectionProps {
  threads: AdminSupportThread[];
  selectedChatTarget?: {
    uid: string;
    userName: string;
    userPhone: string;
  } | null;
  onClearChatTarget?: () => void;
  onSelectThread: (uid: string) => void;
  onUpdateThreadStatus: (
    uid: string,
    status: 'OPEN' | 'RESOLVED' | 'PENDING_SYNC'
  ) => Promise<void> | void;
  onSendReply: (params: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    text: string;
  }) => Promise<void> | void;
}

const ADMIN_QUICK_REPLIES = [
  'أهلاً بك، تم فحص حسابك والباقة تعمل بنجاح.',
  'تمت إضافة نقطة نيترو مجانية في حسابك، جرب حظك في بطائق نيترو الآن!',
  'تم تجهيز كرت الهدية المخصص لحسابك ويمكنك نسخه واستخدامه.',
];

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
  selectedChatTarget,
  onClearChatTarget,
  onSelectThread,
  onUpdateThreadStatus,
  onSendReply,
}: AdminInboxSectionProps) {
  const [selectedUid, setSelectedUid] = useState<string>(
    () => selectedChatTarget?.uid ?? threads[0]?.uid ?? ''
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ThreadStatusFilter>('ALL');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const sendingRef = useRef(false);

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
      }),
    [effectiveThreads, searchQuery, statusFilter]
  );

  useEffect(() => {
    if (!selectedChatTarget?.uid) return;
    setSelectedUid(selectedChatTarget.uid);
    setStatusFilter('ALL');
    setSearchQuery('');
    onSelectThread(selectedChatTarget.uid);
  }, [selectedChatTarget?.uid, onSelectThread]);

  useEffect(() => {
    if (!selectedUid && visibleThreads.length > 0) {
      setSelectedUid(visibleThreads[0].uid);
    }
  }, [selectedUid, visibleThreads]);

  const activeThread =
    visibleThreads.find((t) => t.uid === selectedUid) ??
    visibleThreads[0] ??
    null;

  useEffect(() => {
    if (!activeThread || activeThread.unreadByAdmin <= 0) return;
    onSelectThread(activeThread.uid);
  }, [activeThread?.uid, activeThread?.unreadByAdmin, onSelectThread]);

  function handleSelect(uid: string) {
    setSelectedUid(uid);
    if (onClearChatTarget && selectedChatTarget?.uid !== uid) {
      onClearChatTarget();
    }
    onSelectThread(uid);
  }

  async function submitReply(text: string, fromDraft = false) {
    const clean = text.trim();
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
      });
    } catch {
      if (fromDraft) {
        setReplyText((prev) => (prev ? prev : clean));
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

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitReply(replyText, true);
  }

  return (
    <div className="space-y-3.5" data-testid="admin-inbox-section">
      {/* Threads Selector + Filters + Search */}
      <div className="rounded-[22px] hud-glass-panel p-3.5 space-y-2.5 overflow-hidden">
        <div className="flex items-center justify-between text-xs font-black text-slate-900 dark:text-white">
          <span className="inline-flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
            <span>صندوق رسائل الدعم ({visibleThreads.length})</span>
          </span>
          <span className="text-[10.5px] font-mono text-blue-700 dark:text-[#93C5FD]">
            مركز MT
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
                  ? 'hud-tab-active border-sky-500/50 dark:border-[#00E5FF]/50'
                  : 'bg-slate-100/90 dark:bg-white/[0.04] border-slate-300/80 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 dark:text-[#9CA8C7] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم العميل، UID، أو محتوى الرسالة..."
            aria-label="بحث في صندوق الدعم"
            className="w-full h-9 pr-9 pl-3 rounded-xl hud-input-chassis text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none focus:border-sky-500 dark:focus:border-[#00E5FF]"
          />
        </div>

        {visibleThreads.length === 0 ? (
          <div className="text-xs text-slate-600 dark:text-[#9CA8C7] text-center py-4">
            لا توجد محادثات دعم مطابقة للتصفية الحالية.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[210px] overflow-y-auto pe-1">
            {visibleThreads.map((thread) => {
              const isSelected = activeThread?.uid === thread.uid;
              return (
                <button
                  key={thread.uid}
                  type="button"
                  onClick={() => handleSelect(thread.uid)}
                  data-testid={`admin-thread-${thread.uid}`}
                  className={`w-full p-2.5 rounded-2xl text-right flex items-center justify-between gap-2.5 cursor-pointer transition-all border ${
                    isSelected
                      ? 'bg-violet-500/14 dark:bg-[#8B5CF6]/20 border-violet-500/50 dark:border-[#C084FC]/65 shadow-[0_0_20px_-8px_rgba(139,92,246,0.35)] dark:shadow-[0_0_20px_-8px_rgba(168,85,247,0.6)]'
                      : 'hud-subpanel hover:border-violet-400/45 dark:hover:border-[#A855F7]/35'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-blue-500/12 dark:bg-[#3B82F6]/20 border border-blue-500/35 dark:border-[#60A5FA]/40 flex items-center justify-center text-blue-600 dark:text-[#93C5FD] shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                          {thread.userName}
                        </span>
                        <span dir="ltr" className="text-[9.5px] font-mono text-slate-500 dark:text-[#7E8BB0]">
                          {thread.uid.slice(0, 10)}
                        </span>
                        {thread.status === 'RESOLVED' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 dark:bg-emerald-500/20 text-[9px] font-black text-emerald-700 dark:text-emerald-300">
                            مكتملة
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
                        {thread.lastMessage || 'لا توجد رسائل بعد'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[9.5px] font-mono text-slate-500 dark:text-[#7E8BB0]">
                      {formatTime(thread.updatedAtMillis)}
                    </span>
                    {thread.unreadByAdmin > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#A855F7] text-white text-[10px] font-black flex items-center justify-center tabular-nums">
                        {thread.unreadByAdmin}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Conversation & Reply Box */}
      {activeThread && (
        <div className="rounded-[24px] hud-glass-panel p-4 space-y-3 overflow-hidden">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-white/[0.08]">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                {activeThread.userName}
              </div>
              <div dir="ltr" className="text-[10.5px] font-mono text-blue-700 dark:text-[#93C5FD] text-right truncate">
                {activeThread.userPhone} · {activeThread.uid}
              </div>
            </div>

            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handleToggleThreadStatus()}
              className={`h-8 px-2.5 rounded-xl text-[10.5px] font-black border inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 ${
                activeThread.status === 'RESOLVED'
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                  : 'hud-action-tile text-violet-700 dark:text-[#C4B5FD]'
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

          <div className="space-y-2 max-h-[260px] overflow-y-auto pe-1">
            {activeThread.messages.length === 0 ? (
              <div className="text-xs text-slate-600 dark:text-[#9CA8C7] text-center py-6">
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
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed space-y-1 ${
                      msg.isAdmin
                        ? 'bg-violet-500/12 dark:bg-[#8B5CF6]/22 border border-violet-500/40 dark:border-[#C084FC]/50 text-slate-900 dark:text-white rounded-tr-sm'
                        : 'bg-blue-500/10 dark:bg-[#3B82F6]/16 border border-blue-500/35 dark:border-[#60A5FA]/40 text-slate-900 dark:text-white rounded-tl-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[10px] font-bold">
                      <span
                        className={
                          msg.isAdmin
                            ? 'text-violet-700 dark:text-[#E9D5FF] inline-flex items-center gap-1'
                            : 'text-blue-700 dark:text-[#93C5FD]'
                        }
                      >
                        {msg.isAdmin && <ShieldCheck className="w-3 h-3" />}
                        <span>
                          {msg.isAdmin ? 'الإدارة MT' : activeThread.userName}
                        </span>
                      </span>
                      <span className="text-slate-500 dark:text-[#9CA8C7] font-mono tabular-nums">
                        {formatTime(msg.timestampMillis)}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    <div className="text-[9px] text-slate-500 dark:text-[#9CA8C7] text-left">
                      {supportDeliveryStatusLabelAr(msg.deliveryStatus)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Quick Replies */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {ADMIN_QUICK_REPLIES.map((quick) => (
              <button
                key={quick}
                type="button"
                disabled={sending}
                onClick={() => void submitReply(quick, false)}
                className="min-h-[34px] px-2.5 py-1 rounded-xl hud-action-tile text-[10.5px] font-bold text-violet-700 dark:text-[#C4B5FD] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {quick}
              </button>
            ))}
          </div>

          {/* Reply Form */}
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={`اكتب رد MT لـ ${activeThread.userName}...`}
              aria-label="كتابة رد الإدارة"
              data-testid="admin-reply-input"
              className="flex-1 min-h-[44px] rounded-xl hud-input-chassis px-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8BB0] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!replyText.trim() || sending}
              data-testid="admin-reply-submit"
              className={`min-h-[44px] px-4 rounded-xl inline-flex items-center gap-1.5 text-xs font-black cursor-pointer shrink-0 ${
                replyText.trim() && !sending
                  ? 'hud-cta-primary'
                  : 'hud-subpanel text-slate-400 dark:text-[#64748B] cursor-not-allowed'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>رد</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
