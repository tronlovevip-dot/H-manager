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
  filterOutSpeedProfileCardTiers,
  matchCardTierBySessionUsage,
  validateWheelGovernanceConfig,
} from '../src/utils/wheelControlLogic';
import {
  authenticateCaller,
  commitRest,
  enforceApiRateLimit,
  extractClientIpKey,
  getDocRest,
  getFirebaseConfig,
  getFirestoreDocPath,
  readJsonBody,
  runQueryRest,
  sanitizeArabicServerError,
  sendJson,
  serverSha256Hex16,
  toFirestoreFields,
} from './firestoreRestCore';

// ====================== SERVER-ONLY CRYPTOGRAPHIC SEALING ======================

let ephemeralInMemorySealingKey: Buffer | null = null;
let warnedEphemeralSecret = false;

export function isPersistentSigningSecretConfigured(): boolean {
  return Boolean(process.env.NITRO_GAME_SIGNING_SECRET?.trim());
}

export function warnIfMissingPersistentSigningSecret(): void {
  if (isPersistentSigningSecretConfigured()) return;
  if (warnedEphemeralSecret || process.env.NODE_ENV === 'test') return;
  warnedEphemeralSecret = true;
  const isProd = process.env.NODE_ENV === 'production';
  console.warn(
    isProd
      ? '[NITRO][SECURITY WARNING] NITRO_GAME_SIGNING_SECRET is not set in production! Using an ephemeral in-memory sealing key; active Nitro Cards rounds will expire after server restart. Configure NITRO_GAME_SIGNING_SECRET in server environment variables.'
      : '[NITRO] NITRO_GAME_SIGNING_SECRET is not set; using an ephemeral in-memory sealing key for this process.'
  );
}

function resolveEphemeralInMemoryKey(): Buffer {
  if (!ephemeralInMemorySealingKey) {
    ephemeralInMemorySealingKey = randomBytes(32);
  }
  return ephemeralInMemorySealingKey;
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
  warnIfMissingPersistentSigningSecret();
  return resolveEphemeralInMemoryKey();
}

function resolveDirectCompatKey(params: { uid: string; roundId: string }): Buffer | null {
  try {
    const projectId = getFirebaseConfig().projectId;
    if (!projectId) return null;
    const seed = `${projectId}:${params.uid}:${params.roundId}:nitro_cards_direct_v1`;
    return createHash('sha256').update(seed, 'utf8').digest();
  } catch {
    return null;
  }
}

