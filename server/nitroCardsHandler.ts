import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
} from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
  CardTierAttemptsRule,
  NitroPrizeBackorderRecord,
  NitroScratchCardOutcome,
  NitroScratchCardRecord,
  NitroSealedCardOutcome,
  WheelGovernanceConfig,
  WheelOddsMode,
  WheelPrizeOddsRule,
} from '../src/types/nitroFeatures';
import { maskVoucherForAdRecord } from '../src/utils/adSystemLogic';
import {
  buildAdminStockOutAlertMessageAr,
  buildPublicRoundState,
  createSixCardBatch,
  NITRO_CARDS_LOSS_MESSAGE_AR,
  NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
  NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR,
  NITRO_CARDS_PER_ROUND,
  NITRO_CARDS_WIN_MESSAGE_AR,
  type InternalNitroCardRound,
} from '../src/utils/nitroCardsEngine';
import {
  clampRevealThresholdPercent,
  DEFAULT_PRIZE_PROFILE_LABEL,
  matchCardTierBySessionUsage,
  validateWheelGovernanceConfig,
} from '../src/utils/wheelControlLogic';
import {
  authenticateCaller,
  commitRest,
  enforceApiRateLimit,
  extractClientIpKey,
  getDocRest,
  getFirestoreDocPath,
  readJsonBody,
  sanitizeArabicServerError,
  sendJson,
  serverSha256Hex16,
  toFirestoreFields,
} from './firestoreRestCore';

// ====================== SERVER-ONLY CRYPTOGRAPHIC SEALING ======================

const EPHEMERAL_FALLBACK_KEY = randomBytes(32);
let warnedEphemeralSecret = false;

export function isPersistentSigningSecretConfigured(): boolean {
  return Boolean(process.env.NITRO_GAME_SIGNING_SECRET?.trim());
}

function resolveSealingKey(overrideSecret?: string): Buffer {
  const configured = (
    overrideSecret ??
    process.env.NITRO_GAME_SIGNING_SECRET ??
    ''
  ).trim();
  if (configured) {
    return createHash('sha256').update(configured, 'utf8').digest();
  }
  if (!warnedEphemeralSecret && process.env.NODE_ENV !== 'test') {
    warnedEphemeralSecret = true;
    console.warn(
      '[NITRO] NITRO_GAME_SIGNING_SECRET is not set; using an ephemeral in-memory signing key for this process.'
    );
  }
  return EPHEMERAL_FALLBACK_KEY;
}

/**
 * Encrypts all 6 pre-determined card outcomes with AES-256-GCM + AAD bound to (uid, roundId).
 * Stored in Firestore before displaying the 6 cards so outcomes are immutable and unreadable by the browser.
 */
export function sealCardOutcomesPayload(params: {
  uid: string;
  roundId: string;
  sealedCards: ReadonlyArray<NitroSealedCardOutcome>;
  secretOverride?: string;
}): string {
  const key = resolveSealingKey(params.secretOverride);
  const iv = randomBytes(12);
  const aad = Buffer.from(`${params.uid}:${params.roundId}:nitro_cards_v1`, 'utf8');
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const plaintext = Buffer.from(JSON.stringify(params.sealedCards), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

/**
 * Decrypts and authenticates sealed card outcomes strictly on the server.
 * Throws if tampered, forged, or replayed across another user or round.
 */
export function unsealCardOutcomesPayload(params: {
  uid: string;
  roundId: string;
  sealedCipher: string;
  secretOverride?: string;
}): NitroSealedCardOutcome[] {
  const parts = (params.sealedCipher || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('حزمة نتائج بطائق نيترو غير صالحة أو تالفة.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(dataB64, 'base64url');
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error('توقيع حزمة بطائق نيترو غير مكتمل.');
  }

  const key = resolveSealingKey(params.secretOverride);
  const aad = Buffer.from(`${params.uid}:${params.roundId}:nitro_cards_v1`, 'utf8');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);

  try {
    const plain = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(plain) as NitroSealedCardOutcome[];
    if (!Array.isArray(parsed) || parsed.length !== NITRO_CARDS_PER_ROUND) {
      throw new Error('عدد البطاقات المختومة في الجولة غير مطابق.');
    }
    return parsed;
  } catch {
    throw new Error('فشل التحقق التشفيري من نتائج المجموعة (احتمال تلاعب أو تغير مفتاح التوقيع).');
  }
}

// ====================== PER-USER CONCURRENCY MUTEX ======================

const userExecutionQueues = new Map<string, Promise<unknown>>();

/**
 * Serializes concurrent mutating requests per authenticated user UID in-process,
 * preventing race conditions alongside Firestore optimistic `updateTime` & `exists: false` preconditions.
 */
export async function runWithUserMutex<T>(
  uid: string,
  task: () => Promise<T>
): Promise<T> {
  const prev = userExecutionQueues.get(uid) ?? Promise.resolve();
  let release!: () => void;
  const currentGate = new Promise<void>((resolveGate) => {
    release = resolveGate;
  });
  const chained = prev.then(() => currentGate);
  userExecutionQueues.set(uid, chained);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (userExecutionQueues.get(uid) === chained) {
      userExecutionQueues.delete(uid);
    }
  }
}

// ====================== SHARED DOC HELPERS (via ./firestoreRestCore) ======================

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,120}$/;

function isSafeDocId(id: string): boolean {
  return SAFE_ID_REGEX.test(id);
}

