import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOldest25PercentCleanupPlan,
  compactRelayPayloadJson,
  computeDbCapEvaluation,
  estimateJsonUtf8Bytes,
  getSyncLifecycleMeta,
  LOCAL_DB_MAX_BYTES,
  MAX_RELAY_PAYLOAD_BYTES,
  RESET_CONFIRMATION_PHRASE,
  shouldAcceptIncomingRelayEvent,
  validateResetConfirmation,
  verifyLegacyMigrationIntegrity,
} from './hybridSyncLogic';

test('getSyncLifecycleMeta returns all 7 explicit Arabic states cleanly', () => {
  const states = [
    'LOCAL_SAVED',
    'SENDING',
    'SENT_TO_FIRESTORE',
    'RECEIVED_BY_TARGET',
    'SAVED_LOCALLY_AT_TARGET',
    'SYNCED',
    'FAILED',
  ] as const;

  const labels = states.map((s) => getSyncLifecycleMeta(s).labelAr);
  assert.deepEqual(labels, [
    'محفوظ محلياً',
    'جارٍ الإرسال',
    'تم الإرسال إلى Firestore',
    'وصل إلى الجهاز المستقبِل',
    'تم حفظه محلياً لدى المستقبِل',
    'تمت المزامنة',
    'فشلت المزامنة',
  ]);
});

test('computeDbCapEvaluation enforces strict 900 MB threshold and 25% cleanup target', () => {
  assert.equal(LOCAL_DB_MAX_BYTES, 900 * 1024 * 1024);

  const healthy = computeDbCapEvaluation(200 * 1024 * 1024);
  assert.equal(healthy.nearLimit, false);
  assert.equal(healthy.overLimit, false);

  const near = computeDbCapEvaluation(800 * 1024 * 1024);
  assert.equal(near.nearLimit, true);
  assert.equal(near.overLimit, false);

  const over = computeDbCapEvaluation(920 * 1024 * 1024);
  assert.equal(over.nearLimit, true);
  assert.equal(over.overLimit, true);
  assert.equal(over.cleanupTargetBytes, Math.ceil(920 * 1024 * 1024 * 0.25));
});

test('buildOldest25PercentCleanupPlan deletes oldest eligible usage/vouchers, preserves active vouchers & aggregates totals', () => {
  const dailyUsage = [
    { id: '2026-01-01__111', date: '2026-01-01', voucherCode: '111', bytesUsed: 5000, secondsUsed: 60 },
    { id: '2026-01-02__111', date: '2026-01-02', voucherCode: '111', bytesUsed: 6000, secondsUsed: 70 },
    { id: '2026-01-03__222', date: '2026-01-03', voucherCode: '222', bytesUsed: 7000, secondsUsed: 80 },
    { id: '2026-01-04__333', date: '2026-01-04', voucherCode: '333', bytesUsed: 8000, secondsUsed: 90 },
  ];
  const usedVouchers = [
    {
      id: '111',
      voucherCode: '111',
      maskedCode: '1**1',
      packageName: 'P1',
      speedProfile: '4M',
      status: 'EXHAUSTED' as const,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 1500,
      totalBytesUsed: 11000,
      downloadBytesUsed: 9000,
      uploadBytesUsed: 2000,
      remainBytes: 0,
      sessionsCount: 1,
    },
    {
      id: '999',
      voucherCode: '999',
      maskedCode: '9**9',
      packageName: 'P2',
      speedProfile: '8M',
      status: 'ACTIVE' as const,
      firstLoginAtMillis: 500,
      lastUsedAtMillis: 500,
      totalBytesUsed: 1000,
      downloadBytesUsed: 800,
      uploadBytesUsed: 200,
      remainBytes: 1024000,
      sessionsCount: 1,
    },
  ];
  const voucherSessions = [
    {
      sessionId: 'sess_old',
      voucherCode: '111',
      speedProfile: '4M',
      loginAtMillis: 900,
      endedAtMillis: 1200,
      bytesUsed: 11000,
      downloadBytes: 9000,
      uploadBytes: 2000,
      durationSeconds: 60,
    },
    {
      sessionId: 'sess_active',
      voucherCode: '999',
      speedProfile: '8M',
      loginAtMillis: 400,
      endedAtMillis: null,
      bytesUsed: 1000,
      downloadBytes: 800,
      uploadBytes: 200,
      durationSeconds: 10,
    },
  ];

  const plan = buildOldest25PercentCleanupPlan({
    totalDbBytes: 1200,
    activeVoucherCode: '999',
    dailyUsage,
    usedVouchers,
    voucherSessions,
    nowMillis: 50000,
  });

  // Active voucher & active session must NEVER be selected
  assert.equal(plan.usedVoucherIdsToDelete.includes('999'), false);
  assert.equal(plan.sessionIdsToDelete.includes('sess_active'), false);
  assert.ok(plan.deletedRecordsCount >= 1);
  assert.ok(plan.estimatedFreedBytes >= 300);
  assert.ok(plan.aggregatedSummary !== null);
});