function decryptWithKey(params: {
  key: Buffer;
  aad: Buffer;
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
}): NitroSealedCardOutcome[] {
  const decipher = createDecipheriv('aes-256-gcm', params.key, params.iv);
  decipher.setAAD(params.aad);
  decipher.setAuthTag(params.authTag);
  const plain = Buffer.concat([
    decipher.update(params.ciphertext),
    decipher.final(),
  ]).toString('utf8');
  const parsed = JSON.parse(plain) as NitroSealedCardOutcome[];
  if (!Array.isArray(parsed) || parsed.length !== NITRO_CARDS_PER_ROUND) {
    throw new Error('عدد البطاقات المختومة في الجولة غير مطابق.');
  }
  return parsed;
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

  try {
    return decryptWithKey({ key, aad, iv, authTag, ciphertext });
  } catch (primaryErr) {
    // When persistent NITRO_GAME_SIGNING_SECRET is not configured, seamlessly allow rounds sealed
    // via direct Firestore WebCrypto (e.g., created on Android WebView / static SPA) for the same uid/roundId.
    if (!params.secretOverride && !isPersistentSigningSecretConfigured()) {
      const compatKey = resolveDirectCompatKey({
        uid: params.uid,
        roundId: params.roundId,
      });
      if (compatKey) {
        try {
          return decryptWithKey({ key: compatKey, aad, iv, authTag, ciphertext });
        } catch {
          // Fall through to explicit verification error
        }
      }
    }
    throw Object.assign(
      new Error(
        primaryErr instanceof Error &&
        primaryErr.message === 'عدد البطاقات المختومة في الجولة غير مطابق.'
          ? primaryErr.message
          : 'فشل التحقق التشفيري من نتائج المجموعة (احتمال تلاعب أو تغير مفتاح التوقيع).'
      ),
      { code: 'CIPHER_KEY_MISMATCH' }
    );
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
  revealedCount: number;
  roundCreatedAtPresent: boolean;
  roundDocData: Record<string, unknown>;
  roundRawFieldTypes?: Record<string, string>;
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
  const revealedCount =
    typeof roundDoc.data.revealed_count === 'number' &&
    Number.isFinite(roundDoc.data.revealed_count)
      ? Math.max(0, Math.floor(roundDoc.data.revealed_count))
      : revealedCardIds.length;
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

  const rawCreatedAtMillis = Number(roundDoc.data.created_at_millis ?? Date.now());
  const createdAtMillis =
    Number.isFinite(rawCreatedAtMillis) && rawCreatedAtMillis > 0
      ? Math.floor(rawCreatedAtMillis)
      : Math.floor(Date.now());
  const completedAtMillis =
    typeof roundDoc.data.completed_at_millis === 'number'
      ? roundDoc.data.completed_at_millis
      : null;
  const allRevealed =
    Object.keys(revealedByCardId).length >= NITRO_CARDS_PER_ROUND ||
    revealedCount >= NITRO_CARDS_PER_ROUND;

  return {
    roundDocId,
    roundUpdateTime: roundDoc.updateTime,
    revealedCardIds,
    revealedCount,
    roundCreatedAtPresent: 'created_at' in roundDoc.data,
    roundDocData: roundDoc.data,
    roundRawFieldTypes: roundDoc.rawFieldTypes,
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

const ALLOWED_USER_PROFILE_KEYS = new Set([
  'uid',
  'full_name',
  'email',
  'phone',
  'role',
  'is_deleted',
  'remaining_game_attempts',
  'last_reward_claim_id',
  'last_wheel_spin_id',
  'last_card_grant_id',
  'active_nitro_round_id',
  'last_nitro_card_id',
  'avatar_data',
  'device_hash',
  'created_at',
  'updated_at',
]);

const REQUIRED_USER_PROFILE_KEYS = [
  'uid',
  'full_name',
  'email',
  'phone',
  'role',
  'is_deleted',
  'created_at',
  'updated_at',
];

const ROUND_DOC_KEYS = [
  'round_id',
  'uid',
  'status',
  'total_cards',
  'revealed_count',
  'card_ids_json',
  'revealed_card_ids_json',
  'sealed_outcomes_cipher',
  'created_at_millis',
  'completed_at_millis',
  'created_at',
  'updated_at',
];

const RULE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const RULE_VOUCHER_HEX_RE = /^[0-9a-f]{16}$/;
const RULE_SHA256_RE = /^[0-9a-f]{64}$/;
const RULE_PHONE_RE = /^77[0-9]{7}$/;
const RULE_CIPHER_RE = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const RULE_AVATAR_RE = /^nitro-avatar:\{.+\}$|^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const SHORT_FIRESTORE_TYPE: Record<string, string> = {
  stringValue: 's',
  integerValue: 'i',
  doubleValue: 'd',
  booleanValue: 'b',
  timestampValue: 't',
  nullValue: 'n',
  arrayValue: 'a',
  mapValue: 'm',
};

function compactRawFieldTypes(raw?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    out[k] = SHORT_FIRESTORE_TYPE[v] ?? v;
  }
  return out;
}

function checkOptRuleId(data: Record<string, unknown>, key: string): boolean {
  if (!(key in data)) return true;
  const v = data[key];
  return typeof v === 'string' && v.length >= 4 && RULE_ID_RE.test(v);
}

function buildReveal403Diag(params: {
  uid: string;
  roundId: string;
  roundDocId: string;
  cardId: string;
  requestId: string;
  isWinner: boolean;
  writeCount: number;
  existingCardExists: boolean;
  existingCardSameUid: boolean;
  userData: Record<string, unknown>;
  userRawFieldTypes?: Record<string, string>;
  roundData: Record<string, unknown>;
  roundRawFieldTypes?: Record<string, string>;
  currentAttempts: number;
  nextRemainingAttempts: number;
  prevRevealedCount: number;
  revealedIdsCount: number;
  nextRevealedCount: number;
  nextRevealedIdsJson: string;
  cardCreatedAtMillis: number;
  cardIndex: number;
  prizeProfile: string | null;
  statusMessageAr: string;
  isAdminCaller: boolean;
  probe?: { round: number; user: number };
}): string {
  const u = params.userData;
  const r = params.roundData;
  const avatarVal = u.avatar_data;
  const deviceVal = u.device_hash;
  const uAvatarOk =
    !('avatar_data' in u) ||
    avatarVal === null ||
    (typeof avatarVal === 'string' &&
      avatarVal.length <= 12000 &&
      (avatarVal === '' || RULE_AVATAR_RE.test(avatarVal)));
  const uDeviceOk =
    !('device_hash' in u) ||
    deviceVal === null ||
    (typeof deviceVal === 'string' && (deviceVal === '' || RULE_SHA256_RE.test(deviceVal)));
  const rCompleted = r.completed_at_millis;
  const rCipher = typeof r.sealed_outcomes_cipher === 'string' ? r.sealed_outcomes_cipher : '';
  const rIdsJson = typeof r.card_ids_json === 'string' ? r.card_ids_json : '';
  const rPrevRevJson =
    typeof r.revealed_card_ids_json === 'string' ? r.revealed_card_ids_json : '';
  const uGrant = u.last_card_grant_id;
  const uAttempts = u.remaining_game_attempts;
  const uCreated = u.created_at;
  const uUpdated = u.updated_at;
  const rCreated = r.created_at;
  const rUpdated = r.updated_at;

  const failFlags: string[] = [];
  if (params.existingCardExists) failFlags.push('cEx');
  if (!(typeof u.uid === 'string' && u.uid === params.uid && RULE_ID_RE.test(u.uid))) {
    failFlags.push('uUid');
  }
  if (!(typeof u.full_name === 'string' && u.full_name.length >= 2 && u.full_name.length <= 120)) {
    failFlags.push('uName');
  }
  if (!(typeof u.email === 'string' && u.email.length >= 5 && u.email.length <= 200)) {
    failFlags.push('uEmail');
  }
  if (!(typeof u.phone === 'string' && RULE_PHONE_RE.test(u.phone))) failFlags.push('uPhone');
  if (u.role !== 'user' && u.role !== 'admin') failFlags.push('uRole');
  if (u.is_deleted === true) failFlags.push('uDel');
  if (
    'remaining_game_attempts' in u &&
    !(typeof uAttempts === 'number' && Number.isInteger(uAttempts) && uAttempts >= 0 && uAttempts <= 1000000)
  ) {
    failFlags.push('uAttInt');
  }
  if (!(typeof uCreated === 'string' && uCreated.length > 0)) failFlags.push('uCr');
  if (!(typeof uUpdated === 'string' && uUpdated.length > 0)) failFlags.push('uUp');
  if (!uAvatarOk) failFlags.push('uAv');
  if (!uDeviceOk) failFlags.push('uDev');
  if (!checkOptRuleId(u, 'last_reward_claim_id')) failFlags.push('uClm');
  if (!checkOptRuleId(u, 'last_wheel_spin_id')) failFlags.push('uSpn');
  if ('last_card_grant_id' in u && !(typeof uGrant === 'string' && RULE_VOUCHER_HEX_RE.test(uGrant))) {
    failFlags.push('uGrt');
  }
  if (!checkOptRuleId(u, 'active_nitro_round_id')) failFlags.push('uActR');
  if (!checkOptRuleId(u, 'last_nitro_card_id')) failFlags.push('uLstC');
  if (params.roundDocId !== `${r.uid}_${r.round_id}` || !RULE_ID_RE.test(params.roundDocId)) {
    failFlags.push('rId');
  }
  if (typeof r.round_id !== 'string' || !RULE_ID_RE.test(r.round_id)) failFlags.push('rRid');
  if (r.uid !== params.uid || typeof r.uid !== 'string' || !RULE_ID_RE.test(r.uid)) {
    failFlags.push('rUid');
  }
  if (r.status !== 'ACTIVE') failFlags.push('rSt');
  if (r.total_cards !== 6) failFlags.push('rTot');
  if (rIdsJson.length < 2 || rIdsJson.length > 2048) failFlags.push('rIds');
  if (rPrevRevJson.length < 2 || rPrevRevJson.length > 2048) failFlags.push('rPrevRev');
  if (params.nextRevealedIdsJson.length < 2 || params.nextRevealedIdsJson.length > 2048) {
    failFlags.push('rNextRev');
  }
  if (!(rCipher.length >= 32 && rCipher.length <= 8192 && RULE_CIPHER_RE.test(rCipher))) {
    failFlags.push('rCip');
  }
  if (!(typeof r.created_at_millis === 'number' && Number.isInteger(r.created_at_millis) && r.created_at_millis > 0)) {
    failFlags.push('rCrMs');
  }
  if (!(rCompleted === null || (typeof rCompleted === 'number' && Number.isInteger(rCompleted) && rCompleted > 0))) {
    failFlags.push('rCmp');
  }
  if (!(typeof rCreated === 'string' && rCreated.length > 0)) failFlags.push('rCr');
  if (!(typeof rUpdated === 'string' && rUpdated.length > 0)) failFlags.push('rUp');
  if (!RULE_ID_RE.test(params.cardId)) failFlags.push('cId');
  if (!Number.isInteger(params.cardIndex) || params.cardIndex < 0 || params.cardIndex > 5) {
    failFlags.push('cIdx');
  }
  if (!RULE_ID_RE.test(params.requestId)) failFlags.push('cReq');
  if (!Number.isInteger(params.cardCreatedAtMillis) || params.cardCreatedAtMillis <= 0) {
    failFlags.push('cCrMs');
  }
  if (params.statusMessageAr.length < 1 || params.statusMessageAr.length > 300) {
    failFlags.push('cMsg');
  }

  const diag = {
    w: params.writeCount,
    win: params.isWinner ? 1 : 0,
    adm: params.isAdminCaller ? 1 : 0,
    cEx: params.existingCardExists ? (params.existingCardSameUid ? 'same' : 'other') : 0,
    p: params.probe ? [params.probe.round, params.probe.user] : null,
    f: failFlags,
    uMiss: REQUIRED_USER_PROFILE_KEYS.filter((k) => !(k in u)),
    uExtra: Object.keys(u).filter((k) => !ALLOWED_USER_PROFILE_KEYS.has(k)),
    rMiss: ROUND_DOC_KEYS.filter((k) => !(k in r)),
    rExtra: Object.keys(r).filter((k) => !ROUND_DOC_KEYS.includes(k)),
    att: [uAttempts, params.currentAttempts, params.nextRemainingAttempts],
    rev: [r.revealed_count, params.revealedIdsCount, params.nextRevealedCount],
    cIdx: params.cardIndex,
    uT: compactRawFieldTypes(params.userRawFieldTypes),
    rT: compactRawFieldTypes(params.roundRawFieldTypes),
    lens: [
      params.uid.length,
      params.roundId.length,
      params.roundDocId.length,
      params.cardId.length,
      params.requestId.length,
      rIdsJson.length,
      rPrevRevJson.length,
      params.nextRevealedIdsJson.length,
    ],
  };
  return JSON.stringify(diag);
}

export function buildCreateRound403Diag(params: {
  uid: string;
  roundId: string;
  roundDocId: string;
  cardIdsJson: string;
  sealedCipher: string;
  nowMillis: number;
  userData: Record<string, unknown>;
  userRawFieldTypes?: Record<string, string>;
  isAdminCaller: boolean;
  userProbeStatus?: number;
}): { diagCode: string; diagFlags: string[]; rawDiag: string } {
  const u = params.userData;
  const uAttempts = u.remaining_game_attempts;
  const uGrant = u.last_card_grant_id;
  const uCreated = u.created_at;
  const uUpdated = u.updated_at;
  const avatarVal = u.avatar_data;
  const deviceVal = u.device_hash;
  const uAvatarOk =
    !('avatar_data' in u) ||
    avatarVal === null ||
    (typeof avatarVal === 'string' &&
      avatarVal.length <= 12000 &&
      (avatarVal === '' || RULE_AVATAR_RE.test(avatarVal)));
  const uDeviceOk =
    !('device_hash' in u) ||
    deviceVal === null ||
    (typeof deviceVal === 'string' && (deviceVal === '' || RULE_SHA256_RE.test(deviceVal)));

  const failFlags: string[] = [];
  if (!(typeof u.uid === 'string' && u.uid === params.uid && RULE_ID_RE.test(u.uid))) {
    failFlags.push('uUid');
  }
  if (u.role !== 'user' && u.role !== 'admin') failFlags.push('uRole');
  if (u.is_deleted === true) failFlags.push('uDel');
  if (
    'remaining_game_attempts' in u &&
    !(typeof uAttempts === 'number' && Number.isInteger(uAttempts) && uAttempts >= 0 && uAttempts <= 1000000)
  ) {
    failFlags.push('uAttInt');
  }
  if (!(typeof uCreated === 'string' && uCreated.length > 0)) failFlags.push('uCr');
  if (!(typeof uUpdated === 'string' && uUpdated.length > 0)) failFlags.push('uUp');
  if (!uAvatarOk) failFlags.push('uAv');
  if (!uDeviceOk) failFlags.push('uDev');
  if (!checkOptRuleId(u, 'last_reward_claim_id')) failFlags.push('uClm');
  if (!checkOptRuleId(u, 'last_wheel_spin_id')) failFlags.push('uSpn');
  if ('last_card_grant_id' in u && !(typeof uGrant === 'string' && RULE_VOUCHER_HEX_RE.test(uGrant))) {
    failFlags.push('uGrt');
  }
  if (!checkOptRuleId(u, 'active_nitro_round_id')) failFlags.push('uActR');
  if (!checkOptRuleId(u, 'last_nitro_card_id')) failFlags.push('uLstC');
  if (params.roundDocId !== `${params.uid}_${params.roundId}` || !RULE_ID_RE.test(params.roundDocId)) {
    failFlags.push('rId');
  }
  if (!RULE_ID_RE.test(params.roundId) || params.roundId.length < 4) failFlags.push('rRid');
  if (params.cardIdsJson.length < 2 || params.cardIdsJson.length > 2048) failFlags.push('rIds');
  if (
    !(
      params.sealedCipher.length >= 32 &&
      params.sealedCipher.length <= 8192 &&
      RULE_CIPHER_RE.test(params.sealedCipher)
    )
  ) {
    failFlags.push('rCip');
  }
  if (!Number.isInteger(params.nowMillis) || params.nowMillis <= 0) failFlags.push('rCrMs');

  const part =
    params.userProbeStatus === 403
      ? 'U'
      : typeof params.userProbeStatus === 'number'
      ? 'R'
      : '403';
  const diagFlags = failFlags.slice(0, 8);
  const diagCode = `NCR-${part}${diagFlags.length ? `:${diagFlags.slice(0, 3).join(',')}` : ''}`;
  const rawDiag = JSON.stringify({
    adm: params.isAdminCaller ? 1 : 0,
    pU: params.userProbeStatus ?? null,
    f: failFlags,
    uMiss: REQUIRED_USER_PROFILE_KEYS.filter((k) => !(k in u)),
    uExtra: Object.keys(u).filter((k) => !ALLOWED_USER_PROFILE_KEYS.has(k)),
    uT: compactRawFieldTypes(params.userRawFieldTypes),
    lens: [
      params.uid.length,
      params.roundId.length,
      params.roundDocId.length,
      params.cardIdsJson.length,
      params.sealedCipher.length,
    ],
  });
  return { diagCode, diagFlags, rawDiag };
}

export function computeNextRevealProgress(params: {
  existingRevealedCount: number;
  existingRevealedIds: ReadonlyArray<string>;
  cardId: string;
}): {
  canReveal: boolean;
  nextRevealedCount: number;
  nextRevealedIds: string[];
  isNowCompleted: boolean;
} {
  const safeExistingCount =
    Number.isFinite(params.existingRevealedCount) && params.existingRevealedCount >= 0
      ? Math.floor(params.existingRevealedCount)
      : params.existingRevealedIds.length;
  if (safeExistingCount >= NITRO_CARDS_PER_ROUND) {
    return {
      canReveal: false,
      nextRevealedCount: safeExistingCount,
      nextRevealedIds: [...params.existingRevealedIds],
      isNowCompleted: true,
    };
  }
  const nextRevealedIds = params.existingRevealedIds.includes(params.cardId)
    ? [...params.existingRevealedIds]
    : [...params.existingRevealedIds, params.cardId];
  const nextRevealedCount = safeExistingCount + 1;
  return {
    canReveal: true,
    nextRevealedCount,
    nextRevealedIds,
    isNowCompleted:
      nextRevealedCount >= NITRO_CARDS_PER_ROUND ||
      nextRevealedIds.length >= NITRO_CARDS_PER_ROUND,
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

  const remainingAttempts =
    typeof userDoc.data.remaining_game_attempts === 'number'
      ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
      : 3;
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
        'تعذر استعادة الجولة السابقة؛ يمكنك إنشاء مجموعة جديدة عند توفر نقاط نيترو.'
      ),
    });
  }
}