function parseGovernanceDoc(data: Record<string, unknown>): WheelGovernanceConfig | null {
  try {
    const rawJson = typeof data.config_json === 'string' ? data.config_json : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as WheelGovernanceConfig;
    const validation = validateWheelGovernanceConfig(parsed);
    if (!validation.valid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

function decodeCardRecordDoc(data: Record<string, unknown>): NitroScratchCardRecord {
  const rawOutcome = String(data.outcome ?? 'LOSS');
  const outcome: NitroScratchCardOutcome =
    rawOutcome === 'WIN' || rawOutcome === 'PENDING_STOCK' ? rawOutcome : 'LOSS';
  return {
    cardId: String(data.card_id ?? ''),
    cardIndex: Number(data.card_index ?? 0),
    roundId: String(data.round_id ?? ''),
    uid: String(data.uid ?? ''),
    createdAtMillis: Number(data.created_at_millis ?? 0),
    revealedAtMillis: Number(data.revealed_at_millis ?? 0),
    outcome,
    isWinner: Boolean(data.is_winner),
    prizeId: typeof data.prize_id === 'string' && data.prize_id ? data.prize_id : null,
    prizeProfile:
      typeof data.prize_profile === 'string' && data.prize_profile
        ? data.prize_profile
        : null,
    prizeCode:
      typeof data.prize_code === 'string' && data.prize_code ? data.prize_code : null,
    maskedPrizeCode:
      typeof data.masked_prize_code === 'string' && data.masked_prize_code
        ? data.masked_prize_code
        : null,
    attemptConsumed: Boolean(data.attempt_consumed),
    revealRequestId: String(data.reveal_request_id ?? ''),
    statusMessageAr: String(
      data.status_message_ar ??
        (outcome === 'WIN'
          ? NITRO_CARDS_WIN_MESSAGE_AR
          : outcome === 'PENDING_STOCK'
          ? NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
          : NITRO_CARDS_LOSS_MESSAGE_AR)
    ),
  };
}

async function hydrateInternalRoundFromFirestore(params: {
  uid: string;
  roundId: string;
  idToken: string;
}): Promise<{
  round: InternalNitroCardRound;
  roundUpdateTime?: string;
  roundDocId: string;
  revealedCardIds: string[];
} | null> {
  const roundDocId = `${params.uid}_${params.roundId}`;
  const roundDoc = await getDocRest('nitro_card_rounds', roundDocId, params.idToken);
  if (!roundDoc.exists) return null;

  const docUid = String(roundDoc.data.uid ?? '');
  if (docUid !== params.uid) {
    throw Object.assign(new Error('هذه الجولة لا تنتمي لحساب العميل الحالي.'), {
      status: 403,
    });
  }

  const sealedCipher = String(roundDoc.data.sealed_outcomes_cipher ?? '');
  const sealedCards = unsealCardOutcomesPayload({
    uid: params.uid,
    roundId: params.roundId,
    sealedCipher,
  });

  const revealedCardIds = parseJsonStringArray(roundDoc.data.revealed_card_ids_json);
  const revealedByCardId: Record<string, NitroScratchCardRecord> = {};

  await Promise.all(
    revealedCardIds.map(async (cid) => {
      if (!isSafeDocId(cid)) return;
      const recDoc = await getDocRest('nitro_card_records', cid, params.idToken);
      if (recDoc.exists && String(recDoc.data.uid ?? '') === params.uid) {
        revealedByCardId[cid] = decodeCardRecordDoc(recDoc.data);
      }
    })
  );

  const createdAtMillis = Number(roundDoc.data.created_at_millis ?? Date.now());
  const completedAtMillis =
    typeof roundDoc.data.completed_at_millis === 'number'
      ? roundDoc.data.completed_at_millis
      : null;
  const allRevealed = Object.keys(revealedByCardId).length >= NITRO_CARDS_PER_ROUND;

  return {
    roundDocId,
    roundUpdateTime: roundDoc.updateTime,
    revealedCardIds,
    round: {
      roundId: params.roundId,
      uid: params.uid,
      status: allRevealed || roundDoc.data.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE',
      createdAtMillis,
      completedAtMillis,
      sealedCards,
      revealedByCardId,
    },
  };
}

// ====================== ENDPOINT HANDLERS ======================

async function loadServerGovernance(
  idToken: string
): Promise<WheelGovernanceConfig | null> {
  try {
    const govDoc = await getDocRest('app_settings', 'wheel_governance', idToken);
    if (!govDoc.exists) return null;
    return parseGovernanceDoc(govDoc.data);
  } catch {
    return null;
  }
}

async function handleGetActiveRound(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  const [userDoc, governance] = await Promise.all([
    getDocRest('users', uid, idToken),
    loadServerGovernance(idToken),
  ]);
  if (!userDoc.exists) {
    sendJson(res, 404, {
      ok: false,
      messageAr: 'حساب المشترك غير مسجل في قاعدة البيانات بعد.',
    });
    return;
  }

  const gameEnabled = governance ? governance.gameEnabled !== false : true;
  const revealThresholdPercent = clampRevealThresholdPercent(
    governance?.revealThresholdPercent
  );

  const remainingAttempts = Math.max(
    0,
    Math.floor(Number(userDoc.data.remaining_game_attempts ?? 0))
  );
  const activeRoundId =
    typeof userDoc.data.active_nitro_round_id === 'string'
      ? userDoc.data.active_nitro_round_id.trim()
      : '';

  if (!activeRoundId || !isSafeDocId(activeRoundId)) {
    sendJson(res, 200, {
      ok: true,
      hasActiveRound: false,
      round: null,
      remainingAttempts,
      outOfAttempts: remainingAttempts <= 0,
      canCreateNewRound: gameEnabled && remainingAttempts >= 1,
      gameEnabled,
      revealThresholdPercent,
      persistentSecretConfigured: isPersistentSigningSecretConfigured(),
    });
    return;
  }

  try {
    const hydrated = await hydrateInternalRoundFromFirestore({
      uid,
      roundId: activeRoundId,
      idToken,
    });
    if (!hydrated) {
      sendJson(res, 200, {
        ok: true,
        hasActiveRound: false,
        round: null,
        remainingAttempts,
        outOfAttempts: remainingAttempts <= 0,
        canCreateNewRound: gameEnabled && remainingAttempts >= 1,
        gameEnabled,
        revealThresholdPercent,
        persistentSecretConfigured: isPersistentSigningSecretConfigured(),
      });
      return;
    }

    const publicState = {
      ...buildPublicRoundState({
        round: hydrated.round,
        remainingAttempts,
      }),
      gameEnabled,
      revealThresholdPercent,
    };
    sendJson(res, 200, {
      ok: true,
      hasActiveRound: true,
      round: publicState,
      remainingAttempts,
      outOfAttempts: publicState.outOfAttempts,
      canCreateNewRound: gameEnabled && publicState.canLoadMore,
      gameEnabled,
      revealThresholdPercent,
      persistentSecretConfigured: isPersistentSigningSecretConfigured(),
    });
  } catch (err) {
    sendJson(res, 200, {
      ok: true,
      hasActiveRound: false,
      round: null,
      remainingAttempts,
      outOfAttempts: remainingAttempts <= 0,
      canCreateNewRound: gameEnabled && remainingAttempts >= 1,
      gameEnabled,
      revealThresholdPercent,
      warningAr: sanitizeArabicServerError(
        err,
        'تعذر استعادة الجولة السابقة؛ يمكنك إنشاء مجموعة جديدة عند توفر المحاولات.'
      ),
    });
  }
}

async function handleCreateRound(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  await readJsonBody(req); // validate JSON payload if any

  await runWithUserMutex(uid, async () => {
    const userDoc = await getDocRest('users', uid, idToken);
    if (!userDoc.exists) {
      sendJson(res, 404, {
        ok: false,
        messageAr: 'حساب المشترك غير مسجل بعد.',
      });
      return;
    }

    const remainingAttempts = Math.max(
      0,
      Math.floor(Number(userDoc.data.remaining_game_attempts ?? 0))
    );
    const activeRoundId =
      typeof userDoc.data.active_nitro_round_id === 'string'
        ? userDoc.data.active_nitro_round_id.trim()
        : '';

    // Prevent skipping/rerolling an unfinished 6-card batch!
    if (activeRoundId && isSafeDocId(activeRoundId)) {
      try {
        const existing = await hydrateInternalRoundFromFirestore({
          uid,
          roundId: activeRoundId,
          idToken,
        });
        if (existing && existing.round.status !== 'COMPLETED') {
          const publicState = buildPublicRoundState({
            round: existing.round,
            remainingAttempts,
          });
          sendJson(res, 200, {
            ok: true,
            reusedActiveRound: true,
            round: publicState,
            remainingAttempts,
            messageAr: 'تمت استعادة مجموعتك النشطة الحالية من 6 بطائق نيترو.',
          });
          return;
        }
      } catch {
        // Previous round had expired ephemeral key or missing doc -> proceed to create fresh round if eligible
      }
    }

    const governance = await loadServerGovernance(idToken);
    const gameEnabled = governance ? governance.gameEnabled !== false : true;
    const revealThresholdPercent = clampRevealThresholdPercent(
      governance?.revealThresholdPercent
    );

    if (!gameEnabled) {
      sendJson(res, 403, {
        ok: false,
        errorCode: 'GAME_DISABLED',
        gameEnabled: false,
        revealThresholdPercent,
        remainingAttempts,
        messageAr: 'لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة العليا.',
      });
      return;
    }

    if (remainingAttempts < 1) {
      sendJson(res, 409, {
        ok: false,
        errorCode: 'NO_ATTEMPTS',
        remainingAttempts: 0,
        outOfAttempts: true,
        gameEnabled,
        revealThresholdPercent,
        messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
      });
      return;
    }

    const nowMillis = Date.now();
    const nowIso = new Date(nowMillis).toISOString();
    const roundId = `rnd_${nowMillis.toString(36)}_${randomBytes(4).toString('hex')}`;
    const roundDocId = `${uid}_${roundId}`;

    // Pre-determine all 6 card outcomes on the trusted server using CSPRNG
    const batch = createSixCardBatch({
      uid,
      roundId,
      governance,
      nowMillis,
      nextRandomBasisPoints: () => randomInt(0, 10_000),
      createCardId: (rId, idx) =>
        `nc_${rId}_${idx}_${randomBytes(4).toString('hex')}`,
    });

    const sealedCipher = sealCardOutcomesPayload({
      uid,
      roundId,
      sealedCards: batch.sealedCards,
    });
    const cardIdsJson = JSON.stringify(batch.sealedCards.map((c) => c.cardId));

    const writes: Array<Record<string, unknown>> = [
      {
        update: {
          name: getFirestoreDocPath('nitro_card_rounds', roundDocId),
          fields: toFirestoreFields({
            round_id: roundId,
            uid,
            status: 'ACTIVE',
            total_cards: NITRO_CARDS_PER_ROUND,
            revealed_count: 0,
            card_ids_json: cardIdsJson,
            revealed_card_ids_json: '[]',
            sealed_outcomes_cipher: sealedCipher,
            created_at_millis: nowMillis,
            completed_at_millis: null,
            created_at: new Date(nowIso),
            updated_at: new Date(nowIso),
          }),
        },
        currentDocument: { exists: false },
      },
      {
        update: {
          name: getFirestoreDocPath('users', uid),
          fields: toFirestoreFields({
            active_nitro_round_id: roundId,
            updated_at: new Date(nowIso),
          }),
        },
        updateMask: {
          fieldPaths: ['active_nitro_round_id', 'updated_at'],
        },
        currentDocument: userDoc.updateTime
          ? { updateTime: userDoc.updateTime }
          : { exists: true },
      },
    ];

    const commitRes = await commitRest(writes, idToken);
    if (!commitRes.ok) {
      sendJson(res, commitRes.status === 412 || commitRes.status === 409 ? 409 : 500, {
        ok: false,
        messageAr:
          'تعذر حفظ مجموعة بطائق نيترو الجديدة بسبب تزامن طلب آخر. يرجى إعادة المحاولة.',
      });
      return;
    }

    // Zero-leak response: ONLY 6 HIDDEN card shells returned!
    const publicState = {
      ...buildPublicRoundState({
        round: batch,
        remainingAttempts,
      }),
      gameEnabled,
      revealThresholdPercent,
    };
    sendJson(res, 200, {
      ok: true,
      reusedActiveRound: false,
      round: publicState,
      remainingAttempts,
      gameEnabled,
      revealThresholdPercent,
      messageAr: 'تم تجهيز مجموعة جديدة من 6 بطائق نيترو بنجاح.',
    });
  });
}

async function handleRevealCard(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  const body = await readJsonBody(req);

  const roundId = typeof body.roundId === 'string' ? body.roundId.trim() : '';
  const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
  const requestId =
    typeof body.requestId === 'string' && body.requestId.trim()
      ? body.requestId.trim()
      : `req_${cardId}`;

  if (!isSafeDocId(roundId) || !isSafeDocId(cardId) || !isSafeDocId(requestId)) {
    sendJson(res, 400, {
      ok: false,
      messageAr: 'معرف الجولة أو البطاقة غير صالح.',
    });
    return;
  }

  await runWithUserMutex(uid, async () => {
    // 1. Check idempotency / duplicate reveal FIRST before touching attempts!
    const existingRecDoc = await getDocRest('nitro_card_records', cardId, idToken);
    if (existingRecDoc.exists) {
      const existingRec = decodeCardRecordDoc(existingRecDoc.data);
      if (existingRec.uid !== uid) {
        sendJson(res, 403, {
          ok: false,
          messageAr: 'هذه البطاقة لا تنتمي لحساب العميل الحالي.',
        });
        return;
      }
      const userDoc = await getDocRest('users', uid, idToken);
      const currentAttempts = Math.max(
        0,
        Math.floor(Number(userDoc.data.remaining_game_attempts ?? 0))
      );
      const hydrated = await hydrateInternalRoundFromFirestore({
        uid,
        roundId,
        idToken,
      });
      const publicState = hydrated
        ? buildPublicRoundState({
            round: hydrated.round,
            remainingAttempts: currentAttempts,
          })
        : null;

      if (existingRec.revealRequestId === requestId) {
        // Idempotent retry after transient network drop -> return confirmed result, 0 attempts deducted
        sendJson(res, 200, {
          ok: true,
          idempotentReplay: true,
          attemptDeducted: false,
          cardRecord: existingRec,
          round: publicState,
          remainingAttempts: currentAttempts,
          messageAr: existingRec.statusMessageAr,
        });
        return;
      }

      sendJson(res, 409, {
        ok: false,
        errorCode: 'CARD_ALREADY_REVEALED',
        attemptDeducted: false,
        cardRecord: existingRec,
        round: publicState,
        remainingAttempts: currentAttempts,
        messageAr: 'تم كشف هذه البطاقة مسبقاً ولا يمكن إعادة كشفها.',
      });
      return;
    }

    // 2. Read user attempts, authoritative sealed round & game governance
    const [userDoc, hydrated, governance] = await Promise.all([
      getDocRest('users', uid, idToken),
      hydrateInternalRoundFromFirestore({ uid, roundId, idToken }),
      loadServerGovernance(idToken),
    ]);

    const gameEnabled = governance ? governance.gameEnabled !== false : true;
    const revealThresholdPercent = clampRevealThresholdPercent(
      governance?.revealThresholdPercent
    );
    if (!gameEnabled) {
      sendJson(res, 403, {
        ok: false,
        errorCode: 'GAME_DISABLED',
        attemptDeducted: false,
        gameEnabled: false,
        revealThresholdPercent,
        messageAr: 'لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة العليا.',
      });
      return;
    }

    if (!userDoc.exists) {
      sendJson(res, 404, {
        ok: false,
        messageAr: 'حساب المشترك غير موجود.',
      });
      return;
    }
    if (!hydrated) {
      sendJson(res, 404, {
        ok: false,
        messageAr: 'الجولة المطلوبة غير موجودة.',
      });
      return;
    }

    const currentAttempts = Math.max(
      0,
      Math.floor(Number(userDoc.data.remaining_game_attempts ?? 0))
    );
    if (currentAttempts < 1) {
      sendJson(res, 409, {
        ok: false,
        errorCode: 'NO_ATTEMPTS_REMAINING',
        attemptDeducted: false,
        remainingAttempts: 0,
        outOfAttempts: true,
        round: buildPublicRoundState({
          round: hydrated.round,
          remainingAttempts: 0,
        }),
        messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
      });
      return;
    }

    const sealedCard = hydrated.round.sealedCards.find((c) => c.cardId === cardId);
    if (!sealedCard) {
      sendJson(res, 404, {
        ok: false,
        errorCode: 'CARD_NOT_FOUND',
        messageAr: 'البطاقة غير موجودة داخل هذه الجولة.',
      });
      return;
    }

    if (hydrated.revealedCardIds.includes(cardId)) {
      sendJson(res, 409, {
        ok: false,
        errorCode: 'CARD_ALREADY_REVEALED',
        attemptDeducted: false,
        remainingAttempts: currentAttempts,
        messageAr: 'تم كشف هذه البطاقة مسبقاً.',
      });
      return;
    }

    const nowMillis = Date.now();
    const nowIso = new Date(nowMillis).toISOString();
    const nextRemainingAttempts = currentAttempts - 1;
    const nextRevealedIds = [...hydrated.revealedCardIds, cardId];
    const nextRevealedCount = nextRevealedIds.length;
    const isNowCompleted = nextRevealedCount >= NITRO_CARDS_PER_ROUND;

    const userName = String(userDoc.data.full_name ?? 'مشترك نيترو').trim() || 'مشترك نيترو';
    const userPhone = String(userDoc.data.phone ?? '').trim();

    // Determine outcome:
    // On Starter Tier, customer Bearer token intentionally has NO read access to Admin's encrypted voucher vault,
    // so winning cards enter PENDING_STOCK atomically (zero fake codes ever!) and emit a backorder + admin stock alert.
    // MT Admin app either auto-fulfills immediately if encrypted vault has stock, or queues until Admin restocks!
    const isWinner = sealedCard.isWinner;
    const outcome: NitroScratchCardOutcome = isWinner ? 'PENDING_STOCK' : 'LOSS';
    const prizeProfile = isWinner
      ? sealedCard.prizeProfile || DEFAULT_PRIZE_PROFILE_LABEL
      : null;
    const statusMessageAr = isWinner
      ? NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
      : NITRO_CARDS_LOSS_MESSAGE_AR;

    const cardRecord: NitroScratchCardRecord = {
      cardId,
      cardIndex: sealedCard.cardIndex,
      roundId,
      uid,
      createdAtMillis: sealedCard.createdAtMillis,
      revealedAtMillis: nowMillis,
      outcome,
      isWinner,
      prizeId: null,
      prizeProfile,
      prizeCode: null,
      maskedPrizeCode: null,
      attemptConsumed: true,
      revealRequestId: requestId,
      statusMessageAr,
    };

    const writes: Array<Record<string, unknown>> = [
      // 1. Auditable per-card record (strictly once via exists: false)
      {
        update: {
          name: getFirestoreDocPath('nitro_card_records', cardId),
          fields: toFirestoreFields({
            card_id: cardId,
            card_index: sealedCard.cardIndex,
            round_id: roundId,
            uid,
            created_at_millis: sealedCard.createdAtMillis,
            revealed_at_millis: nowMillis,
            outcome,
            is_winner: isWinner,
            prize_id: null,
            prize_profile: prizeProfile,
            prize_code: null,
            masked_prize_code: null,
            attempt_consumed: true,
            reveal_request_id: requestId,
            status_message_ar: statusMessageAr,
            revealed_at: new Date(nowIso),
          }),
        },
        currentDocument: { exists: false },
      },
      // 2. Round progress update (guarded by updateTime)
      {
        update: {
          name: getFirestoreDocPath('nitro_card_rounds', hydrated.roundDocId),
          fields: toFirestoreFields({
            status: isNowCompleted ? 'COMPLETED' : 'ACTIVE',
            revealed_count: nextRevealedCount,
            revealed_card_ids_json: JSON.stringify(nextRevealedIds),
            completed_at_millis: isNowCompleted ? nowMillis : null,
            updated_at: new Date(nowIso),
          }),
        },
        updateMask: {
          fieldPaths: [
            'status',
            'revealed_count',
            'revealed_card_ids_json',
            'completed_at_millis',
            'updated_at',
          ],
        },
        currentDocument: hydrated.roundUpdateTime
          ? { updateTime: hydrated.roundUpdateTime }
          : { exists: true },
      },
      // 3. Atomic single-attempt deduction (guarded by updateTime + paired with last_nitro_card_id)
      {
        update: {
          name: getFirestoreDocPath('users', uid),
          fields: toFirestoreFields({
            remaining_game_attempts: nextRemainingAttempts,
            last_nitro_card_id: cardId,
            updated_at: new Date(nowIso),
          }),
        },
        updateMask: {
          fieldPaths: [
            'remaining_game_attempts',
            'last_nitro_card_id',
            'updated_at',
          ],
        },
        currentDocument: userDoc.updateTime
          ? { updateTime: userDoc.updateTime }
          : { exists: true },
      },
    ];

    let backorderCreated: NitroPrizeBackorderRecord | null = null;
    if (isWinner && prizeProfile) {
      backorderCreated = {
        backorderId: cardId,
        cardId,
        roundId,
        uid,
        userName,
        userPhone,
        prizeProfile,
        status: 'PENDING_STOCK',
        createdAtMillis: nowMillis,
        fulfilledAtMillis: null,
        fulfilledPrizeId: null,
        fulfilledMaskedCode: null,
        customerNotifiedAtMillis: null,
      };

      writes.push(
        {
          update: {
            name: getFirestoreDocPath('nitro_prize_backorders', cardId),
            fields: toFirestoreFields({
              backorder_id: cardId,
              card_id: cardId,
              round_id: roundId,
              uid,
              user_name: userName,
              user_phone: userPhone,
              prize_profile: prizeProfile,
              status: 'PENDING_STOCK',
              created_at_millis: nowMillis,
              fulfilled_at_millis: null,
              fulfilled_prize_id: null,
              fulfilled_masked_code: null,
              customer_notified_at_millis: null,
              created_at: new Date(nowIso),
            }),
          },
          currentDocument: { exists: false },
        },
        {
          update: {
            name: getFirestoreDocPath('admin_alerts', `stockout_${cardId}`),
            fields: toFirestoreFields({
              alert_id: `stockout_${cardId}`,
              type: 'PRIZE_STOCK_DEPLETED',
              severity: 'HIGH',
              triggered_by_uid: uid,
              triggered_by_card_id: cardId,
              triggered_by_round_id: roundId,
              pending_backorders_count: 1,
              message_ar: buildAdminStockOutAlertMessageAr({
                userName,
                prizeProfile,
                pendingCount: 1,
              }),
              created_at_millis: nowMillis,
              resolved_at_millis: null,
              resolved: false,
              created_at: new Date(nowIso),
            }),
          },
          currentDocument: { exists: false },
        }
      );
    }

    const commitRes = await commitRest(writes, idToken);
    if (!commitRes.ok) {
      const isConflict = commitRes.status === 409 || commitRes.status === 412;
      sendJson(res, isConflict ? 409 : 500, {
        ok: false,
        errorCode: isConflict ? 'CONCURRENT_CONFLICT' : 'COMMIT_FAILED',
        attemptDeducted: false,
        messageAr: isConflict
          ? 'تم تنفيذ طلب متزامن على هذه البطاقة أو على رصيد محاولاتك. أعد التحديث لمعرفة الحالة المؤكدة.'
          : 'تعذر حفظ نتيجة كشف البطاقة على الخادم حالياً.',
      });
      return;
    }

    const updatedInternalRound: InternalNitroCardRound = {
      ...hydrated.round,
      status: isNowCompleted ? 'COMPLETED' : 'ACTIVE',
      completedAtMillis: isNowCompleted ? nowMillis : null,
      revealedByCardId: {
        ...hydrated.round.revealedByCardId,
        [cardId]: cardRecord,
      },
    };

    const publicState = {
      ...buildPublicRoundState({
        round: updatedInternalRound,
        remainingAttempts: nextRemainingAttempts,
      }),
      gameEnabled,
      revealThresholdPercent,
    };

    sendJson(res, 200, {
      ok: true,
      idempotentReplay: false,
      attemptDeducted: true,
      cardRecord,
      backorderCreated,
      round: publicState,
      remainingAttempts: nextRemainingAttempts,
      gameEnabled,
      revealThresholdPercent,
      messageAr: statusMessageAr,
    });
  });
}

async function handleAdminFulfillBackorder(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, email, idToken } = await authenticateCaller(req);
  const adminDoc = await getDocRest('admins', uid, idToken);
  const isAuthorizedAdmin =
    email === 'strangerperson621@gmail.com' ||
    (adminDoc.exists &&
      (adminDoc.data.tag === 'MT' ||
        adminDoc.data.role === 'SUPER_ADMIN' ||
        adminDoc.data.role === 'admin' ||
        typeof adminDoc.data.email === 'string'));
  if (!isAuthorizedAdmin) {
    sendJson(res, 403, {
      ok: false,
      messageAr: 'صلاحية الإدارة العليا مطلوبة لتسليم الجوائز المعلقة.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
  const winnerUid = typeof body.winnerUid === 'string' ? body.winnerUid.trim() : '';
  const roundId = typeof body.roundId === 'string' ? body.roundId.trim() : '';
  const prizeId = typeof body.prizeId === 'string' ? body.prizeId.trim() : '';
  const prizeProfile =
    typeof body.prizeProfile === 'string' && body.prizeProfile.trim()
      ? body.prizeProfile.trim().slice(0, 120)
      : DEFAULT_PRIZE_PROFILE_LABEL;
  const prizeCode = typeof body.prizeCode === 'string' ? body.prizeCode.trim() : '';
  const maskedCode =
    typeof body.maskedCode === 'string' && body.maskedCode.trim()
      ? body.maskedCode.trim().slice(0, 32)
      : '••••';
  const fulfilledFromBackorder = Boolean(body.fulfilledFromBackorder);

  if (
    !isSafeDocId(cardId) ||
    !isSafeDocId(winnerUid) ||
    !isSafeDocId(roundId) ||
    !isSafeDocId(prizeId) ||
    !prizeCode ||
    prizeCode.length > 64
  ) {
    sendJson(res, 400, {
      ok: false,
      messageAr: 'بيانات تسليم كود الجائزة غير مكتملة أو غير صالحة.',
    });
    return;
  }

  const nowMillis = Date.now();
  const nowIso = new Date(nowMillis).toISOString();

  // Check if already delivered to avoid duplicate assignment
  const existingDelivery = await getDocRest('user_my_prizes', cardId, idToken);
  if (existingDelivery.exists) {
    sendJson(res, 200, {
      ok: true,
      alreadyDelivered: true,
      messageAr: 'تم تسليم جائزة هذه البطاقة مسبقاً لصندوق جوائز العميل.',
    });
    return;
  }

  const [cardDoc, backorderDoc, alertDoc] = await Promise.all([
    getDocRest('nitro_card_records', cardId, idToken),
    getDocRest('nitro_prize_backorders', cardId, idToken),
    getDocRest('admin_alerts', `stockout_${cardId}`, idToken),
  ]);

  const writes: Array<Record<string, unknown>> = [
    {
      update: {
        name: getFirestoreDocPath('user_my_prizes', cardId),
        fields: toFirestoreFields({
          prize_delivery_id: cardId,
          uid: winnerUid,
          card_id: cardId,
          round_id: roundId,
          prize_id: prizeId,
          prize_profile: prizeProfile,
          prize_code: prizeCode,
          masked_code: maskedCode,
          source_game: 'NITRO_CARDS',
          status: 'DELIVERED',
          awarded_at_millis: Number(cardDoc.data.revealed_at_millis ?? nowMillis),
          delivered_at_millis: nowMillis,
          acknowledged_at_millis: null,
          fulfilled_from_backorder: fulfilledFromBackorder,
          delivered_at: new Date(nowIso),
        }),
      },
      currentDocument: { exists: false },
    },
  ];

  if (cardDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('nitro_card_records', cardId),
        fields: toFirestoreFields({
          outcome: 'WIN',
          prize_id: prizeId,
          prize_profile: prizeProfile,
          prize_code: prizeCode,
          masked_prize_code: maskedCode,
          status_message_ar: NITRO_CARDS_WIN_MESSAGE_AR,
        }),
      },
      updateMask: {
        fieldPaths: [
          'outcome',
          'prize_id',
          'prize_profile',
          'prize_code',
          'masked_prize_code',
          'status_message_ar',
        ],
      },
      currentDocument: cardDoc.updateTime
        ? { updateTime: cardDoc.updateTime }
        : { exists: true },
    });
  }

  if (backorderDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('nitro_prize_backorders', cardId),
        fields: toFirestoreFields({
          status: 'FULFILLED',
          fulfilled_at_millis: nowMillis,
          fulfilled_prize_id: prizeId,
          fulfilled_masked_code: maskedCode,
          customer_notified_at_millis: nowMillis,
        }),
      },
      updateMask: {
        fieldPaths: [
          'status',
          'fulfilled_at_millis',
          'fulfilled_prize_id',
          'fulfilled_masked_code',
          'customer_notified_at_millis',
        ],
      },
      currentDocument: backorderDoc.updateTime
        ? { updateTime: backorderDoc.updateTime }
        : { exists: true },
    });
  }

  if (alertDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('admin_alerts', `stockout_${cardId}`),
        fields: toFirestoreFields({
          resolved: true,
          resolved_at_millis: nowMillis,
        }),
      },
      updateMask: {
        fieldPaths: ['resolved', 'resolved_at_millis'],
      },
      currentDocument: alertDoc.updateTime
        ? { updateTime: alertDoc.updateTime }
        : { exists: true },
    });
  }

  const commitRes = await commitRest(writes, idToken);
  if (!commitRes.ok) {
    sendJson(res, commitRes.status === 409 || commitRes.status === 412 ? 409 : 500, {
      ok: false,
      messageAr: 'تعذر تسليم الجائزة المعلقة إلى السحابة حالياً.',
    });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    alreadyDelivered: false,
    messageAr: 'تم تسليم كود الجائزة بنجاح إلى صندوق جوائز العميل وتحديث سجل البطاقة.',
  });
}

