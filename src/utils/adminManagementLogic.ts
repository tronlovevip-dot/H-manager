import type {
  AdminCustomerRecord,
  AdminSupportThread,
  ChatMessage,
  GameWinnerRecord,
  PublicWinnerEntry,
  VaultStatusQuickFilter,
  VaultVoucher,
} from '../types/nitroFeatures';
import {
  validateEmail,
  validateFullName,
  validateYemenMobile,
} from './nitroFeaturesLogic';

export interface AdminCustomerEditInput {
  fullName: string;
  email: string;
  phone: string;
  role: 'user' | 'admin';
  remainingAttempts: number;
}

export interface AdminCustomerEditValidation {
  valid: boolean;
  error: string | null;
  normalized: {
    fullName: string;
    email: string;
    phone: string;
    role: 'user' | 'admin';
    remainingAttempts: number;
  };
}

export function filterAdminCustomers(
  customers: AdminCustomerRecord[],
  searchQuery: string
): AdminCustomerRecord[] {
  const active = customers.filter((c) => !c.isDeleted);
  const q = searchQuery.trim().toLowerCase();
  if (!q) return active;
  return active.filter((c) => {
    return (
      c.fullName.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.activeVoucher.toLowerCase().includes(q)
    );
  });
}

export function validateAdminCustomerEdit(
  input: AdminCustomerEditInput
): AdminCustomerEditValidation {
  const nameCheck = validateFullName(input.fullName);
  if (!nameCheck.valid) {
    return {
      valid: false,
      error: nameCheck.error ?? 'الاسم غير صالح',
      normalized: {
        fullName: nameCheck.normalized,
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        role: input.role,
        remainingAttempts: Math.max(0, Math.floor(input.remainingAttempts || 0)),
      },
    };
  }

  const emailCheck = validateEmail(input.email);
  if (!emailCheck.valid) {
    return {
      valid: false,
      error: emailCheck.error ?? 'البريد غير صالح',
      normalized: {
        fullName: nameCheck.normalized,
        email: emailCheck.normalized,
        phone: input.phone.trim(),
        role: input.role,
        remainingAttempts: Math.max(0, Math.floor(input.remainingAttempts || 0)),
      },
    };
  }

  const phoneCheck = validateYemenMobile(input.phone);
  if (!phoneCheck.valid) {
    return {
      valid: false,
      error: phoneCheck.error ?? 'رقم يمن موبايل غير صالح',
      normalized: {
        fullName: nameCheck.normalized,
        email: emailCheck.normalized,
        phone: phoneCheck.normalized,
        role: input.role,
        remainingAttempts: Math.max(0, Math.floor(input.remainingAttempts || 0)),
      },
    };
  }

  const safeAttempts = Number.isFinite(input.remainingAttempts)
    ? Math.floor(input.remainingAttempts)
    : -1;
  if (safeAttempts < 0 || safeAttempts > 1_000_000) {
    return {
      valid: false,
      error: 'رصيد نقاط نيترو يجب أن يكون بين 0 و 1,000,000',
      normalized: {
        fullName: nameCheck.normalized,
        email: emailCheck.normalized,
        phone: phoneCheck.normalized,
        role: input.role,
        remainingAttempts: 0,
      },
    };
  }

  return {
    valid: true,
    error: null,
    normalized: {
      fullName: nameCheck.normalized,
      email: emailCheck.normalized,
      phone: phoneCheck.normalized,
      role: input.role,
      remainingAttempts: safeAttempts,
    },
  };
}

export interface CustomerConsumptionSummary {
  totalBytesUsed: number;
  remainBytesTotal: number;
  totalSecondsUsed: number;
  usagePercentage: number;
  peakDayBytes: number;
}

export function summarizeCustomerConsumption(
  customer: AdminCustomerRecord
): CustomerConsumptionSummary {
  const dailySum = customer.dailyRecords.reduce(
    (sum, pt) => sum + Math.max(0, pt.bytesUsed),
    0
  );
  const totalBytesUsed = Math.max(customer.bytesUsedTotal, dailySum);
  const totalSecondsUsed = customer.dailyRecords.reduce(
    (sum, pt) => sum + Math.max(0, pt.secondsUsed),
    0
  );
  const remainBytesTotal = Math.max(0, customer.remainBytesTotal);
  const combined = totalBytesUsed + remainBytesTotal;
  const usagePercentage =
    combined > 0 ? Math.min(100, Math.round((totalBytesUsed / combined) * 100)) : 0;
  const peakDayBytes = customer.dailyRecords.reduce(
    (max, pt) => Math.max(max, pt.bytesUsed),
    0
  );

  return {
    totalBytesUsed,
    remainBytesTotal,
    totalSecondsUsed,
    usagePercentage,
    peakDayBytes,
  };
}

