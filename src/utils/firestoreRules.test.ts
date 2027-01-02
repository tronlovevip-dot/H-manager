import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rulesContent = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

test('firestore.rules contains zero hardcoded email backdoors and enforces MT claims or /admins doc', () => {
  assert.equal(rulesContent.includes('tronlovevip@gmail.com'), false);
  assert.ok(rulesContent.includes("'admin' in request.auth.token && request.auth.token.admin == true"));
  assert.ok(rulesContent.includes("'role' in request.auth.token && request.auth.token.role == 'admin'"));
  assert.ok(rulesContent.includes("exists(/databases/$(database)/documents/admins/$(request.auth.uid))"));
  assert.ok(rulesContent.includes('isEmailVerified()'));
  assert.ok(rulesContent.includes('isVerifiedMtOperatorEmail()'));
  assert.ok(rulesContent.includes("incoming().tag == 'MT'"));
});

test('firestore.rules enforces strict support chat isolation, user list privacy, and partitioned updates', () => {
  assert.ok(rulesContent.includes('match /chats/{userId}'));
  assert.ok(rulesContent.includes('allow list: if isAdmin();'));
  assert.ok(!rulesContent.includes('request.query.limit <= 1)'));
  assert.ok(rulesContent.includes('(data.sender_id == userId && data.is_admin == false)'));
  assert.ok(rulesContent.includes("'full_name'"));
  assert.ok(rulesContent.includes("'phone'"));
  assert.ok(rulesContent.includes("'avatar_data'"));
  assert.ok(rulesContent.includes("'last_reward_claim_id'"));
  assert.ok(rulesContent.includes('isValidAdRewardUserAttemptsUpdate(userId)'));
  assert.ok(rulesContent.includes('getAfter(/databases/$(database)/documents/ad_reward_claims/$(claimId))'));
  assert.ok(rulesContent.includes('match /uniqueness_index/{indexId}'));
  assert.ok(rulesContent.includes('isValidUniquenessIndex(incoming(), indexId)'));
  assert.ok(rulesContent.includes("'avatar_data' in data"));
  assert.ok(
    rulesContent.includes('data.avatar_data.size() <= 12000') ||
      rulesContent.includes('isMaxStr(data.avatar_data, 12000)'),
  );
  assert.ok(rulesContent.includes('match /admins/{adminId}'));
  assert.ok(rulesContent.includes('isValidAdminRecord(incoming())'));
});

test('firestore.rules enforces sync_relay isolation, immutable payloads, ACK-only updates, and sync_meta epoch guard', () => {
  assert.ok(rulesContent.includes('match /sync_relay/{eventId}'));
  assert.ok(rulesContent.includes('isValidSyncRelayEvent(incoming(), eventId)'));
  assert.ok(rulesContent.includes("incoming().recipientUid == 'MT_ADMIN'"));
  assert.ok(rulesContent.includes('incoming().payload == existing().payload'));
  assert.ok(rulesContent.includes("incoming().deliveryStatus in ['RECEIVED_BY_TARGET', 'ACK_SAVED']"));
  assert.ok(rulesContent.includes("existing().deliveryStatus == 'ACK_SAVED'"));
  assert.ok(rulesContent.includes('match /sync_meta/{metaId}'));
  assert.ok(rulesContent.includes("metaId == 'reset_epoch'"));
  assert.ok(rulesContent.includes('allow list: if false;'));
});