function parseCardGrantGovernanceDoc(
  data: Record<string, unknown>
): WheelGovernanceConfig | null {
  try {
    const rawJson = typeof data.config_json === 'string' ? data.config_json : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as Partial<WheelGovernanceConfig>;
    return {
      gameEnabled: typeof parsed.gameEnabled === 'boolean' ? parsed.gameEnabled : true,
      revealThresholdPercent:
        typeof parsed.revealThresholdPercent === 'number'
          ? parsed.revealThresholdPercent
          : 55,
      cardTierRules: Array.isArray(parsed.cardTierRules)
        ? (parsed.cardTierRules as CardTierAttemptsRule[])
        : [],
      oddsMode: parsed.oddsMode === 'UNIFIED' ? 'UNIFIED' : ('CUSTOM' as WheelOddsMode),
      unifiedRatePercent:
        typeof parsed.unifiedRatePercent === 'number' ? parsed.unifiedRatePercent : 25,
      selectedPrizeTierIds: Array.isArray(parsed.selectedPrizeTierIds)
        ? parsed.selectedPrizeTierIds.map(String)
        : [],
      prizeOddsRules: Array.isArray(parsed.prizeOddsRules)
        ? (parsed.prizeOddsRules as WheelPrizeOddsRule[])
        : [],
      updatedByUid: String(data.updated_by_uid ?? parsed.updatedByUid ?? ''),
      updatedAtMillis: Number(parsed.updatedAtMillis ?? Date.now()),
    };
  } catch {
    return null;
  }
}

