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
import { onSchedule } from 'firebase-functions/v2/scheduler';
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

interface FinishedMatchScore {
  eventId: string;
  leagueSlug: string;
  homeScore: number;
  awayScore: number;
}

const ESPN_SCOREBOARD_BASE =
  'https://site.api.espn.com/apis/site/v2/sports/soccer';
const PREDICTION_POINTS = {
  EXACT_SCORE: 3,
  CORRECT_WINNER: 2,
  CORRECT_DRAW: 1,
  WRONG: 0,
} as const;

function calculatePredictionScore(params: {
  predictedHome: number;
  predictedAway: number;
  actualHome: number;
  actualAway: number;
}): {
  points: number;
  scoringType: 'exact_score' | 'correct_winner' | 'correct_draw' | 'wrong';
  exactCountDelta: number;
  goalDiffCountDelta: number;
  outcomeCountDelta: number;
} {
  const { predictedHome, predictedAway, actualHome, actualAway } = params;
  if (predictedHome === actualHome && predictedAway === actualAway) {
    return {
      points: PREDICTION_POINTS.EXACT_SCORE,
      scoringType: 'exact_score',
      exactCountDelta: 1,
      goalDiffCountDelta: 0,
      outcomeCountDelta: 0,
    };
  }
  const predSign = Math.sign(predictedHome - predictedAway);
  const actualSign = Math.sign(actualHome - actualAway);
  if (predSign === actualSign) {
    if (actualSign === 0) {
      return {
        points: PREDICTION_POINTS.CORRECT_DRAW,
        scoringType: 'correct_draw',
        exactCountDelta: 0,
        goalDiffCountDelta: 0,
        outcomeCountDelta: 1,
      };
    }
    return {
      points: PREDICTION_POINTS.CORRECT_WINNER,
      scoringType: 'correct_winner',
      exactCountDelta: 0,
      goalDiffCountDelta: 0,
      outcomeCountDelta: 1,
    };
  }
  return {
    points: PREDICTION_POINTS.WRONG,
    scoringType: 'wrong',
    exactCountDelta: 0,
    goalDiffCountDelta: 0,
    outcomeCountDelta: 0,
  };
}

function parseNonNegativeInt(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 99) {
    return raw;
  }
  if (typeof raw === 'string' && /^\d{1,2}$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 99) {
      return parsed;
    }
  }
  return null;
}