test('firestore.rules enforces strict ad governance, non-binary metadata, stats caps, and immutable single-claim rewards', () => {
  assert.ok(rulesContent.includes('match /ads/{adId}'));
  assert.ok(rulesContent.includes('isValidAdCampaign(incoming(), adId)'));
  assert.ok(rulesContent.includes("!data.media_url.matches('^data:.*')"));
  assert.ok(rulesContent.includes("data.ad_type == 'IMAGE'"));
  assert.ok(rulesContent.includes("data.media_url.matches('^data:image/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$')"));
  assert.ok(rulesContent.includes('existing().is_enabled == true'));
  assert.ok(rulesContent.includes('existing().is_archived == false'));
  assert.ok(rulesContent.includes('match /ad_daily_stats/{statId}'));
  assert.ok(rulesContent.includes('isValidAdDailyStat(incoming(), statId)'));
  assert.ok(rulesContent.includes('match /ad_reward_claims/{claimId}'));
  assert.ok(rulesContent.includes('isValidAdRewardClaim(incoming(), claimId)'));
  assert.ok(rulesContent.includes('isValidMandatoryClaimAgainstAd(incoming())'));
  assert.ok(rulesContent.includes("ad.requirement_mode == 'MANDATORY'"));
  assert.ok(rulesContent.includes('allow update, delete: if false;'));
  assert.ok(rulesContent.includes('max_daily_claims_per_user'));
  assert.ok(rulesContent.includes('effectiveAdDailyCap(ad)'));
  assert.ok(rulesContent.includes('match /ad_reward_daily_caps/{capId}'));
  assert.ok(rulesContent.includes('isValidAdRewardDailyCap(incoming(), capId)'));
  assert.ok(rulesContent.includes('incoming().claims_count == existing().claims_count + 1'));
  assert.ok(rulesContent.includes('serverUtcYmd()'));
  assert.ok(rulesContent.includes('serverAdenYmd()'));
  assert.ok(rulesContent.includes("duration.value(3, 'h')"));
  assert.ok(rulesContent.includes('match /ad_watch_sessions/{sessionDocId}'));
  assert.ok(rulesContent.includes('isValidAdWatchSession(incoming(), sessionDocId)'));
  assert.ok(rulesContent.includes('isValidVoucherHashHex(data.voucher_hash)'));
});

test('firestore.rules enforces wheel_governance & portal_content admin-only writes and atomic wheel_spins / card_first_login_grants updates', () => {
  assert.ok(rulesContent.includes("'last_wheel_spin_id'"));
  assert.ok(rulesContent.includes("'last_card_grant_id'"));
  assert.ok(rulesContent.includes('isValidWheelSpinUserUpdate(userId)'));
  assert.ok(rulesContent.includes('isValidCardGrantUserAttemptsUpdate(userId)'));
  assert.ok(rulesContent.includes('match /app_settings/{settingId}'));
  assert.ok(rulesContent.includes("settingId == 'wheel_governance'"));
  assert.ok(rulesContent.includes('isValidWheelGovernanceDoc(incoming(), settingId)'));
  assert.ok(rulesContent.includes("settingId == 'portal_content'"));
  assert.ok(rulesContent.includes('isValidPortalContentDoc(incoming(), settingId)'));
  assert.ok(rulesContent.includes('match /wheel_spins/{spinDocId}'));
  assert.ok(rulesContent.includes('match /card_first_login_grants/{voucherHash}'));
  assert.ok(rulesContent.includes('match /admin_preferences/{adminId}'));
  assert.ok(rulesContent.includes('isValidAdminPreferencesDoc(incoming(), adminId)'));
  assert.ok(rulesContent.includes('data.pinned_sections.size() <= 3'));
});

test('firestore.rules enforces Gift Box (/user_my_prizes) uid isolation, non-destructive soft delete, and bans hard delete', () => {
  assert.ok(rulesContent.includes('match /user_my_prizes/{prizeDeliveryId}'));
  assert.ok(rulesContent.includes("'hidden_by_customer'"));
  assert.ok(rulesContent.includes("'hidden_at_millis'"));
  assert.ok(rulesContent.includes('incoming().hidden_by_customer == true'));
  assert.ok(rulesContent.includes('existing().uid == request.auth.uid'));
});

test('firestore.rules enforces Customer Wi-Fi Devices (/users/{userId}/wifi_devices/{deviceId}) strict owner & admin isolation and Admin-only device locations index', () => {
  assert.ok(rulesContent.includes('isValidCustomerWifiDevice(data, userId, deviceId)'));
  assert.ok(rulesContent.includes('isValidOptionalGeoPair(data)'));
  assert.ok(rulesContent.includes('isValidOptionalGeoAccuracy(data)'));
  assert.ok(rulesContent.includes('match /wifi_devices/{deviceId}'));
  assert.ok(rulesContent.includes('incoming().network_key == existing().network_key'));
  assert.ok(rulesContent.includes('incoming().connection_count >= existing().connection_count'));
  assert.ok(rulesContent.includes('isValidId(userId) && isSignedIn() && (isOwner(userId) || isAdmin())'));
  assert.ok(rulesContent.includes('match /admin_cache/{cacheId}'));
  assert.ok(rulesContent.includes('isValidAdminWifiDevicesIndex(incoming(), cacheId)'));
  assert.ok(rulesContent.includes('isValidAggregatedWifiDeviceDoc(incoming(), deviceId)'));
  assert.ok(rulesContent.includes('allow get, list: if isAdmin();'));
});

