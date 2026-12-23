import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
  buildAdCardDailyCapId,
  buildAdDailyStatId,
  buildAdRewardClaimId,
  clampAdDurationSeconds,
  clampMaxDailyClaims,
  clampRewardAttempts,
  formatAdenYmd,
  maskVoucherForAdRecord,
} from '../src/utils/adSystemLogic';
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

function sanitizeId(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
}

export function resolveUserNitroPoints(
  userData: Record<string, unknown> | null | undefined
): number {
  const raw = userData?.remaining_game_attempts;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.floor(raw));
  }
  return 3;
}

export function buildVerifyRewardWrites(params: {
  uid: string;
  adId: string;
  sessionId: string;
  sessionDocId: string;
  sessionUpdateTime: string;
  claimId: string;
  capId: string;
  capExists: boolean;
  capUpdateTime?: string;
  userUpdateTime: string;
  dateYmd: string;
  voucherHash: string;
  maskedVoucher: string;
  placement: 'WHEEL' | 'OVERLAY';
  rewardAttempts: number;
  safeWatchedSeconds: number;
  requiredSeconds: number;
  currentDailyClaims: number;
  effectiveDailyCap: number;
  nextAttempts: number;
}): Array<Record<string, unknown>> {
  return [
    {
      currentDocument: { updateTime: params.sessionUpdateTime },
      updateMask: {
        fieldPaths: ['status'],
      },
      update: {
        name: getFirestoreDocPath('ad_watch_sessions', params.sessionDocId),
        fields: toFirestoreFields({
          status: 'COMPLETED',
        }),
      },
      updateTransforms: [
        { fieldPath: 'completed_at', setToServerValue: 'REQUEST_TIME' },
      ],
    },
    {
      currentDocument: { exists: false },
      update: {
        name: getFirestoreDocPath('ad_reward_claims', params.claimId),
        fields: toFirestoreFields({
          claim_id: params.claimId,
          uid: params.uid,
          ad_id: params.adId,
          date_ymd: params.dateYmd,
          daily_cap_id: params.capId,
          voucher_hash: params.voucherHash,
          masked_voucher: params.maskedVoucher,
          session_id: params.sessionId,
          placement: params.placement,
          granted_attempts: params.rewardAttempts,
          status: 'CLAIMED',
          watched_seconds: params.safeWatchedSeconds,
          required_seconds: params.requiredSeconds,
          media_completed: true,
        }),
      },
      updateTransforms: [
        { fieldPath: 'claimed_at', setToServerValue: 'REQUEST_TIME' },
      ],
    },
    {
      currentDocument:
        params.capExists && params.capUpdateTime
          ? { updateTime: params.capUpdateTime }
          : { exists: false },
      update: {
        name: getFirestoreDocPath('ad_reward_daily_caps', params.capId),
        fields: toFirestoreFields({
          cap_id: params.capId,
          uid: params.uid,
          ad_id: params.adId,
          date_ymd: params.dateYmd,
          voucher_hash: params.voucherHash,
          masked_voucher: params.maskedVoucher,
          claims_count: params.currentDailyClaims + 1,
          max_daily_claims: params.effectiveDailyCap,
          last_claim_id: params.claimId,
        }),
      },
      updateTransforms: [
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
    },
    {
      currentDocument: { updateTime: params.userUpdateTime },
      updateMask: {
        fieldPaths: ['remaining_game_attempts', 'last_reward_claim_id'],
      },
      update: {
        name: getFirestoreDocPath('users', params.uid),
        fields: toFirestoreFields({
          remaining_game_attempts: params.nextAttempts,
          last_reward_claim_id: params.claimId,
        }),
      },
      updateTransforms: [
        { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
      ],
    },
  ];
}

async function handleStartSession(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  enforceApiRateLimit({
    bucket: 'ads:start-session',
    identityKey: `${uid}:${extractClientIpKey(req)}`,
    limit: 20,
    windowMs: 60_000,
  });
  const body = await readJsonBody(req);

  const adId = sanitizeId(body.adId, 128);
  const sessionId = sanitizeId(body.sessionId, 64);
  const placement = body.placement === 'OVERLAY' ? 'OVERLAY' : 'WHEEL';
  const rawVoucher = typeof body.voucherCode === 'string' ? body.voucherCode : '';

  if (!adId || sessionId.length < 4) {
    sendJson(res, 400, {
      ok: false,
      messageAr: 'معرف الإعلان أو جلسة المشاهدة غير صالح.',
    });
    return;
  }

  const dateYmd = formatAdenYmd(Date.now());
  const voucherHash = serverSha256Hex16(rawVoucher);
  const maskedVoucher = maskVoucherForAdRecord(rawVoucher);
  const capId = buildAdCardDailyCapId(uid, dateYmd, voucherHash, adId);
  const sessionDocId = buildAdRewardClaimId(uid, sessionId);

  const [adSnap, capSnap] = await Promise.all([
    getDocRest('ads', adId, idToken),
    getDocRest('ad_reward_daily_caps', capId, idToken),
  ]);

  if (!adSnap.exists) {
    sendJson(res, 404, {
      ok: false,
      messageAr: 'لم يعد هذا الإعلان متاحاً.',
    });
    return;
  }

  const ad = adSnap.data;
  if (ad.is_enabled !== true || ad.is_archived === true) {
    sendJson(res, 400, {
      ok: false,
      messageAr: 'هذا الإعلان متوقف أو مؤرشف حالياً.',
    });
    return;
  }
  if (
    (placement === 'WHEEL' && ad.show_in_wheel !== true) ||
    (placement === 'OVERLAY' && ad.show_in_overlay !== true)
  ) {
    sendJson(res, 400, {
      ok: false,
      messageAr: 'هذا الإعلان غير مخصص للعرض في هذا الموضع.',
    });
    return;
  }

  const isMandatory = ad.requirement_mode === 'MANDATORY';
  const effectiveDailyCap = clampMaxDailyClaims(
    Number(ad.max_daily_claims_per_user) || 1,
    true
  );
  const currentClaims = capSnap.exists
    ? Math.max(0, Number(capSnap.data.claims_count) || 0)
    : 0;

  if (isMandatory && currentClaims >= effectiveDailyCap) {
    sendJson(res, 200, {
      ok: false,
      dailyLimitReached: true,
      dateYmd,
      voucherHash,
      remainingTodayForCard: 0,
      messageAr: AD_DAILY_LIMIT_EXHAUSTED_AR,
    });
    return;
  }

  const requiredSeconds = clampAdDurationSeconds(
    placement === 'WHEEL'
      ? Number(ad.wheel_duration_seconds) || 10
      : Number(ad.overlay_duration_seconds) || 15
  );
  const minVerifySeconds =
    ad.ad_type === 'VIDEO'
      ? Math.min(requiredSeconds, Math.max(3, Math.ceil(requiredSeconds * 0.4)))
      : Math.max(2, requiredSeconds - 1);

  const writeRes = await commitRest(
    [
      {
        currentDocument: { exists: false },
        update: {
          name: getFirestoreDocPath('ad_watch_sessions', sessionDocId),
          fields: toFirestoreFields({
            session_doc_id: sessionDocId,
            uid,
            ad_id: adId,
            session_id: sessionId,
            placement,
            voucher_hash: voucherHash,
            masked_voucher: maskedVoucher,
            date_ymd: dateYmd,
            required_seconds: requiredSeconds,
            min_verify_seconds: minVerifySeconds,
            status: 'STARTED',
          }),
        },
        updateTransforms: [
          { fieldPath: 'started_at', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ],
    idToken
  );

  if (!writeRes.ok) {
    sendJson(res, writeRes.status === 409 ? 409 : 403, {
      ok: false,
      messageAr: 'تعذر تسجيل جلسة المشاهدة على الخادم. حاول مجدداً.',
    });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    sessionId,
    requiredSeconds,
    dateYmd,
    voucherHash,
    dailyLimitReached: false,
    remainingTodayForCard: Math.max(0, effectiveDailyCap - currentClaims),
  });
}

async function handleVerifyReward(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const { uid, idToken } = await authenticateCaller(req);
  enforceApiRateLimit({
    bucket: 'ads:verify-reward',
    identityKey: `${uid}:${extractClientIpKey(req)}`,
    limit: 20,
    windowMs: 60_000,
  });
  const body = await readJsonBody(req);

  const adId = sanitizeId(body.adId, 128);
  const sessionId = sanitizeId(body.sessionId, 64);
  const placement = body.placement === 'OVERLAY' ? 'OVERLAY' : 'WHEEL';
  const rawVoucher = typeof body.voucherCode === 'string' ? body.voucherCode : '';
  const watchedSeconds = Math.max(0, Math.round(Number(body.watchedSeconds) || 0));
  const videoDurationSeconds = Math.max(
    0,
    Math.round(Number(body.videoDurationSeconds) || 0)
  );
  const mediaCompleted = body.mediaCompleted === true;
  const playbackSpeedValid = body.playbackSpeedValid !== false;

  if (!adId || sessionId.length < 4) {
    sendJson(res, 400, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'بيانات جلسة الإعلان غير مكتملة.',
    });
    return;
  }

  if (!mediaCompleted || !playbackSpeedValid) {
    sendJson(res, 400, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'لم تكتمل المشاهدة الفعلية للإعلان دون تسريع أو تخطي.',
    });
    return;
  }

  const nowMs = Date.now();
  const voucherHash = serverSha256Hex16(rawVoucher);
  const maskedVoucher = maskVoucherForAdRecord(rawVoucher);
  const sessionDocId = buildAdRewardClaimId(uid, sessionId);
  const claimId = sessionDocId;

  const [sessionSnap, adSnap, userSnap, claimSnap] = await Promise.all([
    getDocRest('ad_watch_sessions', sessionDocId, idToken),
    getDocRest('ads', adId, idToken),
    getDocRest('users', uid, idToken),
    getDocRest('ad_reward_claims', claimId, idToken),
  ]);

  const rawSessionDateYmd =
    sessionSnap.exists && typeof sessionSnap.data.date_ymd === 'string'
      ? sessionSnap.data.date_ymd.trim()
      : '';
  const dateYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawSessionDateYmd)
    ? rawSessionDateYmd
    : formatAdenYmd(nowMs);
  const capId = buildAdCardDailyCapId(uid, dateYmd, voucherHash, adId);
  const statId = buildAdDailyStatId(dateYmd, adId);

  const [capSnap, statSnap] = await Promise.all([
    getDocRest('ad_reward_daily_caps', capId, idToken),
    getDocRest('ad_daily_stats', statId, idToken),
  ]);

  const currentAttempts = resolveUserNitroPoints(userSnap.data);

  if (claimSnap.exists) {
    sendJson(res, 200, {
      claimed: false,
      alreadyClaimed: true,
      dailyLimitReached: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'تم استلام مكافأة هذه الجلسة مسبقاً.',
    });
    return;
  }

  if (!adSnap.exists) {
    sendJson(res, 404, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'لم يعد هذا الإعلان متاحاً.',
    });
    return;
  }

  const ad = adSnap.data;
  if (
    ad.is_enabled !== true ||
    ad.is_archived === true ||
    ad.requirement_mode !== 'MANDATORY'
  ) {
    sendJson(res, 400, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'هذا الإعلان غير مؤهل لمنح المكافأة حالياً.',
    });
    return;
  }

  const rewardAttempts = clampRewardAttempts(Number(ad.reward_attempts) || 0);
  if (rewardAttempts <= 0) {
    sendJson(res, 400, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'هذا الإعلان لا يمنح نقاط نيترو إضافية.',
    });
    return;
  }

  if (!sessionSnap.exists || !sessionSnap.updateTime) {
    sendJson(res, 403, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'لا توجد جلسة مشاهدة موثقة من الخادم لهذا الإعلان.',
    });
    return;
  }

  const sess = sessionSnap.data;
  if (
    sess.uid !== uid ||
    sess.ad_id !== adId ||
    sess.placement !== placement ||
    sess.voucher_hash !== voucherHash ||
    sess.status !== 'STARTED'
  ) {
    sendJson(res, 403, {
      claimed: false,
      alreadyClaimed: sess.status === 'COMPLETED',
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'جلسة المشاهدة غير صالحة أو منتهية الصلاحية.',
    });
    return;
  }

  const requiredSeconds = clampAdDurationSeconds(
    placement === 'WHEEL'
      ? Number(ad.wheel_duration_seconds) || 10
      : Number(ad.overlay_duration_seconds) || 15
  );

  const startedAtMs =
    typeof sess.started_at === 'string' ? Date.parse(sess.started_at) : NaN;
  const elapsedServerMs = Number.isFinite(startedAtMs) ? nowMs - startedAtMs : 0;

  const videoMinFloorSeconds = Math.min(
    requiredSeconds,
    Math.max(3, Math.ceil(requiredSeconds * 0.4))
  );
  const effectiveVideoSeconds =
    videoDurationSeconds > 0
      ? Math.max(videoMinFloorSeconds, Math.min(requiredSeconds, videoDurationSeconds))
      : videoMinFloorSeconds;
  const expectedMinMs =
    ad.ad_type === 'VIDEO'
      ? Math.max(2500, (effectiveVideoSeconds - 1) * 1000)
      : Math.max(2000, (requiredSeconds - 1) * 1000);

  if (elapsedServerMs < expectedMinMs) {
    sendJson(res, 400, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'لم تكتمل مدة المشاهدة الفعلية وفق وقت الخادم.',
    });
    return;
  }

  const effectiveDailyCap = clampMaxDailyClaims(
    Number(ad.max_daily_claims_per_user) || 1,
    true
  );
  const currentDailyClaims = capSnap.exists
    ? Math.max(0, Number(capSnap.data.claims_count) || 0)
    : 0;

  if (currentDailyClaims >= effectiveDailyCap) {
    sendJson(res, 200, {
      claimed: false,
      alreadyClaimed: false,
      dailyLimitReached: true,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      remainingTodayForCard: 0,
      messageAr: AD_DAILY_LIMIT_EXHAUSTED_AR,
    });
    return;
  }

  if (!userSnap.exists || !userSnap.updateTime) {
    sendJson(res, 404, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: 'تعذر العثور على ملف حساب العميل.',
    });
    return;
  }

  const nextAttempts = Math.min(1_000_000, currentAttempts + rewardAttempts);
  const safeWatchedSeconds =
    ad.ad_type === 'VIDEO'
      ? Math.max(1, watchedSeconds)
      : Math.max(requiredSeconds, watchedSeconds);

  const writes = buildVerifyRewardWrites({
    uid,
    adId,
    sessionId,
    sessionDocId,
    sessionUpdateTime: sessionSnap.updateTime,
    claimId,
    capId,
    capExists: capSnap.exists,
    capUpdateTime: capSnap.updateTime,
    userUpdateTime: userSnap.updateTime,
    dateYmd,
    voucherHash,
    maskedVoucher,
    placement,
    rewardAttempts,
    safeWatchedSeconds,
    requiredSeconds,
    currentDailyClaims,
    effectiveDailyCap,
    nextAttempts,
  });

  const commitRes = await commitRest(writes, idToken);
  if (!commitRes.ok) {
    const isContention =
      commitRes.status === 409 ||
      commitRes.status === 412 ||
      (commitRes.status === 400 &&
        /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED/i.test(commitRes.errorText || ''));
    if (!isContention) {
      console.error(
        '[NITRO ads] verify-reward commit failed:',
        commitRes.status,
        (commitRes.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 400)
      );
    }
    sendJson(res, isContention ? 409 : 403, {
      claimed: false,
      alreadyClaimed: false,
      grantedAttempts: 0,
      nextRemainingAttempts: currentAttempts,
      messageAr: isContention
        ? 'تمت معالجة هذه الجلسة أو الحد اليومي بالفعل.'
        : 'تعذر التحقق من مكافأة الإعلان على الخادم.',
    });
    return;
  }

  // Record completed stat & granted attempts atomically from verified server event
  try {
    const statWrites: Array<Record<string, unknown>> = [
      {
        currentDocument:
          statSnap.exists && statSnap.updateTime
            ? { updateTime: statSnap.updateTime }
            : { exists: false },
        update: {
          name: getFirestoreDocPath('ad_daily_stats', statId),
          fields: toFirestoreFields({
            stat_id: statId,
            date_ymd: dateYmd,
            ad_id: adId,
            ad_title: String(ad.title || 'إعلان').slice(0, 120),
            ad_type: String(ad.ad_type || 'TEXT'),
            views_count: Math.max(0, Number(statSnap.data.views_count) || 0),
            completed_views:
              Math.max(0, Number(statSnap.data.completed_views) || 0) + 1,
            skipped_views: Math.max(0, Number(statSnap.data.skipped_views) || 0),
            actual_download_count: Math.max(
              0,
              Number(statSnap.data.actual_download_count) || 0
            ),
            downloaded_bytes: Math.max(
              0,
              Number(statSnap.data.downloaded_bytes) || 0
            ),
            attempts_granted:
              Math.max(0, Number(statSnap.data.attempts_granted) || 0) +
              rewardAttempts,
          }),
        },
        updateTransforms: [
          { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ];
    await commitRest(statWrites, idToken);
  } catch {
    // Non-fatal if stat write races; client fallback/refresh handles analytics
  }

  sendJson(res, 200, {
    claimed: true,
    alreadyClaimed: false,
    dailyLimitReached: false,
    grantedAttempts: rewardAttempts,
    nextRemainingAttempts: nextAttempts,
    remainingTodayForCard: Math.max(
      0,
      effectiveDailyCap - (currentDailyClaims + 1)
    ),
    messageAr:
      rewardAttempts === 1
        ? 'اكتملت مشاهدة الإعلان! حصلت على نقطة نيترو إضافية'
        : `اكتملت مشاهدة الإعلان! حصلت على ${rewardAttempts} نقاط نيترو إضافية`,
  });
}

export async function handleAdApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const url = (req.url || '').split('?')[0];
  if (url !== '/api/ads/start-session' && url !== '/api/ads/verify-reward') {
    return false;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, messageAr: 'Method Not Allowed' });
    return true;
  }

  try {
    if (url === '/api/ads/start-session') {
      await handleStartSession(req, res);
    } else {
      await handleVerifyReward(req, res);
    }
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    sendJson(res, status, {
      ok: false,
      claimed: false,
      messageAr: sanitizeArabicServerError(
        err,
        'تعذر التحقق من الإعلان على الخادم حالياً، حاول مجدداً.'
      ),
    });
  }
  return true;
}
