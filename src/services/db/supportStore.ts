import type { AdminSupportThread, ChatMessage } from '../../types/nitroFeatures';
import { isAutomatedSystemSupportMessage } from '../../utils/adminManagementLogic';
import {
  getAllFromStore,
  getOneFromStore,
  putManyInStore,
  putOneInStore,
} from './dbCore';
import { enqueueSyncEvent } from './syncQueueStore';

export async function loadLocalSupportThreads(): Promise<AdminSupportThread[]> {
  const [threads, messages] = await Promise.all([
    getAllFromStore<AdminSupportThread>('support_threads'),
    getAllFromStore<ChatMessage & { threadUid?: string }>('support_messages'),
  ]);
  const msgsByThread = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    const key = m.threadUid ?? m.senderId;
    const arr = msgsByThread.get(key) ?? [];
    arr.push({
      id: m.id,
      senderId: m.senderId,
      isAdmin: m.isAdmin,
      text: m.text,
      timestampMillis: m.timestampMillis,
      deliveryStatus: m.deliveryStatus,
      syncState: m.syncState,
      ...(m.senderLabel ? { senderLabel: m.senderLabel } : {}),
      ...(m.category ? { category: m.category } : {}),
      ...(m.actorName ? { actorName: m.actorName } : {}),
      ...(m.voucherHash ? { voucherHash: m.voucherHash } : {}),
      ...(m.mediaType ? { mediaType: m.mediaType } : {}),
      ...(m.mediaDataUrl ? { mediaDataUrl: m.mediaDataUrl } : {}),
      ...(m.mediaMimeType ? { mediaMimeType: m.mediaMimeType } : {}),
      ...(typeof m.mediaDurationSeconds === 'number'
        ? { mediaDurationSeconds: m.mediaDurationSeconds }
        : {}),
      ...(m.mediaFileName ? { mediaFileName: m.mediaFileName } : {}),
    });
    msgsByThread.set(key, arr);
  }

  return threads
    .map((t) => ({
      ...t,
      messages: (msgsByThread.get(t.uid) ?? t.messages ?? []).sort(
        (a, b) => a.timestampMillis - b.timestampMillis
      ),
    }))
    .sort((a, b) => b.updatedAtMillis - a.updatedAtMillis);
}