async function fetchJsonSafe(url: string, timeoutMs = 12_000): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function collectFinishedMatchesForLeagues(
  db: Firestore,
  leagueSlugs: string[]
): Promise<Map<string, FinishedMatchScore>> {
  const byEventId = new Map<string, FinishedMatchScore>();

  // 1) Read static matches snapshot URL if configured (e.g., GitHub raw / CDN matches.json)
  const staticSnapshotUrl = process.env.FOOTBALL_MATCHES_JSON_URL?.trim();
  if (staticSnapshotUrl) {
    const payload = (await fetchJsonSafe(staticSnapshotUrl)) as Record<string, unknown> | null;
    const matchesByLeague =
      payload && typeof payload.matchesByLeague === 'object' && payload.matchesByLeague !== null
        ? (payload.matchesByLeague as Record<string, unknown>)
        : null;
    if (matchesByLeague) {
      for (const [slug, list] of Object.entries(matchesByLeague)) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const m = item as Record<string, unknown>;
          const eventId = typeof m.eventId === 'string' ? m.eventId.trim() : '';
          const completed = m.completed === true || m.state === 'post';
          const home = m.home as Record<string, unknown> | undefined;
          const away = m.away as Record<string, unknown> | undefined;
          const homeScore = parseNonNegativeInt(home?.score);
          const awayScore = parseNonNegativeInt(away?.score);
          if (eventId && completed && homeScore !== null && awayScore !== null) {
            byEventId.set(eventId, {
              eventId,
              leagueSlug: typeof m.leagueSlug === 'string' ? m.leagueSlug : slug,
              homeScore,
              awayScore,
            });
          }
        }
      }
    }
  }

  // 2) Read recent ESPN scoreboards for every league that currently has unsettled predictions
  const now = new Date();
  const ymdDates: string[] = [];
  for (let delta = -3; delta <= 0; delta += 1) {
    const d = new Date(now.getTime() + delta * 86_400_000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    ymdDates.push(`${yyyy}${mm}${dd}`);
  }

  for (const slug of leagueSlugs) {
    const urls = [
      `${ESPN_SCOREBOARD_BASE}/${encodeURIComponent(slug)}/scoreboard`,
      ...ymdDates.map(
        (ymd) => `${ESPN_SCOREBOARD_BASE}/${encodeURIComponent(slug)}/scoreboard?dates=${ymd}`
      ),
    ];
    for (const url of urls) {
      const payload = (await fetchJsonSafe(url)) as Record<string, unknown> | null;
      const events = Array.isArray(payload?.events) ? payload.events : [];
      for (const rawEv of events) {
        if (!rawEv || typeof rawEv !== 'object') continue;
        const ev = rawEv as Record<string, unknown>;
        const eventId = typeof ev.id === 'string' ? ev.id.trim() : '';
        if (!eventId) continue;
        const competitions = Array.isArray(ev.competitions) ? ev.competitions : [];
        const comp = competitions[0] as Record<string, unknown> | undefined;
        const statusObj = (comp?.status ?? ev.status) as Record<string, unknown> | undefined;
        const statusType = statusObj?.type as Record<string, unknown> | undefined;
        const completed =
          statusType?.completed === true ||
          String(statusType?.state || '').toLowerCase() === 'post';
        if (!completed) continue;
        const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
        const homeComp = competitors.find(
          (c) => (c as Record<string, unknown>)?.homeAway === 'home'
        ) as Record<string, unknown> | undefined;
        const awayComp = competitors.find(
          (c) => (c as Record<string, unknown>)?.homeAway === 'away'
        ) as Record<string, unknown> | undefined;
        const homeScore = parseNonNegativeInt(homeComp?.score);
        const awayScore = parseNonNegativeInt(awayComp?.score);
        if (homeScore !== null && awayScore !== null) {
          byEventId.set(eventId, { eventId, leagueSlug: slug, homeScore, awayScore });
        }
      }
    }

    // 3) Secondary fallback: read cached scoreboard document in Firestore football_cache
    try {
      const cacheSnap = await db.collection('football_cache').doc(`scoreboard_${slug}`).get();
      if (cacheSnap.exists) {
        const cached = cacheSnap.data() as Record<string, unknown>;
        const matches = Array.isArray(cached.matches) ? cached.matches : [];
        for (const item of matches) {
          if (!item || typeof item !== 'object') continue;
          const m = item as Record<string, unknown>;
          const eventId = typeof m.eventId === 'string' ? m.eventId.trim() : '';
          const completed = m.completed === true || m.state === 'post';
          const home = m.home as Record<string, unknown> | undefined;
          const away = m.away as Record<string, unknown> | undefined;
          const homeScore = parseNonNegativeInt(home?.score);
          const awayScore = parseNonNegativeInt(away?.score);
          if (eventId && completed && homeScore !== null && awayScore !== null && !byEventId.has(eventId)) {
            byEventId.set(eventId, { eventId, leagueSlug: slug, homeScore, awayScore });
          }
        }
      }
    } catch {
      // Non-fatal cache read error
    }
  }

  return byEventId;
}

/**
 * 7. Scheduled Cloud Function (every 15 minutes):
 *    Automatically settles unsettled football match predictions once matches finish.
 *    Uses idempotent Firestore transactions across `predictions`, `football_profiles`,
 *    `points_ledger`, and `users` (refunding entry fee attempts on winning predictions),
 *    then refreshes `football_cache/match_predictions_{eventId}` and `leaderboard_top50`.
 */
