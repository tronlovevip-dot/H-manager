import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  getMessaging,
  type MulticastMessage,
} from 'firebase-admin/messaging';
import {
  onDocumentCreated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';

const HIGH_IMPORTANCE_CHANNEL_ID = 'high_importance_channel';
const DEVICE_TOKENS_COLLECTION = 'device_tokens';
const NOTIFICATIONS_COLLECTION = 'notifications';
const FCM_BATCH_SIZE = 500;

/**
 * Target Firestore database ID.
 * Defaults to the project's configured database or `(default)` when deployed
 * to a standard Firebase project. Override via `FIREBASE_DATABASE_ID` env var.
 */
const TARGET_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID?.trim() ||
  'ai-studio-remixnitrohotspo-0e50078b-109d-4e8a-b9ad-ef4565324ab8';

const INVALID_TOKEN_ERROR_CODES = new Set<string>([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

function getDb(): Firestore {
  const app = getApps().length ? getApp() : initializeApp();
  return TARGET_DATABASE_ID && TARGET_DATABASE_ID !== '(default)'
    ? getFirestore(app, TARGET_DATABASE_ID)
    : getFirestore(app);
}

async function fetchTokensForAudience(
  db: Firestore,
  audience: 'all' | 'client' | 'admin'
): Promise<string[]> {
  const col = db.collection(DEVICE_TOKENS_COLLECTION);
  const snapshot =
    audience === 'all'
      ? await col.get()
      : await col.where('role', '==', audience).get();

  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const docSnap of snapshot.docs) {
    const rawToken =
      typeof docSnap.data()?.token === 'string'
        ? docSnap.data().token.trim()
        : docSnap.id.trim();
    if (rawToken.length >= 20 && !seen.has(rawToken)) {
      seen.add(rawToken);
      tokens.push(rawToken);
    }
  }

  return tokens;
}

async function dispatchHighPriorityFcmMulticast(params: {
  db: Firestore;
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<{ sentCount: number; failureCount: number; cleanedTokens: number }> {
  const { db, tokens, title, body, data = {} } = params;
  if (tokens.length === 0) {
    return { sentCount: 0, failureCount: 0, cleanedTokens: 0 };
  }

  const messaging = getMessaging();
  let sentCount = 0;
  let failureCount = 0;
  const staleTokens: string[] = [];

  for (let i = 0; i < tokens.length; i += FCM_BATCH_SIZE) {
    const batchTokens = tokens.slice(i, i + FCM_BATCH_SIZE);

    const message: MulticastMessage = {
      tokens: batchTokens,
      notification: {
        title,
        body,
      },
      data: {
        ...data,
        title,
        body,
        channelId: HIGH_IMPORTANCE_CHANNEL_ID,
      },
      android: {
        priority: 'high',
        ttl: 86_400_000, // 24 hours
        notification: {
          channelId: HIGH_IMPORTANCE_CHANNEL_ID,
          sound: 'default',
          defaultVibrateTimings: true,
          visibility: 'public',
          priority: 'max',
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
        },
        payload: {
          aps: {
            sound: 'default',
            contentAvailable: true,
          },
        },
      },
    };

    const batchResponse = await messaging.sendEachForMulticast(message);
    sentCount += batchResponse.successCount;
    failureCount += batchResponse.failureCount;

    batchResponse.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error?.code && INVALID_TOKEN_ERROR_CODES.has(resp.error.code)) {
        staleTokens.push(batchTokens[idx]);
      }
    });
  }

  // Prune unregistered / dead device tokens to keep broadcasts fast & clean
  let cleanedTokens = 0;
  if (staleTokens.length > 0) {
    const writeBatch = db.batch();
    for (const stale of staleTokens) {
      writeBatch.delete(db.collection(DEVICE_TOKENS_COLLECTION).doc(stale));
      cleanedTokens += 1;
    }
    await writeBatch.commit();
  }

  return { sentCount, failureCount, cleanedTokens };
}

/**
 * 1. Triggers whenever an admin creates a new broadcast notification document
 *    in `notifications/{notificationId}`. Wakes background & killed Android apps
 *    using high-priority FCM messages on `high_importance_channel`.
 */
export const onNotificationCreated = onDocumentCreated(
  {
    document: `${NOTIFICATIONS_COLLECTION}/{notificationId}`,
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const payload = snapshot.data();
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    const targetAudience: 'all' | 'client' | 'admin' =
      payload.targetAudience === 'client' || payload.targetAudience === 'admin'
        ? payload.targetAudience
        : 'all';
    const targetRoute =
      typeof payload.targetRoute === 'string' ? payload.targetRoute.trim() : 'home';

    if (!title || !body) {
      await snapshot.ref.update({
        deliveryStatus: 'failed',
        lastError: 'Missing notification title or body.',
        processedAt: FieldValue.serverTimestamp(),
      });
      return;
    }

    const db = getDb();

    try {
      const tokens = await fetchTokensForAudience(db, targetAudience);
      const result = await dispatchHighPriorityFcmMulticast({
        db,
        tokens,
        title,
        body,
        data: {
          type: 'broadcast',
          route: targetRoute,
          notificationId: snapshot.id,
          ...(typeof payload.durationMinutes === 'number'
            ? { durationMinutes: String(payload.durationMinutes) }
            : {}),
          ...(typeof payload.expiresAtMillis === 'number'
            ? { expiresAtMillis: String(payload.expiresAtMillis) }
            : {}),
        },
      });

      const deliveryStatus =
        tokens.length === 0
          ? 'sent'
          : result.sentCount > 0 && result.failureCount === 0
            ? 'sent'
            : result.sentCount > 0
              ? 'partial'
              : 'failed';

      await snapshot.ref.update({
        deliveryStatus,
        sentCount: result.sentCount,
        failureCount: result.failureCount,
        processedAt: FieldValue.serverTimestamp(),
      });

      logger.info('[FCM] Broadcast dispatched', {
        notificationId: snapshot.id,
        targetAudience,
        ...result,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('[FCM] Broadcast failed', {
        notificationId: snapshot.id,
        error: message,
      });
      await snapshot.ref.update({
        deliveryStatus: 'failed',
        lastError: message.slice(0, 300),
        processedAt: FieldValue.serverTimestamp(),
      });
    }
  }
);

/**
 * 2. Triggers when a new mandatory OTA update (or safe rollback) is published to
 *    `config/active_update`. Sends an immediate high-priority push notification to
 *    all registered devices so clients update promptly even if the app is killed.
 */
export const onActiveOtaUpdateWritten = onDocumentWritten(
  {
    document: 'config/active_update',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const afterSnap = event.data?.after;
    if (!afterSnap || !afterSnap.exists) return;

    const beforeData = event.data?.before?.exists ? event.data.before.data() : null;
    const afterData = afterSnap.data();

    const prevVersion = Number(beforeData?.deploymentVersion ?? 0);
    const nextVersion = Number(afterData?.deploymentVersion ?? 0);

    // Only dispatch when a strictly newer deploymentVersion is published
    if (!Number.isInteger(nextVersion) || nextVersion <= prevVersion) {
      return;
    }

    const versionName =
      typeof afterData?.versionName === 'string' && afterData.versionName.trim().length > 0
        ? afterData.versionName.trim()
        : `#${nextVersion}`;
    const comment =
      typeof afterData?.comment === 'string' && afterData.comment.trim().length > 0
        ? afterData.comment.trim()
        : 'يتوفر تحديث جديد للتطبيق. افتح التطبيق الآن لتطبيق التحديث فوراً.';

    const db = getDb();
    const tokens = await fetchTokensForAudience(db, 'all');

    const result = await dispatchHighPriorityFcmMulticast({
      db,
      tokens,
      title: `تحديث إجباري جديد (${versionName})`,
      body: comment,
      data: {
        type: 'ota_update',
        route: 'home',
        deploymentVersion: String(nextVersion),
        versionName,
      },
    });

    logger.info('[FCM] Active OTA update alert dispatched', {
      deploymentVersion: nextVersion,
      versionName,
      ...result,
    });
  }
);

/**
 * 3. Triggers when GitHub Actions registers a new `pending` OTA update in
 *    `app_updates/{updateId}`. Alerts admin devices immediately with a deep-link
 *    to the Admin Updates approval panel.
 */
export const onPendingOtaUpdateCreated = onDocumentCreated(
  {
    document: 'app_updates/{updateId}',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    if (data?.status !== 'pending') return;

    const versionName =
      typeof data.versionName === 'string' ? data.versionName.trim() : '';
    const deploymentVersion = Number(data.deploymentVersion ?? 0);

    const db = getDb();
    const adminTokens = await fetchTokensForAudience(db, 'admin');

    const result = await dispatchHighPriorityFcmMulticast({
      db,
      tokens: adminTokens,
      title: 'وصل تحديث جديد من GitHub وبانتظار موافقتك',
      body: `الإصدار ${versionName || `#${deploymentVersion}`} جاهز للمراجعة والنشر الإجباري من لوحة التحكم.`,
      data: {
        type: 'ota_pending',
        route: 'admin',
        adminSection: 'ota-updates',
        updateId: snapshot.id,
      },
    });

    logger.info('[FCM] Admin pending OTA alert dispatched', {
      updateId: snapshot.id,
      ...result,
    });
  }
);

async function fetchTokensForUser(
  db: Firestore,
  targetUid: string
): Promise<string[]> {
  const cleanUid = targetUid.trim();
  if (!cleanUid) return [];
  const snapshot = await db
    .collection(DEVICE_TOKENS_COLLECTION)
    .where('uid', '==', cleanUid)
    .get();

  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const docSnap of snapshot.docs) {
    const rawToken =
      typeof docSnap.data()?.token === 'string'
        ? docSnap.data().token.trim()
        : docSnap.id.trim();
    if (rawToken.length >= 20 && !seen.has(rawToken)) {
      seen.add(rawToken);
      tokens.push(rawToken);
    }
  }
  return tokens;
}

async function dispatchDataOnlyFcmMulticast(params: {
  db: Firestore;
  tokens: string[];
  data: Record<string, string>;
}): Promise<{ sentCount: number; failureCount: number; cleanedTokens: number }> {
  const { db, tokens, data } = params;
  if (tokens.length === 0) {
    return { sentCount: 0, failureCount: 0, cleanedTokens: 0 };
  }

  const messaging = getMessaging();
  let sentCount = 0;
  let failureCount = 0;
  const staleTokens: string[] = [];

  for (let i = 0; i < tokens.length; i += FCM_BATCH_SIZE) {
    const batchTokens = tokens.slice(i, i + FCM_BATCH_SIZE);
    const message: MulticastMessage = {
      tokens: batchTokens,
      data,
      android: {
        priority: 'high',
        ttl: 300_000, // 5 minutes
      },
      apns: {
        headers: {
          'apns-priority': '10',
        },
        payload: {
          aps: {
            contentAvailable: true,
          },
        },
      },
    };

    const batchResponse = await messaging.sendEachForMulticast(message);
    sentCount += batchResponse.successCount;
    failureCount += batchResponse.failureCount;

    batchResponse.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error?.code && INVALID_TOKEN_ERROR_CODES.has(resp.error.code)) {
        staleTokens.push(batchTokens[idx]);
      }
    });
  }

  let cleanedTokens = 0;
  if (staleTokens.length > 0) {
    const writeBatch = db.batch();
    for (const stale of staleTokens) {
      writeBatch.delete(db.collection(DEVICE_TOKENS_COLLECTION).doc(stale));
      cleanedTokens += 1;
    }
    await writeBatch.commit();
  }

  return { sentCount, failureCount, cleanedTokens };
}

