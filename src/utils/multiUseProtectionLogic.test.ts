import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiUseIncidentRecord,
  buildSupportInboxNotice,
  computeDeterministicVoucherHashHex16,
  findActiveMultiUseIntrusion,
  findMatchingActiveBlock,
  normalizeVoucherCodeForGuard,
} from './multiUseProtectionLogic';
import type {
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../types/nitroFeatures';

test('normalizeVoucherCodeForGuard converts Arabic numerals, removes spaces, and produces 16-hex deterministic hash', () => {
  const norm = normalizeVoucherCodeForGuard(' ١٢٣٤ ٥٦٧٨ ab ');
  assert.equal(norm, '12345678AB');
  const h1 = computeDeterministicVoucherHashHex16(norm);
  const h2 = computeDeterministicVoucherHashHex16('12345678ab');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{16}$/);
});

test('findActiveMultiUseIntrusion detects another user or another device on owner voucher while ignoring handled sessions', () => {
  const guard: VoucherGuardRecord = {
    voucherHash: 'abcd1234abcd1234',
    maskedCode: '•••• 5678',
    ownerUid: 'owner_1',
    ownerName: 'أحمد صالح',
    firstClaimedAtMillis: 1000,
    updatedAtMillis: 5000,
    activeSessionId: 'sess_2',
    activeActorUid: 'intruder_2',
    activeActorName: 'محمد علي',
  };

  const sessions: VoucherGuardSessionRecord[] = [
    {
      sessionId: 'sess_1',
      voucherHash: guard.voucherHash,
      actorUid: 'owner_1',
      actorName: 'أحمد صالح',
      deviceId: 'dev_owner',
      status: 'ACTIVE',
      startedAtMillis: 1000,
      lastSeenAtMillis: 4000,
      endedAtMillis: null,
      kickedByUid: null,
      kickedByName: null,
    },
    {
      sessionId: 'sess_2',
      voucherHash: guard.voucherHash,
      actorUid: 'intruder_2',
      actorName: 'محمد علي',
      deviceId: 'dev_other',
      status: 'ACTIVE',
      startedAtMillis: 4500,
      lastSeenAtMillis: 5000,
      endedAtMillis: null,
      kickedByUid: null,
      kickedByName: null,
    },
  ];

  const found = findActiveMultiUseIntrusion({
    guard,
    sessions,
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner',
  });
  assert.ok(found);
  assert.equal(found.sessionId, 'sess_2');
  assert.equal(found.actorName, 'محمد علي');

  const ignored = findActiveMultiUseIntrusion({
    guard,
    sessions,
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner',
    handledSessionIds: new Set(['sess_2']),
  });
  assert.equal(ignored, null);

  // Even if sessions subcollection has not synced yet, guard metadata still triggers intrusion alert
  const guardFallback = findActiveMultiUseIntrusion({
    guard,
    sessions: [],
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner',
  });
  assert.ok(guardFallback);
  assert.equal(guardFallback.sessionId, 'sess_2');
  assert.equal(guardFallback.actorUid, 'intruder_2');
  assert.equal(guardFallback.actorName, 'محمد علي');
});

