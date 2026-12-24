import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreateRoundWrites,
  buildRevealCardWrites,
  computeNextRevealProgress,
  sealCardOutcomesPayload,
  unsealCardOutcomesPayload,
} from '../../server/nitroCardsHandler';
import {
  createSixCardBatch,
  NITRO_CARDS_LOSS_MESSAGE_AR,
  NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR,
  NITRO_CARDS_PER_ROUND,
  NITRO_CARDS_WIN_MESSAGE_AR,
} from '../utils/nitroCardsEngine';
import {
  isNitroSafeDocId,
  isValidGamePrizePoolCandidateData,
} from '../utils/nitroDirectErrorLogic';
import {
  csprngBasisPointWebCrypto,
  sealCardOutcomesWebCrypto,
  unsealCardOutcomesWebCrypto,
} from '../utils/nitroCardsCrypto';

const REQUEST_TIME = { __serverTimestamp: true } as const;
const CIPHER_REGEX = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SHA256_REGEX = /^[0-9a-f]{64}$/;

type DocMap = Record<string, unknown>;

function decodeRestValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return val;
  const v = val as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return REQUEST_TIME;
  return val;
}

function decodeRestFields(fields: Record<string, unknown>): DocMap {
  const out: DocMap = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeRestValue(v);
  }
  return out;
}

function hasExactKeys(data: DocMap, required: string[]): boolean {
  const keys = Object.keys(data);
  return (
    keys.length === required.length &&
    required.every((k) => Object.prototype.hasOwnProperty.call(data, k))
  );
}

