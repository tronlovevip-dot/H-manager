import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  HotspotConfig,
  HotspotScreen,
  SavedCard,
  SimulatedSession,
} from '../types/hotspot';
import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
  DailyUsagePoint,
  PortalSubRoute,
  RejectedVoucherAnalysisReport,
  SmartAlertSettings,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  UserProfile,
} from '../types/nitroFeatures';
import { claimFirstLoginCardAttempts } from '../services/wheelControlService';
import {
  checkAndEnforce900MbCap,
  enqueueSyncEvent,
  loadLocalCustomerVoucherUsages,
  loadLocalDailyUsage,
  loadLocalUsedVouchers,
  loadLocalVoucherSessions,
  loadPendingSyncQueue,
  saveLocalDailyUsagePoint,
  saveLocalUsedVouchers,
  saveLocalVoucherSessions,
  upsertLocalCustomer,
  upsertLocalCustomerVoucherUsage,
} from '../services/localNitroDb';
import {
  checkPreLoginVoucherBlock,
  fetchVoucherGuardContextForAnalysis,
  markGuardSessionLoggedOut,
  registerVoucherGuardAndSession,
  syncAccountVoucherUsageToGuard,
} from '../services/multiUseProtectionService';
import { analyzeRejectedVoucherUsage } from '../utils/rejectedVoucherAnalysisLogic';
import {
  AndroidBridge,
  type CaptivePortalStateSnapshot,
  loadDataSaverState,
  loadRecentVouchers,
  loadSmartAlertSettings,
  removeRecentVoucher,
  saveRecentVoucher,
  saveSmartAlertSettings,
} from '../utils/androidBridge';
import {
  buildUniformCardCredentials,
  createClearedVoucherSession,
  getDefaultSpeedOption,
  normalizeCardInput,
  parseDurationToSeconds,
  tickDurationString,
  validateCardCode,
} from '../utils/hotspotLogic';
import { dateYmdDaysAgo, formatDateYmd } from '../utils/nitroFeaturesLogic';
import {
  mergeLiveSessionTelemetry,
  recordVerifiedLoginVoucher,
  resolveGatewaySessionTransition,
  type LiveSessionCounterWatermark,
} from '../utils/usageReorgLogic';
import {
  buildManualQuickLoginToast,
  evaluateSessionToastThresholds,
  evaluateUnexpectedDisconnectExpiration,
  type HudToastItem,
} from '../utils/hudThemeLogic';
import { HudAudio } from '../utils/hudAudioEngine';
import {
  authenticateWithMikrotikGateway,
  canProbeMikrotikGateway,
  logoutFromMikrotikGateway,
  pollMikrotikGatewayStatus,
  probeMikrotikGatewayStatusDetailed,
  type MikrotikStatusSnapshot,
} from '../utils/mikrotikGateway';
import { resolveAuthorizedPortalRoute } from '../utils/adminAuthLogic';
import { sanitizeNotificationVoucherCode } from '../utils/liveNotificationLogic';

export interface UseHotspotSessionDomainParams {
  config: HotspotConfig;
  firebaseUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
  localActorUid: string;
  dailyUsageRecords: DailyUsagePoint[];
  setDailyUsageRecords: Dispatch<SetStateAction<DailyUsagePoint[]>>;
  usedVouchers: UsedVoucherRecord[];
  setUsedVouchers: Dispatch<SetStateAction<UsedVoucherRecord[]>>;
  voucherSessions: UsedVoucherSessionRecord[];
  setVoucherSessions: Dispatch<SetStateAction<UsedVoucherSessionRecord[]>>;
  customerVoucherUsages?: CustomerVoucherUsageRecord[];
  setCustomerVoucherUsages: Dispatch<
    SetStateAction<CustomerVoucherUsageRecord[]>
  >;
  adminCustomers: AdminCustomerRecord[];
  setAdminCustomers: Dispatch<SetStateAction<AdminCustomerRecord[]>>;
  setPendingSyncCount: Dispatch<SetStateAction<number>>;
  setActiveCardVoucherHash: Dispatch<SetStateAction<string>>;
  setActiveRoute: Dispatch<SetStateAction<PortalSubRoute>>;
  hydrateFromLocalStore: () => Promise<void>;
  onBriefNotice: (msg: string) => void;
}