test('firestore.rules enforces Customer App Usage Inbox (/users/{userId}/app_usage_inbox/{docId}) fetch-and-purge isolation', () => {
  assert.ok(rulesContent.includes('isValidAppUsageEntry(item)'));
  assert.ok(rulesContent.includes('isValidCustomerAppUsageSnapshot(data, userId)'));
  assert.ok(rulesContent.includes('isValidCustomerAppUsagePullRequest(data, userId)'));
  assert.ok(rulesContent.includes('match /app_usage_inbox/{docId}'));
  assert.ok(rulesContent.includes("docId == 'latest_snapshot'"));
  assert.ok(rulesContent.includes("docId == 'pull_request'"));
  assert.ok(rulesContent.includes('data.today_apps.size() <= 15'));
  assert.ok(rulesContent.includes('data.week_apps.size() <= 15'));
  assert.ok(rulesContent.includes("(docId == 'latest_snapshot' && isAdmin())"));
});

test('firestore.rules enforces Multi-Use Voucher Protection and NITRO SUPPORT inbox strict owner/actor isolation', () => {
  assert.ok(rulesContent.includes('match /voucher_guards/{voucherHash}'));
  assert.ok(rulesContent.includes('isValidVoucherGuardDoc(incoming(), voucherHash)'));
  assert.ok(rulesContent.includes('match /sessions/{sessionId}'));
  assert.ok(rulesContent.includes('isValidVoucherGuardSessionDoc(incoming(), voucherHash, sessionId)'));
  assert.ok(rulesContent.includes('existing().actor_uid != request.auth.uid'));
  assert.ok(rulesContent.includes('match /blocks/{blockId}'));
  assert.ok(rulesContent.includes('isValidVoucherGuardBlockDoc(incoming(), voucherHash, blockId)'));
  assert.ok(rulesContent.includes('incoming().blocked_actor_uid != request.auth.uid'));
  assert.ok(rulesContent.includes('match /usages/{actorUid}'));
  assert.ok(rulesContent.includes('isValidVoucherGuardUsageDoc(incoming(), voucherHash, actorUid)'));
  assert.ok(rulesContent.includes('match /support_inbox/{noticeId}'));
  assert.ok(rulesContent.includes('isVoucherGuardOwner(incoming().voucher_hash)'));
  assert.ok(rulesContent.includes("incoming().kind in ['MULTI_USE_KICKED', 'MULTI_USE_BLOCKED']"));
  assert.ok(rulesContent.includes("incoming().kind == 'MULTI_USE_BLOCK_DENIED'"));
});

test('firestore.rules guards every users/{userId} atomic update helper with affectedKeys checks before eager let bindings', () => {
  const guardedHelpers = [
    { key: 'last_reward_claim_id', fn: 'isValidAdRewardUserAttemptsUpdate(userId)' },
    { key: 'last_wheel_spin_id', fn: 'isValidWheelSpinUserUpdate(userId)' },
    { key: 'last_card_grant_id', fn: 'isValidCardGrantUserAttemptsUpdate(userId)' },
    { key: 'active_nitro_round_id', fn: 'isValidNitroRoundPointerUserUpdate(userId)' },
    { key: 'last_nitro_card_id', fn: 'isValidNitroCardRevealUserUpdate(userId)' },
  ];
  for (const item of guardedHelpers) {
    assert.ok(
      rulesContent.includes(`'${item.key}' in incoming().diff(existing()).affectedKeys()`),
      `Expected '${item.key}' affectedKeys guard before ${item.fn}`
    );
    assert.ok(rulesContent.includes(item.fn), `Expected ${item.fn} to remain enforced`);
  }

  // Ensure nitro_card_records allow create uses one-way eligibility check instead of circular getAfter(users)
  const recStart = rulesContent.indexOf('match /nitro_card_records/{cardId}');
  const recEnd = rulesContent.indexOf('allow update:', recStart);
  const recCreateSection = rulesContent.slice(recStart, recEnd);
  assert.ok(recStart !== -1 && recEnd > recStart, 'Expected nitro_card_records rules block');
  assert.ok(
    recCreateSection.includes('isEligibleNitroCardRevealActor(request.auth.uid, incoming().round_id)'),
    'Expected nitro_card_records allow create to verify active user attempts and active round'
  );
  assert.equal(
    recCreateSection.includes('getAfter(/databases/$(database)/documents/users/'),
    false,
    'nitro_card_records allow create must not form a circular getAfter(users) cycle with users allow update'
  );

  const revealHelperStart = rulesContent.indexOf('function isValidNitroCardRevealUserUpdate(userId)');
  const revealHelperEnd = rulesContent.indexOf('function isValidUniquenessIndex', revealHelperStart);
  const revealHelperBody = rulesContent.slice(revealHelperStart, revealHelperEnd);
  assert.ok(revealHelperStart !== -1 && revealHelperEnd > revealHelperStart);
  assert.ok(
    revealHelperBody.includes('incoming().remaining_game_attempts == prevAttempts - 1'),
    'isValidNitroCardRevealUserUpdate must enforce strict -1 attempt decrement'
  );
  assert.equal(
    revealHelperBody.includes('getAfter(/databases/$(database)/documents/nitro_card_records/'),
    false,
    'isValidNitroCardRevealUserUpdate must not require getAfter(nitro_card_records) during batched REST commits'
  );
});

