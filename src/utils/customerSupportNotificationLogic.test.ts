import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  ChatMessage,
  SupportInboxNotificationRecord,
} from '../types/nitroFeatures';
import {
  buildCustomerChatNotificationPayload,
  buildCustomerInboxNoticeNotificationPayload,
  buildCustomerNotificationBodyPreview,
  classifyCustomerChatMessageKind,
  CUSTOMER_SUPPORT_NOTIFICATION_TITLE_AR,
  CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR,
  selectCustomerSupportNotificationsToDispatch,
} from './customerSupportNotificationLogic';

test('classifyCustomerChatMessageKind distinguishes system messages from support replies', () => {
  assert.equal(
    classifyCustomerChatMessageKind({
      id: 'welcome_u1',
      senderId: 'system_welcome',
    }),
    'system'
  );
  assert.equal(
    classifyCustomerChatMessageKind({
      id: 'msg_prize_123',
      senderId: 'weekly_reward_bot',
    }),
    'system'
  );
  assert.equal(
    classifyCustomerChatMessageKind({
      id: 'm_99',
      senderId: 'mt_admin',
      category: 'MULTI_USE_KICK',
    }),
    'system'
  );
  assert.equal(
    classifyCustomerChatMessageKind({
      id: 'admin-reply-1700000001',
      senderId: 'mt_admin',
    }),
    'support'
  );
});

test('buildCustomerNotificationBodyPreview formats text, image, and audio previews cleanly', () => {
  assert.equal(
    buildCustomerNotificationBodyPreview({ text: '  مرحباً بك في شبكة نيترو  ' }),
    'مرحباً بك في شبكة نيترو'
  );
  assert.equal(
    buildCustomerNotificationBodyPreview({ text: '', mediaType: 'IMAGE' }),
    '📷 صورة مرفقة جديدة'
  );
  assert.equal(
    buildCustomerNotificationBodyPreview({
      text: '',
      mediaType: 'AUDIO',
      mediaDurationSeconds: 12,
    }),
    '🎤 رسالة صوتية جديدة (12 ث)'
  );
});

test('buildCustomerChatNotificationPayload and inbox notice payload produce correct Arabic titles', () => {
  const supportPayload = buildCustomerChatNotificationPayload({
    id: 'admin-reply-1',
    senderId: 'mt_admin',
    isAdmin: true,
    text: 'تم تفعيل سرعتك بنجاح',
    timestampMillis: 5000,
  });
  assert.equal(supportPayload.kind, 'support');
  assert.equal(supportPayload.title, CUSTOMER_SUPPORT_NOTIFICATION_TITLE_AR);
  assert.equal(supportPayload.body, 'تم تفعيل سرعتك بنجاح');

  const systemPayload = buildCustomerChatNotificationPayload({
    id: 'welcome_u1',
    senderId: 'system_welcome',
    isAdmin: true,
    text: 'هدية ترحيبية جديدة في حسابك',
    timestampMillis: 6000,
  });
  assert.equal(systemPayload.kind, 'system');
  assert.equal(systemPayload.title, CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR);

  const inboxNotice: SupportInboxNotificationRecord = {
    id: 'notice-1',
    recipientUid: 'u1',
    kind: 'MULTI_USE_KICKED',
    titleAr: 'NITRO SUPPORT',
    bodyAr: 'تم إخراج جهاز غير مصرح له من كرتك',
    voucherHash: 'abcd',
    maskedCode: '77****21',
    ownerUid: 'owner1',
    ownerName: 'نظام الحماية',
    isRead: false,
    createdAtMillis: 7000,
  };
  const inboxPayload = buildCustomerInboxNoticeNotificationPayload(inboxNotice);
  assert.equal(inboxPayload.id, 'inbox_notice-1');
  assert.equal(inboxPayload.kind, 'system');
  assert.equal(inboxPayload.title, CUSTOMER_SYSTEM_NOTIFICATION_TITLE_AR);
  assert.equal(inboxPayload.body, 'تم إخراج جهاز غير مصرح له من كرتك');
});