export interface CustomerGameOverview {
  customerUid: string;
  fullName: string;
  phone: string;
  activeVoucher: string;
  remainingAttempts: number;
  totalAttempts: number;
  wonVouchers: GameWinnerRecord[];
}

export function mergeCustomerGameWinners(
  customers: AdminCustomerRecord[],
  winners: GameWinnerRecord[]
): CustomerGameOverview[] {
  return customers
    .filter((c) => !c.isDeleted)
    .map((c) => {
      const wonVouchers = winners.filter(
        (w) =>
          (w.uid && w.uid === c.uid) ||
          (w.userPhone && w.userPhone === c.phone) ||
          w.sourceVoucher === c.activeVoucher
      );
      return {
        customerUid: c.uid,
        fullName: c.fullName,
        phone: c.phone,
        activeVoucher: c.activeVoucher,
        remainingAttempts: c.remainingAttempts,
        totalAttempts: Math.max(c.totalAttempts, c.remainingAttempts),
        wonVouchers,
      };
    });
}

const SYSTEM_SUPPORT_SENDER_PREFIXES = [
  'system',
  'weekly_',
  'prediction_',
  'nitro_system',
  'multi_use',
];

const SYSTEM_SUPPORT_ID_PREFIXES = [
  'welcome_',
  'msg_prize_',
  'weekly_',
  'notice_',
];

/**
 * Identifies automated NITRO system messages placed in the customer's support chat
 * (welcome gifts, weekly winner rewards, football prediction prizes, multi-use notices)
 * as distinct from human MT Admin replies.
 */
export function isAutomatedSystemSupportMessage(
  msg: Pick<ChatMessage, 'id' | 'senderId' | 'senderLabel' | 'category'>
): boolean {
  if (msg.category) return true;
  const sender = (msg.senderId || '').trim().toLowerCase();
  if (
    sender &&
    SYSTEM_SUPPORT_SENDER_PREFIXES.some((prefix) => sender.startsWith(prefix))
  ) {
    return true;
  }
  const id = (msg.id || '').trim().toLowerCase();
  if (
    id &&
    SYSTEM_SUPPORT_ID_PREFIXES.some((prefix) => id.startsWith(prefix))
  ) {
    return true;
  }
  const label = (msg.senderLabel || '').trim();
  if (label && /نظام|NITRO\s+SUPPORT/i.test(label)) {
    return true;
  }
  return false;
}

const LOADED_THREAD_WINDOW_LIMIT = 30;

/**
 * Computes the true unread customer message count for an admin support thread.
 * Prevents stale/inflated `unreadByAdmin` counters from counting historical,
 * already-read, hidden, or already-answered messages while remaining compatible
 * with metadata-only threads whose `messages` array has not been loaded yet.
 */
export function getEffectiveThreadUnreadByAdmin(
  thread: Pick<AdminSupportThread, 'isHidden' | 'unreadByAdmin' | 'messages'>,
  options?: { includeHidden?: boolean }
): number {
  if (thread.isHidden && !options?.includeHidden) return 0;
  const rawUnread = Math.max(0, Math.floor(Number(thread.unreadByAdmin) || 0));
  if (rawUnread === 0) return 0;

  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  if (messages.length === 0) {
    return rawUnread;
  }

  let latestRealAdminReplyMillis = 0;
  let hasReadBoundaryInsideWindow = messages.length < LOADED_THREAD_WINDOW_LIMIT;

  for (const msg of messages) {
    if (msg.isAdmin && !isAutomatedSystemSupportMessage(msg)) {
      hasReadBoundaryInsideWindow = true;
      const ts = Math.max(0, Number(msg.timestampMillis) || 0);
      if (ts > latestRealAdminReplyMillis) {
        latestRealAdminReplyMillis = ts;
      }
    } else if (!msg.isAdmin && msg.deliveryStatus === 'READ') {
      hasReadBoundaryInsideWindow = true;
    }
  }

  let unreadCustomerMessages = 0;
  for (const msg of messages) {
    if (msg.isAdmin) continue;
    if (msg.deliveryStatus === 'READ') continue;
    const ts = Math.max(0, Number(msg.timestampMillis) || 0);
    if (latestRealAdminReplyMillis > 0 && ts <= latestRealAdminReplyMillis) {
      continue;
    }
    unreadCustomerMessages += 1;
  }

  if (unreadCustomerMessages === 0) {
    return 0;
  }

  if (hasReadBoundaryInsideWindow) {
    return Math.min(rawUnread, unreadCustomerMessages);
  }

  return rawUnread;
}