test('firestore.rules enforces atomic prediction prize redemption from prediction_prize_pool with system message delivery', () => {
  assert.ok(rulesContent.includes('match /game_prize_pool/{codeId}'));
  assert.ok(rulesContent.includes('match /prediction_prize_pool/{codeId}'));
  assert.ok(rulesContent.includes('isValidGamePrizePoolDoc(incoming(), codeId)'));
  assert.ok(rulesContent.includes('isAtomicPredictionPrizeRedemption(userId)'));
  assert.ok(rulesContent.includes('isValidPredictionPrizeSystemMessage(data, userId, messageId)'));
  assert.ok(rulesContent.includes("data.sender_id == 'system_predictions'"));
  assert.ok(rulesContent.includes("'MATCH_PREDICTIONS'"));
  assert.ok(rulesContent.includes('incoming().predictionPoints == 0'));
  assert.ok(rulesContent.includes('incoming().totalPoints == existing().totalPoints'));
  assert.ok(rulesContent.includes('isValidMatchPredictionsSummary(summary)'));
  assert.ok(rulesContent.includes('isValidUserMatchPredictionsCacheWrite(cacheId, data)'));
  assert.ok(rulesContent.includes("cacheId == 'match_predictions_' + data.eventId"));
  assert.ok(rulesContent.includes('matchesAtomicUserPredictionAfter(data.eventId)'));
});

const normalizeWs = (value: string) => value.replace(/\s+/g, ' ').trim();

test('firestore.rules allows OTA admin to toggle mandatory flag, edit/clear apkUrl, remove active update, and store chunked ad videos', () => {
  const flatRules = normalizeWs(rulesContent);
  assert.ok(
    flatRules.includes(
      "incoming().diff(existing()).affectedKeys().hasOnly([ 'comment', 'mandatory', 'apkUrl', 'updatedAt' ])"
    )
  );
  assert.ok(rulesContent.includes('allow delete: if isOtaAdminClaim();'));
  assert.ok(rulesContent.includes('match /media_chunks/{chunkId}'));
});

test('firestore.rules avoids circular getAfter cycles across ad_reward_daily_caps, app_updates, and football_profiles', () => {
  const capStart = rulesContent.indexOf('match /ad_reward_daily_caps/{capId}');
  const capEnd = rulesContent.indexOf('allow delete: if false;', capStart);
  assert.ok(capStart !== -1 && capEnd > capStart, 'Expected ad_reward_daily_caps rules block');
  const capSection = rulesContent.slice(capStart, capEnd);
  assert.equal(
    capSection.includes('getAfter(/databases/$(database)/documents/ad_reward_claims/'),
    false,
    'ad_reward_daily_caps must not form a circular getAfter(ad_reward_claims) cycle'
  );
  assert.ok(
    capSection.includes('incoming().last_claim_id != existing().last_claim_id'),
    'ad_reward_daily_caps update must still require a fresh last_claim_id'
  );

  const updatesStart = rulesContent.indexOf('match /app_updates/{updateId}');
  const updatesEnd = rulesContent.indexOf('allow delete: if isOtaAdminClaim();', updatesStart);
  assert.ok(updatesStart !== -1 && updatesEnd > updatesStart, 'Expected app_updates rules block');
  const updatesSection = rulesContent.slice(updatesStart, updatesEnd);
  assert.equal(
    updatesSection.includes('getAfter(/databases/$(database)/documents/config/active_update)'),
    false,
    'app_updates must not form a circular getAfter(config/active_update) cycle'
  );

  const fpStart = rulesContent.indexOf('match /football_profiles/{userId}');
  const fpEnd = rulesContent.indexOf('allow delete: if isValidId(userId) && isAdmin();', fpStart);
  assert.ok(fpStart !== -1 && fpEnd > fpStart, 'Expected football_profiles rules block');
  const fpSection = rulesContent.slice(fpStart, fpEnd);
  assert.equal(
    fpSection.includes('existsAfter(/databases/$(database)/documents/points_ledger/'),
    false,
    'football_profiles must not form a circular existsAfter(points_ledger) cycle'
  );
  assert.equal(
    fpSection.includes('getAfter(/databases/$(database)/documents/game_prize_pool/'),
    false,
    'football_profiles must not form a circular getAfter(game_prize_pool) cycle'
  );
  assert.equal(
    fpSection.includes('getAfter(/databases/$(database)/documents/prediction_prize_pool/'),
    false,
    'football_profiles must not form a circular getAfter(prediction_prize_pool) cycle'
  );
});

