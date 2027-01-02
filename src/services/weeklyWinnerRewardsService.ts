import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { saveLocalSupportMessage } from './localNitroDb';
import { mirrorSupportMessageToCloudChat } from './relaySyncService';
import type {
  AdminCustomerRecord,
  ChatMessage,
  PublicWeeklyWinnerItem,
  WeeklyCompetitionBaselineBucket,
  WeeklyCompetitionResetState,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';
import { DEFAULT_WEEKLY_COMPETITION_RESET } from '../utils/topConsumersLogic';
import {
  buildPublicWeeklyWinnerShowcase,
  DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
  DEFAULT_WEEKLY_GIFT_LABEL,
  DEFAULT_WEEKLY_WINNER_REWARD_CONFIG,
  DEFAULT_WEEKLY_WINNER_SHOWCASE,
  maskWeeklyPrizeCode,
  parseBulkWeeklyPrizeCodes,
  planWeeklyWinnerPrizeAllocations,
} from '../utils/weeklyWinnerRewardsLogic';

const APP_SETTINGS_COLLECTION = 'app_settings';
const SHOWCASE_DOC_ID = 'weekly_winner_showcase';
const REWARD_CONFIG_DOC_ID = 'weekly_winner_reward_config';
const COMPETITION_RESET_DOC_ID = 'weekly_competition_reset';
const PRIZE_CODES_COLLECTION = 'weekly_prize_codes';
const DELIVERIES_COLLECTION = 'weekly_winner_deliveries';

const LS_SHOWCASE_KEY = 'nitro_weekly_winner_showcase_v1';
const LS_REWARD_CONFIG_KEY = 'nitro_weekly_winner_reward_config_v1';
const LS_COMPETITION_RESET_KEY = 'nitro_weekly_competition_reset_v1';

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function loadLocalWeeklyWinnerShowcase(): WeeklyWinnerShowcaseConfig {
  try {
    const raw = window.localStorage.getItem(LS_SHOWCASE_KEY);
    if (!raw) return DEFAULT_WEEKLY_WINNER_SHOWCASE;
    const parsed = JSON.parse(raw) as Partial<WeeklyWinnerShowcaseConfig>;
    return {
      isVisible: parsed.isVisible !== false,
      weekId: typeof parsed.weekId === 'string' ? parsed.weekId : '',
      startYmd: typeof parsed.startYmd === 'string' ? parsed.startYmd : '',
      endYmd: typeof parsed.endYmd === 'string' ? parsed.endYmd : '',
      isJointTie: Boolean(parsed.isJointTie),
      winners: Array.isArray(parsed.winners)
        ? parsed.winners
            .filter((w) => w && typeof w.customerName === 'string')
            .map((w) => ({
              customerName: String(w.customerName).slice(0, 80),
              totalBytes: Math.max(0, Number(w.totalBytes) || 0),
            }))
        : [],
      updatedAtMillis: Number(parsed.updatedAtMillis) || 0,
      updatedByUid:
        typeof parsed.updatedByUid === 'string' ? parsed.updatedByUid : undefined,
    };
  } catch {
    return DEFAULT_WEEKLY_WINNER_SHOWCASE;
  }
}

export function persistLocalWeeklyWinnerShowcase(cfg: WeeklyWinnerShowcaseConfig): void {
  try {
    window.localStorage.setItem(LS_SHOWCASE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota failures
  }
}

export function loadLocalWeeklyWinnerRewardConfig(): WeeklyWinnerRewardConfig {
  try {
    const raw = window.localStorage.getItem(LS_REWARD_CONFIG_KEY);
    if (!raw) return DEFAULT_WEEKLY_WINNER_REWARD_CONFIG;
    const parsed = JSON.parse(raw) as Partial<WeeklyWinnerRewardConfig>;
    return {
      autoSendEnabled: Boolean(parsed.autoSendEnabled),
      giftLabel:
        typeof parsed.giftLabel === 'string' && parsed.giftLabel.trim()
          ? parsed.giftLabel.trim()
          : DEFAULT_WEEKLY_GIFT_LABEL,
      messageTemplate:
        typeof parsed.messageTemplate === 'string' && parsed.messageTemplate.trim()
          ? parsed.messageTemplate.trim()
          : DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
      updatedAtMillis: Number(parsed.updatedAtMillis) || 0,
      updatedByUid:
        typeof parsed.updatedByUid === 'string' ? parsed.updatedByUid : undefined,
    };
  } catch {
    return DEFAULT_WEEKLY_WINNER_REWARD_CONFIG;
  }
}

function persistLocalWeeklyWinnerRewardConfig(cfg: WeeklyWinnerRewardConfig): void {
  try {
    window.localStorage.setItem(LS_REWARD_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function sanitizeBaselinesMap(
  raw: unknown
): Record<string, Record<string, WeeklyCompetitionBaselineBucket>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, Record<string, WeeklyCompetitionBaselineBucket>> = {};
  for (const [uid, vouchersObj] of Object.entries(raw as Record<string, unknown>)) {
    const cleanUid = uid.trim();
    if (!cleanUid || !vouchersObj || typeof vouchersObj !== 'object' || Array.isArray(vouchersObj)) {
      continue;
    }
    const perVoucher: Record<string, WeeklyCompetitionBaselineBucket> = {};
    for (const [voucherCode, bucketRaw] of Object.entries(
      vouchersObj as Record<string, unknown>
    )) {
      const cleanVoucher = voucherCode.trim();
      if (!cleanVoucher || !bucketRaw || typeof bucketRaw !== 'object') continue;
      const b = bucketRaw as Record<string, unknown>;
      const bytesUsed = Math.max(0, Math.floor(Number(b.bytesUsed) || 0));
      const downloadBytes = Math.max(0, Math.floor(Number(b.downloadBytes) || 0));
      const uploadBytes = Math.max(0, Math.floor(Number(b.uploadBytes) || 0));
      const secondsUsed = Math.max(0, Math.floor(Number(b.secondsUsed) || 0));
      if (bytesUsed <= 0 && downloadBytes <= 0 && uploadBytes <= 0) continue;
      perVoucher[cleanVoucher] = {
        bytesUsed: Math.max(bytesUsed, downloadBytes + uploadBytes),
        downloadBytes,
        uploadBytes,
        secondsUsed,
      };
    }
    if (Object.keys(perVoucher).length > 0) {
      result[cleanUid] = perVoucher;
    }
  }
  return result;
}

export function loadLocalWeeklyCompetitionReset(): WeeklyCompetitionResetState {
  try {
    const raw = window.localStorage.getItem(LS_COMPETITION_RESET_KEY);
    if (!raw) return DEFAULT_WEEKLY_COMPETITION_RESET;
    const parsed = JSON.parse(raw) as Partial<WeeklyCompetitionResetState>;
    return {
      activeWeekId: typeof parsed.activeWeekId === 'string' ? parsed.activeWeekId : '',
      announcedWeekId:
        typeof parsed.announcedWeekId === 'string' ? parsed.announcedWeekId : '',
      resetAtMillis: Math.max(0, Math.floor(Number(parsed.resetAtMillis) || 0)),
      resetDateYmd: typeof parsed.resetDateYmd === 'string' ? parsed.resetDateYmd : '',
      baselinesByUid: sanitizeBaselinesMap(parsed.baselinesByUid),
      resetRoundNumber: Math.max(0, Math.floor(Number(parsed.resetRoundNumber) || 0)),
      updatedByUid:
        typeof parsed.updatedByUid === 'string' ? parsed.updatedByUid : undefined,
      updatedAtMillis: Math.max(0, Math.floor(Number(parsed.updatedAtMillis) || 0)),
    };
  } catch {
    return DEFAULT_WEEKLY_COMPETITION_RESET;
  }
}

export function persistLocalWeeklyCompetitionReset(
  state: WeeklyCompetitionResetState
): void {
  try {
    window.localStorage.setItem(LS_COMPETITION_RESET_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota failures
  }
}

function parseShowcaseDoc(
  data: Record<string, unknown> | undefined
): WeeklyWinnerShowcaseConfig {
  if (!data) return DEFAULT_WEEKLY_WINNER_SHOWCASE;
  let winners: PublicWeeklyWinnerItem[] = [];
  if (typeof data.winners_json === 'string') {
    try {
      const arr = JSON.parse(data.winners_json) as unknown;
      if (Array.isArray(arr)) {
        winners = arr
          .filter(
            (x): x is { customerName: string; totalBytes?: number } =>
              Boolean(x) && typeof (x as { customerName?: unknown }).customerName === 'string'
          )
          .map((w) => ({
            customerName: String(w.customerName).slice(0, 80),
            totalBytes: Math.max(0, Math.round(Number(w.totalBytes) || 0)),
          }));
      }
    } catch {
      winners = [];
    }
  }
  const updatedAtObj = data.updated_at as { toMillis?: () => number } | undefined;
  return {
    isVisible: data.is_visible !== false,
    weekId: typeof data.week_id === 'string' ? data.week_id : '',
    startYmd: typeof data.start_ymd === 'string' ? data.start_ymd : '',
    endYmd: typeof data.end_ymd === 'string' ? data.end_ymd : '',
    isJointTie: Boolean(data.is_joint_tie),
    winners,
    updatedAtMillis:
      typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : Date.now(),
    updatedByUid:
      typeof data.updated_by_uid === 'string' ? data.updated_by_uid : undefined,
  };
}

/**
 * Public real-time subscription to the Home screen Weekly Winner showcase doc.
 * Safe for guests and logged-in subscribers (contains zero PII or voucher codes).
 */
export function subscribeWeeklyWinnerShowcase(
  onUpdate: (showcase: WeeklyWinnerShowcaseConfig) => void,
  options?: {
    onRemoteSnapshot?: (showcase: WeeklyWinnerShowcaseConfig | null) => void;
  }
): Unsubscribe {
  onUpdate(loadLocalWeeklyWinnerShowcase());
  const ref = doc(db, APP_SETTINGS_COLLECTION, SHOWCASE_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        options?.onRemoteSnapshot?.(null);
        onUpdate(DEFAULT_WEEKLY_WINNER_SHOWCASE);
        return;
      }
      const parsed = parseShowcaseDoc(snap.data() as Record<string, unknown>);
      persistLocalWeeklyWinnerShowcase(parsed);
      options?.onRemoteSnapshot?.(parsed);
      onUpdate(parsed);
    },
    () => {
      // Non-fatal on offline/guest preview; keeps cached value cleanly
    }
  );
}

/**
 * Fetches the authoritative remote `app_settings/weekly_winner_showcase` document directly
 * from Firestore so rename propagation preserves remote visibility and detects stale names.
 */
export async function fetchRemoteWeeklyWinnerShowcaseStatus(): Promise<{
  ok: boolean;
  showcase: WeeklyWinnerShowcaseConfig | null;
}> {
  try {
    const snap = await getDoc(doc(db, APP_SETTINGS_COLLECTION, SHOWCASE_DOC_ID));
    if (!snap.exists()) return { ok: true, showcase: null };
    const parsed = parseShowcaseDoc(snap.data() as Record<string, unknown>);
    persistLocalWeeklyWinnerShowcase(parsed);
    return { ok: true, showcase: parsed };
  } catch {
    return { ok: false, showcase: null };
  }
}

export async function fetchRemoteWeeklyWinnerShowcase(): Promise<WeeklyWinnerShowcaseConfig | null> {
  const res = await fetchRemoteWeeklyWinnerShowcaseStatus();
  return res.showcase;
}

export async function saveWeeklyWinnerShowcaseDirect(params: {
  showcase: WeeklyWinnerShowcaseConfig;
  adminUid: string;
}): Promise<WeeklyWinnerShowcaseConfig> {
  const actorUid = auth.currentUser?.uid || params.adminUid || 'mt-admin';
  const next: WeeklyWinnerShowcaseConfig = {
    isVisible: Boolean(params.showcase.isVisible),
    weekId: params.showcase.weekId || '',
    startYmd: params.showcase.startYmd || '',
    endYmd: params.showcase.endYmd || '',
    isJointTie: Boolean(params.showcase.isJointTie),
    winners: params.showcase.winners.slice(0, 10).map((w) => ({
      customerName: (w.customerName || 'مشترك نيترو').trim().slice(0, 80),
      totalBytes: Math.max(0, Math.round(Number(w.totalBytes) || 0)),
    })),
    updatedAtMillis: Date.now(),
    updatedByUid: actorUid,
  };
  persistLocalWeeklyWinnerShowcase(next);

  const path = `${APP_SETTINGS_COLLECTION}/${SHOWCASE_DOC_ID}`;
  try {
    await setDoc(doc(db, APP_SETTINGS_COLLECTION, SHOWCASE_DOC_ID), {
      setting_id: SHOWCASE_DOC_ID,
      is_visible: next.isVisible,
      week_id: next.weekId,
      start_ymd: next.startYmd,
      end_ymd: next.endYmd,
      is_joint_tie: next.isJointTie,
      winners_json: JSON.stringify(next.winners),
      updated_by_uid: actorUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return next;
}

export async function saveWeeklyWinnerShowcase(params: {
  latestFinalizedArchive: WeeklyTopConsumerArchiveRecord | null;
  isVisible: boolean;
  adminUid: string;
}): Promise<WeeklyWinnerShowcaseConfig> {
  const actorUid = auth.currentUser?.uid || params.adminUid || 'mt-admin';
  const next = buildPublicWeeklyWinnerShowcase({
    latestFinalizedArchive: params.latestFinalizedArchive,
    isVisible: params.isVisible,
    actorUid,
    nowMillis: Date.now(),
  });
  return saveWeeklyWinnerShowcaseDirect({
    showcase: next,
    adminUid: actorUid,
  });
}

export function subscribeWeeklyWinnerRewardConfig(
  isAdmin: boolean,
  onUpdate: (cfg: WeeklyWinnerRewardConfig) => void
): Unsubscribe {
  if (!isAdmin || !auth.currentUser?.uid) {
    return () => {};
  }
  onUpdate(loadLocalWeeklyWinnerRewardConfig());
  const ref = doc(db, APP_SETTINGS_COLLECTION, REWARD_CONFIG_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(loadLocalWeeklyWinnerRewardConfig());
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const updatedAtObj = data.updated_at as { toMillis?: () => number } | undefined;
      const cfg: WeeklyWinnerRewardConfig = {
        autoSendEnabled: Boolean(data.auto_send_enabled),
        giftLabel:
          typeof data.gift_label === 'string' && data.gift_label.trim()
            ? data.gift_label.trim()
            : DEFAULT_WEEKLY_GIFT_LABEL,
        messageTemplate:
          typeof data.message_template === 'string' && data.message_template.trim()
            ? data.message_template.trim()
            : DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
        updatedAtMillis:
          typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : Date.now(),
        updatedByUid:
          typeof data.updated_by_uid === 'string' ? data.updated_by_uid : undefined,
      };
      persistLocalWeeklyWinnerRewardConfig(cfg);
      onUpdate(cfg);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${APP_SETTINGS_COLLECTION}/${REWARD_CONFIG_DOC_ID}`
      );
    }
  );
}

export async function saveWeeklyWinnerRewardConfig(params: {
  autoSendEnabled: boolean;
  giftLabel: string;
  messageTemplate: string;
  adminUid: string;
}): Promise<WeeklyWinnerRewardConfig> {
  const actorUid = params.adminUid || auth.currentUser?.uid || 'mt-admin';
  const cfg: WeeklyWinnerRewardConfig = {
    autoSendEnabled: Boolean(params.autoSendEnabled),
    giftLabel: (params.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL).trim().slice(0, 120),
    messageTemplate: (params.messageTemplate || DEFAULT_WEEKLY_CONGRATS_TEMPLATE)
      .trim()
      .slice(0, 500),
    updatedAtMillis: Date.now(),
    updatedByUid: actorUid,
  };
  persistLocalWeeklyWinnerRewardConfig(cfg);

  const path = `${APP_SETTINGS_COLLECTION}/${REWARD_CONFIG_DOC_ID}`;
  try {
    await setDoc(doc(db, APP_SETTINGS_COLLECTION, REWARD_CONFIG_DOC_ID), {
      setting_id: REWARD_CONFIG_DOC_ID,
      auto_send_enabled: cfg.autoSendEnabled,
      gift_label: cfg.giftLabel,
      message_template: cfg.messageTemplate,
      updated_by_uid: actorUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return cfg;
}

function parseCompetitionResetDoc(
  data: Record<string, unknown> | undefined
): WeeklyCompetitionResetState {
  if (!data) return DEFAULT_WEEKLY_COMPETITION_RESET;
  let baselinesByUid: Record<string, Record<string, WeeklyCompetitionBaselineBucket>> = {};
  if (typeof data.baselines_json === 'string' && data.baselines_json.trim()) {
    try {
      baselinesByUid = sanitizeBaselinesMap(JSON.parse(data.baselines_json));
    } catch {
      baselinesByUid = {};
    }
  }
  const updatedAtObj = data.updated_at as { toMillis?: () => number } | undefined;
  return {
    activeWeekId: typeof data.active_week_id === 'string' ? data.active_week_id : '',
    announcedWeekId:
      typeof data.announced_week_id === 'string' ? data.announced_week_id : '',
    resetAtMillis: Math.max(0, Math.floor(Number(data.reset_at_millis) || 0)),
    resetDateYmd: typeof data.reset_date_ymd === 'string' ? data.reset_date_ymd : '',
    baselinesByUid,
    resetRoundNumber: Math.max(0, Math.floor(Number(data.reset_round_number) || 0)),
    updatedByUid:
      typeof data.updated_by_uid === 'string' ? data.updated_by_uid : undefined,
    updatedAtMillis:
      typeof updatedAtObj?.toMillis === 'function' ? updatedAtObj.toMillis() : Date.now(),
  };
}

export function subscribeWeeklyCompetitionReset(
  isAdmin: boolean,
  onUpdate: (state: WeeklyCompetitionResetState) => void
): Unsubscribe {
  if (!isAdmin || !auth.currentUser?.uid) {
    return () => {};
  }
  onUpdate(loadLocalWeeklyCompetitionReset());
  const ref = doc(db, APP_SETTINGS_COLLECTION, COMPETITION_RESET_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(loadLocalWeeklyCompetitionReset());
        return;
      }
      const parsed = parseCompetitionResetDoc(snap.data() as Record<string, unknown>);
      persistLocalWeeklyCompetitionReset(parsed);
      onUpdate(parsed);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${APP_SETTINGS_COLLECTION}/${COMPETITION_RESET_DOC_ID}`
      );
    }
  );
}

export async function saveWeeklyCompetitionReset(params: {
  resetState: WeeklyCompetitionResetState;
  adminUid: string;
}): Promise<WeeklyCompetitionResetState> {
  const actorUid = auth.currentUser?.uid || params.adminUid || 'mt-admin';
  const sanitizedBaselines = sanitizeBaselinesMap(params.resetState.baselinesByUid);
  let baselinesJson = JSON.stringify(sanitizedBaselines);
  // Keep payload strictly inside firestore.rules 120,000-byte limit
  if (baselinesJson.length > 118_000) {
    const trimmedEntries = Object.entries(sanitizedBaselines)
      .sort((a, b) => {
        const sumA = Object.values(a[1]).reduce((acc, v) => acc + v.bytesUsed, 0);
        const sumB = Object.values(b[1]).reduce((acc, v) => acc + v.bytesUsed, 0);
        return sumB - sumA;
      })
      .slice(0, 600);
    baselinesJson = JSON.stringify(Object.fromEntries(trimmedEntries));
  }

  const next: WeeklyCompetitionResetState = {
    activeWeekId: params.resetState.activeWeekId || '',
    announcedWeekId: params.resetState.announcedWeekId || '',
    resetAtMillis: Math.max(0, Math.floor(params.resetState.resetAtMillis || 0)),
    resetDateYmd: params.resetState.resetDateYmd || '',
    baselinesByUid: sanitizedBaselines,
    resetRoundNumber: Math.max(
      0,
      Math.min(100_000, Math.floor(params.resetState.resetRoundNumber || 0))
    ),
    updatedByUid: actorUid,
    updatedAtMillis: Date.now(),
  };
  persistLocalWeeklyCompetitionReset(next);

  const path = `${APP_SETTINGS_COLLECTION}/${COMPETITION_RESET_DOC_ID}`;
  try {
    await setDoc(doc(db, APP_SETTINGS_COLLECTION, COMPETITION_RESET_DOC_ID), {
      setting_id: COMPETITION_RESET_DOC_ID,
      active_week_id: next.activeWeekId,
      announced_week_id: next.announcedWeekId,
      reset_at_millis: next.resetAtMillis,
      reset_date_ymd: next.resetDateYmd,
      baselines_json: baselinesJson,
      reset_round_number: next.resetRoundNumber,
      updated_by_uid: actorUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return next;
}

function parsePrizeCodeDoc(data: Record<string, unknown>): WeeklyPrizeCodeRecord | null {
  if (typeof data.id !== 'string' || typeof data.code !== 'string') return null;
  const statusRaw = String(data.status || 'AVAILABLE');
  const status =
    statusRaw === 'SENT' || statusRaw === 'DISABLED' ? statusRaw : 'AVAILABLE';
  return {
    id: data.id,
    code: data.code,
    codeHash: typeof data.code_hash === 'string' ? data.code_hash : '',
    maskedCode:
      typeof data.masked_code === 'string' && data.masked_code
        ? data.masked_code
        : maskWeeklyPrizeCode(data.code),
    label: typeof data.label === 'string' ? data.label : '',
    status,
    assignedWeekId:
      typeof data.assigned_week_id === 'string' && data.assigned_week_id
        ? data.assigned_week_id
        : null,
    assignedWinnerUid:
      typeof data.assigned_winner_uid === 'string' && data.assigned_winner_uid
        ? data.assigned_winner_uid
        : null,
    assignedWinnerName:
      typeof data.assigned_winner_name === 'string' && data.assigned_winner_name
        ? data.assigned_winner_name
        : null,
    sentAtMillis: Number(data.sent_at_millis) > 0 ? Number(data.sent_at_millis) : null,
    createdAtMillis: Number(data.created_at_millis) || Date.now(),
    createdByUid:
      typeof data.created_by_uid === 'string' ? data.created_by_uid : undefined,
  };
}

export function subscribeWeeklyPrizeCodes(
  isAdmin: boolean,
  onUpdate: (codes: WeeklyPrizeCodeRecord[]) => void
): Unsubscribe {
  if (!isAdmin || !auth.currentUser?.uid) {
    return () => {};
  }
  const q = query(
    collection(db, PRIZE_CODES_COLLECTION),
    orderBy('created_at_millis', 'desc'),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: WeeklyPrizeCodeRecord[] = [];
      snap.forEach((d) => {
        const parsed = parsePrizeCodeDoc(d.data() as Record<string, unknown>);
        if (parsed) rows.push(parsed);
      });
      onUpdate(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, PRIZE_CODES_COLLECTION);
    }
  );
}

export async function addBulkWeeklyPrizeCodes(params: {
  rawText: string;
  label: string;
  existingCodes: ReadonlyArray<WeeklyPrizeCodeRecord>;
  adminUid: string;
}): Promise<{
  addedCount: number;
  duplicateCount: number;
  invalidLines: string[];
}> {
  const actorUid = params.adminUid || auth.currentUser?.uid || 'mt-admin';
  const existingSet = new Set(params.existingCodes.map((c) => c.code));
  const parsed = parseBulkWeeklyPrizeCodes(params.rawText, existingSet);
  const cleanLabel = (params.label || DEFAULT_WEEKLY_GIFT_LABEL).trim().slice(0, 120);

  let addedCount = 0;
  let duplicateCount = parsed.duplicateCount;
  const baseNow = Date.now();

  for (let i = 0; i < parsed.validCodes.length; i += 1) {
    const code = parsed.validCodes[i];
    const codeHash = await sha256Hex(code);
    const id = `wpc_${codeHash.slice(0, 24)}`;
    const ref = doc(db, PRIZE_CODES_COLLECTION, id);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      duplicateCount += 1;
      continue;
    }
    try {
      await setDoc(ref, {
        id,
        code,
        code_hash: codeHash,
        masked_code: maskWeeklyPrizeCode(code),
        label: cleanLabel,
        status: 'AVAILABLE',
        assigned_week_id: '',
        assigned_winner_uid: '',
        assigned_winner_name: '',
        sent_at_millis: 0,
        created_at_millis: baseNow + i,
        created_by_uid: actorUid,
        updated_at: serverTimestamp(),
      });
      addedCount += 1;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `${PRIZE_CODES_COLLECTION}/${id}`
      );
    }
  }

  return {
    addedCount,
    duplicateCount,
    invalidLines: parsed.invalidLines,
  };
}

export async function deleteWeeklyPrizeCode(codeId: string): Promise<void> {
  const path = `${PRIZE_CODES_COLLECTION}/${codeId}`;
  try {
    await deleteDoc(doc(db, PRIZE_CODES_COLLECTION, codeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function parseDeliveryDoc(
  data: Record<string, unknown>
): WeeklyWinnerDeliveryRecord | null {
  if (typeof data.delivery_id !== 'string' || typeof data.prize_code !== 'string') {
    return null;
  }
  return {
    deliveryId: data.delivery_id,
    weekId: typeof data.week_id === 'string' ? data.week_id : '',
    startYmd: typeof data.start_ymd === 'string' ? data.start_ymd : '',
    endYmd: typeof data.end_ymd === 'string' ? data.end_ymd : '',
    winnerUid: typeof data.winner_uid === 'string' ? data.winner_uid : '',
    winnerName: typeof data.winner_name === 'string' ? data.winner_name : '',
    prizeCode: data.prize_code,
    maskedCode:
      typeof data.masked_code === 'string'
        ? data.masked_code
        : maskWeeklyPrizeCode(data.prize_code),
    giftLabel:
      typeof data.gift_label === 'string' && data.gift_label
        ? data.gift_label
        : DEFAULT_WEEKLY_GIFT_LABEL,
    sentAtMillis: Number(data.sent_at_millis) || 0,
    sentByUid: typeof data.sent_by_uid === 'string' ? data.sent_by_uid : '',
    acknowledgedAtMillis:
      Number(data.acknowledged_at_millis) > 0
        ? Number(data.acknowledged_at_millis)
        : null,
  };
}

export function subscribeAdminWeeklyWinnerDeliveries(
  isAdmin: boolean,
  onUpdate: (deliveries: WeeklyWinnerDeliveryRecord[]) => void
): Unsubscribe {
  if (!isAdmin || !auth.currentUser?.uid) {
    return () => {};
  }
  const q = query(
    collection(db, DELIVERIES_COLLECTION),
    orderBy('sent_at_millis', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: WeeklyWinnerDeliveryRecord[] = [];
      snap.forEach((d) => {
        const parsed = parseDeliveryDoc(d.data() as Record<string, unknown>);
        if (parsed) rows.push(parsed);
      });
      onUpdate(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, DELIVERIES_COLLECTION);
    }
  );
}

export function subscribeUserWeeklyWinnerDeliveries(
  uid: string | null | undefined,
  onUpdate: (deliveries: WeeklyWinnerDeliveryRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onUpdate([]);
    return () => {};
  }
  const q = query(
    collection(db, DELIVERIES_COLLECTION),
    where('winner_uid', '==', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: WeeklyWinnerDeliveryRecord[] = [];
      snap.forEach((d) => {
        const parsed = parseDeliveryDoc(d.data() as Record<string, unknown>);
        if (parsed) rows.push(parsed);
      });
      rows.sort((a, b) => b.sentAtMillis - a.sentAtMillis);
      onUpdate(rows);
    },
    () => {
      // Non-fatal if offline or unverified
    }
  );
}

export async function acknowledgeWeeklyWinnerDelivery(
  deliveryId: string
): Promise<void> {
  const path = `${DELIVERIES_COLLECTION}/${deliveryId}`;
  try {
    await updateDoc(doc(db, DELIVERIES_COLLECTION, deliveryId), {
      acknowledged_at_millis: Date.now(),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Executes deterministic FIFO prize code allocation for a finalized week:
 * 1. Verifies delivery doc does not already exist in Firestore (zero duplicate sends).
 * 2. Marks prize code as SENT in `/weekly_prize_codes/{codeId}`.
 * 3. Creates private `/weekly_winner_deliveries/{weekId}__{winnerUid}` receipt.
 * 4. Sends congratulatory message with the prize code into the winner's Support Chat thread.
 */
export async function executeWeeklyWinnerPrizeDeliveries(params: {
  archive: WeeklyTopConsumerArchiveRecord;
  existingDeliveries: ReadonlyArray<WeeklyWinnerDeliveryRecord>;
  prizeCodes: ReadonlyArray<WeeklyPrizeCodeRecord>;
  rewardConfig: WeeklyWinnerRewardConfig;
  customers: ReadonlyArray<AdminCustomerRecord>;
  adminUid: string;
  ignoreAutoSendFlag?: boolean;
}): Promise<{
  sentCount: number;
  outOfStockCount: number;
  alreadyDeliveredCount: number;
}> {
  const actorUid = params.adminUid || auth.currentUser?.uid || 'mt-admin';
  const plan = planWeeklyWinnerPrizeAllocations({
    archive: params.archive,
    existingDeliveries: params.existingDeliveries,
    prizeCodes: params.prizeCodes,
    rewardConfig: params.rewardConfig,
    actorUid,
    nowMillis: Date.now(),
    ignoreAutoSendFlag: params.ignoreAutoSendFlag,
  });

  let sentCount = 0;
  const customersByUid = new Map(params.customers.map((c) => [c.uid, c]));

  for (const item of plan.allocations) {
    const deliveryRef = doc(db, DELIVERIES_COLLECTION, item.deliveryRecord.deliveryId);
    const codeRef = doc(db, PRIZE_CODES_COLLECTION, item.updatedPrizeCodeRecord.id);

    const committed = await runTransaction(db, async (tx) => {
      const [deliverySnap, codeSnap] = await Promise.all([
        tx.get(deliveryRef),
        tx.get(codeRef),
      ]);
      if (deliverySnap.exists()) {
        return false;
      }
      if (!codeSnap.exists() || codeSnap.data()?.status !== 'AVAILABLE') {
        return false;
      }

      // 1. Mark prize code as SENT atomically
      tx.set(codeRef, {
        id: item.updatedPrizeCodeRecord.id,
        code: item.updatedPrizeCodeRecord.code,
        code_hash: item.updatedPrizeCodeRecord.codeHash,
        masked_code: item.updatedPrizeCodeRecord.maskedCode,
        label: item.updatedPrizeCodeRecord.label,
        status: 'SENT',
        assigned_week_id: item.updatedPrizeCodeRecord.assignedWeekId || params.archive.weekId,
        assigned_winner_uid: item.updatedPrizeCodeRecord.assignedWinnerUid || item.winner.uid,
        assigned_winner_name:
          item.updatedPrizeCodeRecord.assignedWinnerName || item.winner.customerName,
        sent_at_millis: item.updatedPrizeCodeRecord.sentAtMillis || Date.now(),
        created_at_millis: item.updatedPrizeCodeRecord.createdAtMillis,
        created_by_uid: item.updatedPrizeCodeRecord.createdByUid || actorUid,
        updated_at: serverTimestamp(),
      });

      // 2. Create private idempotent winner delivery receipt atomically
      tx.set(deliveryRef, {
        delivery_id: item.deliveryRecord.deliveryId,
        week_id: item.deliveryRecord.weekId,
        start_ymd: item.deliveryRecord.startYmd,
        end_ymd: item.deliveryRecord.endYmd,
        winner_uid: item.deliveryRecord.winnerUid,
        winner_name: item.deliveryRecord.winnerName,
        prize_code: item.deliveryRecord.prizeCode,
        masked_code: item.deliveryRecord.maskedCode,
        gift_label: item.deliveryRecord.giftLabel,
        sent_at_millis: item.deliveryRecord.sentAtMillis,
        sent_by_uid: actorUid,
        acknowledged_at_millis: 0,
        updated_at: serverTimestamp(),
      });

      return true;
    });

    if (!committed) {
      continue;
    }

    // 3. Dispatch automatic congratulatory message into winner's Support Chat thread (local + cloud)
    const cust = customersByUid.get(item.winner.uid);
    const chatMsg: ChatMessage = {
      id: `weekly-prize-${item.deliveryRecord.deliveryId}`,
      senderId: actorUid,
      isAdmin: true,
      text: item.chatMessageText,
      timestampMillis: item.deliveryRecord.sentAtMillis,
      deliveryStatus: 'DELIVERED',
      syncState: 'SYNCED',
    };
    await saveLocalSupportMessage({
      threadUid: item.winner.uid,
      userName: item.winner.customerName,
      userPhone: cust?.phone || '',
      message: chatMsg,
      incrementUnreadForAdmin: false,
    });
    await mirrorSupportMessageToCloudChat({
      threadUid: item.winner.uid,
      userName: item.winner.customerName,
      userPhone: cust?.phone || '',
      message: chatMsg,
      isAdminSender: true,
    });

    sentCount += 1;
  }

  return {
    sentCount,
    outOfStockCount: plan.outOfStockWinners.length,
    alreadyDeliveredCount: plan.alreadyDeliveredUids.length,
  };
}
