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