/**
 * Reconciles Firestore's `unread_by_admin` counter against the actual loaded
 * messages of a support thread and the admin's local read watermark.
 * Returns both the authoritative unread count and the set of customer message
 * IDs that should remain marked as unread (`DELIVERED` vs `READ`).
 */
export function reconcileCloudThreadUnreadByAdmin(params: {
  cloudUnread: number;
  messages: ReadonlyArray<
    Pick<ChatMessage, 'id' | 'senderId' | 'isAdmin' | 'timestampMillis' | 'senderLabel' | 'category'>
  >;
  localLastReadMillis?: number;
  existingReadMessageIds?: ReadonlySet<string>;
}): {
  effectiveUnread: number;
  unreadCustomerMessageIds: Set<string>;
  shouldSelfHealCloudZero: boolean;
} {
  const safeCloudUnread = Math.max(
    0,
    Math.floor(Number(params.cloudUnread) || 0)
  );
  const unreadCustomerMessageIds = new Set<string>();

  if (safeCloudUnread === 0) {
    return {
      effectiveUnread: 0,
      unreadCustomerMessageIds,
      shouldSelfHealCloudZero: false,
    };
  }

  const safeLocalRead =
    typeof params.localLastReadMillis === 'number' &&
    Number.isFinite(params.localLastReadMillis) &&
    params.localLastReadMillis > 0
      ? params.localLastReadMillis
      : 0;

  let latestRealAdminReplyMillis = 0;
  let hasBoundary = params.messages.length < LOADED_THREAD_WINDOW_LIMIT;

  for (const msg of params.messages) {
    if (msg.isAdmin && !isAutomatedSystemSupportMessage(msg)) {
      hasBoundary = true;
      const ts = Math.max(0, Number(msg.timestampMillis) || 0);
      if (ts > latestRealAdminReplyMillis) {
        latestRealAdminReplyMillis = ts;
      }
    }
  }

  const readCutoffMillis = Math.max(latestRealAdminReplyMillis, safeLocalRead);
  const eligibleCustomerMsgs = params.messages
    .filter((msg) => {
      if (msg.isAdmin) return false;
      if (params.existingReadMessageIds?.has(msg.id)) {
        hasBoundary = true;
        return false;
      }
      const ts = Math.max(0, Number(msg.timestampMillis) || 0);
      if (readCutoffMillis > 0 && ts <= readCutoffMillis) {
        hasBoundary = true;
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.timestampMillis || 0) - (b.timestampMillis || 0));

  if (params.messages.length === 0) {
    return {
      effectiveUnread: safeCloudUnread,
      unreadCustomerMessageIds,
      shouldSelfHealCloudZero: false,
    };
  }

  if (eligibleCustomerMsgs.length === 0) {
    return {
      effectiveUnread: 0,
      unreadCustomerMessageIds,
      shouldSelfHealCloudZero: true,
    };
  }

  const effectiveUnread = hasBoundary
    ? Math.min(safeCloudUnread, eligibleCustomerMsgs.length)
    : safeCloudUnread;

  const tailUnread = eligibleCustomerMsgs.slice(-effectiveUnread);
  for (const m of tailUnread) {
    unreadCustomerMessageIds.add(m.id);
  }

  return {
    effectiveUnread,
    unreadCustomerMessageIds,
    shouldSelfHealCloudZero: false,
  };
}

export function getTotalUnreadSupportCount(threads: AdminSupportThread[]): number {
  return threads.reduce((sum, t) => sum + getEffectiveThreadUnreadByAdmin(t), 0);
}

export function appendMessageToAdminThread(
  threads: AdminSupportThread[],
  params: {
    uid: string;
    userName: string;
    userPhone: string;
    message: ChatMessage;
  }
): AdminSupportThread[] {
  const existing = threads.find((t) => t.uid === params.uid);
  const isDuplicate = Boolean(
    existing?.messages.some((m) => m.id === params.message.id)
  );
  const isRealAdminReply =
    params.message.isAdmin && !isAutomatedSystemSupportMessage(params.message);
  const nextUnread = isRealAdminReply
    ? 0
    : params.message.isAdmin || isDuplicate
    ? existing?.unreadByAdmin ?? 0
    : (existing?.unreadByAdmin ?? 0) + 1;

  const updatedThread: AdminSupportThread = existing
    ? {
        ...existing,
        userName: params.userName || existing.userName,
        userPhone: params.userPhone || existing.userPhone,
        lastMessage: params.message.text,
        updatedAtMillis: Math.max(
          existing.updatedAtMillis,
          params.message.timestampMillis
        ),
        unreadByAdmin: nextUnread,
        messages: isDuplicate
          ? existing.messages.map((m) =>
              m.id === params.message.id ? params.message : m
            )
          : [...existing.messages, params.message],
      }
    : {
        uid: params.uid,
        userName: params.userName || 'مشترك نيترو',
        userPhone: params.userPhone || '',
        lastMessage: params.message.text,
        updatedAtMillis: params.message.timestampMillis,
        unreadByAdmin: nextUnread,
        messages: [params.message],
      };

  const others = threads.filter((t) => t.uid !== params.uid);
  return [updatedThread, ...others];
}

export function getLatestAdminReplyMillis(
  messages: ReadonlyArray<{ isAdmin: boolean; timestampMillis: number }>
): number {
  let latest = 0;
  for (const msg of messages) {
    if (msg.isAdmin && msg.timestampMillis > latest) {
      latest = msg.timestampMillis;
    }
  }
  return latest;
}

export function countUnreadAdminSupportMessages(
  messages: ReadonlyArray<{ isAdmin: boolean; timestampMillis: number }>,
  lastReadMillis: number
): number {
  const threshold = Number.isFinite(lastReadMillis) && lastReadMillis > 0 ? lastReadMillis : 0;
  let unread = 0;
  for (const msg of messages) {
    if (msg.isAdmin && msg.timestampMillis > threshold) {
      unread += 1;
    }
  }
  return unread;
}

export function getLatestTenWinners(
  entries: Array<GameWinnerRecord | PublicWinnerEntry>,
  maxCount = 10
): PublicWinnerEntry[] {
  const safeLimit = Math.max(1, Math.min(10, Math.floor(maxCount)));
  const seenIds = new Set<string>();
  const normalized: PublicWinnerEntry[] = [];

  const sorted = [...entries].sort((a, b) => b.wonAtMillis - a.wonAtMillis);
  for (const item of sorted) {
    if (!item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    const rawName =
      'accountName' in item ? item.accountName : item.userName ?? '';
    const accountName = rawName.trim() || 'مشترك نيترو';
    normalized.push({
      id: item.id,
      accountName,
      gameType: item.gameType === 'ARROW' ? 'ARROW' : 'WHEEL',
      prizeProfile: item.prizeProfile || 'هدية نيترو',
      wonAtMillis: item.wonAtMillis,
    });
    if (normalized.length >= safeLimit) break;
  }

  return normalized;
}

export interface SpeedSmartTooltipSimulation {
  tierKey: 'VIP' | 'ECO' | 'SLOW' | 'NORMAL' | 'HIGH' | 'NITRO' | 'CUSTOM';
  badgeText: string;
  headlineAr: string;
  performanceDeltaAr: string;
  quotaSaverDeltaAr: string;
  simulatedPingMs: number;
  simulatedJitterMs: number;
  stabilityPercent: number;
  streamingQuality: string;
  download100MbTimeAr: string;
  simulationAdviceAr: string;
}

export function getSpeedSmartTooltipSimulation(
  name = '',
  value = ''
): SpeedSmartTooltipSimulation {
  const lower = `${name} ${value}`.toLowerCase();

  if (
    lower.includes('manager') ||
    lower.includes('إدارة') ||
    lower.includes('أدارة') ||
    value === ''
  ) {
    return {
      tierKey: 'VIP',
      badgeText: 'أولوية الإدارة · قيم استرشادية',
      headlineAr: 'أولوية قصوى بدون سقف سرعة',
      performanceDeltaAr: '+320% استجابة أسرع مقارنة بالوضع القياسي',
      quotaSaverDeltaAr: 'مسار مباشر بدون تحديد حزم (Zero-Queue)',
      simulatedPingMs: 7,
      simulatedJitterMs: 1,
      stabilityPercent: 99,
      streamingQuality: '4K / 8K Live',
      download100MbTimeAr: '~5 ثوانٍ',
      simulationAdviceAr:
        'قيم استرشادية للباقة: يمنح جهازك أولوية التوجيه الأولى في النظام لإدارة الشبكة.',
    };
  }

  if (
    lower.includes('eco') ||
    lower.includes('512') ||
    lower.includes('اقتصادي') ||
    lower === '1m/1m'
  ) {
    return {
      tierKey: 'ECO',
      badgeText: 'التوفير الأقصى · 1M (قيم استرشادية)',
      headlineAr: 'إطالة عمر الكرت حتى 3.5× أطول',
      performanceDeltaAr: '+80% توفير في استهلاك الميجابايت',
      quotaSaverDeltaAr: 'استهلاك استرشادي ~280 MB لكل ساعة تصفح',
      simulatedPingMs: 44,
      simulatedJitterMs: 6,
      stabilityPercent: 94,
      streamingQuality: '360p / صوتيات',
      download100MbTimeAr: '~13 دقيقة',
      simulationAdviceAr:
        'قيم استرشادية للباقة: مناسبة للواتساب والمكالمات الصوتية وتصفح المواقع مع ترشيد الرصيد.',
    };
  }

  if (
    lower.includes('slow') ||
    lower.includes('1m-2m') ||
    lower.includes('بطي') ||
    lower === '1m/2m'
  ) {
    return {
      tierKey: 'SLOW',
      badgeText: 'التوازن اليومي · 2M (قيم استرشادية)',
      headlineAr: 'ضعف سرعة الاقتصادي مع ترشيد ممتاز',
      performanceDeltaAr: '+100% أسرع من 1M وتوفير 55% من الرصيد',
      quotaSaverDeltaAr: 'استهلاك استرشادي ~520 MB لكل ساعة فيديو',
      simulatedPingMs: 34,
      simulatedJitterMs: 4,
      stabilityPercent: 96,
      streamingQuality: '480p SD مستقر',
      download100MbTimeAr: '~6.5 دقائق',
      simulationAdviceAr:
        'قيم استرشادية للباقة: مناسبة لتطبيقات التواصل الاجتماعي والفيديو القصير بأقل استهلاك.',
    };
  }

  if (
    lower.includes('normal') ||
    lower.includes('2m-4m') ||
    lower.includes('متوسط') ||
    lower === '2m/4m'
  ) {
    return {
      tierKey: 'NORMAL',
      badgeText: 'الأداء القياسي المتوازن · 4M (قيم استرشادية)',
      headlineAr: 'توازن عملي بين السرعة وعمر الكرت',
      performanceDeltaAr: '+110% أسرع في التحميل من السرعة البطيئة',
      quotaSaverDeltaAr: 'توفير +35% مقارنة بالسرعة العالية 8M',
      simulatedPingMs: 22,
      simulatedJitterMs: 3,
      stabilityPercent: 97,
      streamingQuality: '720p / 1080p HD',
      download100MbTimeAr: '~3.2 دقائق',
      simulationAdviceAr:
        'قيم استرشادية للباقة: تدعم تشغيل يوتيوب بجودة HD ومكالمات الفيديو مع ضبط استهلاك الرصيد.',
    };
  }

  if (
    lower.includes('high') ||
    lower.includes('4m-8m') ||
    lower.includes('عالي') ||
    lower === '4m/8m'
  ) {
    return {
      tierKey: 'HIGH',
      badgeText: 'الأداء العالي · 8M (قيم استرشادية)',
      headlineAr: 'تدفق مضاعف للألعاب والبث المباشر',
      performanceDeltaAr: '+100% عرض نطاق أعلى واستجابة أسرع بـ 36%',
      quotaSaverDeltaAr: 'معدل تدفق استرشادي حتى 1 MB/s للتحميل',
      simulatedPingMs: 14,
      simulatedJitterMs: 2,
      stabilityPercent: 98,
      streamingQuality: '1080p 60fps',
      download100MbTimeAr: '~1.6 دقيقة',
      simulationAdviceAr:
        'قيم استرشادية للباقة: مخصصة للألعاب التنافسية والبث المباشر بدقة Full HD.',
    };
  }

  if (
    lower.includes('nitro') ||
    lower.includes('بلا حدود') ||
    lower === '0m/0m'
  ) {
    return {
      tierKey: 'NITRO',
      badgeText: 'نيترو القصوى · MAX (قيم استرشادية)',
      headlineAr: 'فتح كامل سعة الباقة المتاحة',
      performanceDeltaAr: '+260% سرعة تنزيل مقارنة بالوضع المتوسط',
      quotaSaverDeltaAr: 'استهلاك مرتفع عند التحميلات الكبيرة و4K',
      simulatedPingMs: 9,
      simulatedJitterMs: 1,
      stabilityPercent: 99,
      streamingQuality: '4K UHD HDR',
      download100MbTimeAr: '~25 ثانية',
      simulationAdviceAr:
        'قيم استرشادية للباقة: توفر أقصى سرعة متاحة على البرج لتنزيل الملفات الكبيرة بسرعة.',
    };
  }

  return {
    tierKey: 'CUSTOM',
    badgeText: `باقة مخصصة · ${value || '4M'} (قيم استرشادية)`,
    headlineAr: 'أداء مخصص حسب إعداد الباقة',
    performanceDeltaAr: '+85% استقرار في جلسات التصفح النشطة',
    quotaSaverDeltaAr: 'توازن تلقائي بين التحميل والرفع',
    simulatedPingMs: 24,
    simulatedJitterMs: 3,
    stabilityPercent: 96,
    streamingQuality: '1080p HD',
    download100MbTimeAr: '~3 دقائق',
    simulationAdviceAr:
      'قيم استرشادية للباقة: مضبوطة لتوفير اتصال مستقر يتناسب مع إعدادات الشبكة الحالية.',
  };
}

export interface VaultAccountFilterChip {
  key: string;
  accountName: string;
  accountPhone: string;
  count: number;
}

export function extractVaultAccountChips(
  vouchers: VaultVoucher[],
  customers: AdminCustomerRecord[] = []
): VaultAccountFilterChip[] {
  const map = new Map<string, VaultAccountFilterChip>();

  for (const c of customers) {
    if (c.isDeleted) continue;
    const name = c.fullName.trim();
    if (!name) continue;
    map.set(name, {
      key: name,
      accountName: name,
      accountPhone: c.phone || '',
      count: 0,
    });
  }

  for (const v of vouchers) {
    const name = (v.accountName || 'مشترك نيترو').trim();
    const existing = map.get(name);
    if (existing) {
      existing.count += 1;
      if (!existing.accountPhone && v.accountPhone) {
        existing.accountPhone = v.accountPhone;
      }
    } else {
      map.set(name, {
        key: name,
        accountName: name,
        accountPhone: v.accountPhone || '',
        count: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

export function filterVaultVouchers(
  vouchers: VaultVoucher[],
  filters: {
    searchQuery: string;
    statusFilter: VaultStatusQuickFilter;
    accountFilter: string;
  }
): VaultVoucher[] {
  const q = filters.searchQuery.trim().toLowerCase();
  const acct = filters.accountFilter.trim();

  return vouchers.filter((v) => {
    const resolvedAccountName = (v.accountName || 'مشترك نيترو').trim();
    const resolvedPhone = (v.accountPhone || '').trim();
    const isGift = v.isGiftWin || v.voucherCode.toUpperCase().startsWith('WIN');

    if (filters.statusFilter === 'ACTIVE' && v.status !== 'ACTIVE') return false;
    if (filters.statusFilter === 'SAVED' && v.status !== 'SAVED') return false;
    if (filters.statusFilter === 'EXHAUSTED' && v.status !== 'EXHAUSTED') {
      return false;
    }
    if (filters.statusFilter === 'GIFT_WIN' && !isGift) return false;

    if (acct && acct !== 'ALL' && resolvedAccountName !== acct) {
      return false;
    }

    if (!q) return true;

    return (
      v.voucherCode.toLowerCase().includes(q) ||
      resolvedAccountName.toLowerCase().includes(q) ||
      resolvedPhone.toLowerCase().includes(q) ||
      v.speedProfile.toLowerCase().includes(q) ||
      v.notes.toLowerCase().includes(q)
    );
  });
}