export function useHotspotSessionDomain({
  config,
  firebaseUser,
  userProfile,
  setUserProfile,
  isVerifiedSession,
  isCloudAdmin,
  localActorUid,
  dailyUsageRecords,
  setDailyUsageRecords,
  usedVouchers,
  setUsedVouchers,
  voucherSessions,
  setVoucherSessions,
  customerVoucherUsages = [],
  setCustomerVoucherUsages,
  adminCustomers,
  setAdminCustomers,
  setPendingSyncCount,
  setActiveCardVoucherHash,
  setActiveRoute,
  hydrateFromLocalStore,
  onBriefNotice,
}: UseHotspotSessionDomainParams) {
  const defaultSpeed = getDefaultSpeedOption(config.speedOptions);

  const [screen, setScreen] = useState<HotspotScreen>('login');
  const [cardInput, setCardInput] = useState('');
  const [cardTouched, setCardTouched] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [selectedSpeedValue, setSelectedSpeedValue] = useState<string>(
    defaultSpeed?.value ?? ''
  );
  const [blockGoogleUpdates, setBlockGoogleUpdates] = useState<boolean>(() =>
    loadDataSaverState()
  );
  const [savedCards, setSavedCards] = useState<SavedCard[]>(() =>
    loadRecentVouchers()
  );
  const [session, setSession] = useState<SimulatedSession>({
    loggedIn: false,
    username: '',
    ip: '10.0.0.1',
    speedValue: defaultSpeed?.value ?? '',
    blockGoogleUpdates: loadDataSaverState(),
    bytesIn: 0,
    bytesOut: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    uptime: '0h0m0s',
  });
  const [popup, setPopup] = useState<{
    open: boolean;
    message: string;
    isError: boolean;
  }>({
    open: false,
    message: '',
    isError: false,
  });
  const [blockRemainingMs, setBlockRemainingMs] = useState(
    config.blockTimeMinutes * 60 * 1000
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isQuickLoginConnecting, setIsQuickLoginConnecting] = useState(false);
  const [quickLoginOpen, setQuickLoginOpen] = useState(false);
  const [isRefreshingTelemetry, setIsRefreshingTelemetry] = useState(false);
  const [alertSettings, setAlertSettings] = useState<SmartAlertSettings>(() =>
    loadSmartAlertSettings()
  );
  const [hudToasts, setHudToasts] = useState<HudToastItem[]>([]);
  const [triggeredAlertKeys, setTriggeredAlertKeys] = useState<string[]>([]);
  const [captivePortalState, setCaptivePortalState] =
    useState<CaptivePortalStateSnapshot>(() => AndroidBridge.getCaptivePortalState());
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [rejectedVoucherNotice, setRejectedVoucherNotice] =
    useState<RejectedVoucherAnalysisReport | null>(null);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const localActorUidRef = useRef(localActorUid);
  localActorUidRef.current = localActorUid;
  const dailyUsageRecordsRef = useRef(dailyUsageRecords);
  dailyUsageRecordsRef.current = dailyUsageRecords;
  const usedVouchersRef = useRef(usedVouchers);
  usedVouchersRef.current = usedVouchers;
  const voucherSessionsRef = useRef(voucherSessions);
  voucherSessionsRef.current = voucherSessions;
  const customerVoucherUsagesRef = useRef(customerVoucherUsages);
  customerVoucherUsagesRef.current = customerVoucherUsages;
  const adminCustomersRef = useRef(adminCustomers);
  adminCustomersRef.current = adminCustomers;
  const triggeredAlertKeysRef = useRef(triggeredAlertKeys);
  triggeredAlertKeysRef.current = triggeredAlertKeys;
  const alertSettingsRef = useRef(alertSettings);
  alertSettingsRef.current = alertSettings;
  const activeSessionIdRef = useRef<string>('');
  const telemetryWatermarkRef = useRef<LiveSessionCounterWatermark | null>(null);
  const inFlightTelemetryPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastQueuedTelemetryKeyRef = useRef<string>('');
  const logoutCooldownUntilRef = useRef<number>(0);
  const logoutInFlightRef = useRef<Promise<unknown> | null>(null);
  const sawFiniteQuotaForVoucherRef = useRef<string>('');
  const lastActiveSessionRef = useRef<{
    voucherCode: string;
    bytesIn: number;
    bytesOut: number;
    consumedBytes: number;
    remainBytesTotal: number;
    hasDataQuota: boolean;
    hasTimeLimit: boolean;
    remainSeconds: number;
  } | null>(null);

  // Sync Sound Engine setting
  useEffect(() => {
    HudAudio.installGlobalInteractionSounds();
    HudAudio.setEnabled(alertSettings.soundAlertsEnabled !== false);
  }, [alertSettings.soundAlertsEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncCaptiveState = () => {
      setCaptivePortalState(AndroidBridge.getCaptivePortalState());
    };
    const onPortalStateEvent = (ev: Event) => {
      const detail = (
        ev as CustomEvent<Partial<CaptivePortalStateSnapshot> | undefined>
      ).detail;
      if (detail && typeof detail === 'object') {
        setCaptivePortalState((prev) => ({
          supported: Boolean(detail.supported ?? prev.supported),
          wifiConnected: Boolean(detail.wifiConnected),
          captivePortalActive: Boolean(detail.captivePortalActive),
          launchedFromSystemPortal: Boolean(detail.launchedFromSystemPortal),
          hasSystemToken: Boolean(detail.hasSystemToken),
          validatedByOs: Boolean(detail.validatedByOs),
          gatewayIp:
            typeof detail.gatewayIp === 'string' && detail.gatewayIp.trim()
              ? detail.gatewayIp
              : null,
          ssid:
            typeof detail.ssid === 'string' && detail.ssid.trim()
              ? detail.ssid
              : null,
          lastValidationFailedReason:
            typeof detail.lastValidationFailedReason === 'string' &&
            detail.lastValidationFailedReason.trim()
              ? detail.lastValidationFailedReason
              : null,
          timestampMillis:
            typeof detail.timestampMillis === 'number' &&
            Number.isFinite(detail.timestampMillis)
              ? detail.timestampMillis
              : Date.now(),
        }));
        return;
      }
      syncCaptiveState();
    };
    syncCaptiveState();
    window.addEventListener('nitro:captive-portal-state', onPortalStateEvent);
    window.addEventListener('focus', syncCaptiveState);
    window.addEventListener('nitro:app-resume', syncCaptiveState);
    return () => {
      window.removeEventListener('nitro:captive-portal-state', onPortalStateEvent);
      window.removeEventListener('focus', syncCaptiveState);
      window.removeEventListener('nitro:app-resume', syncCaptiveState);
    };
  }, []);

  useEffect(() => {
    const visible = config.speedOptions.filter((opt) => opt.visible);
    if (visible.length === 0) return;
    const stillExists = visible.some((opt) => opt.value === selectedSpeedValue);
    if (!stillExists) {
      const def = getDefaultSpeedOption(config.speedOptions);
      if (def) setSelectedSpeedValue(def.value);
    }
  }, [config.speedOptions, selectedSpeedValue]);

  useEffect(() => {
    if (screen !== 'block') return;
    const timer = window.setInterval(() => {
      setBlockRemainingMs((prev) => {
        if (prev <= 1000) {
          setFailedAttempts(0);
          setScreen('login');
          return config.blockTimeMinutes * 60 * 1000;
        }
        return prev - 1000;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [screen, config.blockTimeMinutes]);

  // Real-time 1s uptime & countdown telemetry while session is active
  useEffect(() => {
    if (screen !== 'status' || !session.loggedIn) return;
    const clockTimer = window.setInterval(() => {
      setSession((prev) => ({
        ...prev,
        uptime: tickDurationString(prev.uptime, 1),
        sessionTimeLeft: prev.sessionTimeLeft
          ? tickDurationString(prev.sessionTimeLeft, -1)
          : '',
      }));
    }, 1000);
    return () => window.clearInterval(clockTimer);
  }, [screen, session.loggedIn]);

  // Unified live MikroTik telemetry synchronizer (used for external login detection, 5s auto-poll, resume events, and manual refresh)
  const syncLiveGatewayTelemetry = useCallback(async (): Promise<boolean> => {
    if (inFlightTelemetryPromiseRef.current) {
      return inFlightTelemetryPromiseRef.current;
    }

    const run = (async (): Promise<boolean> => {
      try {
        if (!sessionRef.current.loggedIn && logoutInFlightRef.current) {
          await logoutInFlightRef.current.catch(() => false);
        }
        if (
          !sessionRef.current.loggedIn &&
          Date.now() < logoutCooldownUntilRef.current
        ) {
          return false;
        }

        const probe = await probeMikrotikGatewayStatusDetailed(
          config.loginEndpoint
        );
        const liveSnapshot = probe.snapshot;
        if (!liveSnapshot) {
          if (
            probe.explicitlyLoggedOut &&
            sessionRef.current.loggedIn &&
            Date.now() >= logoutCooldownUntilRef.current
          ) {
            const activeSnap = lastActiveSessionRef.current;
            const currentSess = sessionRef.current;
            const voucherCode =
              activeSnap?.voucherCode || currentSess.username || 'ACTIVE';
            const consumedBytes = Math.max(
              activeSnap?.consumedBytes ?? 0,
              currentSess.bytesIn + currentSess.bytesOut
            );
            const remainBytes =
              activeSnap?.remainBytesTotal ?? currentSess.remainBytesTotal;
            const hasTimeLimit =
              activeSnap?.hasTimeLimit ??
              currentSess.sessionTimeLeft.trim().length > 0;
            const remainSeconds =
              activeSnap?.remainSeconds ??
              (hasTimeLimit
                ? parseDurationToSeconds(currentSess.sessionTimeLeft)
                : 0);
            const hasDataQuota =
              activeSnap?.hasDataQuota ??
              (remainBytes > 0 ||
                sawFiniteQuotaForVoucherRef.current === voucherCode);

            lastActiveSessionRef.current = null;
            activeSessionIdRef.current = '';
            telemetryWatermarkRef.current = null;
            lastQueuedTelemetryKeyRef.current = '';
            sawFiniteQuotaForVoucherRef.current = '';
            AndroidBridge.syncLiveHotspotTelemetry({
              loggedIn: false,
              username: '',
              bytesIn: 0,
              bytesOut: 0,
              remainBytes: null,
              uptime: '0h0m0s',
              timeLeft: '',
              hasDataQuota: false,
              hasTimeLimit: false,
              telemetryKnown: false,
            });
            const cleared = createClearedVoucherSession(currentSess);
            sessionRef.current = cleared;
            setSession(cleared);
            setActiveCardVoucherHash('');
            setScreen('login');

            const disconnectEval = evaluateUnexpectedDisconnectExpiration({
              voucherCode,
              consumedBytes,
              remainBytes,
              hasDataQuota,
              hasTimeLimit,
              remainSeconds,
              expirationHint: probe.expirationErrorHint,
              triggeredKeys: triggeredAlertKeysRef.current,
              quotaAlertEnabled:
                alertSettingsRef.current.quotaAlertEnabled !== false,
              timeAlertEnabled:
                alertSettingsRef.current.timeAlertEnabled !== false,
            });

            if (disconnectEval.newToasts.length > 0) {
              setTriggeredAlertKeys(disconnectEval.nextTriggeredKeys);
              if (!AndroidBridge.isNotificationsSnoozed()) {
                AndroidBridge.haptic('error');
                setHudToasts((prev) =>
                  [...disconnectEval.newToasts, ...prev].slice(0, 3)
                );
                setQuickLoginOpen(true);
                const soundOn =
                  alertSettingsRef.current.soundAlertsEnabled !== false;
                for (const toast of disconnectEval.newToasts) {
                  void AndroidBridge.dispatchSessionOsNotification(
                    toast,
                    soundOn
                  );
                }
              }
            }
          }
          return false;
        }

        if (
          !sessionRef.current.loggedIn &&
          Date.now() < logoutCooldownUntilRef.current
        ) {
          return false;
        }

        const currentSession = sessionRef.current;
        let currentVouchers = usedVouchersRef.current;
        let currentSessions = voucherSessionsRef.current;
        let currentDailyRecords = dailyUsageRecordsRef.current;

        if (
          !currentSession.loggedIn &&
          isVerifiedSession &&
          currentVouchers.length === 0 &&
          currentSessions.length === 0
        ) {
          const [storedVouchers, storedSessions, storedDaily] =
            await Promise.all([
              loadLocalUsedVouchers(),
              loadLocalVoucherSessions(),
              currentDailyRecords.length === 0
                ? loadLocalDailyUsage()
                : Promise.resolve(currentDailyRecords),
            ]);
          if (storedVouchers.length > 0) currentVouchers = storedVouchers;
          if (storedSessions.length > 0) currentSessions = storedSessions;
          if (storedDaily.length > 0) {
            currentDailyRecords = storedDaily;
            dailyUsageRecordsRef.current = storedDaily;
          }
        }

        const transition = resolveGatewaySessionTransition({
          currentSession,
          snapshot: liveSnapshot,
          existingVouchers: currentVouchers,
          existingSessions: currentSessions,
          activeSessionId: activeSessionIdRef.current,
          nowMillis: Date.now(),
        });

        activeSessionIdRef.current = transition.nextSessionId;
        setActiveSessionId(transition.nextSessionId);
        currentVouchers = transition.nextVouchers;
        currentSessions = transition.nextSessions;

        if (transition.shouldTransitionToStatus) {
          setFailedAttempts(0);
          setScreen('status');
          const transitionSpeedLabel =
            config.speedOptions.find((s) => s.value === currentSession.speedValue)
              ?.name || currentSession.speedValue;
          AndroidBridge.notifyLoginSuccess(
            sanitizeNotificationVoucherCode(transition.resolvedVoucher),
            transitionSpeedLabel
          );
          if (transition.shouldSaveRecentVoucher) {
            setSavedCards(saveRecentVoucher(transition.resolvedVoucher));
          }
        }

        const todayKey = formatDateYmd();
        const uptimeSeconds = parseDurationToSeconds(
          liveSnapshot.uptime ?? currentSession.uptime
        );

        const merged = mergeLiveSessionTelemetry({
          currentSession,
          snapshot: liveSnapshot,
          todayKey,
          activeSessionId: transition.nextSessionId,
          lastWatermark: telemetryWatermarkRef.current,
          existingDailyRecords: currentDailyRecords,
          existingVouchers: currentVouchers,
          existingSessions: currentSessions,
          uptimeSeconds,
          nowMillis: Date.now(),
        });

        telemetryWatermarkRef.current = merged.nextWatermark;
        sessionRef.current = merged.nextSession;
        const cleanVoucherForSync = sanitizeNotificationVoucherCode(
          merged.nextSession.username
        );
        const resolvedQuotaKey = cleanVoucherForSync || 'ACTIVE';
        if (
          !liveSnapshot.hasUnlimitedData &&
          ((typeof liveSnapshot.remainBytesTotal === 'number' &&
            liveSnapshot.remainBytesTotal > 0) ||
            merged.nextSession.remainBytesTotal > 0)
        ) {
          sawFiniteQuotaForVoucherRef.current = resolvedQuotaKey;
        } else if (
          liveSnapshot.hasUnlimitedData ||
          (sawFiniteQuotaForVoucherRef.current &&
            sawFiniteQuotaForVoucherRef.current !== resolvedQuotaKey)
        ) {
          sawFiniteQuotaForVoucherRef.current = '';
        }
        const mergedConsumedBytes = Math.max(
          0,
          merged.nextSession.bytesIn + merged.nextSession.bytesOut
        );
        const mergedHasTimeLimit =
          merged.nextSession.sessionTimeLeft.trim().length > 0;
        const effectiveHasDataQuota =
          Boolean(merged.nextSession.hasDataQuota) ||
          sawFiniteQuotaForVoucherRef.current === resolvedQuotaKey ||
          merged.nextSession.remainBytesTotal > 0;
        const remainKnown =
          Boolean(merged.nextSession.remainBytesKnown) ||
          effectiveHasDataQuota ||
          Boolean(liveSnapshot.hasUnlimitedData);
        const timeKnown =
          Boolean(merged.nextSession.timeLeftKnown) ||
          mergedHasTimeLimit ||
          Boolean(liveSnapshot.hasUnlimitedTime);
        const telemetryKnown = remainKnown || timeKnown;
        lastActiveSessionRef.current = {
          voucherCode: resolvedQuotaKey,
          bytesIn: merged.nextSession.bytesIn,
          bytesOut: merged.nextSession.bytesOut,
          consumedBytes: mergedConsumedBytes,
          remainBytesTotal: merged.nextSession.remainBytesTotal,
          hasDataQuota: effectiveHasDataQuota,
          hasTimeLimit: mergedHasTimeLimit,
          remainSeconds: mergedHasTimeLimit
            ? parseDurationToSeconds(merged.nextSession.sessionTimeLeft)
            : 0,
        };
        setSession(merged.nextSession);

        const activeSpeedProfile =
          config.speedOptions.find((s) => s.value === merged.nextSession.speedValue)
            ?.name || merged.nextSession.speedValue;
        AndroidBridge.syncLiveHotspotTelemetry({
          loggedIn: true,
          username: cleanVoucherForSync,
          bytesIn: merged.nextSession.bytesIn,
          bytesOut: merged.nextSession.bytesOut,
          remainBytes: remainKnown ? merged.nextSession.remainBytesTotal : null,
          uptime: merged.nextSession.uptime,
          timeLeft: merged.nextSession.sessionTimeLeft,
          validity: merged.nextSession.validity ?? liveSnapshot.validity ?? '',
          hasDataQuota: effectiveHasDataQuota,
          hasTimeLimit: mergedHasTimeLimit,
          telemetryKnown,
          speedProfile: activeSpeedProfile,
        });

        if (merged.activeVoucher) {
          usedVouchersRef.current = merged.nextVouchers;
          voucherSessionsRef.current = merged.nextSessions;
          setUsedVouchers(merged.nextVouchers);
          setVoucherSessions(merged.nextSessions);

          const telemetryKey = `${todayKey}|${merged.activeVoucher}|${merged.nextDailyPoint.bytesUsed}|${merged.nextDailyPoint.rxBytes ?? 0}|${merged.nextDailyPoint.txBytes ?? 0}|${merged.nextDailyPoint.secondsUsed}|${merged.nextSession.remainBytesTotal}`;
          if (
            merged.hasUsageChanged ||
            transition.shouldTransitionToStatus ||
            telemetryKey !== lastQueuedTelemetryKeyRef.current
          ) {
            lastQueuedTelemetryKeyRef.current = telemetryKey;
            const actorUid = localActorUidRef.current;
            const customerName =
              userProfileRef.current?.fullName || 'مشترك نيترو';

            await Promise.all([
              saveLocalDailyUsagePoint(merged.nextDailyPoint),
              saveLocalUsedVouchers(merged.nextVouchers),
              saveLocalVoucherSessions(merged.nextSessions),
            ]);

            const activeVoucherRow = merged.nextVouchers.find(
              (v) => v.voucherCode.trim() === merged.activeVoucher
            );
            const nextCustVouchers = await upsertLocalCustomerVoucherUsage({
              uid: actorUid,
              customerName,
              voucherCode: merged.activeVoucher,
              status: activeVoucherRow?.status ?? 'ACTIVE',
              dateYmd: todayKey,
              bytesUsed: merged.nextDailyPoint.bytesUsed,
              downloadBytes: merged.nextDailyPoint.rxBytes ?? 0,
              uploadBytes: merged.nextDailyPoint.txBytes ?? 0,
              secondsUsed: merged.nextDailyPoint.secondsUsed,
              remainBytes: merged.nextSession.remainBytesTotal,
              hasDataQuota: effectiveHasDataQuota,
              incrementSessions: transition.shouldTransitionToStatus ? 1 : 0,
            });
            setCustomerVoucherUsages(nextCustVouchers);

            await enqueueSyncEvent('DAILY_USAGE_DELTA', {
              ...merged.nextDailyPoint,
              uid: actorUid,
              customerName,
              hasDataQuota: effectiveHasDataQuota,
            });
            await checkAndEnforce900MbCap(merged.activeVoucher);

            const refreshedDaily = await loadLocalDailyUsage();
            dailyUsageRecordsRef.current = refreshedDaily;
            setDailyUsageRecords(refreshedDaily);
            const totalForVoucherAcrossDays = refreshedDaily
              .filter((r) => r.voucherCode.trim() === merged.activeVoucher)
              .reduce((sum, r) => sum + Math.max(0, r.bytesUsed), 0);
            const totalSecsAcrossDays = refreshedDaily
              .filter((r) => r.voucherCode.trim() === merged.activeVoucher)
              .reduce((sum, r) => sum + Math.max(0, r.secondsUsed), 0);
            void syncAccountVoucherUsageToGuard({
              voucherCode: merged.activeVoucher,
              uid: actorUid,
              accountName: customerName,
              bytesUsed: Math.max(
                activeVoucherRow?.totalBytesUsed ?? 0,
                totalForVoucherAcrossDays,
                merged.nextDailyPoint.bytesUsed
              ),
              secondsUsed: Math.max(
                totalSecsAcrossDays,
                merged.nextDailyPoint.secondsUsed
              ),
              remainBytes: merged.nextSession.remainBytesTotal,
              sessionsCount: Math.max(1, activeVoucherRow?.sessionsCount ?? 1),
              lastUsedAtMillis: Date.now(),
            });
          }
        }

        return true;
      } catch {
        return false;
      } finally {
        inFlightTelemetryPromiseRef.current = null;
      }
    })();

    inFlightTelemetryPromiseRef.current = run;
    return run;
  }, [
    config.loginEndpoint,
    config.speedOptions,
    isVerifiedSession,
    setActiveCardVoucherHash,
    setCustomerVoucherUsages,
    setDailyUsageRecords,
    setUsedVouchers,
    setVoucherSessions,
  ]);

  // Unified Gateway Monitor:
  // - When logged out: detects isolated/external hotspot logins immediately on mount, config changes,
  //   app resume, window focus, visibility restore, Wi-Fi/network changes, and visible periodic checks.
  // - When logged in: polls live telemetry every 5s and on resume/focus.
  useEffect(() => {
    const canProbe = canProbeMikrotikGateway(config.loginEndpoint);
    if (!session.loggedIn && !canProbe) return;

    let cancelled = false;

    const triggerPollIfVisible = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncLiveGatewayTelemetry();
    };

    const initialTimer = session.loggedIn
      ? window.setTimeout(triggerPollIfVisible, 1200)
      : window.setTimeout(() => {
          if (!cancelled) void syncLiveGatewayTelemetry();
        }, 0);
    const quotaTimer = window.setInterval(
      triggerPollIfVisible,
      session.loggedIn ? 5000 : 4000
    );

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        triggerPollIfVisible();
      }
    };
    const handleWindowResume = () => {
      triggerPollIfVisible();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    window.addEventListener('focus', handleWindowResume);
    window.addEventListener('pageshow', handleWindowResume);
    window.addEventListener('online', handleWindowResume);
    window.addEventListener('nitro:app-resume', handleWindowResume);
    window.addEventListener('nitro:wifi-change', handleWindowResume);
    window.addEventListener('nitro:network-change', handleWindowResume);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(quotaTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      window.removeEventListener('focus', handleWindowResume);
      window.removeEventListener('pageshow', handleWindowResume);
      window.removeEventListener('online', handleWindowResume);
      window.removeEventListener('nitro:app-resume', handleWindowResume);
      window.removeEventListener('nitro:wifi-change', handleWindowResume);
      window.removeEventListener('nitro:network-change', handleWindowResume);
    };
  }, [config.loginEndpoint, session.loggedIn, syncLiveGatewayTelemetry]);

  // Specialized Quota & Time Alert Watcher using user-customized settings
  useEffect(() => {
    if (!session.loggedIn) return;
    const voucherKey = session.username || 'ACTIVE';
    if (session.remainBytesTotal > 0) {
      sawFiniteQuotaForVoucherRef.current = voucherKey;
    }
    const consumedBytes = Math.max(0, session.bytesIn + session.bytesOut);
    const totalBytes = consumedBytes + session.remainBytesTotal;
    const hasDataQuota =
      totalBytes > 0 &&
      (session.remainBytesTotal > 0 ||
        sawFiniteQuotaForVoucherRef.current === voucherKey);
    const hasTimeLimit = session.sessionTimeLeft.trim().length > 0;
    const remainSeconds = hasTimeLimit
      ? parseDurationToSeconds(session.sessionTimeLeft)
      : 0;

    lastActiveSessionRef.current = {
      voucherCode: voucherKey,
      bytesIn: session.bytesIn,
      bytesOut: session.bytesOut,
      consumedBytes,
      remainBytesTotal: session.remainBytesTotal,
      hasDataQuota,
      hasTimeLimit,
      remainSeconds,
    };

    if (!hasDataQuota && !hasTimeLimit) return;

    const result = evaluateSessionToastThresholds({
      remainBytes: session.remainBytesTotal,
      totalBytes,
      consumedBytes,
      remainSeconds,
      voucherCode: session.username,
      triggeredKeys: triggeredAlertKeys,
      quotaWarningPercent: alertSettings.quotaWarningPercent ?? 20,
      timeWarningMinutes: alertSettings.timeWarningMinutes ?? 15,
      quotaAlertEnabled: alertSettings.quotaAlertEnabled !== false,
      timeAlertEnabled: alertSettings.timeAlertEnabled !== false,
      hasDataQuota,
      hasTimeLimit,
    });
    if (result.newToasts.length > 0) {
      setTriggeredAlertKeys(result.nextTriggeredKeys);
      if (AndroidBridge.isNotificationsSnoozed()) {
        return;
      }
      AndroidBridge.haptic('error');
      setHudToasts((prev) => [...result.newToasts, ...prev].slice(0, 3));
      if (result.newToasts.some((toast) => toast.quickLoginEnabled)) {
        setQuickLoginOpen(true);
      }
      const soundOn = alertSettings.soundAlertsEnabled !== false;
      for (const toast of result.newToasts) {
        void AndroidBridge.dispatchSessionOsNotification(toast, soundOn);
      }
    }
  }, [
    session.loggedIn,
    session.remainBytesTotal,
    session.bytesIn,
    session.bytesOut,
    session.sessionTimeLeft,
    session.username,
    triggeredAlertKeys,
    alertSettings.quotaWarningPercent,
    alertSettings.timeWarningMinutes,
    alertSettings.quotaAlertEnabled,
    alertSettings.timeAlertEnabled,
    alertSettings.soundAlertsEnabled,
  ]);

  const visibleSpeeds = useMemo(
    () => config.speedOptions.filter((opt) => opt.visible),
    [config.speedOptions]
  );
  const sessionSpeedObj = useMemo(
    () =>
      visibleSpeeds.find((opt) => opt.value === session.speedValue) ??
      visibleSpeeds[0],
    [visibleSpeeds, session.speedValue]
  );

  // Real 7-day MB series computed strictly from local dailyUsageRecords
  const realDailyMbSeries = useMemo(() => {
    const out: number[] = [];
    for (let d = 6; d >= 0; d--) {
      const ymd = dateYmdDaysAgo(d);
      const dayBytes = dailyUsageRecords
        .filter((r) => r.date === ymd)
        .reduce((sum, r) => sum + Math.max(0, r.bytesUsed), 0);
      out.push(Math.round(dayBytes / (1024 * 1024)));
    }
    return out;
  }, [dailyUsageRecords]);

  const cardValidation = validateCardCode(cardInput);
  const showCardError = cardTouched && !cardValidation.valid;
  const showCardSuccess = cardInput.length > 0 && cardValidation.valid;

  function handleDismissHudToast(id: string) {
    setHudToasts((prev) => {
      const target = prev.find((item) => item.id === id);
      const next = prev.filter((item) => item.id !== id);
      if (target?.quickLoginEnabled && !next.some((item) => item.quickLoginEnabled)) {
        setQuickLoginOpen(false);
      }
      return next;
    });
  }

  function handleClearAllHudToasts() {
    setHudToasts([]);
    setQuickLoginOpen(false);
  }

  function handleCloseQuickLogin() {
    setQuickLoginOpen(false);
  }

  const openQuickLoginFromNotification = useCallback(
    (reason?: 'quota_exhausted' | 'time_expired') => {
      setHudToasts((prev) => {
        const hasExpirationToast = prev.some(
          (t) =>
            t.quickLoginEnabled ||
            t.category === 'QUOTA_EXHAUSTED' ||
            t.category === 'TIME_EXPIRED'
        );
        if (hasExpirationToast) {
          return prev;
        }
        const snap = lastActiveSessionRef.current;
        const sess = sessionRef.current;
        const fallbackConsumed = Math.max(
          snap?.consumedBytes ?? 0,
          sess.bytesIn + sess.bytesOut
        );
        const fallbackCode = snap?.voucherCode || sess.username || '';
        const synthetic = buildManualQuickLoginToast({
          reason: reason ?? 'quota_exhausted',
          consumedBytes: fallbackConsumed,
          voucherCode: fallbackCode,
        });
        return [synthetic, ...prev].slice(0, 3);
      });
      setQuickLoginOpen(true);
    },
    []
  );

  const clearLocalHotspotSession = useCallback(
    (options?: { skipGuardMark?: boolean; noticeMessage?: string }) => {
      const prevSessionId = activeSessionIdRef.current;
      const prevUsername = sessionRef.current.username;
      if (!options?.skipGuardMark && prevSessionId && prevUsername) {
        void markGuardSessionLoggedOut({
          voucherCode: prevUsername,
          sessionId: prevSessionId,
        });
      }
      logoutCooldownUntilRef.current = Date.now() + 3500;
      const logoutPromise = logoutFromMikrotikGateway(
        config.loginEndpoint
      ).finally(() => {
        if (logoutInFlightRef.current === logoutPromise) {
          logoutInFlightRef.current = null;
        }
      });
      logoutInFlightRef.current = logoutPromise;

      AndroidBridge.notifyLogout();
      AndroidBridge.syncLiveHotspotTelemetry({
        loggedIn: false,
        username: '',
        bytesIn: 0,
        bytesOut: 0,
        remainBytes: null,
        uptime: '0h0m0s',
        timeLeft: '',
        hasDataQuota: false,
        hasTimeLimit: false,
        telemetryKnown: false,
      });
      activeSessionIdRef.current = '';
      setActiveSessionId('');
      telemetryWatermarkRef.current = null;
      lastQueuedTelemetryKeyRef.current = '';
      sawFiniteQuotaForVoucherRef.current = '';
      lastActiveSessionRef.current = null;
      const cleared = createClearedVoucherSession(sessionRef.current);
      sessionRef.current = cleared;
      setSession(cleared);
      setActiveCardVoucherHash('');
      setTriggeredAlertKeys([]);
      setQuickLoginOpen(false);
      setScreen('login');
      setActiveRoute('home');
      if (options?.noticeMessage) {
        onBriefNotice(options.noticeMessage);
      }
    },
    [config.loginEndpoint, onBriefNotice, setActiveCardVoucherHash, setActiveRoute]
  );

  function handleVoucherLogout() {
    clearLocalHotspotSession({
      noticeMessage: 'تم تسجيل الخروج من الكرت في النظام.',
    });
  }

  const handleForceVoucherLogoutByOwner = useCallback(
    async (reasonMessageAr: string) => {
      clearLocalHotspotSession({ skipGuardMark: true });
      AndroidBridge.haptic('error');
      setPopup({
        open: true,
        message: reasonMessageAr,
        isError: true,
      });
    },
    [clearLocalHotspotSession]
  );

  function handleHudToastAction(toast: HudToastItem) {
    if (
      toast.quickLoginEnabled ||
      toast.category === 'QUOTA_EXHAUSTED' ||
      toast.category === 'TIME_EXPIRED'
    ) {
      AndroidBridge.haptic('medium');
      setQuickLoginOpen(true);
      return;
    }

    handleDismissHudToast(toast.id);
    if (toast.category === 'QUOTA_LOW') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('nitro:deep-link', {
            detail: {
              route: 'app-usage',
              alertType: 'quota_low',
            },
          })
        );
      } else {
        setActiveRoute(
          resolveAuthorizedPortalRoute(
            'usage-analytics',
            isCloudAdmin,
            isVerifiedSession
          )
        );
      }
    } else if (toast.category === 'TIME_EXPIRING') {
      setActiveRoute(
        resolveAuthorizedPortalRoute(
          'usage-analytics',
          isCloudAdmin,
          isVerifiedSession
        )
      );
    }
  }

  function handleUpdateAlertSettings(next: SmartAlertSettings) {
    const prevQuotaOn = alertSettings.quotaAlertEnabled !== false;
    const nextQuotaOn = next.quotaAlertEnabled !== false;
    const prevTimeOn = alertSettings.timeAlertEnabled !== false;
    const nextTimeOn = next.timeAlertEnabled !== false;

    if ((!prevQuotaOn && nextQuotaOn) || (!prevTimeOn && nextTimeOn)) {
      setTriggeredAlertKeys((prevKeys) =>
        prevKeys.filter((key) => {
          if (!prevQuotaOn && nextQuotaOn && key.includes(':QUOTA_')) {
            return false;
          }
          if (!prevTimeOn && nextTimeOn && key.includes(':TIME_')) {
            return false;
          }
          return true;
        })
      );
    }

    setAlertSettings(next);
    saveSmartAlertSettings(next);
    HudAudio.setEnabled(next.soundAlertsEnabled !== false);
  }

  function handleCardChange(raw: string) {
    const normalized = normalizeCardInput(raw, {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    });
    setCardInput(normalized);
    setCardTouched(normalized.length >= 4);
  }

  async function finalizeSuccessfulVoucherLogin(
    submittedUsername: string,
    liveStatus: MikrotikStatusSnapshot | null | undefined,
    liveRouterConnected: boolean
  ) {
    setFailedAttempts(0);
    setSavedCards(saveRecentVoucher(submittedUsername));

    const freshRemain = liveStatus?.remainBytesTotal ?? 0;
    const freshIn = liveStatus?.bytesIn ?? 0;
    const freshOut = liveStatus?.bytesOut ?? 0;
    const verifiedCode =
      sanitizeNotificationVoucherCode(liveStatus?.username) ||
      sanitizeNotificationVoucherCode(submittedUsername) ||
      submittedUsername.trim();
    const speedOption = visibleSpeeds.find(
      (s) => s.value === selectedSpeedValue
    );
    const speedLabel =
      speedOption?.name || selectedSpeedValue || 'السرعة الافتراضية';
    const sessionId = `sess_${verifiedCode}_${Date.now()}`;
    const initialUptimeSeconds = parseDurationToSeconds(
      liveStatus?.uptime ?? '0h0m1s'
    );
    activeSessionIdRef.current = sessionId;
    setActiveSessionId(sessionId);
    telemetryWatermarkRef.current = {
      sessionId,
      voucherCode: verifiedCode,
      rxBytes: freshOut,
      txBytes: freshIn,
      secondsUsed: initialUptimeSeconds,
    };

    const remainProvided =
      typeof liveStatus?.remainBytesTotal === 'number' ||
      Boolean(liveStatus?.hasUnlimitedData);
    const timeProvided =
      Boolean(liveStatus?.sessionTimeLeft?.trim()) ||
      Boolean(liveStatus?.hasUnlimitedTime);
    const remainKnown = remainProvided;
    const timeKnown = timeProvided;
    const loginTelemetryKnown = remainKnown || timeKnown;

    const hasFiniteQuota =
      typeof liveStatus?.remainBytesTotal === 'number'
        ? liveStatus.remainBytesTotal > 0
        : Boolean(liveStatus?.hasUnlimitedData)
        ? false
        : freshRemain > 0;
    if (hasFiniteQuota) {
      sawFiniteQuotaForVoucherRef.current =
        sanitizeNotificationVoucherCode(verifiedCode) || 'ACTIVE';
    } else {
      sawFiniteQuotaForVoucherRef.current = '';
    }

    const timeLeftStr = liveStatus?.sessionTimeLeft ?? '';
    const hasTimeLimit = timeLeftStr.trim().length > 0;
    lastActiveSessionRef.current = {
      voucherCode: sanitizeNotificationVoucherCode(verifiedCode) || 'ACTIVE',
      bytesIn: freshIn,
      bytesOut: freshOut,
      consumedBytes: Math.max(0, freshIn + freshOut),
      remainBytesTotal: freshRemain,
      hasDataQuota: hasFiniteQuota,
      hasTimeLimit,
      remainSeconds: hasTimeLimit ? parseDurationToSeconds(timeLeftStr) : 0,
    };

    setTriggeredAlertKeys((prev) =>
      prev.filter((key) => !key.startsWith(`${verifiedCode || 'ACTIVE'}:`))
    );
    setHudToasts((prev) =>
      prev.filter(
        (t) =>
          !t.quickLoginEnabled &&
          t.category !== 'QUOTA_EXHAUSTED' &&
          t.category !== 'TIME_EXPIRED'
      )
    );
    setQuickLoginOpen(false);

    const nextSess: SimulatedSession = {
      loggedIn: true,
      username: verifiedCode,
      ip: liveStatus?.ip ?? '10.0.0.1',
      speedValue: selectedSpeedValue,
      blockGoogleUpdates,
      bytesIn: freshIn,
      bytesOut: freshOut,
      remainBytesTotal: freshRemain,
      uptime: liveStatus?.uptime ?? '0h0m1s',
      sessionTimeLeft: timeLeftStr,
      validity: liveStatus?.validity,
      hasDataQuota: hasFiniteQuota,
      remainBytesKnown: remainKnown,
      timeLeftKnown: timeKnown,
    };
    sessionRef.current = nextSess;
    setSession(nextSess);

    AndroidBridge.syncLiveHotspotTelemetry({
      loggedIn: true,
      username: sanitizeNotificationVoucherCode(verifiedCode),
      bytesIn: freshIn,
      bytesOut: freshOut,
      remainBytes: remainKnown ? freshRemain : null,
      uptime: liveStatus?.uptime ?? '0h0m1s',
      timeLeft: timeLeftStr,
      validity: liveStatus?.validity ?? '',
      hasDataQuota: hasFiniteQuota,
      hasTimeLimit,
      telemetryKnown: loginTelemetryKnown,
      speedProfile: speedLabel,
    });

    if (liveRouterConnected) {
      const recorded = recordVerifiedLoginVoucher({
        existingVouchers: usedVouchers,
        existingSessions: voucherSessions,
        voucherCode: verifiedCode,
        speedProfile: selectedSpeedValue || 'افتراضي',
        packageName: speedLabel,
        sessionId,
        bytesIn: freshIn,
        bytesOut: freshOut,
        remainBytes: freshRemain,
        hasDataQuota: hasFiniteQuota,
        nowMillis: Date.now(),
      });
      setUsedVouchers(recorded.vouchers);
      setVoucherSessions(recorded.sessions);
      await Promise.all([
        saveLocalUsedVouchers(recorded.vouchers),
        saveLocalVoucherSessions(recorded.sessions),
      ]);

      const todayKey = formatDateYmd();
      const existingTodaySameVoucher = dailyUsageRecords.find(
        (r) => r.date === todayKey && r.voucherCode.trim() === verifiedCode
      );
      const prevDayRx = existingTodaySameVoucher?.rxBytes ?? 0;
      const prevDayTx = existingTodaySameVoucher?.txBytes ?? 0;
      const prevDaySec = existingTodaySameVoucher?.secondsUsed ?? 0;
      const nextDayRx = Math.max(prevDayRx, freshOut);
      const nextDayTx = Math.max(prevDayTx, freshIn);
      const dailyPoint: DailyUsagePoint = {
        date: todayKey,
        voucherCode: verifiedCode,
        bytesUsed: Math.max(
          existingTodaySameVoucher?.bytesUsed ?? 0,
          nextDayRx + nextDayTx
        ),
        rxBytes: nextDayRx,
        txBytes: nextDayTx,
        secondsUsed: Math.max(prevDaySec, initialUptimeSeconds),
      };
      await saveLocalDailyUsagePoint(dailyPoint);
      const createdVoucher = recorded.vouchers.find(
        (v) => v.voucherCode === verifiedCode
      );
      const createdSession = recorded.sessions.find(
        (s) => s.sessionId === sessionId
      );
      const nextCustVouchers = await upsertLocalCustomerVoucherUsage({
        uid: localActorUid,
        customerName: userProfile?.fullName || 'مشترك نيترو',
        voucherCode: verifiedCode,
        packageName: speedLabel,
        speedProfile: selectedSpeedValue || 'افتراضي',
        status: 'ACTIVE',
        bytesUsed: freshIn + freshOut,
        downloadBytes: freshOut,
        uploadBytes: freshIn,
        secondsUsed: dailyPoint.secondsUsed,
        remainBytes: freshRemain,
        hasDataQuota: hasFiniteQuota,
        incrementSessions: 1,
        dateYmd: todayKey,
      });
      setCustomerVoucherUsages(nextCustVouchers);
      await enqueueSyncEvent('VOUCHER_LOGIN_RECORDED', {
        uid: localActorUid,
        customerName: userProfile?.fullName || 'مشترك نيترو',
        voucher: createdVoucher,
        session: createdSession,
      });
      await enqueueSyncEvent('DAILY_USAGE_DELTA', {
        ...dailyPoint,
        uid: localActorUid,
        customerName: userProfile?.fullName || 'مشترك نيترو',
        hasDataQuota: hasFiniteQuota,
      });
      await checkAndEnforce900MbCap(verifiedCode);
      const updatedUsage = await loadLocalDailyUsage();
      setDailyUsageRecords(updatedUsage);

      const existingCust = adminCustomers.find((c) => c.uid === localActorUid);
      const customerRecord: AdminCustomerRecord = {
        uid: localActorUid,
        fullName:
          userProfile?.fullName || existingCust?.fullName || 'مشترك نيترو',
        email:
          firebaseUser?.email ||
          userProfile?.email ||
          existingCust?.email ||
          '',
        phone: userProfile?.phone || existingCust?.phone || '',
        avatarData: userProfile?.avatarData || existingCust?.avatarData || '',
        role: isCloudAdmin ? 'admin' : 'user',
        isDeleted: false,
        isDisabled: existingCust?.isDisabled ?? false,
        remainingAttempts:
          userProfile?.remainingGameAttempts ??
          existingCust?.remainingAttempts ??
          0,
        totalAttempts: Math.max(
          0,
          existingCust?.totalAttempts ??
            userProfile?.remainingGameAttempts ??
            0
        ),
        activeVoucher: verifiedCode,
        bytesUsedTotal: updatedUsage.reduce((s, p) => s + p.bytesUsed, 0),
        remainBytesTotal: freshRemain,
        sessionTimeLeft:
          liveStatus?.sessionTimeLeft?.trim() ||
          (liveStatus?.hasUnlimitedTime || !hasTimeLimit ? 'مفتوح' : 'متصل'),
        dailyRecords: updatedUsage,
        createdAtMillis: existingCust?.createdAtMillis ?? Date.now(),
        lastConnectedAtMillis: Date.now(),
        lastSyncedAtMillis: existingCust?.lastSyncedAtMillis ?? null,
        usedVouchersCount: recorded.vouchers.length,
        sessionsCount: recorded.sessions.length,
        syncStatus: 'PENDING_SYNC',
        wheelWinsCount: existingCust?.wheelWinsCount ?? 0,
        supportMessagesCount: existingCust?.supportMessagesCount ?? 0,
      };
      const nextCustomers = await upsertLocalCustomer(customerRecord, true);
      setAdminCustomers(nextCustomers);
      setPendingSyncCount((await loadPendingSyncQueue()).length);

      const totalCardBytesForTier = freshRemain + freshIn + freshOut;
      const totalCardSecondsForTier =
        (liveStatus?.uptime ? parseDurationToSeconds(liveStatus.uptime) : 0) +
        (liveStatus?.sessionTimeLeft
          ? parseDurationToSeconds(liveStatus.sessionTimeLeft)
          : 0);

      if (
        isVerifiedSession &&
        !isCloudAdmin &&
        (totalCardBytesForTier > 0 || totalCardSecondsForTier > 0)
      ) {
        const grantRes = await claimFirstLoginCardAttempts({
          cardCode: verifiedCode,
          totalCardBytes: totalCardBytesForTier,
          totalCardSeconds: totalCardSecondsForTier,
          speedProfile: speedLabel,
        });
        if (grantRes.ok && grantRes.grantedAttempts > 0) {
          setUserProfile((prev) =>
            prev
              ? {
                  ...prev,
                  remainingGameAttempts: grantRes.nextRemainingAttempts,
                }
              : prev
          );
          const refreshedCust = nextCustomers.find(
            (c) => c.uid === localActorUid
          );
          if (refreshedCust) {
            const updatedCustList = await upsertLocalCustomer(
              {
                ...refreshedCust,
                remainingAttempts: grantRes.nextRemainingAttempts,
                totalAttempts: Math.max(
                  refreshedCust.totalAttempts,
                  grantRes.nextRemainingAttempts
                ),
              },
              true
            );
            setAdminCustomers(updatedCustList);
          }
          if (grantRes.messageAr) {
            onBriefNotice(grantRes.messageAr);
          }
        }
      }
    }

    if (liveRouterConnected && verifiedCode) {
      void registerVoucherGuardAndSession({
        voucherCode: verifiedCode,
        actorUid: localActorUid,
        actorName: userProfile?.fullName || 'مشترك نيترو',
        sessionId,
      });
      void syncAccountVoucherUsageToGuard({
        voucherCode: verifiedCode,
        uid: localActorUid,
        accountName: userProfile?.fullName || 'مشترك نيترو',
        bytesUsed: freshIn + freshOut,
        secondsUsed: initialUptimeSeconds,
        remainBytes: freshRemain,
        sessionsCount: 1,
        lastUsedAtMillis: Date.now(),
      });
    }

    AndroidBridge.haptic('success');
    AndroidBridge.notifyLoginSuccess(
      sanitizeNotificationVoucherCode(verifiedCode),
      speedLabel
    );
    setActiveRoute('home');
    setScreen('status');
    if (liveRouterConnected && !loginTelemetryKnown) {
      window.setTimeout(() => {
        void syncLiveGatewayTelemetry();
      }, 350);
    }
  }

  async function inspectAndHandleRejectedVoucher(
    rawCode: string,
    mikrotikRawError?: string
  ): Promise<RejectedVoucherAnalysisReport | null> {
    const [
      storedUsedVouchers,
      storedSessions,
      storedDaily,
      storedCustUsages,
      guardCtx,
    ] = await Promise.all([
      loadLocalUsedVouchers().catch(() => usedVouchersRef.current),
      loadLocalVoucherSessions().catch(() => voucherSessionsRef.current),
      loadLocalDailyUsage().catch(() => dailyUsageRecordsRef.current),
      loadLocalCustomerVoucherUsages().catch(() => customerVoucherUsagesRef.current),
      fetchVoucherGuardContextForAnalysis(rawCode).catch(() => ({
        voucherHash: '',
        guard: null,
        accountUsages: [],
      })),
    ]);

    const mergedUsedVouchers =
      storedUsedVouchers.length > 0 ? storedUsedVouchers : usedVouchersRef.current;
    const mergedSessions =
      storedSessions.length > 0 ? storedSessions : voucherSessionsRef.current;
    const mergedDaily =
      storedDaily.length > 0 ? storedDaily : dailyUsageRecordsRef.current;
    const mergedCustUsages =
      storedCustUsages.length > 0
        ? storedCustUsages
        : customerVoucherUsagesRef.current;

    const report = analyzeRejectedVoucherUsage({
      voucherCode: rawCode,
      voucherHash: guardCtx.voucherHash || undefined,
      mikrotikRawError,
      currentUid: localActorUidRef.current,
      currentAccountName:
        userProfileRef.current?.fullName || 'حسابك الحالي',
      usedVouchers: mergedUsedVouchers,
      voucherSessions: mergedSessions,
      dailyUsageRecords: mergedDaily,
      localCustomerVoucherUsages: mergedCustUsages,
      adminCustomers: adminCustomersRef.current,
      guard: guardCtx.guard,
      cloudAccountUsages: guardCtx.accountUsages,
    });

    if (report) {
      setRejectedVoucherNotice(report);
    }
    return report;
  }

  async function handleLoginSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    setCardTouched(true);

    const check = validateCardCode(cardInput);
    if (!check.valid) {
      AndroidBridge.haptic('error');
      setIsShaking(false);
      window.requestAnimationFrame(() => setIsShaking(true));
      window.setTimeout(() => setIsShaking(false), 380);

      const nextFailures = failedAttempts + 1;
      setFailedAttempts(nextFailures);
      if (config.tryCount > 0 && nextFailures >= config.tryCount) {
        setBlockRemainingMs(config.blockTimeMinutes * 60 * 1000);
        setScreen('block');
      }
      return;
    }

    logoutCooldownUntilRef.current = 0;
    const creds = buildUniformCardCredentials(cardInput);
    AndroidBridge.haptic('medium');
    setIsConnecting(true);

    // 1. Check active Multi-Use block BEFORE MikroTik authentication
    const blockCheck = await checkPreLoginVoucherBlock({
      voucherCode: creds.username,
      actorUid: localActorUid,
      actorName: userProfile?.fullName || 'مشترك نيترو',
    });
    if (blockCheck.blocked) {
      setIsConnecting(false);
      AndroidBridge.haptic('error');
      setPopup({
        open: true,
        message:
          blockCheck.denialMessageAr ||
          'تم رفض تسجيل الدخول لأن صاحب هذه البطاقة قام بحظرك من استخدامها.',
        isError: true,
      });
      return;
    }

    const authResult = await authenticateWithMikrotikGateway({
      username: creds.username,
      password: creds.password,
      speedValue: selectedSpeedValue,
      blockGoogleUpdates,
      loginEndpoint: config.loginEndpoint,
    });

    if (!authResult.ok || !authResult.liveRouterConnected) {
      // 2. Before displaying generic rejection error, verify if customer or other accounts used this card
      const analysis = await inspectAndHandleRejectedVoucher(
        creds.username,
        authResult.errorMessage
      );
      setIsConnecting(false);
      AndroidBridge.haptic('error');
      if (analysis) {
        return;
      }
      setPopup({
        open: true,
        message:
          authResult.errorMessage ||
          'تعذر تسجيل الدخول في النظام حالياً. تأكد من اتصالك بشبكة نيترو وأن الكرت صالح.',
        isError: true,
      });
      return;
    }

    const liveStatus =
      authResult.statusSnapshot ??
      (await pollMikrotikGatewayStatus(config.loginEndpoint));

    setIsConnecting(false);
    await finalizeSuccessfulVoucherLogin(
      creds.username,
      liveStatus,
      authResult.liveRouterConnected
    );
  }

  async function handleQuickLoginSubmit(
    rawCode: string
  ): Promise<{ ok: boolean; errorMessage?: string }> {
    const normalized = normalizeCardInput(rawCode, {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    });
    const check = validateCardCode(normalized);
    if (!check.valid) {
      AndroidBridge.haptic('error');
      return {
        ok: false,
        errorMessage: check.error || 'يرجى إدخال رقم كرت صحيح للمتابعة',
      };
    }

    logoutCooldownUntilRef.current = 0;
    const creds = buildUniformCardCredentials(normalized);
    AndroidBridge.haptic('medium');
    setIsQuickLoginConnecting(true);

    try {
      const blockCheck = await checkPreLoginVoucherBlock({
        voucherCode: creds.username,
        actorUid: localActorUid,
        actorName: userProfile?.fullName || 'مشترك نيترو',
      });
      if (blockCheck.blocked) {
        AndroidBridge.haptic('error');
        return {
          ok: false,
          errorMessage:
            blockCheck.denialMessageAr ||
            'تم رفض تسجيل الدخول لأن صاحب البطاقة قام بحظرك من استخدامها.',
        };
      }

      const authResult = await authenticateWithMikrotikGateway({
        username: creds.username,
        password: creds.password,
        speedValue: selectedSpeedValue,
        blockGoogleUpdates,
        loginEndpoint: config.loginEndpoint,
      });

      if (!authResult.ok || !authResult.liveRouterConnected) {
        AndroidBridge.haptic('error');
        const analysis = await inspectAndHandleRejectedVoucher(
          creds.username,
          authResult.errorMessage
        );
        if (analysis) {
          setQuickLoginOpen(false);
          return {
            ok: false,
            errorMessage: `${analysis.expirationReasonTitleAr}: ${analysis.expirationReasonDetailAr}`,
          };
        }
        return {
          ok: false,
          errorMessage:
            authResult.errorMessage ||
            'تعذر تسجيل الدخول بالكرت الجديد عبر النظام. تأكد من صلاحية الكرت واتصالك بشبكة نيترو.',
        };
      }

      const liveStatus =
        authResult.statusSnapshot ??
        (await pollMikrotikGatewayStatus(config.loginEndpoint));

      setCardInput(normalized);
      setCardTouched(true);
      await finalizeSuccessfulVoucherLogin(
        creds.username,
        liveStatus,
        authResult.liveRouterConnected
      );
      onBriefNotice('تم تجديد الباقة والدخول بالكرت الجديد بنجاح');
      return { ok: true };
    } finally {
      setIsQuickLoginConnecting(false);
    }
  }

  function handleRemoveSavedCard(username: string) {
    setSavedCards(removeRecentVoucher(username));
  }

  function handleToggleSessionDataSaver() {
    const next = !session.blockGoogleUpdates;
    setBlockGoogleUpdates(next);
    AndroidBridge.toggleDataSaverVpn(next);
    setSession((prev) => ({
      ...prev,
      blockGoogleUpdates: next,
    }));
  }

  function handleQrVoucherDetected(voucherCode: string) {
    setCardInput(voucherCode);
    setCardTouched(true);
    setPopup((prev) =>
      prev.open ? { open: false, message: '', isError: false } : prev
    );
  }

  const handleRefreshUsageAnalytics = useCallback(
    async (options?: { silent?: boolean }) => {
      logoutCooldownUntilRef.current = 0;
      setIsRefreshingTelemetry(true);
      try {
        const liveUpdated = await syncLiveGatewayTelemetry();
        if (isVerifiedSession) {
          await hydrateFromLocalStore();
        }
        if (!options?.silent) {
          if (liveUpdated) {
            onBriefNotice('تم تحديث الرصيد وقراءات الاستهلاك من النظام بنجاح');
          } else if (sessionRef.current.loggedIn) {
            onBriefNotice(
              'تعذر جلب قراءة جديدة من النظام — تم عرض آخر بيانات محفوظة'
            );
          } else {
            onBriefNotice('تم تحديث قراءات الاستهلاك المحلية');
          }
        }
      } finally {
        setIsRefreshingTelemetry(false);
      }
    },
    [hydrateFromLocalStore, isVerifiedSession, onBriefNotice, syncLiveGatewayTelemetry]
  );

  const openPortalLoginScreen = useCallback(() => {
    setQuickLoginOpen(false);
    setActiveRoute('home');
    if (!sessionRef.current.loggedIn) {
      setScreen('login');
    }
  }, [setActiveRoute]);

  const openConnectionStatusScreen = useCallback(() => {
    setQuickLoginOpen(false);
    setActiveRoute('home');
    if (sessionRef.current.loggedIn) {
      setScreen('status');
    }
    void syncLiveGatewayTelemetry();
  }, [setActiveRoute, syncLiveGatewayTelemetry]);

  const handleRecheckCaptivePortalValidation = useCallback(() => {
    AndroidBridge.haptic('medium');
    const started = AndroidBridge.recheckCaptivePortal();
    if (!started) {
      void syncLiveGatewayTelemetry();
      onBriefNotice('تم تحديث فحص الاتصال بالنظام.');
      return;
    }
    onBriefNotice('جاري التحقق من إتمام المصادقة وإبلاغ نظام أندرويد...');
  }, [onBriefNotice, syncLiveGatewayTelemetry]);

  const handleCancelCaptivePortalSession = useCallback(
    (ignoreNetwork = false) => {
      AndroidBridge.haptic('light');
      AndroidBridge.cancelCaptivePortalSession(ignoreNetwork);
      setCaptivePortalState(AndroidBridge.getCaptivePortalState());
      if (ignoreNetwork) {
        onBriefNotice('تم إلغاء نافذة تسجيل الدخول لهذا الاتصال.');
      }
    },
    [onBriefNotice]
  );

  return {
    screen,
    setScreen,
    cardInput,
    setCardInput,
    setCardTouched,
    isShaking,
    selectedSpeedValue,
    setSelectedSpeedValue,
    blockGoogleUpdates,
    setBlockGoogleUpdates,
    savedCards,
    session,
    popup,
    setPopup,
    blockRemainingMs,
    isConnecting,
    isQuickLoginConnecting,
    quickLoginOpen,
    openQuickLoginFromNotification,
    handleCloseQuickLogin,
    isRefreshingTelemetry,
    alertSettings,
    hudToasts,
    captivePortalState,
    openPortalLoginScreen,
    openConnectionStatusScreen,
    handleRecheckCaptivePortalValidation,
    handleCancelCaptivePortalSession,
    sessionSpeedObj,
    realDailyMbSeries,
    cardValidation,
    showCardError,
    showCardSuccess,
    handleDismissHudToast,
    handleClearAllHudToasts,
    handleHudToastAction,
    handleUpdateAlertSettings,
    handleCardChange,
    handleLoginSubmit,
    handleQuickLoginSubmit,
    handleVoucherLogout,
    handleForceVoucherLogoutByOwner,
    activeSessionId,
    rejectedVoucherNotice,
    setRejectedVoucherNotice,
    handleRemoveSavedCard,
    handleToggleSessionDataSaver,
    handleQrVoucherDetected,
    handleRefreshUsageAnalytics,
  };
}
