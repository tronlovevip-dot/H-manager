import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  CardFirstLoginGrantResult,
  CardTierAttemptsRule,
  WheelGovernanceConfig,
  WheelOddsMode,
  WheelPrizeOddsRule,
} from '../types/nitroFeatures';
import {
  clampRevealThresholdPercent,
  filterOutSpeedProfileCardTiers,
  validateWheelGovernanceConfig,
} from '../utils/wheelControlLogic';
import { isBundledAndroidWebView } from '../utils/apiBaseUrl';
import { tryFetchNitroJsonApi } from '../utils/nitroApiTransport';
import { claimFirstLoginCardAttemptsDirect } from './nitroCardsDirectFirestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';

const APP_SETTINGS_COLLECTION = 'app_settings';
const WHEEL_GOVERNANCE_DOC_ID = 'wheel_governance';
const LOCAL_WHEEL_GOV_CACHE_KEY = 'nitro_wheel_governance_cache_v1';

function readLocalCachedGovernance(): WheelGovernanceConfig | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LOCAL_WHEEL_GOV_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WheelGovernanceConfig;
  } catch {
    return null;
  }
}

function writeLocalCachedGovernance(config: WheelGovernanceConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LOCAL_WHEEL_GOV_CACHE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function parseGovernanceDocData(
  data: Record<string, unknown> | undefined
): WheelGovernanceConfig | null {
  if (!data) return null;
  try {
    const rawJson = typeof data.config_json === 'string' ? data.config_json : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as Partial<WheelGovernanceConfig>;
    return {
      gameEnabled: typeof parsed.gameEnabled === 'boolean' ? parsed.gameEnabled : true,
      revealThresholdPercent: clampRevealThresholdPercent(parsed.revealThresholdPercent),
      cardTierRules: Array.isArray(parsed.cardTierRules)
        ? filterOutSpeedProfileCardTiers(parsed.cardTierRules as CardTierAttemptsRule[])
        : [],
      oddsMode:
        parsed.oddsMode === 'UNIFIED' ? 'UNIFIED' : ('CUSTOM' as WheelOddsMode),
      unifiedRatePercent:
        typeof parsed.unifiedRatePercent === 'number'
          ? parsed.unifiedRatePercent
          : 25,
      selectedPrizeTierIds: Array.isArray(parsed.selectedPrizeTierIds)
        ? parsed.selectedPrizeTierIds.map(String)
        : [],
      prizeOddsRules: Array.isArray(parsed.prizeOddsRules)
        ? (parsed.prizeOddsRules as WheelPrizeOddsRule[])
        : [],
      updatedByUid: String(data.updated_by_uid ?? parsed.updatedByUid ?? ''),
      updatedAtMillis: Number(
        (data.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
          parsed.updatedAtMillis ??
          Date.now()
      ),
    };
  } catch {
    return null;
  }
}

export function subscribeWheelGovernance(
  onData: (config: WheelGovernanceConfig | null) => void
): Unsubscribe {
  const cached = readLocalCachedGovernance();
  if (cached) {
    onData(cached);
  }
  const ref = doc(db, APP_SETTINGS_COLLECTION, WHEEL_GOVERNANCE_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(readLocalCachedGovernance());
        return;
      }
      const parsed = parseGovernanceDocData(snap.data() as Record<string, unknown>);
      if (parsed) {
        writeLocalCachedGovernance(parsed);
      }
      onData(parsed);
    },
    () => {
      onData(readLocalCachedGovernance());
    }
  );
}

export async function fetchWheelGovernanceOnce(): Promise<WheelGovernanceConfig | null> {
  const path = `${APP_SETTINGS_COLLECTION}/${WHEEL_GOVERNANCE_DOC_ID}`;
  try {
    const snap = await getDoc(
      doc(db, APP_SETTINGS_COLLECTION, WHEEL_GOVERNANCE_DOC_ID)
    );
    if (!snap.exists()) return readLocalCachedGovernance();
    const parsed = parseGovernanceDocData(snap.data() as Record<string, unknown>);
    if (parsed) writeLocalCachedGovernance(parsed);
    return parsed;
  } catch (err) {
    const cached = readLocalCachedGovernance();
    if (cached) return cached;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveWheelGovernanceConfig(
  config: WheelGovernanceConfig,
  adminUid: string
): Promise<void> {
  const check = validateWheelGovernanceConfig(config);
  if (!check.valid) {
    throw new Error(check.errorsAr[0] || 'إعدادات بطائق نيترو غير صالحة.');
  }

  const normalized: WheelGovernanceConfig = {
    ...config,
    cardTierRules: filterOutSpeedProfileCardTiers(config.cardTierRules),
    gameEnabled: config.gameEnabled !== false,
    revealThresholdPercent: clampRevealThresholdPercent(config.revealThresholdPercent),
    updatedByUid: adminUid,
    updatedAtMillis: Date.now(),
  };

  const payloadJson = JSON.stringify({
    gameEnabled: normalized.gameEnabled,
    revealThresholdPercent: normalized.revealThresholdPercent,
    cardTierRules: normalized.cardTierRules,
    oddsMode: normalized.oddsMode,
    unifiedRatePercent: normalized.unifiedRatePercent,
    selectedPrizeTierIds: normalized.selectedPrizeTierIds,
    prizeOddsRules: normalized.prizeOddsRules,
    updatedAtMillis: normalized.updatedAtMillis,
  });

  writeLocalCachedGovernance(normalized);

  const path = `${APP_SETTINGS_COLLECTION}/${WHEEL_GOVERNANCE_DOC_ID}`;
  try {
    await setDoc(doc(db, APP_SETTINGS_COLLECTION, WHEEL_GOVERNANCE_DOC_ID), {
      setting_id: WHEEL_GOVERNANCE_DOC_ID,
      config_json: payloadJson,
      total_win_probability: check.totalWinProbability,
      odds_mode: normalized.oddsMode,
      updated_by_uid: adminUid,
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function claimFirstLoginCardAttempts(params: {
  cardCode: string;
  totalCardBytes: number;
  totalCardSeconds?: number;
  speedProfile?: string;
}): Promise<CardFirstLoginGrantResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return {
      ok: false,
      alreadyGranted: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'سجّل دخولك بحساب التطبيق أولاً لربط نقاط نيترو للكرت برصيدك التراكمي.',
    };
  }

  if (isBundledAndroidWebView()) {
    return claimFirstLoginCardAttemptsDirect(params);
  }

  try {
    const idToken = await user.getIdToken();
    const apiResult = await tryFetchNitroJsonApi<CardFirstLoginGrantResult>(
      '/api/nitro-cards/claim-card-attempts',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          cardCode: params.cardCode,
          totalCardBytes: params.totalCardBytes,
          totalCardSeconds: params.totalCardSeconds ?? 0,
          speedProfile: params.speedProfile ?? '',
        }),
      }
    );
    if (apiResult.available) {
      const json = apiResult.data;
      return {
        ok: Boolean(json.ok),
        alreadyGranted: Boolean(json.alreadyGranted),
        grantedAttempts:
          typeof json.grantedAttempts === 'number' ? json.grantedAttempts : 0,
        nextRemainingAttempts:
          typeof json.nextRemainingAttempts === 'number'
            ? json.nextRemainingAttempts
            : 0,
        matchedTierLabel: json.matchedTierLabel,
        messageAr: json.messageAr || '',
      };
    }
    return claimFirstLoginCardAttemptsDirect(params);
  } catch {
    return claimFirstLoginCardAttemptsDirect(params);
  }
}