export interface NitroCommitFailureClassification {
  httpStatus: number;
  errorCode: 'CONCURRENT_CONFLICT' | 'PERMISSION_DENIED' | 'COMMIT_FAILED';
  isConflict: boolean;
  messageAr: string;
}

export function classifyNitroCommitFailure(params: {
  status: number;
  operation: 'create-round' | 'reveal-card' | 'fulfill-backorder';
}): NitroCommitFailureClassification {
  const isConflict = params.status === 409 || params.status === 412;
  if (isConflict) {
    return {
      httpStatus: 409,
      errorCode: 'CONCURRENT_CONFLICT',
      isConflict: true,
      messageAr:
        params.operation === 'create-round'
          ? 'تعذر حفظ مجموعة بطائق نيترو الجديدة بسبب تزامن طلب آخر. يرجى إعادة المحاولة.'
          : params.operation === 'reveal-card'
          ? 'تم تنفيذ طلب متزامن على هذه البطاقة أو على رصيد نقاط نيترو الخاص بك. أعد التحديث لمعرفة الحالة المؤكدة.'
          : 'تزامن طلب آخر أثناء تسليم الجائزة المعلقة. يرجى إعادة المحاولة.',
    };
  }
  if (params.status === 403) {
    return {
      httpStatus: 403,
      errorCode: 'PERMISSION_DENIED',
      isConflict: false,
      messageAr:
        params.operation === 'fulfill-backorder'
          ? 'تعذر تسليم الجائزة المعلقة بسبب صلاحيات الحساب في قاعدة البيانات.'
          : 'تعذر حفظ العملية بسبب صلاحيات الحساب في قاعدة البيانات. أعد تسجيل الدخول وحاول مجدداً.',
    };
  }
  return {
    httpStatus: 500,
    errorCode: 'COMMIT_FAILED',
    isConflict: false,
    messageAr:
      params.operation === 'create-round'
        ? 'تعذر حفظ مجموعة بطائق نيترو الجديدة على الخادم حالياً. يرجى المحاولة مرة أخرى.'
        : params.operation === 'reveal-card'
        ? 'تعذر حفظ نتيجة كشف البطاقة على الخادم حالياً.'
        : 'تعذر تسليم الجائزة المعلقة إلى السحابة حالياً.',
  };
}