export const settleFinishedFootballPredictions = onSchedule(
  {
    schedule: 'every 15 minutes',
    region: 'europe-west3',
    timeZone: 'Asia/Aden',
    timeoutSeconds: 180,
  },
  async () => {
    const db = getDb();
    const unsettledSnap = await db
      .collection('predictions')
      .where('settled', '==', false)
      .limit(500)
      .get();

    if (unsettledSnap.empty) {
      return;
    }

    const matchPredictions = unsettledSnap.docs.filter((docSnap) => {
      const data = docSnap.data();
      const kind = typeof data.predictionKind === 'string' ? data.predictionKind : 'match';
      return kind === 'match';
    });

    if (matchPredictions.length === 0) {
      return;
    }

    const distinctLeagues = Array.from(
      new Set(
        matchPredictions
          .map((d) => String(d.data().leagueSlug || '').trim())
          .filter((slug) => slug.length > 0)
      )
    );

    const finishedMatches = await collectFinishedMatchesForLeagues(db, distinctLeagues);
    if (finishedMatches.size === 0) {
      logger.info('[FootballScheduler] No finished matches found for unsettled predictions', {
        unsettledCount: matchPredictions.length,
        leaguesChecked: distinctLeagues.length,
      });
      return;
    }

    let settledCount = 0;
    let totalPointsAwarded = 0;
    const touchedEventIds = new Set<string>();

    for (const predDoc of matchPredictions) {
      const predPreview = predDoc.data();
      const eventId = String(predPreview.eventId || '').trim();
      const match = finishedMatches.get(eventId);
      if (!match) continue;

      const predictionDocId = predDoc.id;
      const predRef = db.collection('predictions').doc(predictionDocId);
      const ledgerRef = db.collection('points_ledger').doc(predictionDocId);

      try {
        const txResult = await db.runTransaction(async (tx) => {
          const [freshPredSnap, existingLedgerSnap] = await Promise.all([
            tx.get(predRef),
            tx.get(ledgerRef),
          ]);
          if (!freshPredSnap.exists) {
            return { settled: false, points: 0 };
          }
          const pred = freshPredSnap.data() as Record<string, unknown>;
          if (pred.settled === true || existingLedgerSnap.exists) {
            return { settled: false, points: 0 };
          }

          const userId = String(pred.userId || '').trim();
          const predictedHome = parseNonNegativeInt(pred.predictedHome);
          const predictedAway = parseNonNegativeInt(pred.predictedAway);
          if (!userId || predictedHome === null || predictedAway === null) {
            return { settled: false, points: 0 };
          }

          const profileRef = db.collection('football_profiles').doc(userId);
          const userRef = db.collection('users').doc(userId);
          const [profileSnap, userSnap] = await Promise.all([
            tx.get(profileRef),
            tx.get(userRef),
          ]);

          const score = calculatePredictionScore({
            predictedHome,
            predictedAway,
            actualHome: match.homeScore,
            actualAway: match.awayScore,
          });

          const existingProfile = profileSnap.exists
            ? (profileSnap.data() as Record<string, unknown>)
            : null;
          const prevTotalPoints = Number(existingProfile?.totalPoints || 0);
          const prevPredictionPoints = Number(
            existingProfile?.predictionPoints ?? prevTotalPoints
          );
          const nextTotalPoints = prevTotalPoints + score.points;
          const nextPredictionPoints = prevPredictionPoints + score.points;
          const nextExactCount = Number(existingProfile?.exactCount || 0) + score.exactCountDelta;
          const nextGoalDiffCount =
            Number(existingProfile?.goalDiffCount || 0) + score.goalDiffCountDelta;
          const nextOutcomeCount =
            Number(existingProfile?.outcomeCount || 0) + score.outcomeCountDelta;
          const nextSettledCount = Number(existingProfile?.settledCount || 0) + 1;
          const displayName =
            String(
              existingProfile?.displayName ||
                pred.userDisplayName ||
                (userSnap.exists ? userSnap.data()?.full_name : '') ||
                `مشترك #${userId.slice(0, 6)}`
            )
              .trim()
              .slice(0, 80) || `مشترك #${userId.slice(0, 6)}`;

          tx.update(predRef, {
            settled: true,
            awardedPoints: score.points,
            scoringType: score.scoringType,
            actualHome: match.homeScore,
            actualAway: match.awayScore,
            settledAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          tx.set(
            profileRef,
            {
              userId,
              displayName,
              totalPoints: nextTotalPoints,
              predictionPoints: nextPredictionPoints,
              exactCount: nextExactCount,
              goalDiffCount: nextGoalDiffCount,
              outcomeCount: nextOutcomeCount,
              settledCount: nextSettledCount,
              lastSettledEventId: eventId,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );

          tx.set(ledgerRef, {
            ledgerId: predictionDocId,
            predictionId: predictionDocId,
            userId,
            eventId,
            leagueSlug: String(pred.leagueSlug || match.leagueSlug),
            pointsDelta: score.points,
            scoringType: score.scoringType,
            source: 'scheduled_auto_settlement',
            predictedHome,
            predictedAway,
            actualHome: match.homeScore,
            actualAway: match.awayScore,
            settledByUid: 'system_scheduler',
            createdAt: FieldValue.serverTimestamp(),
          });

          const rawEntryFee = Number(pred.entryFee ?? 1);
          const entryFee = Number.isInteger(rawEntryFee) && rawEntryFee > 0 ? rawEntryFee : 0;
          if (score.points > 0 && entryFee > 0 && userSnap.exists) {
            const currentAttempts = Number(userSnap.data()?.remaining_game_attempts ?? 0);
            const safeCurrent =
              Number.isFinite(currentAttempts) && currentAttempts >= 0
                ? Math.floor(currentAttempts)
                : 0;
            tx.update(userRef, {
              remaining_game_attempts: Math.min(1_000_000, safeCurrent + entryFee),
              updated_at: FieldValue.serverTimestamp(),
            });
          }

          return { settled: true, points: score.points };
        });

        if (txResult.settled) {
          settledCount += 1;
          totalPointsAwarded += txResult.points;
          touchedEventIds.add(eventId);
        }
      } catch (err) {
        logger.error('[FootballScheduler] Failed to settle prediction', {
          predictionDocId,
          eventId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (settledCount === 0) {
      return;
    }

    // Refresh match_predictions summaries for touched events
    for (const eventId of touchedEventIds) {
      try {
        const eventPreds = await db
          .collection('predictions')
          .where('eventId', '==', eventId)
          .limit(300)
          .get();
        const matchInfo = finishedMatches.get(eventId);
        const predictors = eventPreds.docs.map((d) => {
          const p = d.data();
          return {
            userId: String(p.userId || ''),
            displayName: String(p.userDisplayName || `مشترك #${String(p.userId || '').slice(0, 6)}`),
            predictedHome: Number(p.predictedHome ?? 0),
            predictedAway: Number(p.predictedAway ?? 0),
            settled: p.settled === true,
            awardedPoints: Number(p.awardedPoints ?? 0),
            scoringType: String(p.scoringType || 'pending'),
          };
        });
        await db.collection('football_cache').doc(`match_predictions_${eventId}`).set({
          docType: 'match_predictions',
          eventId,
          leagueSlug: matchInfo?.leagueSlug || '',
          settled: true,
          actualHome: matchInfo?.homeScore ?? null,
          actualAway: matchInfo?.awayScore ?? null,
          totalPredictors: predictors.length,
          predictors,
          updatedAtMillis: Date.now(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } catch (err) {
        logger.warn('[FootballScheduler] Failed to refresh match_predictions cache', {
          eventId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Rebuild leaderboard_top50
    try {
      const topSnap = await db
        .collection('football_profiles')
        .orderBy('totalPoints', 'desc')
        .limit(50)
        .get();
      const entries = topSnap.docs.map((d, idx) => {
        const row = d.data();
        return {
          rank: idx + 1,
          userId: String(row.userId || d.id),
          displayName: String(row.displayName || `مشترك #${d.id.slice(0, 6)}`),
          totalPoints: Number(row.totalPoints || 0),
          exactCount: Number(row.exactCount || 0),
          goalDiffCount: Number(row.goalDiffCount || 0),
          outcomeCount: Number(row.outcomeCount || 0),
          settledCount: Number(row.settledCount || 0),
        };
      });
      await db.collection('football_cache').doc('leaderboard_top50').set({
        docType: 'leaderboard_top50',
        count: entries.length,
        entries,
        updatedAtMillis: Date.now(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      logger.warn('[FootballScheduler] Failed to rebuild leaderboard_top50', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    logger.info('[FootballScheduler] Auto-settlement completed', {
      settledCount,
      totalPointsAwarded,
      touchedEvents: touchedEventIds.size,
    });
  }
);

/**
 * 8. Triggers whenever a support chat message is created in `chats/{userId}/messages/{messageId}`.
 *    Dispatches high-priority FCM push notifications:
 *    - When `is_admin == true`: notifies the customer (`userId`) on their devices.
 *    - When `is_admin == false`: notifies MT Admin devices (`role == 'admin'`).
 */
export const onSupportChatMessageCreated = onDocumentCreated(
  {
    document: 'chats/{userId}/messages/{messageId}',
    database: TARGET_DATABASE_ID,
    region: 'europe-west3',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const userId = String(event.params.userId || '').trim();
    const messageId = String(event.params.messageId || snapshot.id).trim();
    if (!userId) return;

    const data = snapshot.data();
    const isAdmin = data.is_admin === true;
    const rawText = typeof data.text === 'string' ? data.text.trim() : '';
    const mediaType = typeof data.media_type === 'string' ? data.media_type.trim() : '';

    let bodyPreview = rawText;
    if (!bodyPreview) {
      if (mediaType === 'IMAGE') {
        bodyPreview = '📷 صورة مرفقة جديدة';
      } else if (mediaType === 'AUDIO') {
        bodyPreview = '🎤 رسالة صوتية جديدة';
      } else {
        return;
      }
    } else if (bodyPreview.length > 180) {
      bodyPreview = `${bodyPreview.slice(0, 177)}...`;
    }

    const db = getDb();

    if (isAdmin) {
      const tokens = await fetchTokensForUser(db, userId);
      if (tokens.length === 0) return;

      const senderId = typeof data.sender_id === 'string' ? data.sender_id.trim().toLowerCase() : '';
      const lowerMsgId = messageId.toLowerCase();
      const isSystemMessage =
        senderId.startsWith('system') ||
        senderId.startsWith('weekly_') ||
        senderId.startsWith('prediction_') ||
        senderId.startsWith('nitro_system') ||
        senderId.startsWith('multi_use') ||
        lowerMsgId.startsWith('welcome_') ||
        lowerMsgId.startsWith('msg_prize_') ||
        lowerMsgId.startsWith('weekly_');

      const title = isSystemMessage
        ? 'رسالة من نظام نيترو'
        : 'رسالة جديدة من الدعم الفني';
      const actorName = isSystemMessage ? 'نظام نيترو' : 'الدعم الفني MT';
      const result = await dispatchHighPriorityFcmMulticast({
        db,
        tokens,
        title,
        body: bodyPreview,
        data: {
          type: 'support_message',
          route: 'chat',
          threadUid: userId,
          messageId,
          title,
          body: bodyPreview,
          actorName,
          messageKind: isSystemMessage ? 'system' : 'support',
        },
      });
      logger.info('[FCM] Support/system message pushed to customer', {
        userId,
        messageId,
        isSystemMessage,
        ...result,
      });
      return;
    }

    const adminTokens = await fetchTokensForAudience(db, 'admin');
    if (adminTokens.length === 0) return;

    let customerName = 'مشترك نيترو';
    try {
      const userSnap = await db.collection('users').doc(userId).get();
      const rawName = userSnap.exists ? userSnap.data()?.full_name : '';
      if (typeof rawName === 'string' && rawName.trim().length > 0) {
        customerName = rawName.trim().slice(0, 60);
      }
    } catch {
      // Fall back to default customer label
    }

    const title = `رسالة دعم من ${customerName}`;
    const result = await dispatchHighPriorityFcmMulticast({
      db,
      tokens: adminTokens,
      title,
      body: bodyPreview,
      data: {
        type: 'support_chat',
        route: 'admin_inbox',
        threadUid: userId,
        messageId,
      },
    });
    logger.info('[FCM] Customer support message pushed to admins', {
      userId,
      messageId,
      ...result,
    });
  }
);