test('shouldAcceptIncomingRelayEvent enforces idempotency, resetEpoch barrier, and expiry', () => {
  const now = 10_000;
  const dup = shouldAcceptIncomingRelayEvent({
    event: { eventId: 'evt_1', resetEpoch: 2, expiresAtMillis: 20_000 },
    activeResetEpoch: 2,
    processedEventIds: new Set(['evt_1']),
    nowMillis: now,
  });
  assert.deepEqual(dup, { accept: false, reason: 'duplicate' });

  const stale = shouldAcceptIncomingRelayEvent({
    event: { eventId: 'evt_2', resetEpoch: 1, expiresAtMillis: 20_000 },
    activeResetEpoch: 2,
    processedEventIds: new Set(),
    nowMillis: now,
  });
  assert.deepEqual(stale, { accept: false, reason: 'stale_epoch' });

  const expired = shouldAcceptIncomingRelayEvent({
    event: { eventId: 'evt_3', resetEpoch: 2, expiresAtMillis: 9_000 },
    activeResetEpoch: 2,
    processedEventIds: new Set(),
    nowMillis: now,
  });
  assert.deepEqual(expired, { accept: false, reason: 'expired' });

  const valid = shouldAcceptIncomingRelayEvent({
    event: { eventId: 'evt_4', resetEpoch: 2, expiresAtMillis: 20_000 },
    activeResetEpoch: 2,
    processedEventIds: new Set(),
    nowMillis: now,
  });
  assert.deepEqual(valid, { accept: true });
});

test('validateResetConfirmation and verifyLegacyMigrationIntegrity enforce strict safety guards', () => {
  assert.equal(
    validateResetConfirmation({
      typedPhrase: 'wrong',
      reauthVerified: true,
      warningAcknowledged: true,
    }).valid,
    false
  );
  assert.equal(
    validateResetConfirmation({
      typedPhrase: RESET_CONFIRMATION_PHRASE,
      reauthVerified: false,
      warningAcknowledged: true,
    }).valid,
    false
  );
  assert.equal(
    validateResetConfirmation({
      typedPhrase: RESET_CONFIRMATION_PHRASE,
      reauthVerified: true,
      warningAcknowledged: true,
    }).valid,
    true
  );

  const okMig = verifyLegacyMigrationIntegrity(
    { users: 5, dailyUsage: 10, vouchers: 3, gameWinners: 2, chatThreads: 2, chatMessages: 6 },
    { users: 5, dailyUsage: 10, vouchers: 3, gameWinners: 2, chatThreads: 2, chatMessages: 6 }
  );
  assert.equal(okMig.matched, true);

  const badMig = verifyLegacyMigrationIntegrity(
    { users: 5, dailyUsage: 10, vouchers: 3, gameWinners: 2, chatThreads: 2, chatMessages: 6 },
    { users: 4, dailyUsage: 10, vouchers: 3, gameWinners: 2, chatThreads: 2, chatMessages: 6 }
  );
  assert.equal(badMig.matched, false);
});

test('compactRelayPayloadJson strips secrets and preserves valid JSON strictly within maxBytes', () => {
  const sanitized = compactRelayPayloadJson({
    uid: 'cust_101',
    password: 'secret-password',
    encryptedCode: 'enc-123',
    codeEncrypted: 'enc-456',
    freeVoucher: 'FREE-9999',
    avatarData: 'data:image/png;base64,' + 'A'.repeat(40_000),
    dailyRecords: Array.from({ length: 40 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      bytesUsed: 1024 * (i + 1),
      notes: 'X'.repeat(500),
    })),
  });

  assert.ok(estimateJsonUtf8Bytes(sanitized) <= MAX_RELAY_PAYLOAD_BYTES);
  const parsed = JSON.parse(sanitized) as Record<string, unknown>;
  assert.equal(parsed.uid, 'cust_101');
  assert.equal('password' in parsed, false);
  assert.equal('encryptedCode' in parsed, false);
  assert.equal('codeEncrypted' in parsed, false);
  assert.equal('freeVoucher' in parsed, false);
  assert.equal(parsed._truncated, true);

  const keptFree = JSON.parse(
    compactRelayPayloadJson(
      { winId: 'w_1', freeVoucher: 'WIN-7788', password: 'drop' },
      { keepFreeVoucher: true }
    )
  ) as Record<string, unknown>;
  assert.equal(keptFree.freeVoucher, 'WIN-7788');
  assert.equal('password' in keptFree, false);
});