/**
 * 4. Triggers when another subscriber uses an owner's voucher and creates a
 *    multi-use incident under `users/{ownerUid}/multi_use_incidents/{incidentId}`.
 *    Notifies the voucher owner via high-priority FCM opening the Multi-Use hub.
 */
export const onMultiUseIncidentCreated = onDocumentCreated(
  {
    document: 'users/{userId}/multi_use_incidents/{incidentId}',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const ownerUid = event.params.userId;
    const data = snapshot.data();
    const actorName =
      typeof data.actor_name === 'string' && data.actor_name.trim().length > 0
        ? data.actor_name.trim()
        : 'مستخدم آخر';
    const voucherMasked =
      typeof data.voucher_masked === 'string' && data.voucher_masked.trim().length > 0
        ? data.voucher_masked.trim()
        : 'البطاقة';

    const db = getDb();
    const tokens = await fetchTokensForUser(db, ownerUid);
    if (tokens.length === 0) return;

    const result = await dispatchDataOnlyFcmMulticast({
      db,
      tokens,
      data: {
        type: 'multi_use_alert',
        route: 'more',
        alertType: 'multi_use_alert',
        incidentId: snapshot.id,
        actorName,
        voucherMasked,
        title: 'تنبيه استخدام متعدد لبطاقتك',
        body: `المستخدم ${actorName} يستخدم بطاقتك (${voucherMasked}) الآن. افتح قسم الاستخدام المتعدد للتحكم بالجلسة.`,
      },
    });

    logger.info('[FCM] Multi-use owner alert dispatched', {
      ownerUid,
      incidentId: snapshot.id,
      ...result,
    });
  }
);

