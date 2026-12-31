import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSixCardBatch,
  evaluateCardRevealTransition,
  type InternalNitroCardRound,
} from '../src/utils/nitroCardsEngine';
import {
  buildCreateRound403Diag,
  buildCreateRoundWrites,
  buildFulfillBackorderWrites,
  buildRevealCardWrites,
  classifyNitroCommitFailure,
  computeNextRevealProgress,
  runWithUserMutex,
  sealCardOutcomesPayload,
  unsealCardOutcomesPayload,
} from './nitroCardsHandler';

test('Server AES-256-GCM sealing hides outcomes, authenticates round+uid AAD, and rejects tampering', () => {
  const secret = 'test-server-only-signing-secret-2026';
  const batch = createSixCardBatch({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 500,
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  const cipher = sealCardOutcomesPayload({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    sealedCards: batch.sealedCards,
    secretOverride: secret,
  });

  // Ciphertext MUST NOT contain readable outcome or cardId JSON strings
  assert.equal(cipher.startsWith('v1.'), true);
  assert.equal(cipher.includes('isWinner'), false);
  assert.equal(cipher.includes('nc_rnd_seal_01_0'), false);

  // Valid server unseal succeeds
  const unsealed = unsealCardOutcomesPayload({
    uid: 'uid_alice',
    roundId: 'rnd_seal_01',
    sealedCipher: cipher,
    secretOverride: secret,
  });
  assert.equal(unsealed.length, 6);
  assert.equal(unsealed[0].cardId, 'nc_rnd_seal_01_0');
  assert.equal(unsealed[0].isWinner, true);

  // Tampering any byte fails GCM authentication immediately
  const tampered = `${cipher.slice(0, -2)}AA`;
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_alice',
      roundId: 'rnd_seal_01',
      sealedCipher: tampered,
      secretOverride: secret,
    })
  );

  // Cross-user AAD replay fails immediately
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_mallory',
      roundId: 'rnd_seal_01',
      sealedCipher: cipher,
      secretOverride: secret,
    })
  );

  // Cross-round AAD replay fails immediately
  assert.throws(() =>
    unsealCardOutcomesPayload({
      uid: 'uid_alice',
      roundId: 'rnd_other_round',
      sealedCipher: cipher,
      secretOverride: secret,
    })
  );
});

test('Server per-user mutex prevents concurrent double-deduction and exceeding attempt balance', async () => {
  let sharedAttempts = 2;
  let sharedRound: InternalNitroCardRound = createSixCardBatch({
    uid: 'uid_race',
    roundId: 'rnd_race_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 8500,
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  // Fire 6 concurrent reveal requests simultaneously against only 2 available attempts
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, idx) =>
      runWithUserMutex('uid_race', async () => {
        // Simulate async I/O latency
        await new Promise((r) => setTimeout(r, 5));
        const res = evaluateCardRevealTransition({
          round: sharedRound,
          uid: 'uid_race',
          cardId: `nc_rnd_race_01_${idx}`,
          revealRequestId: `req_race_${idx}`,
          remainingAttempts: sharedAttempts,
          stock: [],
          nowMillis: 1_700_000_001_000 + idx,
        });
        if (res.ok && res.attemptDeducted) {
          sharedRound = res.nextRound;
          sharedAttempts = res.nextRemainingAttempts;
        }
        return res;
      })
    )
  );

  const succeeded = results.filter((r) => r.ok);
  const rejected = results.filter((r) => !r.ok);

  assert.equal(succeeded.length, 2, 'يجب أن تنجح محاولتان فقط بقدر الرصيد الفعلي');
  assert.equal(rejected.length, 4, 'يجب رفض جميع الطلبات المتزامنة التي تتجاوز الرصيد');
  assert.equal(sharedAttempts, 0, 'لا يجوز أن ينخفض الرصيد تحت الصفر');
  assert.ok(rejected.every((r) => r.errorCode === 'NO_ATTEMPTS_REMAINING'));
});