export async function saveLocalSupportMessage(params: {
  threadUid: string;
  userName: string;
  userPhone: string;
  message: ChatMessage;
  incrementUnreadForAdmin: boolean;
  queueForSync?: boolean;
  isHidden?: boolean;
}): Promise<AdminSupportThread[]> {
  const [existingThread, existingMsg] = await Promise.all([
    getOneFromStore<AdminSupportThread>('support_threads', params.threadUid),
    getOneFromStore<ChatMessage & { threadUid?: string }>(
      'support_messages',
      params.message.id
    ),
  ]);

  const preservedDeliveryStatus =
    existingMsg?.deliveryStatus === 'READ' && !params.message.isAdmin
      ? 'READ'
      : params.message.deliveryStatus;

  const msgWithThread = {
    ...params.message,
    ...(preservedDeliveryStatus ? { deliveryStatus: preservedDeliveryStatus } : {}),
    threadUid: params.threadUid,
  };
  await putOneInStore('support_messages', msgWithThread);

  const resolvedHidden =
    typeof params.isHidden === 'boolean'
      ? params.isHidden
      : Boolean(existingThread?.isHidden);

  const isDuplicateMessage = Boolean(existingMsg);
  const incomingTs = Math.max(0, Number(params.message.timestampMillis) || 0);
  const isAutomatedSystem =
    params.message.isAdmin && isAutomatedSystemSupportMessage(params.message);
  const isRealAdminReply = params.message.isAdmin && !isAutomatedSystem;

  let nextUnreadByAdmin = 0;
  if (existingThread) {
    const currentUnread = Math.max(0, Math.floor(existingThread.unreadByAdmin || 0));
    if (isRealAdminReply) {
      nextUnreadByAdmin = 0;
    } else if (isAutomatedSystem || isDuplicateMessage) {
      nextUnreadByAdmin = currentUnread;
    } else if (params.incrementUnreadForAdmin) {
      nextUnreadByAdmin = currentUnread + 1;
    } else {
      nextUnreadByAdmin = currentUnread;
    }
  } else {
    nextUnreadByAdmin =
      params.incrementUnreadForAdmin && !params.message.isAdmin ? 1 : 0;
  }

  const isNewerThanThread =
    !existingThread || incomingTs >= (existingThread.updatedAtMillis || 0);

  const nextThread: AdminSupportThread = existingThread
    ? {
        ...existingThread,
        userName: params.userName || existingThread.userName,
        userPhone: params.userPhone || existingThread.userPhone,
        lastMessage: isNewerThanThread
          ? params.message.text
          : existingThread.lastMessage,
        updatedAtMillis: Math.max(existingThread.updatedAtMillis || 0, incomingTs),
        unreadByAdmin: nextUnreadByAdmin,
        status:
          params.message.deliveryStatus === 'PENDING_SEND'
            ? 'PENDING_SYNC'
            : existingThread.status || 'OPEN',
        isHidden: resolvedHidden,
        messages: [],
      }
    : {
        uid: params.threadUid,
        userName: params.userName || 'مشترك نيترو',
        userPhone: params.userPhone || '',
        lastMessage: params.message.text,
        updatedAtMillis: incomingTs,
        unreadByAdmin: nextUnreadByAdmin,
        status:
          params.message.deliveryStatus === 'PENDING_SEND'
            ? 'PENDING_SYNC'
            : 'OPEN',
        isHidden: resolvedHidden,
        messages: [],
      };
  await putOneInStore('support_threads', nextThread);
  if (params.queueForSync !== false && !params.message.mediaDataUrl) {
    await enqueueSyncEvent('SUPPORT_MESSAGE', {
      threadUid: params.threadUid,
      userName: nextThread.userName,
      userPhone: nextThread.userPhone,
      message: params.message,
    });
  }
  return loadLocalSupportThreads();
}

export async function setLocalThreadHiddenState(params: {
  threadUid: string;
  isHidden: boolean;
  userName?: string;
  userPhone?: string;
}): Promise<AdminSupportThread[]> {
  const existing = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    params.threadUid
  );
  if (existing) {
    await putOneInStore('support_threads', {
      ...existing,
      userName: params.userName || existing.userName,
      userPhone: params.userPhone ?? existing.userPhone,
      isHidden: params.isHidden,
    });
  } else {
    const nextThread: AdminSupportThread = {
      uid: params.threadUid,
      userName: params.userName?.trim() || 'مشترك نيترو',
      userPhone: params.userPhone?.trim() || '',
      lastMessage: '',
      updatedAtMillis: Date.now(),
      unreadByAdmin: 0,
      status: 'OPEN',
      isHidden: params.isHidden,
      messages: [],
    };
    await putOneInStore('support_threads', nextThread);
  }
  return loadLocalSupportThreads();
}

export async function updateLocalThreadReadStatus(
  threadUid: string,
  status?: AdminSupportThread['status']
): Promise<AdminSupportThread[]> {
  const existing = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    threadUid
  );
  if (existing) {
    await putOneInStore('support_threads', {
      ...existing,
      unreadByAdmin: 0,
      status: status ?? existing.status ?? 'OPEN',
    });
  }
  const allMsgs = await getAllFromStore<ChatMessage & { threadUid?: string }>(
    'support_messages'
  );
  const toUpdate = allMsgs
    .filter(
      (m) => m.threadUid === threadUid && !m.isAdmin && m.deliveryStatus !== 'READ'
    )
    .map((m) => ({ ...m, deliveryStatus: 'READ' as const }));
  await putManyInStore('support_messages', toUpdate);
  return loadLocalSupportThreads();
}

