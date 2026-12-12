# Security Specification (Phase 0 TDD) — NITRO 5G-NET Auth & Firestore

## 1. Data Invariants
1. A `/users/{userId}` document can only be created by an authenticated user whose `request.auth.uid == userId`.
2. Initial user registration must set `role == "user"` and `is_deleted == false`; users can never self-assign `"admin"` or create a document already flagged deleted.
3. Phone numbers must strictly match `^77[0-9]{7}$` (9-digit Yemen Mobile format after normalization).
4. Immutable fields (`uid`, `role`, `is_deleted`, `created_at`) cannot be modified by non-admin owners during profile updates.
5. All `created_at` and `updated_at` timestamps must equal `request.time` (server timestamps).
6. Pre-signup uniqueness queries against `users` are bounded strictly to `limit <= 1` to block collection scraping.
7. `/public_winners/{winnerId}` contains strictly non-PII display fields (`uid`, `account_name`, `game_type`, `prize_profile`, `won_at`), limits `list` queries to `<= 10` entries, and requires atomic creation alongside `/game_winners/{winnerId}` via `existsAfter`.
8. `/sync_relay/{eventId}` is a strictly temporary incremental relay queue:
   - `senderUid` must equal `request.auth.uid` on create, and `eventId` must match the document ID.
   - Non-admin subscribers may ONLY target `recipientUid == "MT_ADMIN"` (blocking cross-subscriber injection/spoofing).
   - `deliveryStatus` starts at `"SENT_TO_RELAY"` with `acknowledgedAt == null` and `acknowledgedByUid == null`, `createdAt == request.time`, and `expiresAt` bounded above `request.time` (and within 7 days max).
   - Payload & envelope metadata (`eventId`, `senderUid`, `senderDeviceId`, `recipientUid`, `recipientDeviceId`, `eventType`, `entityId`, `schemaVersion`, `sequenceNumber`, `resetEpoch`, `payload`, `createdAt`, `expiresAt`) are immutable on update; receivers can only transition `deliveryStatus` (`"RECEIVED_BY_TARGET"` or `"ACK_SAVED"`) alongside `acknowledgedAt` / `acknowledgedByUid`.
   - Deletion is permitted for `isAdmin()`, for the receiver after local commit, or for the sender after `ACK_SAVED` or expiry (`expiresAt <= request.time`).
9. `/sync_meta/reset_epoch` is readable only by verified authenticated users (`get` only, no `list`) and writable exclusively by `isAdmin()`.
10. `/ads/{adId}` can only be created, updated, or deleted by `isAdmin()`. Verified subscribers can only `get` or `list` ads where `is_enabled == true && is_archived == false`. Video and standard image uploads store Cloud Storage download URLs; if Cloud Storage upload is unavailable for `IMAGE` ads only, compressed `data:image/(jpeg|jpg|png|webp|gif);base64,...` fallback URLs bounded to `<= 750000` chars are accepted (strictly forbidden for `TEXT`/`VIDEO`). Optional/new `max_daily_claims_per_user` is bounded to `0..50` (defaulting legacy docs to `1` for daily cap checks).
11. `/ad_daily_stats/{statId}` can only be queried (`get`, `list`) by `isAdmin()`. Verified active users may only increment positive counters (`views_count`, `completed_views`, `skipped_views`, `actual_download_count`, `downloaded_bytes`, `attempts_granted`) bounded strictly per event and cross-checked against `/ads/{ad_id}`.
12. `/ad_reward_claims/{claimId}` is write-once immutable (`update, delete: if false`), must use `claimId == request.auth.uid + '_' + session_id`, must not already exist, requires an active verified user, requires the target ad to be `is_enabled == true && is_archived == false && requirement_mode == 'MANDATORY'`, enforces `granted_attempts == ad.reward_attempts`, enforces `date_ymd == serverAdenYmd()` (`Asia/Aden` UTC+3), enforces `claimed_at == request.time`, requires an atomic `COMPLETED` transition on `/ad_watch_sessions/{uid_session}`, and atomically verifies via `getAfter` against `/ad_reward_daily_caps/{daily_cap_id}` that the card's daily claim count does not exceed `effectiveAdDailyCap(ad)`.
13. `/ad_reward_daily_caps/{capId}` uses deterministic per-card key `capId == uid + '_' + date_ymd + '_' + voucher_hash + '_' + ad_id`, isolates `get`/`list` to the owning user or `isAdmin()`, strictly enforces monotonic `+1` `claims_count` increments bounded by `max_daily_claims == effectiveAdDailyCap(ad)` on server `Asia/Aden` date `serverAdenYmd()`, and requires an atomic `getAfter` claim document in `/ad_reward_claims/{last_claim_id}`.
14. `/ad_watch_sessions/{sessionDocId}` anchors watch start time to Firestore `request.time` (`status == 'STARTED'`) and permits one-shot `STARTED -> COMPLETED` transitions only after `request.time >= started_at + duration.value(min_verify_seconds, 's')` alongside an atomic `/ad_reward_claims/{claimId}` write.
15. `/user_my_prizes/{prizeDeliveryId}` («صندوق الهدايا») restricts reads strictly to `existing().uid == request.auth.uid` or `isAdmin()`, blocks hard deletes (`allow delete: if false;`), and allows the owning subscriber to update only `['status', 'acknowledged_at_millis']` OR perform a non-destructive Gift Box soft-delete updating only `['hidden_by_customer', 'hidden_at_millis']` (`hidden_by_customer == true`), without touching winner logs or prize voucher inventory.