/**
 * 5. Triggers when a new NITRO SUPPORT message is written to
 *    `users/{userId}/support_inbox/{messageId}` (kick, block, or blocked re-login).
 *    Sends a high-priority data-only FCM payload so Android delivers it cleanly to
 *    the Notification Drawer with title `NITRO SUPPORT` and strict messageId dedupe.
 */
export const onSupportInboxMessageCreated = onDocumentCreated(
  {
    document: 'users/{userId}/support_inbox/{messageId}',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const recipientUid = event.params.userId;
    const data = snapshot.data();
    const title =
      typeof data.sender_label === 'string' && data.sender_label.trim().length > 0
        ? data.sender_label.trim()
        : 'NITRO SUPPORT';
    const body = typeof data.body === 'string' ? data.body.trim() : '';
    if (!body) return;

    const actorName =
      typeof data.actor_name === 'string' ? data.actor_name.trim() : '';
    const category =
      typeof data.category === 'string' ? data.category.trim() : 'MULTI_USE_KICK';

    const db = getDb();
    const tokens = await fetchTokensForUser(db, recipientUid);
    if (tokens.length === 0) return;

    const result = await dispatchDataOnlyFcmMulticast({
      db,
      tokens,
      data: {
        type: 'support_message',
        route: 'chat',
        alertType: 'support_message',
        messageId: snapshot.id,
        category,
        actorName,
        title,
        body,
      },
    });

    logger.info('[FCM] NITRO SUPPORT message dispatched', {
      recipientUid,
      messageId: snapshot.id,
      category,
      ...result,
    });
  }
);