test('firestore.rules passes live @firebase/rules-unit-testing checks when FIRESTORE_EMULATOR_HOST is configured', async (t) => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    t.skip('FIRESTORE_EMULATOR_HOST not running in sandbox; structural security assertions executed.');
    return;
  }

  const { initializeTestEnvironment, assertFails, assertSucceeds } = await import(
    '@firebase/rules-unit-testing'
  );
  const { doc, getDoc, setDoc, collection, getDocs, Timestamp } = await import(
    'firebase/firestore'
  );

  const [host, portStr] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const testEnv = await initializeTestEnvironment({
    projectId: 'nitro-rules-test',
    firestore: {
      host,
      port: Number(portStr) || 8080,
      rules: rulesContent,
    },
  });

  try {
    const subA = testEnv.authenticatedContext('subA', {
      email: 'suba@example.com',
      email_verified: true,
    });
    const subB = testEnv.authenticatedContext('subB', {
      email: 'subb@example.com',
      email_verified: true,
    });
    const mtAdmin = testEnv.authenticatedContext('mtAdminUid', {
      email: 'mt@nitro.local',
      email_verified: true,
      admin: true,
      role: 'admin',
    });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'subA'), {
        uid: 'subA',
        full_name: 'Subscriber A',
        email: 'suba@example.com',
        phone: '771111111',
        role: 'user',
        is_deleted: false,
        created_at: Timestamp.now(),
        updated_at: Timestamp.now(),
      });
      await setDoc(doc(db, 'chats', 'subA'), {
        uid: 'subA',
        user_name: 'Subscriber A',
        user_phone: '771111111',
        last_message: 'Help',
        updated_at: Timestamp.now(),
        unread_by_admin: 1,
      });
    });

    // Cross-user chat & role escalation blocked
    await assertFails(getDoc(doc(subB.firestore(), 'chats', 'subA')));
    await assertFails(getDocs(collection(subB.firestore(), 'chats')));
    await assertFails(
      setDoc(doc(subB.firestore(), 'admins', 'subB'), {
        email: 'subb@example.com',
        created_at: Timestamp.now(),
      })
    );
    await assertFails(
      setDoc(
        doc(subA.firestore(), 'users', 'subA'),
        { role: 'admin' },
        { merge: true }
      )
    );

    // MT Admin can read support threads
    await assertSucceeds(getDocs(collection(mtAdmin.firestore(), 'chats')));
  } finally {
    await testEnv.cleanup();
  }
});