export function buildCreateRoundWrites(params: {
  uid: string;
  roundId: string;
  roundDocId: string;
  cardIdsJson: string;
  sealedCipher: string;
  nowMillis: number;
  userUpdateTime?: string;
}): Array<Record<string, unknown>> {
  return [
    {
      update: {
        name: getFirestoreDocPath('nitro_card_rounds', params.roundDocId),
        fields: toFirestoreFields({
          round_id: params.roundId,
          uid: params.uid,
          status: 'ACTIVE',
          total_cards: NITRO_CARDS_PER_ROUND,
          revealed_count: 0,
          card_ids_json: params.cardIdsJson,
          revealed_card_ids_json: '[]',
          sealed_outcomes_cipher: params.sealedCipher,
          created_at_millis: params.nowMillis,
          completed_at_millis: null,
        }),
      },
      updateTransforms: [
        { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    },
    {
      update: {
        name: getFirestoreDocPath('users', params.uid),
        fields: toFirestoreFields({
          active_nitro_round_id: params.roundId,
        }),
      },
      updateMask: {
        fieldPaths: ['active_nitro_round_id'],
      },
      updateTransforms: [
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: params.userUpdateTime
        ? { updateTime: params.userUpdateTime }
        : { exists: true },
    },
  ];
}

export function buildRevealCardWrites(params: {
  uid: string;
  roundId: string;
  roundDocId: string;
  roundUpdateTime?: string;
  userUpdateTime?: string;
  cardId: string;
  cardIndex: number;
  createdAtMillis: number;
  nowMillis: number;
  outcome: NitroScratchCardOutcome;
  isWinner: boolean;
  prizeProfile: string | null;
  requestId: string;
  statusMessageAr: string;
  isNowCompleted: boolean;
  nextRevealedCount: number;
  nextRevealedIds: string[];
  nextRemainingAttempts: number;
  userName: string;
  userPhone: string;
  claimedPrize?: {
    id: string;
    code: string;
    maskedCode: string;
    prizeProfile: string;
    updateTime?: string;
  } | null;
}): Array<Record<string, unknown>> {
  const claimedPrize = params.claimedPrize ?? null;
  const writes: Array<Record<string, unknown>> = [
    // 1. Auditable per-card record (strictly once via exists: false)
    {
      update: {
        name: getFirestoreDocPath('nitro_card_records', params.cardId),
        fields: toFirestoreFields({
          card_id: params.cardId,
          card_index: params.cardIndex,
          round_id: params.roundId,
          uid: params.uid,
          created_at_millis: params.createdAtMillis,
          revealed_at_millis: params.nowMillis,
          outcome: params.outcome,
          is_winner: params.isWinner,
          prize_id: claimedPrize ? claimedPrize.id : null,
          prize_profile: claimedPrize ? claimedPrize.prizeProfile : params.prizeProfile,
          prize_code: claimedPrize ? claimedPrize.code : null,
          masked_prize_code: claimedPrize ? claimedPrize.maskedCode : null,
          attempt_consumed: true,
          reveal_request_id: params.requestId,
          status_message_ar: params.statusMessageAr,
        }),
      },
      updateTransforms: [
        { fieldPath: 'revealed_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    },
    // 2. Round progress update (guarded by updateTime)
    {
      update: {
        name: getFirestoreDocPath('nitro_card_rounds', params.roundDocId),
        fields: toFirestoreFields({
          status: params.isNowCompleted ? 'COMPLETED' : 'ACTIVE',
          revealed_count: params.nextRevealedCount,
          revealed_card_ids_json: JSON.stringify(params.nextRevealedIds),
          completed_at_millis: params.isNowCompleted ? params.nowMillis : null,
        }),
      },
      updateMask: {
        fieldPaths: [
          'status',
          'revealed_count',
          'revealed_card_ids_json',
          'completed_at_millis',
        ],
      },
      updateTransforms: [
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: params.roundUpdateTime
        ? { updateTime: params.roundUpdateTime }
        : { exists: true },
    },
    // 3. Atomic single-attempt deduction (guarded by updateTime; matches proven predictions update path)
    {
      update: {
        name: getFirestoreDocPath('users', params.uid),
        fields: toFirestoreFields({
          remaining_game_attempts: params.nextRemainingAttempts,
        }),
      },
      updateMask: {
        fieldPaths: ['remaining_game_attempts'],
      },
      updateTransforms: [
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: params.userUpdateTime
        ? { updateTime: params.userUpdateTime }
        : { exists: true },
    },
  ];

  if (claimedPrize) {
    writes.push(
      // 4a. Atomically claim voucher from game_prize_pool (matches firestore.rules isAtomicNitroCardPoolClaim)
      {
        update: {
          name: getFirestoreDocPath('game_prize_pool', claimedPrize.id),
          fields: toFirestoreFields({
            status: 'REWARDED',
            assigned_to_uid: params.uid,
            assigned_to_name: params.userName,
            delivered_at_millis: params.nowMillis,
          }),
        },
        updateMask: {
          fieldPaths: [
            'status',
            'assigned_to_uid',
            'assigned_to_name',
            'delivered_at_millis',
          ],
        },
        updateTransforms: [
          { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: claimedPrize.updateTime
          ? { updateTime: claimedPrize.updateTime }
          : { exists: true },
      },
      // 4b. Instant delivery into customer's Gift Box (user_my_prizes/{cardId})
      {
        update: {
          name: getFirestoreDocPath('user_my_prizes', params.cardId),
          fields: toFirestoreFields({
            prize_delivery_id: params.cardId,
            uid: params.uid,
            card_id: params.cardId,
            round_id: params.roundId,
            prize_id: claimedPrize.id,
            prize_profile: claimedPrize.prizeProfile,
            prize_code: claimedPrize.code,
            masked_code: claimedPrize.maskedCode,
            source_game: 'NITRO_CARDS',
            status: 'DELIVERED',
            awarded_at_millis: params.nowMillis,
            delivered_at_millis: params.nowMillis,
            acknowledged_at_millis: null,
            fulfilled_from_backorder: false,
          }),
        },
        updateTransforms: [
          { fieldPath: 'delivered_at', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      }
    );
  } else if (params.isWinner && params.prizeProfile) {
    writes.push(
      {
        update: {
          name: getFirestoreDocPath('nitro_prize_backorders', params.cardId),
          fields: toFirestoreFields({
            backorder_id: params.cardId,
            card_id: params.cardId,
            round_id: params.roundId,
            uid: params.uid,
            user_name: params.userName,
            user_phone: params.userPhone,
            prize_profile: params.prizeProfile,
            status: 'PENDING_STOCK',
            created_at_millis: params.nowMillis,
            fulfilled_at_millis: null,
            fulfilled_prize_id: null,
            fulfilled_masked_code: null,
            customer_notified_at_millis: null,
          }),
        },
        updateTransforms: [
          { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      },
      {
        update: {
          name: getFirestoreDocPath('admin_alerts', `stockout_${params.cardId}`),
          fields: toFirestoreFields({
            alert_id: `stockout_${params.cardId}`,
            type: 'PRIZE_STOCK_DEPLETED',
            severity: 'HIGH',
            triggered_by_uid: params.uid,
            triggered_by_card_id: params.cardId,
            triggered_by_round_id: params.roundId,
            pending_backorders_count: 1,
            message_ar: buildAdminStockOutAlertMessageAr({
              userName: params.userName,
              prizeProfile: params.prizeProfile,
              pendingCount: 1,
            }).slice(0, 400),
            created_at_millis: params.nowMillis,
            resolved_at_millis: null,
            resolved: false,
          }),
        },
        updateTransforms: [
          { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: { exists: false },
      }
    );
  }

  return writes;
}

export function buildFulfillBackorderWrites(params: {
  cardId: string;
  winnerUid: string;
  roundId: string;
  prizeId: string;
  prizeProfile: string;
  prizeCode: string;
  maskedCode: string;
  fulfilledFromBackorder: boolean;
  awardedAtMillis: number;
  nowMillis: number;
  cardDoc: { exists: boolean; updateTime?: string };
  backorderDoc: { exists: boolean; updateTime?: string };
  alertDoc: { exists: boolean; updateTime?: string };
}): Array<Record<string, unknown>> {
  const writes: Array<Record<string, unknown>> = [
    {
      update: {
        name: getFirestoreDocPath('user_my_prizes', params.cardId),
        fields: toFirestoreFields({
          prize_delivery_id: params.cardId,
          uid: params.winnerUid,
          card_id: params.cardId,
          round_id: params.roundId,
          prize_id: params.prizeId,
          prize_profile: params.prizeProfile,
          prize_code: params.prizeCode,
          masked_code: params.maskedCode,
          source_game: 'NITRO_CARDS',
          status: 'DELIVERED',
          awarded_at_millis: params.awardedAtMillis,
          delivered_at_millis: params.nowMillis,
          acknowledged_at_millis: null,
          fulfilled_from_backorder: params.fulfilledFromBackorder,
        }),
      },
      updateTransforms: [
        { fieldPath: 'delivered_at', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    },
  ];

  if (params.cardDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('nitro_card_records', params.cardId),
        fields: toFirestoreFields({
          outcome: 'WIN',
          prize_id: params.prizeId,
          prize_profile: params.prizeProfile,
          prize_code: params.prizeCode,
          masked_prize_code: params.maskedCode,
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
      currentDocument: params.cardDoc.updateTime
        ? { updateTime: params.cardDoc.updateTime }
        : { exists: true },
    });
  }

  if (params.backorderDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('nitro_prize_backorders', params.cardId),
        fields: toFirestoreFields({
          status: 'FULFILLED',
          fulfilled_at_millis: params.nowMillis,
          fulfilled_prize_id: params.prizeId,
          fulfilled_masked_code: params.maskedCode,
          customer_notified_at_millis: params.nowMillis,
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
      currentDocument: params.backorderDoc.updateTime
        ? { updateTime: params.backorderDoc.updateTime }
        : { exists: true },
    });
  }

  if (params.alertDoc.exists) {
    writes.push({
      update: {
        name: getFirestoreDocPath('admin_alerts', `stockout_${params.cardId}`),
        fields: toFirestoreFields({
          resolved: true,
          resolved_at_millis: params.nowMillis,
        }),
      },
      updateMask: {
        fieldPaths: ['resolved', 'resolved_at_millis'],
      },
      currentDocument: params.alertDoc.updateTime
        ? { updateTime: params.alertDoc.updateTime }
        : { exists: true },
    });
  }

  return writes;
}

async function handleCreateRound(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, email, idToken, isAdminClaim } = await authenticateCaller(req);
  await readJsonBody(req); // validate JSON payload if any

  await runWithUserMutex(uid, async () => {
    const governance = await loadServerGovernance(idToken);
    const gameEnabled = governance ? governance.gameEnabled !== false : true;
    const revealThresholdPercent = clampRevealThresholdPercent(
      governance?.revealThresholdPercent
    );

    // Retry once transparently if another background operation touched users/{uid} updateTime mid-flight.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const userDoc = await getDocRest('users', uid, idToken);
      if (!userDoc.exists) {
        sendJson(res, 404, {
          ok: false,
          messageAr: 'حساب المشترك غير مسجل بعد.',
        });
        return;
      }

      const remainingAttempts =
        typeof userDoc.data.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
          : 3;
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
            const publicState = {
              ...buildPublicRoundState({
                round: existing.round,
                remainingAttempts,
              }),
              gameEnabled,
              revealThresholdPercent,
            };
            sendJson(res, 200, {
              ok: true,
              reusedActiveRound: true,
              round: publicState,
              remainingAttempts,
              gameEnabled,
              revealThresholdPercent,
              messageAr: 'تمت استعادة مجموعتك النشطة الحالية من 6 بطائق نيترو.',
            });
            return;
          }
        } catch {
          // Previous round had expired ephemeral key or missing doc -> proceed to create fresh round if eligible
        }
      }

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

      const writes = buildCreateRoundWrites({
        uid,
        roundId,
        roundDocId,
        cardIdsJson,
        sealedCipher,
        nowMillis,
        userUpdateTime: userDoc.updateTime,
      });

      const commitRes = await commitRest(writes, idToken);
      if (!commitRes.ok) {
        const failure = classifyNitroCommitFailure({
          status: commitRes.status,
          operation: 'create-round',
        });
        if (failure.isConflict && attempt === 0) {
          continue;
        }
        const errCompact = (commitRes.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 500);
        let userProbeStatus: number | undefined;
        if (commitRes.status === 403 && writes.length >= 2) {
          // Strictly non-mutating probe: impossible updateTime guarantees zero writes while testing users/{uid} update rules.
          try {
            const userProbe = await commitRest(
              [{ ...writes[1], currentDocument: { updateTime: '1970-01-01T00:00:00.000000Z' } }],
              idToken
            );
            userProbeStatus = userProbe.status;
          } catch {
            // Diagnostic-only probe failure must not mask the original 403 response
          }
        }
        let diagCode: string | undefined;
        let diagFlags: string[] | undefined;
        let diagLine = '';
        if (commitRes.status === 403) {
          const diag = buildCreateRound403Diag({
            uid,
            roundId,
            roundDocId,
            cardIdsJson,
            sealedCipher,
            nowMillis,
            userData: userDoc.data,
            userRawFieldTypes: userDoc.rawFieldTypes,
            isAdminCaller: Boolean(
              isAdminClaim || email.toLowerCase() === 'strangerperson621@gmail.com'
            ),
            userProbeStatus,
          });
          diagCode = diag.diagCode;
          diagFlags = diag.diagFlags.length > 0 ? diag.diagFlags : undefined;
          diagLine = ` diag=${diag.rawDiag}`;
        }
        console.error(`[NITRO] create-round commit failed: ${commitRes.status} ${errCompact}${diagLine}`);
        sendJson(res, failure.httpStatus, {
          ok: false,
          errorCode: failure.errorCode,
          messageAr: failure.messageAr,
          ...(diagCode ? { diagCode } : {}),
          ...(diagFlags ? { diagFlags } : {}),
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
      return;
    }
  });
}

async function handleRevealCard(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, email, idToken, isAdminClaim } = await authenticateCaller(req);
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
    const existingRecDoc = await getDocRest('nitro_card_records', cardId, idToken).catch(
      (err) => {
        console.error('[NITRO] reveal-card existing record check failed:', err);
        throw Object.assign(
          new Error('تعذر التحقق من سجل البطاقة على الخادم حالياً. يرجى المحاولة مجدداً.'),
          {
            status:
              err instanceof Error && /403|PERMISSION_DENIED/i.test(err.message)
                ? 403
                : 503,
            cause: err,
          }
        );
      }
    );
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
      const currentAttempts =
        typeof userDoc.data.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
          : 3;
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
    let userDoc: Awaited<ReturnType<typeof getDocRest>>;
    let existingCardDoc: Awaited<ReturnType<typeof getDocRest>>;
    let hydrated: Awaited<ReturnType<typeof hydrateInternalRoundFromFirestore>>;
    let governance: Awaited<ReturnType<typeof loadServerGovernance>>;
    try {
      [userDoc, existingCardDoc, hydrated, governance] = await Promise.all([
        getDocRest('users', uid, idToken),
        getDocRest('nitro_card_records', cardId, idToken),
        hydrateInternalRoundFromFirestore({ uid, roundId, idToken }),
        loadServerGovernance(idToken),
      ]);
    } catch (err) {
      if ((err as { code?: string })?.code === 'CIPHER_KEY_MISMATCH') {
        sendJson(res, 409, {
          ok: false,
          errorCode: 'ROUND_EXPIRED_RELOAD',
          attemptDeducted: false,
          messageAr: 'انتهت صلاحية جلسة هذه المجموعة، يرجى إغلاق النافذة لتحديث البطاقات تلقائياً.',
        });
        return;
      }
      throw err;
    }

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

    if (existingCardDoc.exists) {
      const existingRec = decodeCardRecordDoc(existingCardDoc.data);
      if (existingRec.uid !== uid) {
        sendJson(res, 403, {
          ok: false,
          attemptDeducted: false,
          messageAr: 'هذه البطاقة لا تنتمي لحساب العميل الحالي.',
        });
        return;
      }
      const existingAttempts =
        userDoc.exists && typeof userDoc.data.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
          : 0;
      const publicRound = hydrated
        ? {
            ...buildPublicRoundState({
              round: {
                ...hydrated.round,
                revealedByCardId: {
                  ...hydrated.round.revealedByCardId,
                  [cardId]: existingRec,
                },
              },
              remainingAttempts: existingAttempts,
            }),
            gameEnabled,
            revealThresholdPercent,
          }
        : null;
      if (existingRec.revealRequestId === requestId) {
        sendJson(res, 200, {
          ok: true,
          idempotentReplay: true,
          attemptDeducted: false,
          cardRecord: existingRec,
          round: publicRound,
          remainingAttempts: existingAttempts,
          gameEnabled,
          revealThresholdPercent,
          messageAr: existingRec.statusMessageAr,
        });
        return;
      }
      sendJson(res, 409, {
        ok: false,
        errorCode: 'CARD_ALREADY_REVEALED',
        attemptDeducted: false,
        cardRecord: existingRec,
        round: publicRound,
        remainingAttempts: existingAttempts,
        gameEnabled,
        revealThresholdPercent,
        messageAr: 'تم كشف هذه البطاقة مسبقاً ولا يمكن إعادة كشفها.',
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

    const currentAttempts =
      typeof userDoc.data.remaining_game_attempts === 'number'
        ? Math.max(0, Math.floor(userDoc.data.remaining_game_attempts))
        : 3;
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

    const progress = computeNextRevealProgress({
      existingRevealedCount: hydrated.revealedCount,
      existingRevealedIds: hydrated.revealedCardIds,
      cardId,
    });
    if (!progress.canReveal) {
      sendJson(res, 409, {
        ok: false,
        errorCode: 'ROUND_ALREADY_COMPLETED',
        attemptDeducted: false,
        remainingAttempts: currentAttempts,
        round: buildPublicRoundState({
          round: { ...hydrated.round, status: 'COMPLETED' },
          remainingAttempts: currentAttempts,
        }),
        messageAr: 'تم كشف جميع بطاقات هذه الجولة مسبقاً.',
      });
      return;
    }

    const nowMillis = Math.floor(Date.now());
    const cardCreatedAtMillis =
      Number.isFinite(sealedCard.createdAtMillis) && sealedCard.createdAtMillis > 0
        ? Math.floor(sealedCard.createdAtMillis)
        : Math.max(1, Math.floor(hydrated.round.createdAtMillis || nowMillis));
    const nextRemainingAttempts = currentAttempts - 1;
    const nextRevealedIds = progress.nextRevealedIds;
    const nextRevealedCount = progress.nextRevealedCount;
    const isNowCompleted = progress.isNowCompleted;

    const userName = (
      String(userDoc.data.full_name ?? 'مشترك نيترو').trim() || 'مشترك نيترو'
    ).slice(0, 120);
    const userPhone = String(userDoc.data.phone ?? '').trim().slice(0, 32);

    // Determine outcome: on WIN, attempt atomic instant claim from game_prize_pool
    // (matching direct Firestore rules) before falling back to PENDING_STOCK + backorder.
    const isWinner = sealedCard.isWinner;
    const targetPrizeProfile = isWinner
      ? (sealedCard.prizeProfile || DEFAULT_PRIZE_PROFILE_LABEL).slice(0, 120)
      : null;
    const activeRoundMatchesUser =
      typeof userDoc.data.active_nitro_round_id === 'string' &&
      userDoc.data.active_nitro_round_id.trim() === roundId;

    const poolCandidates: Array<{
      id: string;
      code: string;
      maskedCode: string;
      prizeProfile: string;
      updateTime?: string;
    }> = [];

    if (isWinner && targetPrizeProfile && activeRoundMatchesUser) {
      try {
        const poolRows = await runQueryRest(
          {
            from: [{ collectionId: 'game_prize_pool' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'AVAILABLE' },
              },
            },
            limit: 5,
          },
          idToken
        );
        const prefNorm = targetPrizeProfile.trim().toLowerCase();
        const validRows = poolRows
          .map((row) => {
            const raw = row.data;
            const code = typeof raw.code === 'string' ? raw.code.trim() : '';
            const rawProfile =
              typeof raw.prize_profile === 'string' ? raw.prize_profile.trim() : '';
            const rawMasked =
              typeof raw.masked_code === 'string' ? raw.masked_code.trim() : '';
            const createdAtMillis =
              typeof raw.created_at_millis === 'number' &&
              Number.isFinite(raw.created_at_millis)
                ? raw.created_at_millis
                : Number.MAX_SAFE_INTEGER;
            return {
              id: row.docId,
              code,
              maskedCode: (rawMasked || maskVoucherForAdRecord(code) || '••••').slice(0, 64),
              prizeProfile: (rawProfile || targetPrizeProfile).slice(0, 120),
              createdAtMillis,
              updateTime: row.updateTime,
              valid:
                raw.status === 'AVAILABLE' &&
                code.length >= 4 &&
                code.length <= 64 &&
                typeof raw.code_hash === 'string' &&
                /^[0-9a-f]{64}$/.test(raw.code_hash),
              matchesProfile:
                prefNorm.length > 0 && rawProfile.toLowerCase() === prefNorm,
            };
          })
          .filter((item) => item.valid)
          .sort((a, b) => {
            if (a.matchesProfile !== b.matchesProfile) {
              return a.matchesProfile ? -1 : 1;
            }
            return a.createdAtMillis - b.createdAtMillis;
          });
        for (const item of validRows) {
          poolCandidates.push({
            id: item.id,
            code: item.code,
            maskedCode: item.maskedCode,
            prizeProfile: item.prizeProfile,
            updateTime: item.updateTime,
          });
        }
      } catch (poolErr) {
        console.warn('[NITRO] server reveal-card could not query game_prize_pool; falling back to PENDING_STOCK:', poolErr);
      }
    }

    const safeCardIndex = Math.max(
      0,
      Math.min(NITRO_CARDS_PER_ROUND - 1, Math.floor(Number(sealedCard.cardIndex) || 0))
    );

    const buildAttempt = (
      candidate: (typeof poolCandidates)[number] | null
    ) => {
      const outcome: NitroScratchCardOutcome = !isWinner
        ? 'LOSS'
        : candidate
        ? 'WIN'
        : 'PENDING_STOCK';
      const prizeProfile = !isWinner
        ? null
        : candidate
        ? candidate.prizeProfile
        : targetPrizeProfile;
      const statusMessageAr = (
        !isWinner
          ? NITRO_CARDS_LOSS_MESSAGE_AR
          : candidate
          ? NITRO_CARDS_WIN_MESSAGE_AR
          : NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
      ).slice(0, 300);

      const cardRecord: NitroScratchCardRecord = {
        cardId,
        cardIndex: safeCardIndex,
        roundId,
        uid,
        createdAtMillis: cardCreatedAtMillis,
        revealedAtMillis: nowMillis,
        outcome,
        isWinner,
        prizeId: candidate ? candidate.id : null,
        prizeProfile,
        prizeCode: candidate ? candidate.code : null,
        maskedPrizeCode: candidate ? candidate.maskedCode : null,
        attemptConsumed: true,
        revealRequestId: requestId,
        statusMessageAr,
      };

      const backorderCreated: NitroPrizeBackorderRecord | null =
        isWinner && !candidate && prizeProfile
          ? {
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
            }
          : null;

      const writes = buildRevealCardWrites({
        uid,
        roundId,
        roundDocId: hydrated.roundDocId,
        roundUpdateTime: hydrated.roundUpdateTime,
        userUpdateTime: userDoc.updateTime,
        cardId,
        cardIndex: safeCardIndex,
        createdAtMillis: cardCreatedAtMillis,
        nowMillis,
        outcome,
        isWinner,
        prizeProfile,
        requestId,
        statusMessageAr,
        isNowCompleted,
        nextRevealedCount,
        nextRevealedIds,
        nextRemainingAttempts,
        userName,
        userPhone,
        claimedPrize: candidate,
      });

      return { cardRecord, backorderCreated, writes, prizeProfile, statusMessageAr };
    };

    const candidatesToTry: Array<(typeof poolCandidates)[number] | null> =
      poolCandidates.length > 0 ? [...poolCandidates, null] : [null];

    let attemptData = buildAttempt(candidatesToTry[0]);
    let commitRes = await commitRest(attemptData.writes, idToken);

    for (let i = 1; !commitRes.ok && i < candidatesToTry.length; i++) {
      if (commitRes.status !== 403 && commitRes.status !== 409 && commitRes.status !== 412) {
        break;
      }
      attemptData = buildAttempt(candidatesToTry[i]);
      commitRes = await commitRest(attemptData.writes, idToken);
    }

    const { cardRecord, backorderCreated, writes, prizeProfile, statusMessageAr } = attemptData;

    if (!commitRes.ok) {
      const failure = classifyNitroCommitFailure({
        status: commitRes.status,
        operation: 'reveal-card',
      });
      const errCompact = (commitRes.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 500);
      let probe: { round: number; user: number } | undefined;
      if (commitRes.status === 403 && writes.length >= 3) {
        // Strictly non-mutating probe: impossible updateTime guarantees zero writes while revealing per-doc rule denials.
        const impossible = { updateTime: '1970-01-01T00:00:00.000000Z' };
        try {
          const [roundProbe, userProbe] = await Promise.all([
            commitRest([{ ...writes[1], currentDocument: impossible }], idToken),
            commitRest([{ ...writes[2], currentDocument: impossible }], idToken),
          ]);
          probe = { round: roundProbe.status, user: userProbe.status };
        } catch {
          // Diagnostic-only probe failure must not mask the original 403 response
        }
      }
      let diagCode: string | undefined;
      let diagFlags: string[] | undefined;
      const diagLine =
        commitRes.status === 403
          ? (() => {
              const rawDiag = buildReveal403Diag({
                uid,
                roundId,
                roundDocId: hydrated.roundDocId,
                cardId,
                requestId,
                isWinner,
                writeCount: writes.length,
                existingCardExists: existingCardDoc.exists,
                existingCardSameUid:
                  existingCardDoc.exists && String(existingCardDoc.data.uid ?? '') === uid,
                userData: userDoc.data,
                userRawFieldTypes: userDoc.rawFieldTypes,
                roundData: hydrated.roundDocData,
                roundRawFieldTypes: hydrated.roundRawFieldTypes,
                currentAttempts,
                nextRemainingAttempts,
                prevRevealedCount: hydrated.revealedCount,
                revealedIdsCount: hydrated.revealedCardIds.length,
                nextRevealedCount,
                nextRevealedIdsJson: JSON.stringify(nextRevealedIds),
                cardCreatedAtMillis,
                cardIndex: sealedCard.cardIndex,
                prizeProfile,
                statusMessageAr,
                isAdminCaller: Boolean(
                  isAdminClaim || email.toLowerCase() === 'strangerperson621@gmail.com'
                ),
                probe,
              });
              try {
                const parsed = JSON.parse(rawDiag) as { f?: string[] };
                if (Array.isArray(parsed.f) && parsed.f.length > 0) {
                  diagFlags = parsed.f.slice(0, 8);
                }
              } catch {
                // Keep diagFlags undefined if JSON parse ever fails
              }
              const deniedParts: string[] = [];
              if (probe?.user === 403) deniedParts.push('U');
              if (probe?.round === 403) deniedParts.push('R');
              if (deniedParts.length === 0 && probe) {
                deniedParts.push(writes.length > 3 ? 'CB' : 'C');
              }
              diagCode = `NC-${deniedParts.join('') || '403'}${
                diagFlags?.length ? `:${diagFlags.slice(0, 3).join(',')}` : ''
              }`;
              return ` diag=${rawDiag}`;
            })()
          : '';
      console.error(`[NITRO] reveal-card commit failed: ${commitRes.status} ${errCompact}${diagLine}`);
      sendJson(res, failure.httpStatus, {
        ok: false,
        errorCode: failure.errorCode,
        attemptDeducted: false,
        messageAr: failure.messageAr,
        ...(diagCode ? { diagCode } : {}),
        ...(diagFlags ? { diagFlags } : {}),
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

  const writes = buildFulfillBackorderWrites({
    cardId,
    winnerUid,
    roundId,
    prizeId,
    prizeProfile,
    prizeCode,
    maskedCode,
    fulfilledFromBackorder,
    awardedAtMillis: Number(cardDoc.data.revealed_at_millis ?? nowMillis),
    nowMillis,
    cardDoc,
    backorderDoc,
    alertDoc,
  });

  const commitRes = await commitRest(writes, idToken);
  if (!commitRes.ok) {
    const failure = classifyNitroCommitFailure({
      status: commitRes.status,
      operation: 'fulfill-backorder',
    });
    console.error(
      '[NITRO] fulfill-backorder commit failed:',
      commitRes.status,
      (commitRes.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 500)
    );
    sendJson(res, failure.httpStatus, {
      ok: false,
      errorCode: failure.errorCode,
      messageAr: failure.messageAr,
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
        ? filterOutSpeedProfileCardTiers(parsed.cardTierRules as CardTierAttemptsRule[])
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
          new Error('تعذر قراءة قواعد نقاط نيترو للكروت من الخادم، حاول مجدداً.'),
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
        messageAr: 'تم منح نقاط نيترو لهذا الكرت مسبقاً — رصيدك التراكمي محفوظ.',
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
        messageAr: 'لا توجد إعدادات نقاط نيترو مخصصة لفئات الكروت بعد.',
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
          ? `فئة ${matchedTier.label} معطلة أو لا تمنح نقاط نيترو حالياً.`
          : 'لم يتم العثور على فئة مطابقة لهذا الكرت.',
      });
      return;
    }

    const grantAmount = Math.min(50, Math.max(1, Math.floor(matchedTier.initialAttempts)));
    const nextAttempts = Math.min(1_000_000, currentAttempts + grantAmount);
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
            remaining_game_attempts: nextAttempts,
            last_card_grant_id: voucherHash,
          }),
        },
        updateMask: {
          fieldPaths: ['remaining_game_attempts', 'last_card_grant_id'],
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
          messageAr: 'تم احتساب نقاط نيترو لهذا الكرت مسبقاً.',
        });
        return;
      }
      console.error(
        '[NITRO] claim-card-attempts commit failed:',
        committed.status,
        (committed.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 400)
      );
      sendJson(res, committed.status === 403 ? 403 : 409, {
        ok: false,
        alreadyGranted: false,
        grantedAttempts: 0,
        nextRemainingAttempts: currentAttempts,
        messageAr: 'تعذر إضافة نقاط نيترو للكرت عبر الخادم.',
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      alreadyGranted: false,
      grantedAttempts: grantAmount,
      nextRemainingAttempts: nextAttempts,
      matchedTierLabel: matchedTier.label,
      messageAr: `تمت إضافة +${grantAmount} نقاط نيترو لفئة (${matchedTier.label}) بنجاح.`,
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
    if (status >= 500 || status === 403) {
      console.error(`[NITRO] API error (${status}) ${method} ${pathname}:`, err);
    }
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