test('buildCreateRoundWrites uses Firestore REQUEST_TIME server transforms to satisfy users updated_at == request.time rule', () => {
  const writes = buildCreateRoundWrites({
    uid: 'uid_taha_123',
    roundId: 'rnd_abc_12345678',
    roundDocId: 'uid_taha_123_rnd_abc_12345678',
    cardIdsJson: JSON.stringify(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
    sealedCipher: 'v1.aaaa.bbbb.cccc',
    nowMillis: 1_700_000_000_000,
    userUpdateTime: '2026-12-14T00:00:00.000000Z',
  });

  assert.equal(writes.length, 2);

  const roundWrite = writes[0] as {
    update: { name: string; fields: Record<string, unknown> };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
    currentDocument: { exists?: boolean };
  };
  assert.ok(roundWrite.update.name.endsWith('/nitro_card_rounds/uid_taha_123_rnd_abc_12345678'));
  assert.equal('created_at' in roundWrite.update.fields, false);
  assert.equal('updated_at' in roundWrite.update.fields, false);
  assert.deepEqual(roundWrite.updateTransforms, [
    { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);
  assert.deepEqual(roundWrite.currentDocument, { exists: false });

  const userWrite = writes[1] as {
    update: { name: string; fields: Record<string, unknown> };
    updateMask: { fieldPaths: string[] };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
    currentDocument: { updateTime?: string };
  };
  assert.ok(userWrite.update.name.endsWith('/users/uid_taha_123'));
  assert.equal('updated_at' in userWrite.update.fields, false);
  assert.deepEqual(userWrite.updateMask.fieldPaths, ['active_nitro_round_id']);
  assert.deepEqual(userWrite.updateTransforms, [
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);
  assert.deepEqual(userWrite.currentDocument, {
    updateTime: '2026-12-14T00:00:00.000000Z',
  });
});

test('buildRevealCardWrites uses REQUEST_TIME transforms for users, rounds, records, backorders, and alerts', () => {
  const winWrites = buildRevealCardWrites({
    uid: 'uid_taha_123',
    roundId: 'rnd_abc_12345678',
    roundDocId: 'uid_taha_123_rnd_abc_12345678',
    roundUpdateTime: '2026-12-14T00:00:01.000000Z',
    userUpdateTime: '2026-12-14T00:00:01.000000Z',
    cardId: 'nc_rnd_abc_0_deadbeef',
    cardIndex: 0,
    createdAtMillis: 1_700_000_000_000,
    nowMillis: 1_700_000_005_000,
    outcome: 'PENDING_STOCK',
    isWinner: true,
    prizeProfile: 'كرت 250 ريال',
    requestId: 'req_nc_rnd_abc_0_deadbeef',
    statusMessageAr: 'مبروك الفوز!',
    isNowCompleted: false,
    nextRevealedCount: 1,
    nextRevealedIds: ['nc_rnd_abc_0_deadbeef'],
    nextRemainingAttempts: 49,
    userName: 'Taha',
    userPhone: '771234567',
  });

  assert.equal(winWrites.length, 5);

  const recWrite = winWrites[0] as {
    update: { fields: Record<string, unknown> };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('revealed_at' in recWrite.update.fields, false);
  assert.deepEqual(recWrite.updateTransforms, [
    { fieldPath: 'revealed_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  const roundWrite = winWrites[1] as {
    update: { fields: Record<string, unknown> };
    updateMask: { fieldPaths: string[] };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('updated_at' in roundWrite.update.fields, false);
  assert.equal(roundWrite.updateMask.fieldPaths.includes('updated_at'), false);
  assert.deepEqual(roundWrite.updateTransforms, [
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  const userWrite = winWrites[2] as {
    update: { fields: Record<string, unknown> };
    updateMask: { fieldPaths: string[] };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('updated_at' in userWrite.update.fields, false);
  assert.deepEqual(userWrite.updateMask.fieldPaths, [
    'remaining_game_attempts',
  ]);
  assert.deepEqual(userWrite.updateTransforms, [
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  const backorderWrite = winWrites[3] as {
    update: { fields: Record<string, unknown> };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('created_at' in backorderWrite.update.fields, false);
  assert.deepEqual(backorderWrite.updateTransforms, [
    { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  const alertWrite = winWrites[4] as {
    update: { fields: Record<string, unknown> };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('created_at' in alertWrite.update.fields, false);
  assert.deepEqual(alertWrite.updateTransforms, [
    { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
  ]);
});

test('buildFulfillBackorderWrites uses REQUEST_TIME transform for delivered_at and classifyNitroCommitFailure separates 403/409/500', () => {
  const writes = buildFulfillBackorderWrites({
    cardId: 'nc_win_01',
    winnerUid: 'uid_taha_123',
    roundId: 'rnd_abc_12345678',
    prizeId: 'pz_01',
    prizeProfile: 'كرت 250 ريال',
    prizeCode: '1234567890',
    maskedCode: '1234••••90',
    fulfilledFromBackorder: true,
    awardedAtMillis: 1_700_000_000_000,
    nowMillis: 1_700_000_010_000,
    cardDoc: { exists: true, updateTime: '2026-12-14T00:00:01.000000Z' },
    backorderDoc: { exists: true, updateTime: '2026-12-14T00:00:01.000000Z' },
    alertDoc: { exists: true, updateTime: '2026-12-14T00:00:01.000000Z' },
  });

  assert.equal(writes.length, 4);
  const prizeWrite = writes[0] as {
    update: { fields: Record<string, unknown> };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };
  assert.equal('delivered_at' in prizeWrite.update.fields, false);
  assert.deepEqual(prizeWrite.updateTransforms, [
    { fieldPath: 'delivered_at', setToServerValue: 'REQUEST_TIME' },
  ]);

  const conflict = classifyNitroCommitFailure({ status: 412, operation: 'create-round' });
  assert.equal(conflict.httpStatus, 409);
  assert.equal(conflict.errorCode, 'CONCURRENT_CONFLICT');
  assert.equal(conflict.isConflict, true);

  const denied = classifyNitroCommitFailure({ status: 403, operation: 'create-round' });
  assert.equal(denied.httpStatus, 403);
  assert.equal(denied.errorCode, 'PERMISSION_DENIED');
  assert.equal(denied.isConflict, false);
  assert.equal(denied.messageAr.includes('تزامن'), false);

  const serverErr = classifyNitroCommitFailure({ status: 503, operation: 'create-round' });
  assert.equal(serverErr.httpStatus, 500);
  assert.equal(serverErr.errorCode, 'COMMIT_FAILED');
  assert.equal(serverErr.isConflict, false);
});

test('Server unsealCardOutcomesPayload cleanly decrypts direct-mode WebCrypto rounds when env secret is unset', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { sealCardOutcomesWebCrypto } = await import('../src/utils/nitroCardsCrypto');

  const cfg = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as { projectId: string };

  const batch = createSixCardBatch({
    uid: 'uid_webcrypto_sync',
    roundId: 'rnd_webcrypto_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 9500,
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  const webCryptoCipher = await sealCardOutcomesWebCrypto({
    uid: 'uid_webcrypto_sync',
    roundId: 'rnd_webcrypto_01',
    projectId: cfg.projectId,
    sealedCards: batch.sealedCards,
  });

  const prevSecret = process.env.NITRO_GAME_SIGNING_SECRET;
  delete process.env.NITRO_GAME_SIGNING_SECRET;
  try {
    const unsealed = unsealCardOutcomesPayload({
      uid: 'uid_webcrypto_sync',
      roundId: 'rnd_webcrypto_01',
      sealedCipher: webCryptoCipher,
    });
    assert.equal(unsealed.length, 6);
    assert.equal(unsealed[4].cardId, 'nc_rnd_webcrypto_01_4');
  } finally {
    if (prevSecret !== undefined) {
      process.env.NITRO_GAME_SIGNING_SECRET = prevSecret;
    }
  }
});

test('Out-of-stock WIN reveal produces PENDING_STOCK backorder + admin stock alert and firestore.rules allows get on unrevealed nitro_card_records', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const round = createSixCardBatch({
    uid: 'uid_out_of_stock',
    roundId: 'rnd_oos_01',
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => 100, // guaranteed WIN against default 25% table
    createCardId: (r, i) => `nc_${r}_${i}`,
  });

  const transition = evaluateCardRevealTransition({
    round,
    uid: 'uid_out_of_stock',
    userName: 'Taha',
    userPhone: '771234567',
    cardId: 'nc_rnd_oos_01_4',
    revealRequestId: 'rev_nc_rnd_oos_01_4',
    remainingAttempts: 50,
    stock: [], // No prize cards in stock
    nowMillis: 1_700_000_005_000,
  });

  assert.equal(transition.ok, true);
  assert.equal(transition.nextRemainingAttempts, 49);
  assert.equal(transition.cardRecord?.outcome, 'PENDING_STOCK');
  assert.equal(transition.cardRecord?.isWinner, true);
  assert.equal(transition.cardRecord?.prizeCode, null);
  assert.ok(transition.backorderCreated);
  assert.equal(transition.backorderCreated?.status, 'PENDING_STOCK');
  assert.ok(transition.adminStockOutAlert);

  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  for (const collectionName of [
    'nitro_card_records',
    'nitro_card_rounds',
    'nitro_prize_backorders',
    'user_my_prizes',
  ]) {
    const blockStart = rules.indexOf(`match /${collectionName}/`);
    assert.ok(blockStart !== -1, `Missing rules block for ${collectionName}`);
    const allowListPos = rules.indexOf('allow list:', blockStart);
    const getSection = rules.slice(blockStart, allowListPos);
    assert.ok(
      getSection.includes('resource == null'),
      `${collectionName} allow get must guard against resource == null so non-existent docs return 404 instead of 403`
    );
  }
});

test('Server sealing key fallback stays strictly in memory (no tmpdir file writes) and server.ts guards unknown /api routes with 404 JSON', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const handlerSrc = readFileSync(resolve(process.cwd(), 'server/nitroCardsHandler.ts'), 'utf8');
  assert.equal(handlerSrc.includes('tmpdir'), false, 'nitroCardsHandler must not persist secrets in tmpdir()');
  assert.equal(handlerSrc.includes('writeFileSync'), false, 'nitroCardsHandler must not write fallback secret files to disk');

  const prevSecret = process.env.NITRO_GAME_SIGNING_SECRET;
  delete process.env.NITRO_GAME_SIGNING_SECRET;
  try {
    const batch = createSixCardBatch({
      uid: 'uid_ephemeral_mem',
      roundId: 'rnd_mem_01',
      nowMillis: 1_700_000_000_000,
      nextRandomBasisPoints: () => 500,
      createCardId: (r, i) => `nc_${r}_${i}`,
    });
    const cipher = sealCardOutcomesPayload({
      uid: 'uid_ephemeral_mem',
      roundId: 'rnd_mem_01',
      sealedCards: batch.sealedCards,
    });
    const unsealed = unsealCardOutcomesPayload({
      uid: 'uid_ephemeral_mem',
      roundId: 'rnd_mem_01',
      sealedCipher: cipher,
    });
    assert.equal(unsealed.length, 6);
    assert.equal(unsealed[0].cardId, 'nc_rnd_mem_01_0');
  } finally {
    if (prevSecret !== undefined) {
      process.env.NITRO_GAME_SIGNING_SECRET = prevSecret;
    }
  }

  const serverSrc = readFileSync(resolve(process.cwd(), 'server.ts'), 'utf8');
  const api404Idx = serverSrc.indexOf("app.use('/api'");
  const spaFallbackIdx = serverSrc.indexOf("app.get('*'");
  assert.ok(api404Idx !== -1, 'server.ts must register an explicit /api 404 JSON handler');
  assert.ok(spaFallbackIdx !== -1 && api404Idx < spaFallbackIdx, '/api 404 JSON handler must run before SPA wildcard fallback');
  assert.ok(serverSrc.includes('res.status(404).json('), '/api handler must return HTTP 404 JSON');
});

test('computeNextRevealProgress always increments existing revealed_count by 1 and blocks rounds at 6', () => {
  // Even if revealed_card_ids_json drifted behind revealed_count, increment revealed_count by +1
  // so firestore.rules `incoming().revealed_count == existing().revealed_count + 1` passes.
  const drifted = computeNextRevealProgress({
    existingRevealedCount: 3,
    existingRevealedIds: ['c0', 'c1'],
    cardId: 'c3',
  });
  assert.equal(drifted.canReveal, true);
  assert.equal(drifted.nextRevealedCount, 4);
  assert.deepEqual(drifted.nextRevealedIds, ['c0', 'c1', 'c3']);
  assert.equal(drifted.isNowCompleted, false);

  const finalCard = computeNextRevealProgress({
    existingRevealedCount: 5,
    existingRevealedIds: ['c0', 'c1', 'c2', 'c3', 'c4'],
    cardId: 'c5',
  });
  assert.equal(finalCard.canReveal, true);
  assert.equal(finalCard.nextRevealedCount, 6);
  assert.equal(finalCard.isNowCompleted, true);

  const alreadyFull = computeNextRevealProgress({
    existingRevealedCount: 6,
    existingRevealedIds: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'],
    cardId: 'c_extra',
  });
  assert.equal(alreadyFull.canReveal, false);
  assert.equal(alreadyFull.nextRevealedCount, 6);
  assert.equal(alreadyFull.isNowCompleted, true);
});

test('buildCreateRound403Diag emits compact non-PII NCR codes for user/round rule denials', () => {
  const userDenied = buildCreateRound403Diag({
    uid: 'uid_alice_1234',
    roundId: 'rnd_abc_12345678',
    roundDocId: 'uid_alice_1234_rnd_abc_12345678',
    cardIdsJson: JSON.stringify(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
    sealedCipher: 'v1.aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccc',
    nowMillis: 1_700_000_000_000,
    userData: {
      uid: 'uid_alice_1234',
      full_name: 'Secret Name',
      email: 'alice@example.com',
      phone: '771234567',
      role: 'user',
      is_deleted: false,
      remaining_game_attempts: 5,
      last_card_grant_id: 'BAD_GRANT',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    userRawFieldTypes: { remaining_game_attempts: 'integerValue' },
    isAdminCaller: false,
    userProbeStatus: 403,
  });

  assert.equal(userDenied.diagCode, 'NCR-U:uGrt');
  assert.deepEqual(userDenied.diagFlags, ['uGrt']);
  assert.equal(userDenied.rawDiag.includes('Secret Name'), false);
  assert.equal(userDenied.rawDiag.includes('alice@example.com'), false);
  assert.equal(userDenied.rawDiag.includes('771234567'), false);

  const roundDenied = buildCreateRound403Diag({
    uid: 'uid_alice_1234',
    roundId: 'rnd_abc_12345678',
    roundDocId: 'uid_alice_1234_rnd_abc_12345678',
    cardIdsJson: JSON.stringify(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
    sealedCipher: 'v1.aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccc',
    nowMillis: 1_700_000_000_000,
    userData: {
      uid: 'uid_alice_1234',
      full_name: 'Alice',
      email: 'alice@example.com',
      phone: '771234567',
      role: 'user',
      is_deleted: false,
      remaining_game_attempts: 5,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    isAdminCaller: false,
    userProbeStatus: 412,
  });

  assert.equal(roundDenied.diagCode, 'NCR-R');
  assert.deepEqual(roundDenied.diagFlags, []);
});

test('buildRevealCardWrites claims game_prize_pool and delivers user_my_prizes on WIN without creating backorder or stock alert', () => {
  const writes = buildRevealCardWrites({
    uid: 'uid_alice_1234',
    roundId: 'rnd_win_123456',
    roundDocId: 'uid_alice_1234_rnd_win_123456',
    roundUpdateTime: '2026-12-29T10:00:00Z',
    userUpdateTime: '2026-12-29T10:00:00Z',
    cardId: 'nc_rnd_win_123456_0_abcd',
    cardIndex: 0,
    createdAtMillis: 1_700_000_000_000,
    nowMillis: 1_700_000_005_000,
    outcome: 'WIN',
    isWinner: true,
    prizeProfile: 'كرت 200 ريال',
    requestId: 'rev_nc_rnd_win_123456_0_abcd',
    statusMessageAr: 'مبروك! ربحت كرت هدية.',
    isNowCompleted: false,
    nextRevealedCount: 1,
    nextRevealedIds: ['nc_rnd_win_123456_0_abcd'],
    nextRemainingAttempts: 4,
    userName: 'Alice',
    userPhone: '771234567',
    claimedPrize: {
      id: 'pool_code_01',
      code: 'NITRO-WIN-9988',
      maskedCode: 'NI****88',
      prizeProfile: 'كرت 200 ريال',
      updateTime: '2026-12-29T09:59:00Z',
    },
  });

  assert.equal(writes.length, 5);
  const paths = writes.map((w) => ((w.update as { name: string }).name));
  assert.ok(paths[0].endsWith('/nitro_card_records/nc_rnd_win_123456_0_abcd'));
  assert.ok(paths[1].endsWith('/nitro_card_rounds/uid_alice_1234_rnd_win_123456'));
  assert.ok(paths[2].endsWith('/users/uid_alice_1234'));
  assert.ok(paths[3].endsWith('/game_prize_pool/pool_code_01'));
  assert.ok(paths[4].endsWith('/user_my_prizes/nc_rnd_win_123456_0_abcd'));
  assert.equal(paths.some((p) => p.includes('/nitro_prize_backorders/')), false);
  assert.equal(paths.some((p) => p.includes('/admin_alerts/')), false);

  const cardFields = (writes[0].update as { fields: Record<string, { stringValue?: string }> }).fields;
  assert.equal(cardFields.outcome.stringValue, 'WIN');
  assert.equal(cardFields.prize_id.stringValue, 'pool_code_01');
  assert.equal(cardFields.prize_code.stringValue, 'NITRO-WIN-9988');

  const poolFields = (writes[3].update as { fields: Record<string, { stringValue?: string }> }).fields;
  assert.equal(poolFields.status.stringValue, 'REWARDED');
  assert.equal(poolFields.assigned_to_uid.stringValue, 'uid_alice_1234');

  const deliveryFields = (writes[4].update as { fields: Record<string, { stringValue?: string }> }).fields;
  assert.equal(deliveryFields.source_game.stringValue, 'NITRO_CARDS');
  assert.equal(deliveryFields.status.stringValue, 'DELIVERED');
  assert.equal(deliveryFields.prize_code.stringValue, 'NITRO-WIN-9988');
});