test('firestore.rules enables atomic Nitro Cards instant prize claiming without circular getAfter cycles', () => {
  const poolIdx = rulesContent.indexOf('match /game_prize_pool/{codeId}');
  assert.ok(poolIdx > 0);
  const poolBlock = rulesContent.slice(poolIdx, poolIdx + 2600);
  assert.match(poolBlock, /isEligibleGamePrizePoolReader\(request\.auth\.uid\)/);
  assert.match(poolBlock, /isAtomicNitroCardPoolClaim\(request\.auth\.uid\)/);
  assert.match(poolBlock, /request\.query\.limit <= 5/);
  assert.doesNotMatch(
    poolBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/nitro_card_records\//
  );
  assert.match(rulesContent, /function isEligibleNitroCardPoolClaimer\(userId\)/);
  assert.match(rulesContent, /function isValidNitroCardWinPrizeClaim\(userId, data\)/);
  assert.match(
    rulesContent,
    /function isAtomicNitroCardUserPrizeDelivery\(userId, prizeDeliveryId, data\)/
  );

  const cardIdx = rulesContent.indexOf('match /nitro_card_records/{cardId}');
  assert.ok(cardIdx > 0);
  const cardRecordBlock = rulesContent.slice(cardIdx, cardIdx + 1200);
  assert.match(cardRecordBlock, /isValidNitroCardWinPrizeClaim\(request\.auth\.uid, incoming\(\)\)/);
  assert.match(cardRecordBlock, /incoming\(\)\.outcome != 'WIN' && incoming\(\)\.prize_code == null/);
  assert.doesNotMatch(
    cardRecordBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/users\//
  );

  const prizesIdx = rulesContent.indexOf('match /user_my_prizes/{prizeDeliveryId}');
  assert.ok(prizesIdx > 0);
  const userPrizesBlock = rulesContent.slice(prizesIdx, prizesIdx + 1200);
  assert.match(
    userPrizesBlock,
    /isAtomicNitroCardUserPrizeDelivery\(request\.auth\.uid, prizeDeliveryId, incoming\(\)\)/
  );

  // Guard against eager `let x = get(...).data;` before `exists(...)` (which crashes `||` evaluation for non-football Nitro users)
  const predReaderStart = rulesContent.indexOf('function isEligiblePredictionPoolReader(userId)');
  const predReaderEnd = rulesContent.indexOf('function isEligibleGamePrizePoolReader(userId)', predReaderStart);
  assert.ok(predReaderStart > 0 && predReaderEnd > predReaderStart);
  const poolReadersBlock = rulesContent.slice(predReaderStart, predReaderEnd);
  assert.equal(poolReadersBlock.includes('let p = get(pPath).data;'), false);
  assert.equal(poolReadersBlock.includes('let u = get(uPath).data;'), false);

  const atomicPoolStart = rulesContent.indexOf('function isAtomicNitroCardPoolClaim(userId)');
  const atomicPoolEnd = rulesContent.indexOf('function isValidPrizePoolCreate(codeId)', atomicPoolStart);
  assert.ok(atomicPoolStart > 0 && atomicPoolEnd > atomicPoolStart);
  const atomicPoolBlock = rulesContent.slice(atomicPoolStart, atomicPoolEnd);
  assert.equal(atomicPoolBlock.includes('let r = get(rPath).data;'), false);

  const winClaimStart = rulesContent.indexOf('function isValidNitroCardWinPrizeClaim(userId, data)');
  const winClaimEnd = rulesContent.indexOf('match /nitro_card_records/{cardId}', winClaimStart);
  assert.ok(winClaimStart > 0 && winClaimEnd > winClaimStart);
  const winClaimBlock = rulesContent.slice(winClaimStart, winClaimEnd);
  assert.equal(winClaimBlock.includes('let bp = get(pPath).data;'), false);
  assert.equal(winClaimBlock.includes('let ap = getAfter(pPath).data;'), false);
});

test('firestore.rules isolates remaining_game_attempts-only decrement from unchanged legacy pointer fields', () => {
  const usersStart = rulesContent.indexOf('match /users/{userId}');
  const profileEditIdx = rulesContent.indexOf('isValidUserSelfProfileEdit() ||', usersStart);
  const attemptsHelperIdx = rulesContent.indexOf('isValidUserGameAttemptsFields(incoming()) && (', profileEditIdx);
  assert.ok(usersStart > 0 && profileEditIdx > usersStart && attemptsHelperIdx > profileEditIdx);

  const isolatedBranch = rulesContent.slice(profileEditIdx, attemptsHelperIdx);
  assert.ok(
    normalizeWs(isolatedBranch).includes(
      "affectedKeys().hasOnly([ 'remaining_game_attempts', 'updated_at' ])"
    ),
    'Isolated attempt-decrement branch must only allow remaining_game_attempts and updated_at'
  );
  assert.ok(isolatedBranch.includes('incoming().remaining_game_attempts is int'));
  assert.ok(isolatedBranch.includes('incoming().remaining_game_attempts >= 0'));
  assert.ok(isolatedBranch.includes('incoming().remaining_game_attempts <= 1000000'));
  assert.ok(isolatedBranch.includes('incoming().remaining_game_attempts < existing().remaining_game_attempts'));
  assert.equal(
    isolatedBranch.includes('isValidUserGameAttemptsFields'),
    false,
    'Isolated decrement branch must not re-validate unrelated unchanged legacy pointer fields'
  );
});