async function handleClaimCardAttempts(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  enforceApiRateLimit({
    bucket: 'nitro-cards:claim-card-attempts',
    identityKey: `${uid}:${extractClientIpKey(req)}`,
    limit: 15,
    windowMs: 60_000,
  });
  const body = await readJsonBody(req);
  const rawCardCode = typeof body.cardCode === 'string' ? body.cardCode.trim() : '';
  const totalCardBytes =
    typeof body.totalCardBytes === 'number' && Number.isFinite(body.totalCardBytes)
      ? Math.max(0, Math.floor(body.totalCardBytes))
      : 0;
  const totalCardSeconds =
    typeof body.totalCardSeconds === 'number' && Number.isFinite(body.totalCardSeconds)
      ? Math.max(0, Math.floor(body.totalCardSeconds))
      : 0;
  const speedProfile =
    typeof body.speedProfile === 'string' ? body.speedProfile.trim() : '';

  if (rawCardCode.length < 3) {
    sendJson(res, 400, {
      ok: false,
      alreadyGranted: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'رقم الكرت غير صالح.',
    });
    return;
  }

  await runWithUserMutex(uid, async () => {
    const voucherHash = serverSha256Hex16(rawCardCode);
    const [userDoc, existingGrant, govDoc] = await Promise.all([
      getDocRest('users', uid, idToken),
      getDocRest('card_first_login_grants', voucherHash, idToken),
      getDocRest('app_settings', 'wheel_governance', idToken).catch((err) => {
        throw Object.assign(
          new Error('تعذر قراءة قواعد محاولات الكروت من الخادم، حاول مجدداً.'),
          { status: 503, cause: err }
        );
      }),
    ]);

    if (!userDoc.exists || userDoc.data.is_deleted === true) {
      sendJson(res, 403, {
        ok: false,
        alreadyGranted: false,
        grantedAttempts: 0,
        messageAr: 'حساب العميل غير متاح.',
      });
      return;
    }

    const currentAttempts =
      typeof userDoc.data.remaining_game_attempts === 'number'
        ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
        : 0;

    if (existingGrant.exists) {
      sendJson(res, 200, {
        ok: true,
        alreadyGranted: true,
        grantedAttempts: 0,
        nextRemainingAttempts: currentAttempts,
        messageAr: 'تم منح محاولات هذا الكرت مسبقاً — رصيدك التراكمي محفوظ.',
      });
      return;
    }

    const parsedGov = govDoc.exists ? parseCardGrantGovernanceDoc(govDoc.data) : null;
    if (!parsedGov || parsedGov.cardTierRules.length === 0) {
      sendJson(res, 200, {
        ok: true,
        alreadyGranted: false,
        grantedAttempts: 0,
        nextRemainingAttempts: currentAttempts,
        messageAr: 'لا توجد إعدادات محاولات مخصصة لفئات الكروت بعد.',
      });
      return;
    }

    const matchedTier = matchCardTierBySessionUsage({
      totalCardBytes,
      totalCardSeconds,
      speedProfile,
      cardTiers: parsedGov.cardTierRules,
      allowUnmatchedFallback: false,
    });

    if (!matchedTier || !matchedTier.enabled || matchedTier.initialAttempts <= 0) {
      sendJson(res, 200, {
        ok: true,
        alreadyGranted: false,
        grantedAttempts: 0,
        nextRemainingAttempts: currentAttempts,
        matchedTierLabel: matchedTier?.label,
        messageAr: matchedTier
          ? `فئة ${matchedTier.label} معطلة أو لا تمنح محاولات حالياً.`
          : 'لم يتم العثور على فئة مطابقة لهذا الكرت.',
      });
      return;
    }

    const grantAmount = Math.min(50, Math.max(1, Math.floor(matchedTier.initialAttempts)));
    const nextAttempts = Math.min(999, currentAttempts + grantAmount);
    const maskedVoucher = maskVoucherForAdRecord(rawCardCode);

    const writes: Array<Record<string, unknown>> = [
      {
        currentDocument: { exists: false },
        update: {
          name: getFirestoreDocPath('card_first_login_grants', voucherHash),
          fields: toFirestoreFields({
            voucher_hash: voucherHash,
            masked_voucher: maskedVoucher,
            uid,
            tier_id: matchedTier.tierId,
            tier_label: matchedTier.label,
            granted_attempts: grantAmount,
          }),
        },
        updateTransforms: [
          {
            fieldPath: 'granted_at',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
      {
        currentDocument: userDoc.updateTime
          ? { updateTime: userDoc.updateTime }
          : { exists: true },
        update: {
          name: getFirestoreDocPath('users', uid),
          fields: toFirestoreFields({
            ...userDoc.data,
            remaining_game_attempts: nextAttempts,
            last_card_grant_id: voucherHash,
          }),
        },
        updateMask: {
          fieldPaths: ['remaining_game_attempts', 'last_card_grant_id', 'updated_at'],
        },
        updateTransforms: [
          {
            fieldPath: 'updated_at',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ];

    const committed = await commitRest(writes, idToken);
    if (!committed.ok) {
      const latestGrant = await getDocRest('card_first_login_grants', voucherHash, idToken).catch(
        () => ({ exists: false, data: {} })
      );
      if (latestGrant.exists) {
        sendJson(res, 200, {
          ok: true,
          alreadyGranted: true,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'تم احتساب محاولات هذا الكرت مسبقاً.',
        });
        return;
      }
      sendJson(res, 409, {
        ok: false,
        alreadyGranted: false,
        grantedAttempts: 0,
        nextRemainingAttempts: currentAttempts,
        messageAr: 'تعذر إضافة محاولات الكرت عبر الخادم.',
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      alreadyGranted: false,
      grantedAttempts: grantAmount,
      nextRemainingAttempts: nextAttempts,
      matchedTierLabel: matchedTier.label,
      messageAr: `تمت إضافة +${grantAmount} محاولات تراكمية لفئة (${matchedTier.label}) بنجاح.`,
    });
  });
}

export async function handleNitroCardsApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const rawUrl = req.url || '';
  const pathname = rawUrl.split('?')[0];
  if (!pathname.startsWith('/api/nitro-cards/')) {
    return false;
  }

  const method = (req.method || 'GET').toUpperCase();
  try {
    const ipKey = extractClientIpKey(req);
    if (pathname === '/api/nitro-cards/active-round' && method === 'GET') {
      enforceApiRateLimit({
        bucket: 'nitro-cards:active-round',
        identityKey: ipKey,
        limit: 45,
        windowMs: 60_000,
      });
      await handleGetActiveRound(req, res);
      return true;
    }
    if (pathname === '/api/nitro-cards/create-round' && method === 'POST') {
      enforceApiRateLimit({
        bucket: 'nitro-cards:create-round',
        identityKey: ipKey,
        limit: 25,
        windowMs: 60_000,
      });
      await handleCreateRound(req, res);
      return true;
    }
    if (pathname === '/api/nitro-cards/reveal-card' && method === 'POST') {
      enforceApiRateLimit({
        bucket: 'nitro-cards:reveal-card',
        identityKey: ipKey,
        limit: 40,
        windowMs: 60_000,
      });
      await handleRevealCard(req, res);
      return true;
    }
    if (pathname === '/api/nitro-cards/claim-card-attempts' && method === 'POST') {
      await handleClaimCardAttempts(req, res);
      return true;
    }
    if (pathname === '/api/nitro-cards/fulfill-backorder' && method === 'POST') {
      enforceApiRateLimit({
        bucket: 'nitro-cards:fulfill-backorder',
        identityKey: ipKey,
        limit: 30,
        windowMs: 60_000,
      });
      await handleAdminFulfillBackorder(req, res);
      return true;
    }

    sendJson(res, 404, {
      ok: false,
      messageAr: 'نقطة نهاية بطائق نيترو غير موجودة.',
    });
    return true;
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    sendJson(res, status, {
      ok: false,
      messageAr: sanitizeArabicServerError(
        err,
        'حدث خطأ في خادم محرك بطائق نيترو. يرجى المحاولة مجدداً.'
      ),
    });
    return true;
  }
}
