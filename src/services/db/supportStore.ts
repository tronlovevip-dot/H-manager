import type { AdminSupportThread, ChatMessage } from '../../types/nitroFeatures';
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
}): Promise<AdminSupportThread[]> {
  const existingThread = await getOneFromStore<AdminSupportThread>(
    'support_threads',
    params.threadUid
  );
  const msgWithThread = {
    ...params.message,
    threadUid: params.threadUid,
  };
  await putOneInStore('support_messages', msgWithThread);

  const nextThread: AdminSupportThread = existingThread
    ? {
        ...existingThread,
        userName: params.userName || existingThread.userName,
        userPhone: params.userPhone || existingThread.userPhone,
        lastMessage: params.message.text,
        updatedAtMillis: params.message.timestampMillis,
        unreadByAdmin: params.incrementUnreadForAdmin
          ? existingThread.unreadByAdmin + 1
          : 0,
        status:
          params.message.deliveryStatus === 'PENDING_SEND'
            ? 'PENDING_SYNC'
            : 'OPEN',
        messages: [],
      }
    : {
        uid: params.threadUid,
        userName: params.userName || 'مشترك نيترو',
        userPhone: params.userPhone || '',
        lastMessage: params.message.text,
        updatedAtMillis: params.message.timestampMillis,
        unreadByAdmin: params.incrementUnreadForAdmin ? 1 : 0,
        status:
          params.message.deliveryStatus === 'PENDING_SEND'
            ? 'PENDING_SYNC'
            : 'OPEN',
        messages: [],
      };
  await putOneInStore('support_threads', nextThread);
  if (params.queueForSync !== false) {
    await enqueueSyncEvent('SUPPORT_MESSAGE', {
      threadUid: params.threadUid,
      userName: nextThread.userName,
      userPhone: nextThread.userPhone,
      message: params.message,
    });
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