test('firestore.rules isolates active_nitro_round_id-only update from legacy pointer checks and avoids getAfter in isValidNitroRoundPointerUserUpdate', () => {
  const ptrStart = rulesContent.indexOf('function isValidNitroRoundPointerUserUpdate(userId)');
  const ptrEnd = rulesContent.indexOf('function isValidNitroCardRevealUserUpdate(userId)', ptrStart);
  assert.ok(ptrStart > 0 && ptrEnd > ptrStart, 'Expected isValidNitroRoundPointerUserUpdate block');
  const ptrBody = rulesContent.slice(ptrStart, ptrEnd);
  assert.equal(
    ptrBody.includes('getAfter(/databases/$(database)/documents/nitro_card_rounds/'),
    false,
    'isValidNitroRoundPointerUserUpdate must not use getAfter(nitro_card_rounds) during batched REST commits'
  );
  assert.ok(ptrBody.includes('isOwner(userId)'));
  assert.ok(
    normalizeWs(ptrBody).includes(
      "affectedKeys().hasOnly([ 'active_nitro_round_id', 'updated_at' ])"
    )
  );
  assert.ok(ptrBody.includes('isValidId(roundId)'));
  assert.ok(ptrBody.includes('roundId.size() >= 4'));
  assert.ok(ptrBody.includes('!exists(/databases/$(database)/documents/nitro_card_rounds/$(roundDocId))'));

  const usersStart = rulesContent.indexOf('match /users/{userId}');
  const profileEditIdx = rulesContent.indexOf('isValidUserSelfProfileEdit() ||', usersStart);
  const attemptsHelperIdx = rulesContent.indexOf('isValidUserGameAttemptsFields(incoming()) && (', profileEditIdx);
  assert.ok(usersStart > 0 && profileEditIdx > usersStart && attemptsHelperIdx > profileEditIdx);
  const preAttemptsBlock = rulesContent.slice(profileEditIdx, attemptsHelperIdx);
  assert.ok(
    preAttemptsBlock.includes('isValidNitroRoundPointerUserUpdate(userId)'),
    'active_nitro_round_id-only branch must live outside isValidUserGameAttemptsFields'
  );
});

test('firestore.rules enforces tightly scoped owner profile-name sync on game_winners, public_winners, chats, and football_profiles', () => {
  const gwStart = rulesContent.indexOf('match /game_winners/{winnerId}');
  const gwEnd = rulesContent.indexOf('match /public_winners/{winnerId}', gwStart);
  assert.ok(gwStart > 0 && gwEnd > gwStart);
  const gwBlock = rulesContent.slice(gwStart, gwEnd);
  assert.ok(gwBlock.includes("affectedKeys().hasOnly(['user_name', 'user_phone'])"));
  assert.ok(gwBlock.includes('isValidGameWinner(incoming())'));

  const pwStart = gwEnd;
  const pwEnd = rulesContent.indexOf('function isValidWinnerTombstone', pwStart);
  assert.ok(pwStart > 0 && pwEnd > pwStart);
  const pwBlock = rulesContent.slice(pwStart, pwEnd);
  assert.ok(pwBlock.includes("affectedKeys().hasOnly(['account_name'])"));
  assert.ok(pwBlock.includes('isValidPublicWinner(incoming())'));

  const chatsStart = rulesContent.indexOf('match /chats/{userId}');
  const chatsEnd = rulesContent.indexOf('match /messages/{messageId}', chatsStart);
  assert.ok(chatsStart > 0 && chatsEnd > chatsStart);
  const chatsBlock = rulesContent.slice(chatsStart, chatsEnd);
  assert.ok(
    normalizeWs(chatsBlock).includes(
      "affectedKeys().hasOnly([ 'user_name', 'user_phone', 'updated_at' ])"
    )
  );
  assert.ok(chatsBlock.includes('isActiveUserDoc(userId)'));

  const fpStart = rulesContent.indexOf('match /football_profiles/{userId}');
  const fpEnd = rulesContent.indexOf('match /points_ledger/{entryId}', fpStart);
  assert.ok(fpStart > 0 && fpEnd > fpStart);
  const fpBlock = rulesContent.slice(fpStart, fpEnd);
  assert.ok(
    normalizeWs(fpBlock).includes(
      "affectedKeys().hasOnly([ 'displayName', 'updatedAt' ])"
    )
  );
  assert.ok(fpBlock.includes('isValidFootballProfileDoc(incoming(), userId)'));
});