test('selectCustomerSupportNotificationsToDispatch prevents historical spam and fires on new live support and system messages', () => {
  const historicalChat: ChatMessage[] = [
    {
      id: 'customer-1',
      senderId: 'u1',
      isAdmin: false,
      text: 'عندي استفسار',
      timestampMillis: 1000,
    },
    {
      id: 'admin-old-1',
      senderId: 'mt_admin',
      isAdmin: true,
      text: 'رد قديم',
      timestampMillis: 2000,
    },
  ];

  // 1. Initial boot with no read watermark seeds IDs silently without spamming
  const boot = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: true,
    isChatActivelyVisible: false,
    hasHydratedBaseline: false,
    chatMessages: historicalChat,
    supportInboxNotices: [],
    lastReadMillis: 0,
    alreadyNotifiedIds: new Set(),
  });
  assert.equal(boot.toNotify.length, 0);
  assert.deepEqual(boot.allCandidateIds, ['admin-old-1']);

  const notifiedIds = new Set(boot.allCandidateIds);

  // 2. Live arrival of a new MT Support reply + a system notice fires both notifications
  const live = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: true,
    isChatActivelyVisible: false,
    hasHydratedBaseline: true,
    chatMessages: [
      ...historicalChat,
      {
        id: 'admin-new-2',
        senderId: 'mt_admin',
        isAdmin: true,
        text: 'تم حل مشكلتك الآن',
        timestampMillis: 5000,
      },
    ],
    supportInboxNotices: [
      {
        id: 'sys-1',
        recipientUid: 'u1',
        kind: 'MULTI_USE_BLOCKED',
        titleAr: 'NITRO SUPPORT',
        bodyAr: 'تم حظر جهاز حاول استخدام كرتك',
        voucherHash: 'hash1',
        maskedCode: '77****21',
        ownerUid: 'owner1',
        ownerName: 'نظام نيترو',
        isRead: false,
        createdAtMillis: 6000,
      },
    ],
    lastReadMillis: 2500,
    alreadyNotifiedIds: notifiedIds,
  });
  assert.equal(live.toNotify.length, 2);
  assert.equal(live.toNotify[0].id, 'admin-new-2');
  assert.equal(live.toNotify[0].kind, 'support');
  assert.equal(live.toNotify[1].id, 'inbox_sys-1');
  assert.equal(live.toNotify[1].kind, 'system');

  // 3. Re-evaluating with those IDs marked notified fires nothing (strict dedupe)
  for (const id of live.allCandidateIds) notifiedIds.add(id);
  const repeat = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: true,
    isChatActivelyVisible: false,
    hasHydratedBaseline: true,
    chatMessages: [
      ...historicalChat,
      {
        id: 'admin-new-2',
        senderId: 'mt_admin',
        isAdmin: true,
        text: 'تم حل مشكلتك الآن',
        timestampMillis: 5000,
      },
    ],
    supportInboxNotices: [
      {
        id: 'sys-1',
        recipientUid: 'u1',
        kind: 'MULTI_USE_BLOCKED',
        titleAr: 'NITRO SUPPORT',
        bodyAr: 'تم حظر جهاز حاول استخدام كرتك',
        voucherHash: 'hash1',
        maskedCode: '77****21',
        ownerUid: 'owner1',
        ownerName: 'نظام نيترو',
        isRead: false,
        createdAtMillis: 6000,
      },
    ],
    lastReadMillis: 2500,
    alreadyNotifiedIds: notifiedIds,
  });
  assert.equal(repeat.toNotify.length, 0);

  // 4. When chat is actively visible in foreground, suppresses phone alerts while tracking IDs
  const whileViewingChat = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: true,
    isChatActivelyVisible: true,
    hasHydratedBaseline: true,
    chatMessages: [
      ...historicalChat,
      {
        id: 'admin-live-3',
        senderId: 'mt_admin',
        isAdmin: true,
        text: 'رسالة أثناء فتح المحادثة',
        timestampMillis: 8000,
      },
    ],
    supportInboxNotices: [],
    lastReadMillis: 2500,
    alreadyNotifiedIds: notifiedIds,
  });
  assert.equal(whileViewingChat.toNotify.length, 0);
  assert.ok(whileViewingChat.allCandidateIds.includes('admin-live-3'));

  // 5. Never fires for non-verified / admin sessions
  const forAdmin = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: false,
    isChatActivelyVisible: false,
    hasHydratedBaseline: true,
    chatMessages: [
      {
        id: 'admin-live-4',
        senderId: 'mt_admin',
        isAdmin: true,
        text: 'رسالة اختبار',
        timestampMillis: 9000,
      },
    ],
    supportInboxNotices: [],
    lastReadMillis: 0,
    alreadyNotifiedIds: new Set(),
  });
  assert.equal(forAdmin.toNotify.length, 0);
});