function affectedKeys(before: DocMap, after: DocMap): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function isValidRoundDoc(data: DocMap, roundDocId: string): boolean {
  const req = [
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
  return (
    hasExactKeys(data, req) &&
    isNitroSafeDocId(String(data.round_id)) &&
    isNitroSafeDocId(String(data.uid)) &&
    roundDocId === `${data.uid}_${data.round_id}` &&
    (data.status === 'ACTIVE' || data.status === 'COMPLETED') &&
    Number.isInteger(data.total_cards) &&
    data.total_cards === 6 &&
    Number.isInteger(data.revealed_count) &&
    (data.revealed_count as number) >= 0 &&
    (data.revealed_count as number) <= 6 &&
    typeof data.card_ids_json === 'string' &&
    data.card_ids_json.length >= 2 &&
    data.card_ids_json.length <= 2048 &&
    typeof data.revealed_card_ids_json === 'string' &&
    data.revealed_card_ids_json.length >= 2 &&
    data.revealed_card_ids_json.length <= 2048 &&
    typeof data.sealed_outcomes_cipher === 'string' &&
    data.sealed_outcomes_cipher.length >= 32 &&
    data.sealed_outcomes_cipher.length <= 8192 &&
    CIPHER_REGEX.test(data.sealed_outcomes_cipher) &&
    Number.isInteger(data.created_at_millis) &&
    (data.created_at_millis as number) > 0 &&
    (data.completed_at_millis === null ||
      (Number.isInteger(data.completed_at_millis) &&
        (data.completed_at_millis as number) > 0)) &&
    data.created_at === REQUEST_TIME &&
    data.updated_at === REQUEST_TIME
  );
}

function isValidCardRecordDoc(data: DocMap, cardId: string): boolean {
  const req = [
    'card_id',
    'card_index',
    'round_id',
    'uid',
    'created_at_millis',
    'revealed_at_millis',
    'outcome',
    'is_winner',
    'prize_id',
    'prize_profile',
    'prize_code',
    'masked_prize_code',
    'attempt_consumed',
    'reveal_request_id',
    'status_message_ar',
    'revealed_at',
  ];
  return (
    hasExactKeys(data, req) &&
    isNitroSafeDocId(String(data.card_id)) &&
    data.card_id === cardId &&
    Number.isInteger(data.card_index) &&
    (data.card_index as number) >= 0 &&
    (data.card_index as number) <= 5 &&
    isNitroSafeDocId(String(data.round_id)) &&
    isNitroSafeDocId(String(data.uid)) &&
    Number.isInteger(data.created_at_millis) &&
    (data.created_at_millis as number) > 0 &&
    Number.isInteger(data.revealed_at_millis) &&
    (data.revealed_at_millis as number) > 0 &&
    (data.outcome === 'WIN' ||
      data.outcome === 'LOSS' ||
      data.outcome === 'PENDING_STOCK') &&
    typeof data.is_winner === 'boolean' &&
    (data.prize_id === null ||
      (typeof data.prize_id === 'string' && data.prize_id.length <= 120)) &&
    (data.prize_profile === null ||
      (typeof data.prize_profile === 'string' &&
        data.prize_profile.length <= 120)) &&
    (data.prize_code === null ||
      (typeof data.prize_code === 'string' && data.prize_code.length <= 64)) &&
    (data.masked_prize_code === null ||
      (typeof data.masked_prize_code === 'string' &&
        data.masked_prize_code.length <= 64)) &&
    typeof data.attempt_consumed === 'boolean' &&
    isNitroSafeDocId(String(data.reveal_request_id)) &&
    typeof data.status_message_ar === 'string' &&
    data.status_message_ar.length >= 1 &&
    data.status_message_ar.length <= 300 &&
    data.revealed_at === REQUEST_TIME
  );
}

function isValidBackorderDoc(data: DocMap, cardId: string): boolean {
  const req = [
    'backorder_id',
    'card_id',
    'round_id',
    'uid',
    'user_name',
    'user_phone',
    'prize_profile',
    'status',
    'created_at_millis',
    'fulfilled_at_millis',
    'fulfilled_prize_id',
    'fulfilled_masked_code',
    'customer_notified_at_millis',
    'created_at',
  ];
  return (
    hasExactKeys(data, req) &&
    data.backorder_id === cardId &&
    data.card_id === cardId &&
    isNitroSafeDocId(String(data.round_id)) &&
    isNitroSafeDocId(String(data.uid)) &&
    typeof data.user_name === 'string' &&
    data.user_name.length >= 1 &&
    data.user_name.length <= 120 &&
    typeof data.user_phone === 'string' &&
    data.user_phone.length <= 32 &&
    typeof data.prize_profile === 'string' &&
    data.prize_profile.length >= 1 &&
    data.prize_profile.length <= 120 &&
    (data.status === 'PENDING_STOCK' || data.status === 'FULFILLED') &&
    Number.isInteger(data.created_at_millis) &&
    (data.created_at_millis as number) > 0 &&
    data.fulfilled_at_millis === null &&
    data.fulfilled_prize_id === null &&
    data.created_at === REQUEST_TIME
  );
}

function isValidAdminAlertDoc(data: DocMap, alertId: string): boolean {
  const req = [
    'alert_id',
    'type',
    'severity',
    'triggered_by_uid',
    'triggered_by_card_id',
    'triggered_by_round_id',
    'pending_backorders_count',
    'message_ar',
    'created_at_millis',
    'resolved_at_millis',
    'resolved',
    'created_at',
  ];
  return (
    hasExactKeys(data, req) &&
    data.alert_id === alertId &&
    alertId === `stockout_${data.triggered_by_card_id}` &&
    data.type === 'PRIZE_STOCK_DEPLETED' &&
    (data.severity === 'HIGH' || data.severity === 'CRITICAL') &&
    isNitroSafeDocId(String(data.triggered_by_uid)) &&
    isNitroSafeDocId(String(data.triggered_by_card_id)) &&
    isNitroSafeDocId(String(data.triggered_by_round_id)) &&
    Number.isInteger(data.pending_backorders_count) &&
    (data.pending_backorders_count as number) >= 1 &&
    typeof data.message_ar === 'string' &&
    data.message_ar.length >= 1 &&
    data.message_ar.length <= 400 &&
    Number.isInteger(data.created_at_millis) &&
    (data.created_at_millis as number) > 0 &&
    data.resolved_at_millis === null &&
    data.resolved === false &&
    data.created_at === REQUEST_TIME
  );
}

function isValidUserMyPrizeDoc(data: DocMap, deliveryId: string): boolean {
  const req = [
    'prize_delivery_id',
    'uid',
    'card_id',
    'round_id',
    'prize_id',
    'prize_profile',
    'prize_code',
    'masked_code',
    'source_game',
    'status',
    'awarded_at_millis',
    'delivered_at_millis',
    'acknowledged_at_millis',
    'fulfilled_from_backorder',
    'delivered_at',
  ];
  return (
    hasExactKeys(data, req) &&
    data.prize_delivery_id === deliveryId &&
    isNitroSafeDocId(String(data.uid)) &&
    isNitroSafeDocId(String(data.card_id)) &&
    isNitroSafeDocId(String(data.round_id)) &&
    isNitroSafeDocId(String(data.prize_id)) &&
    typeof data.prize_profile === 'string' &&
    data.prize_profile.length >= 1 &&
    data.prize_profile.length <= 120 &&
    typeof data.prize_code === 'string' &&
    data.prize_code.length >= 4 &&
    data.prize_code.length <= 64 &&
    typeof data.masked_code === 'string' &&
    data.masked_code.length >= 1 &&
    data.masked_code.length <= 64 &&
    data.source_game === 'NITRO_CARDS' &&
    data.status === 'DELIVERED' &&
    Number.isInteger(data.awarded_at_millis) &&
    (data.awarded_at_millis as number) > 0 &&
    Number.isInteger(data.delivered_at_millis) &&
    (data.delivered_at_millis as number) > 0 &&
    data.acknowledged_at_millis === null &&
    data.fulfilled_from_backorder === false &&
    data.delivered_at === REQUEST_TIME
  );
}

function applyRestCommit(
  store: Map<string, DocMap>,
  writes: Array<Record<string, unknown>>
): void {
  const next = new Map<string, DocMap>();
  for (const [k, v] of store.entries()) next.set(k, { ...v });

  for (const w of writes) {
    const update = w.update as { name: string; fields: Record<string, unknown> };
    const docKey = update.name.split('/documents/')[1];
    const decoded = decodeRestFields(update.fields);
    const transforms = (w.updateTransforms as Array<{ fieldPath: string }> | undefined) || [];
    for (const t of transforms) {
      decoded[t.fieldPath] = REQUEST_TIME;
    }
    const mask = (w.updateMask as { fieldPaths: string[] } | undefined)?.fieldPaths;
    const prev = next.get(docKey);
    if (mask && prev) {
      const merged: DocMap = { ...prev };
      for (const fp of mask) merged[fp] = decoded[fp];
      for (const t of transforms) merged[t.fieldPath] = REQUEST_TIME;
      next.set(docKey, merged);
    } else {
      next.set(docKey, decoded);
    }
  }

  for (const [docKey, after] of next.entries()) {
    const before = store.get(docKey);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;

    const [col, id] = docKey.split('/');
    if (col === 'nitro_card_rounds') {
      assert.equal(isValidRoundDoc(after, id), true, `invalid round doc: ${id}`);
      if (!before) {
        assert.equal(after.status, 'ACTIVE');
        assert.equal(after.revealed_count, 0);
        assert.equal(after.revealed_card_ids_json, '[]');
        assert.equal(after.completed_at_millis, null);
      } else {
        const changed = affectedKeys(before, after);
        for (const k of changed) {
          assert.ok(
            [
              'status',
              'revealed_count',
              'revealed_card_ids_json',
              'completed_at_millis',
              'updated_at',
            ].includes(k),
            `unexpected round field changed: ${k}`
          );
        }
        assert.equal(after.revealed_count, (before.revealed_count as number) + 1);
      }
    } else if (col === 'nitro_card_records') {
      assert.equal(before, undefined, `duplicate card record ${id}`);
      assert.equal(isValidCardRecordDoc(after, id), true, `invalid card record: ${id}`);
      if (after.outcome !== 'WIN') {
        assert.equal(after.prize_code, null);
      } else {
        assert.ok(typeof after.prize_id === 'string' && isNitroSafeDocId(after.prize_id));
        const prizeAfter = next.get(`game_prize_pool/${after.prize_id}`);
        assert.ok(prizeAfter && prizeAfter.status === 'REWARDED');
        assert.equal(prizeAfter.code, after.prize_code);
      }
    } else if (col === 'users' && before) {
      const changed = affectedKeys(before, after);
      const isRoundPtr =
        changed.includes('active_nitro_round_id') &&
        changed.every((k) => k === 'active_nitro_round_id' || k === 'updated_at');
      const isAttemptDec =
        changed.includes('remaining_game_attempts') &&
        changed.every((k) => k === 'remaining_game_attempts' || k === 'updated_at');
      assert.ok(isRoundPtr || isAttemptDec, `disallowed user update keys: ${changed.join(',')}`);
      if (isAttemptDec) {
        assert.ok((after.remaining_game_attempts as number) < (before.remaining_game_attempts as number));
      }
    } else if (col === 'nitro_prize_backorders') {
      assert.equal(isValidBackorderDoc(after, id), true, `invalid backorder: ${id}`);
      const recAfter = next.get(`nitro_card_records/${id}`);
      assert.ok(recAfter && recAfter.is_winner === true);
    } else if (col === 'admin_alerts') {
      assert.equal(isValidAdminAlertDoc(after, id), true, `invalid alert: ${id}`);
      const cardId = String(after.triggered_by_card_id);
      const recAfter = next.get(`nitro_card_records/${cardId}`);
      assert.ok(recAfter && recAfter.is_winner === true);
    } else if (col === 'user_my_prizes') {
      assert.equal(isValidUserMyPrizeDoc(after, id), true, `invalid user_my_prizes: ${id}`);
    } else if (col === 'game_prize_pool' && before) {
      assert.equal(before.status, 'AVAILABLE');
      assert.equal(after.status, 'REWARDED');
      assert.equal(isValidGamePrizePoolCandidateData(id, { ...before, status: 'AVAILABLE' }), true);
      assert.ok(SHA256_REGEX.test(String(after.code_hash)));
    }
  }

  store.clear();
  for (const [k, v] of next.entries()) store.set(k, v);
}

test('Full 6-card server REST round lifecycle (create + cards #1..#6 including WIN PENDING_STOCK) passes rules evaluator', () => {
  const uid = 'cust_nitro_001';
  const roundId = 'rnd_sim_0001';
  const roundDocId = `${uid}_${roundId}`;
  const nowMillis = 1766540000000;

  const store = new Map<string, DocMap>([
    [
      `users/${uid}`,
      {
        uid,
        role: 'user',
        is_deleted: false,
        email: 'customer@example.com',
        full_name: 'عميل اختبار نيترو',
        phone: '771234567',
        remaining_game_attempts: 10,
        created_at: REQUEST_TIME,
        updated_at: REQUEST_TIME,
      },
    ],
  ]);

  const cardIds = Array.from({ length: 6 }, (_, i) => `nc_${roundId}_${i}_a1b2c3d4`);
  const sealedCards = cardIds.map((cardId, i) => ({
    cardId,
    cardIndex: i,
    roundId,
    uid,
    createdAtMillis: nowMillis + i,
    isWinner: i === 2 || i === 5,
    prizeRuleId: i === 2 || i === 5 ? `rule_${i}` : null,
    prizeProfile: i === 2 || i === 5 ? 'باقة 1 جيجا مجانية' : null,
    rollBasisPoints: i === 2 || i === 5 ? 100 : 9000,
  }));

  const sealedCipher = sealCardOutcomesPayload({ uid, roundId, sealedCards });
  assert.ok(CIPHER_REGEX.test(sealedCipher));
  const roundtrip = unsealCardOutcomesPayload({ uid, roundId, sealedCipher });
  assert.equal(roundtrip.length, 6);

  const createWrites = buildCreateRoundWrites({
    uid,
    roundId,
    roundDocId,
    cardIdsJson: JSON.stringify(cardIds),
    sealedCipher,
    nowMillis,
  });
  applyRestCommit(store, createWrites);

  for (let i = 0; i < 6; i += 1) {
    const roundDoc = store.get(`nitro_card_rounds/${roundDocId}`)!;
    const userDoc = store.get(`users/${uid}`)!;
    const card = sealedCards[i];
    const existingRevealedIds = JSON.parse(
      String(roundDoc.revealed_card_ids_json)
    ) as string[];
    const progress = computeNextRevealProgress({
      existingRevealedCount: Number(roundDoc.revealed_count),
      existingRevealedIds,
      cardId: card.cardId,
    });
    assert.equal(progress.canReveal, true);
    assert.equal(progress.nextRevealedCount, i + 1);
    assert.equal(progress.isNowCompleted, i === 5);

    const revealWrites = buildRevealCardWrites({
      uid,
      roundId,
      roundDocId,
      cardId: card.cardId,
      cardIndex: i,
      createdAtMillis: card.createdAtMillis,
      nowMillis: nowMillis + 1000 * (i + 1),
      outcome: card.isWinner ? 'PENDING_STOCK' : 'LOSS',
      isWinner: card.isWinner,
      prizeProfile: card.prizeProfile,
      requestId: `rev_${card.cardId}`,
      statusMessageAr: card.isWinner
        ? NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
        : NITRO_CARDS_LOSS_MESSAGE_AR,
      isNowCompleted: progress.isNowCompleted,
      nextRevealedCount: progress.nextRevealedCount,
      nextRevealedIds: progress.nextRevealedIds,
      nextRemainingAttempts: (userDoc.remaining_game_attempts as number) - 1,
      userName: String(userDoc.full_name),
      userPhone: String(userDoc.phone),
    });

    applyRestCommit(store, revealWrites);
  }

  const finalRound = store.get(`nitro_card_rounds/${roundDocId}`)!;
  const finalUser = store.get(`users/${uid}`)!;
  assert.equal(finalRound.status, 'COMPLETED');
  assert.equal(finalRound.revealed_count, 6);
  assert.ok(typeof finalRound.completed_at_millis === 'number' && finalRound.completed_at_millis > 0);
  assert.equal(finalUser.remaining_game_attempts, 4);
  assert.ok(store.has(`nitro_prize_backorders/${cardIds[2]}`));
  assert.ok(store.has(`admin_alerts/stockout_${cardIds[2]}`));
  assert.ok(store.has(`nitro_prize_backorders/${cardIds[5]}`));
  assert.ok(store.has(`admin_alerts/stockout_${cardIds[5]}`));
});

test('Direct WebCrypto sealing roundtrip + WIN with valid stock passes rules evaluator', async () => {
  const uid = 'cust_direct_001';
  const roundId = 'rnd_dir_0001';
  const projectId = 'speedy-surf-98spf';
  const nowMillis = 1766541000000;

  const batch = createSixCardBatch({
    uid,
    roundId,
    governance: {
      gameEnabled: true,
      revealThresholdPercent: 55,
      cardTierRules: [],
      oddsMode: 'UNIFIED',
      unifiedRatePercent: 100,
      selectedPrizeTierIds: [],
      prizeOddsRules: [
        {
          tierId: 'rule_1g',
          prizeProfile: 'كرت 1 جيجا',
          enabled: true,
          probabilityPercent: 100,
        },
      ],
      updatedByUid: 'admin_1',
      updatedAtMillis: nowMillis,
    },
    nowMillis,
    nextRandomBasisPoints: csprngBasisPointWebCrypto,
    createCardId: (rId, idx) => `nc_${rId}_${idx}_deadbeef`,
  });

  const cipher = await sealCardOutcomesWebCrypto({
    uid,
    roundId,
    projectId,
    sealedCards: batch.sealedCards,
  });
  assert.ok(CIPHER_REGEX.test(cipher));
  const unsealed = await unsealCardOutcomesWebCrypto({
    uid,
    roundId,
    projectId,
    sealedCipher: cipher,
  });
  assert.equal(unsealed.length, NITRO_CARDS_PER_ROUND);
  assert.equal(unsealed[0].cardId, batch.sealedCards[0].cardId);

  const validPrizeDoc: DocMap = {
    id: 'prize_ok_001',
    code: 'NITRO998877',
    masked_code: 'NI***77',
    code_hash: 'a'.repeat(64),
    prize_profile: 'كرت 1 جيجا',
    status: 'AVAILABLE',
    assigned_to_uid: '',
    assigned_to_name: '',
    created_by_uid: 'admin_001',
    created_at_millis: nowMillis,
    delivered_at_millis: 0,
    updated_at: REQUEST_TIME,
  };
  assert.equal(isValidGamePrizePoolCandidateData('prize_ok_001', validPrizeDoc), true);

  const card = unsealed[0];
  assert.equal(
    isValidCardRecordDoc(
      {
        card_id: card.cardId,
        card_index: card.cardIndex,
        round_id: roundId,
        uid,
        created_at_millis: card.createdAtMillis,
        revealed_at_millis: nowMillis + 500,
        outcome: 'WIN',
        is_winner: true,
        prize_id: 'prize_ok_001',
        prize_profile: 'كرت 1 جيجا',
        prize_code: 'NITRO998877',
        masked_prize_code: 'NI***77',
        attempt_consumed: true,
        reveal_request_id: `rev_${card.cardId}`,
        status_message_ar: NITRO_CARDS_WIN_MESSAGE_AR,
        revealed_at: REQUEST_TIME,
      },
      card.cardId
    ),
    true
  );

  assert.equal(
    isValidUserMyPrizeDoc(
      {
        prize_delivery_id: card.cardId,
        uid,
        card_id: card.cardId,
        round_id: roundId,
        prize_id: 'prize_ok_001',
        prize_profile: 'كرت 1 جيجا',
        prize_code: 'NITRO998877',
        masked_code: 'NI***77',
        source_game: 'NITRO_CARDS',
        status: 'DELIVERED',
        awarded_at_millis: nowMillis + 500,
        delivered_at_millis: nowMillis + 500,
        acknowledged_at_millis: null,
        fulfilled_from_backorder: false,
        delivered_at: REQUEST_TIME,
      },
      card.cardId
    ),
    true
  );
});