test('firestore.rules enforces immutable owner-only daily_checkins and preserves headroom below 256 KB limit', () => {
  const byteSize = Buffer.byteLength(rulesContent, 'utf8');
  assert.ok(
    byteSize < 185 * 1024,
    `Expected compacted firestore.rules under 185 KB, got ${byteSize} bytes`
  );
  const start = rulesContent.indexOf('match /daily_checkins/{dateId}');
  const end = rulesContent.indexOf('match /vouchers/{voucherId}', start);
  assert.ok(start > 0 && end > start, 'Expected daily_checkins match block');
  const block = rulesContent.slice(start, end);
  assert.ok(block.includes('isValidDailyCheckIn(incoming(), userId, dateId)'));
  assert.ok(block.includes('incoming().created_at == request.time'));
  assert.ok(block.includes('allow update: if false;'));
});

test('firestore.rules defines every helper function it calls (no undefined isStr, isMaxStr, or hasExactKeys)', () => {
  let i = 0;
  let stripped = '';
  while (i < rulesContent.length) {
    const ch = rulesContent[i];
    const nx = rulesContent[i + 1];
    if (ch === "'" || ch === '"') {
      const q = ch;
      stripped += ' ';
      i += 1;
      while (i < rulesContent.length) {
        if (rulesContent[i] === '\\') {
          i += 2;
          continue;
        }
        if (rulesContent[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '/' && nx === '/') {
      while (i < rulesContent.length && rulesContent[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && nx === '*') {
      i += 2;
      while (i < rulesContent.length && !(rulesContent[i] === '*' && rulesContent[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      continue;
    }
    stripped += ch;
    i += 1;
  }

  const defined = new Set(
    [...stripped.matchAll(/function\s+([a-zA-Z0-9_]+)\s*\(/g)].map((m) => m[1])
  );
  const builtins = new Set([
    'if', 'match', 'allow', 'function', 'return', 'let', 'service', 'rules_version',
    'exists', 'existsAfter', 'get', 'getAfter', 'duration', 'timestamp', 'math', 'latlng',
    'hashing', 'path', 'debug', 'int', 'float', 'string', 'bool', 'list', 'map', 'set',
    'is', 'in', 'size', 'matches', 'lower', 'upper', 'trim', 'split', 'join', 'replace',
    'hasAll', 'hasOnly', 'hasAny', 'keys', 'values', 'diff', 'affectedKeys', 'addedKeys',
    'removedKeys', 'changedKeys', 'concat', 'value', 'date', 'time', 'year', 'month', 'day',
    'hours', 'minutes', 'seconds', 'nanos', 'abs', 'ceil', 'floor', 'round', 'toMillis',
    'data', 'resource', 'request', 'auth', 'token', 'query', 'limit', 'offset', 'orderBy',
    'databases', 'documents', 'database', 'null', 'true', 'false',
  ]);
  const missing = new Set<string>();
  for (const m of stripped.matchAll(/(?<![.\w])([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
    const name = m[1];
    if (!defined.has(name) && !builtins.has(name)) {
      missing.add(name);
    }
  }
  assert.deepEqual([...missing], [], `Undefined helper functions in firestore.rules: ${[...missing].join(', ')}`);
});

test('firestore.rules enforces admin-only access and strict schema validation for app_settings/weekly_competition_reset', () => {
  assert.ok(
    rulesContent.includes('function isValidWeeklyCompetitionResetDoc(data, settingId)'),
    'Expected isValidWeeklyCompetitionResetDoc helper in firestore.rules'
  );
  const start = rulesContent.indexOf('match /app_settings/{settingId}');
  const end = rulesContent.indexOf('match /wheel_spins/{spinDocId}', start);
  assert.ok(start > 0 && end > start, 'Expected app_settings match block');
  const block = rulesContent.slice(start, end);
  assert.ok(
    block.includes("settingId != 'weekly_competition_reset'"),
    'Non-admin verified users must NOT read app_settings/weekly_competition_reset'
  );
  assert.ok(
    block.includes("settingId == 'weekly_competition_reset' && isValidWeeklyCompetitionResetDoc(incoming(), settingId)"),
    'Admin writes to app_settings/weekly_competition_reset must validate with isValidWeeklyCompetitionResetDoc'
  );
});