/**
 * 6. Triggers when a voucher owner updates `enforcement_command` to
 *    `FORCE_LOGOUT` or `FORCE_BLOCK` on a specific non-owner session document.
 *    Dispatches a data-only high-priority FCM wake signal so the targeted
 *    intruder Android device executes Wi-Fi `/logout` even when backgrounded.
 */
export const onVoucherSessionCommandUpdated = onDocumentWritten(
  {
    document: 'voucher_guards/{voucherHash}/sessions/{sessionKey}',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const afterSnap = event.data?.after;
    if (!afterSnap || !afterSnap.exists) return;

    const beforeData = event.data?.before?.exists ? event.data.before.data() : null;
    const afterData = afterSnap.data();

    const prevCommand = typeof beforeData?.enforcement_command === 'string' ? beforeData.enforcement_command : 'NONE';
    const nextCommand = typeof afterData?.enforcement_command === 'string' ? afterData.enforcement_command : 'NONE';

    if (nextCommand === 'NONE' || nextCommand === prevCommand) {
      return;
    }

    const actorUid = typeof afterData?.actor_uid === 'string' ? afterData.actor_uid.trim() : '';
    const ownerUid = typeof afterData?.owner_uid === 'string' ? afterData.owner_uid.trim() : '';
    if (!actorUid || actorUid === ownerUid) {
      return;
    }

    const db = getDb();
    const tokens = await fetchTokensForUser(db, actorUid);
    if (tokens.length === 0) return;

    const result = await dispatchDataOnlyFcmMulticast({
      db,
      tokens,
      data: {
        type: 'multi_use_force_logout',
        command: nextCommand,
        voucherHash: event.params.voucherHash,
        sessionKey: event.params.sessionKey,
        targetUid: actorUid,
        ownerName:
          typeof afterData?.command_issued_by_name === 'string'
            ? afterData.command_issued_by_name.trim()
            : '',
      },
    });

    logger.info('[FCM] Targeted multi-use force-logout dispatched', {
      voucherHash: event.params.voucherHash,
      sessionKey: event.params.sessionKey,
      actorUid,
      command: nextCommand,
      ...result,
    });
  }
);