test('findActiveMultiUseIntrusion with excludeOwnerAccount ignores same-owner account even on another device', () => {
  const ownerOnlyGuard: VoucherGuardRecord = {
    voucherHash: 'eeee1234eeee1234',
    maskedCode: '•••• 1234',
    ownerUid: 'owner_1',
    ownerName: 'أحمد صالح',
    firstClaimedAtMillis: 1000,
    updatedAtMillis: 6000,
    activeSessionId: 'sess_owner_dev2',
    activeActorUid: 'owner_1',
    activeActorName: 'أحمد صالح',
  };

  const ownerDev2Session: VoucherGuardSessionRecord = {
    sessionId: 'sess_owner_dev2',
    voucherHash: ownerOnlyGuard.voucherHash,
    actorUid: 'owner_1',
    actorName: 'أحمد صالح',
    deviceId: 'dev_owner_second',
    status: 'ACTIVE',
    startedAtMillis: 5000,
    lastSeenAtMillis: 6000,
    endedAtMillis: null,
    kickedByUid: null,
    kickedByName: null,
  };

  // Without excludeOwnerAccount, a second device for the owner is still detected
  const defaultFound = findActiveMultiUseIntrusion({
    guard: ownerOnlyGuard,
    sessions: [ownerDev2Session],
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner_primary',
  });
  assert.ok(defaultFound);

  // With excludeOwnerAccount: true, same-owner sessions and guard metadata are ignored
  const excludedFromSessions = findActiveMultiUseIntrusion({
    guard: ownerOnlyGuard,
    sessions: [ownerDev2Session],
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner_primary',
    excludeOwnerAccount: true,
  });
  assert.equal(excludedFromSessions, null);

  const excludedFromGuardFallback = findActiveMultiUseIntrusion({
    guard: ownerOnlyGuard,
    sessions: [],
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner_primary',
    excludeOwnerAccount: true,
  });
  assert.equal(excludedFromGuardFallback, null);

  // Another user's session must still be detected when excludeOwnerAccount: true
  const otherUserSession: VoucherGuardSessionRecord = {
    sessionId: 'sess_other',
    voucherHash: ownerOnlyGuard.voucherHash,
    actorUid: 'intruder_9',
    actorName: 'سالم',
    deviceId: 'dev_other_9',
    status: 'ACTIVE',
    startedAtMillis: 7000,
    lastSeenAtMillis: 7500,
    endedAtMillis: null,
    kickedByUid: null,
    kickedByName: null,
  };
  const foundOther = findActiveMultiUseIntrusion({
    guard: ownerOnlyGuard,
    sessions: [ownerDev2Session, otherUserSession],
    ownerUid: 'owner_1',
    ownerDeviceId: 'dev_owner_primary',
    excludeOwnerAccount: true,
  });
  assert.ok(foundOther);
  assert.equal(foundOther.sessionId, 'sess_other');
  assert.equal(foundOther.actorUid, 'intruder_9');
});

test('findMatchingActiveBlock matches active block by uid or deviceId and ignores inactive blocks', () => {
  const blocks: VoucherGuardBlockRecord[] = [
    {
      id: 'blk_1',
      voucherHash: 'abcd1234abcd1234',
      maskedCode: '•••• 5678',
      blockedActorUid: 'intruder_2',
      blockedActorName: 'محمد علي',
      blockedDeviceId: 'dev_other',
      blockedByUid: 'owner_1',
      blockedByName: 'أحمد صالح',
      isActive: true,
      createdAtMillis: 2000,
      unblockedAtMillis: null,
    },
    {
      id: 'blk_2',
      voucherHash: 'abcd1234abcd1234',
      maskedCode: '•••• 5678',
      blockedActorUid: 'former_3',
      blockedActorName: 'سعيد',
      blockedDeviceId: 'dev_3',
      blockedByUid: 'owner_1',
      blockedByName: 'أحمد صالح',
      isActive: false,
      createdAtMillis: 1000,
      unblockedAtMillis: 3000,
    },
  ];

  assert.equal(
    findMatchingActiveBlock({
      blocks,
      voucherHash: 'ABCD1234ABCD1234',
      actorUid: 'intruder_2',
      deviceId: 'dev_new',
    })?.id,
    'blk_1'
  );
  assert.equal(
    findMatchingActiveBlock({
      blocks,
      voucherHash: 'abcd1234abcd1234',
      actorUid: 'different_uid',
      deviceId: 'dev_other',
    })?.id,
    'blk_1'
  );
  assert.equal(
    findMatchingActiveBlock({
      blocks,
      voucherHash: 'abcd1234abcd1234',
      actorUid: 'former_3',
      deviceId: 'dev_3',
    }),
    null
  );

  // Same-account multi-device block must block only the other device, not the owner's primary device
  const sameAccountBlocks: VoucherGuardBlockRecord[] = [
    {
      id: 'blk_self_dev2',
      voucherHash: 'abcd1234abcd1234',
      maskedCode: '•••• 5678',
      blockedActorUid: 'owner_1',
      blockedActorName: 'أحمد صالح',
      blockedDeviceId: 'dev_second_phone',
      blockedByUid: 'owner_1',
      blockedByName: 'أحمد صالح',
      isActive: true,
      createdAtMillis: 2500,
      unblockedAtMillis: null,
    },
  ];
  assert.equal(
    findMatchingActiveBlock({
      blocks: sameAccountBlocks,
      voucherHash: 'abcd1234abcd1234',
      actorUid: 'owner_1',
      deviceId: 'dev_owner_primary',
    }),
    null
  );
  assert.equal(
    findMatchingActiveBlock({
      blocks: sameAccountBlocks,
      voucherHash: 'abcd1234abcd1234',
      actorUid: 'owner_1',
      deviceId: 'dev_second_phone',
    })?.id,
    'blk_self_dev2'
  );
});