## 2. Adversarial Payloads ("Dirty Dozen") Tested Against Rules
1. Unauthenticated `get(/users/uid1)` -> DENIED.
2. Unauthenticated unbounded `list(/users)` without `limit <= 1` -> DENIED.
3. Cross-user `get(/users/victimUid)` by another non-admin user -> DENIED.
4. Create `/users/{uid}` with spoofed `uid` mismatching `request.auth.uid` -> DENIED.
5. Create `/users/{uid}` with self-assigned `role: "admin"` -> DENIED.
6. Create `/users/{uid}` with ghost shadow field `extraFlag: true` -> DENIED.
7. Create `/users/{uid}` with non-Yemen-Mobile phone `731234567` or 10 digits -> DENIED.
8. Create `/users/{uid}` with client-forged `created_at` instead of `request.time` -> DENIED.
9. Owner update attempting to clear `is_deleted: true -> false` -> DENIED.
10. Owner update with unverified email (`email_verified == false`) -> DENIED.
11. Resource poisoning with >128 char path `{userId}` -> DENIED.
12. Non-admin write to `/admins/{uid}` -> DENIED.
13. Unbounded `list(/public_winners)` without `limit <= 10` or standalone `/public_winners` create without matching `/game_winners` write -> DENIED.
14. Subscriber create in `/sync_relay/{eventId}` with spoofed `senderUid` or `recipientUid != "MT_ADMIN"` -> DENIED.
15. Non-recipient `get` / `update` / `delete` on another user's `/sync_relay/{eventId}` -> DENIED.
16. Receiver update in `/sync_relay/{eventId}` mutating immutable `payload` or `eventType` -> DENIED.
17. Non-admin `create` / `update` / `list` on `/sync_meta/reset_epoch` -> DENIED.
18. Non-admin `create` / `update` / `delete` on `/ads/{adId}` or subscriber `get` on disabled/archived ad -> DENIED.
19. Reward replay: duplicate `create` on existing `/ad_reward_claims/{uid_session}` or tampering `granted_attempts != ad.reward_attempts` or claiming an `OPTIONAL` ad -> DENIED.
20. Modifying or deleting `/ad_reward_claims/{claimId}` after creation or non-admin listing `/ad_daily_stats` -> DENIED.
21. Exceeding daily per-user ad limit (`claims_count > effectiveAdDailyCap(ad)`), forging `date_ymd != serverUtcYmd()`, or writing `/ad_reward_daily_caps/{capId}` without a matching atomic `/ad_reward_claims/{last_claim_id}` -> DENIED.
22. Cross-user read/update or hard `delete` on `/user_my_prizes/{prizeDeliveryId}` -> DENIED.