export async function setLocalThreadUnreadByAdmin(
  threadUid: string,
  unreadByAdmin: number
): Promise<boolean> {
  const existing = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    threadUid
  );
  if (!existing) return false;
  const safeCount = Math.max(0, Math.floor(unreadByAdmin || 0));
  if (existing.unreadByAdmin === safeCount) return false;
  await putOneInStore('support_threads', {
    ...existing,
    unreadByAdmin: safeCount,
  });
  return true;
}

export async function updateLocalThreadCustomerInfo(params: {
  threadUid: string;
  userName?: string;
  userPhone?: string;
}): Promise<boolean> {
  const existing = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    params.threadUid
  );
  if (!existing) return false;
  const nextName =
    typeof params.userName === 'string' && params.userName.trim()
      ? params.userName.trim().slice(0, 120)
      : existing.userName;
  const nextPhone =
    typeof params.userPhone === 'string' && params.userPhone.trim()
      ? params.userPhone.trim().slice(0, 20)
      : existing.userPhone;
  if (existing.userName === nextName && existing.userPhone === nextPhone) {
    return false;
  }
  await putOneInStore('support_threads', {
    ...existing,
    userName: nextName,
    userPhone: nextPhone,
  });
  return true;
}

export async function ensureLocalSupportThreadForCustomer(params: {
  uid: string;
  userName: string;
  userPhone: string;
}): Promise<AdminSupportThread[]> {
  const existing = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    params.uid
  );
  if (!existing) {
    const nextThread: AdminSupportThread = {
      uid: params.uid,
      userName: params.userName || 'مشترك نيترو',
      userPhone: params.userPhone || '',
      lastMessage: '',
      updatedAtMillis: Date.now(),
      unreadByAdmin: 0,
      status: 'OPEN',
      messages: [],
    };
    await putOneInStore('support_threads', nextThread);
  }
  return loadLocalSupportThreads();
}

export async function upsertSupportInboxMessagesLocally(params: {
  threadUid: string;
  userName: string;
  userPhone: string;
  messages: ChatMessage[];
}): Promise<{
  threads: AdminSupportThread[];
  newlyInsertedIds: string[];
}> {
  if (!params.threadUid || params.messages.length === 0) {
    return {
      threads: await loadLocalSupportThreads(),
      newlyInsertedIds: [],
    };
  }

  const existingAll = await getAllFromStore<ChatMessage & { threadUid?: string }>(
    'support_messages'
  );
  const existingIds = new Set(existingAll.map((m) => m.id));
  const newlyInserted: Array<ChatMessage & { threadUid: string }> = [];

  for (const msg of params.messages) {
    if (!msg.id || existingIds.has(msg.id)) continue;
    existingIds.add(msg.id);
    newlyInserted.push({
      ...msg,
      threadUid: params.threadUid,
    });
  }

  if (newlyInserted.length > 0) {
    await putManyInStore('support_messages', newlyInserted);
    const latest = [...newlyInserted].sort(
      (a, b) => b.timestampMillis - a.timestampMillis
    )[0];
    const existingThread = await getOneFromStore<AdminSupportThread>(
      'support_threads',
      params.threadUid
    );
    const nextThread: AdminSupportThread = existingThread
      ? {
          ...existingThread,
          userName: params.userName || existingThread.userName,
          userPhone: params.userPhone || existingThread.userPhone,
          lastMessage:
            latest.timestampMillis >= existingThread.updatedAtMillis
              ? latest.text
              : existingThread.lastMessage,
          updatedAtMillis: Math.max(
            existingThread.updatedAtMillis,
            latest.timestampMillis
          ),
          status: existingThread.status || 'OPEN',
          isHidden: Boolean(existingThread.isHidden),
          messages: [],
        }
      : {
          uid: params.threadUid,
          userName: params.userName || 'مشترك نيترو',
          userPhone: params.userPhone || '',
          lastMessage: latest.text,
          updatedAtMillis: latest.timestampMillis,
          unreadByAdmin: 0,
          status: 'OPEN',
          isHidden: false,
          messages: [],
        };
    await putOneInStore('support_threads', nextThread);
  }

  return {
    threads: await loadLocalSupportThreads(),
    newlyInsertedIds: newlyInserted.map((m) => m.id),
  };
}