test('buildSupportInboxNotice & buildMultiUseIncidentRecord produce exact Arabic messages and percentage shares', () => {
  const kickNotice = buildSupportInboxNotice({
    kind: 'MULTI_USE_KICKED',
    recipientUid: 'u2',
    ownerUid: 'u1',
    ownerName: 'خالد',
    voucherHash: 'abcd1234abcd1234',
    voucherCode: '99887766',
    nowMillis: 5000,
  });
  assert.ok(kickNotice.bodyAr.includes('تم تسجيل خروجك من استخدام هذه البطاقة'));
  assert.ok(kickNotice.bodyAr.includes('خالد'));

  const blockNotice = buildSupportInboxNotice({
    kind: 'MULTI_USE_BLOCKED',
    recipientUid: 'u2',
    ownerUid: 'u1',
    ownerName: 'خالد',
    voucherHash: 'abcd1234abcd1234',
    voucherCode: '99887766',
    nowMillis: 5000,
  });
  assert.ok(blockNotice.bodyAr.includes('تم حظرك من استخدام هذه البطاقة'));
  assert.ok(blockNotice.bodyAr.includes('لا يمكنك إعادة استخدامها'));

  const deniedNotice = buildSupportInboxNotice({
    kind: 'MULTI_USE_BLOCK_DENIED',
    recipientUid: 'u2',
    ownerUid: 'u1',
    ownerName: 'خالد',
    voucherHash: 'abcd1234abcd1234',
    voucherCode: '99887766',
    nowMillis: 5000,
  });
  assert.ok(deniedNotice.bodyAr.includes('تم رفض تسجيل الدخول لأن المستخدم خالد قام بحظرك'));

  const incident = buildMultiUseIncidentRecord({
    voucherCode: '99887766',
    voucherHash: 'abcd1234abcd1234',
    guard: {
      voucherHash: 'abcd1234abcd1234',
      maskedCode: '•••• 7766',
      ownerUid: 'u1',
      ownerName: 'خالد',
      firstClaimedAtMillis: 1000,
      updatedAtMillis: 2000,
      activeSessionId: 's2',
      activeActorUid: 'u2',
      activeActorName: 'طارق',
    },
    intrudingSession: {
      sessionId: 's2',
      voucherHash: 'abcd1234abcd1234',
      actorUid: 'u2',
      actorName: 'طارق',
      deviceId: 'dev_2',
      status: 'ACTIVE',
      startedAtMillis: 2000,
      lastSeenAtMillis: 3000,
      endedAtMillis: null,
      kickedByUid: null,
      kickedByName: null,
    },
    actionTaken: 'DISMISSED',
    ownerBytesUsed: 750,
    otherBytesUsed: 250,
    nowMillis: 4000,
  });
  assert.equal(incident.ownerPercent, 75);
  assert.equal(incident.otherPercent, 25);
  assert.equal(incident.actionTaken, 'DISMISSED');
  assert.equal(incident.isRead, false);
});
