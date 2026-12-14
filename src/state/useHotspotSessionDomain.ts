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
  SmartAlertSettings,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  UserProfile,
} from '../types/nitroFeatures';
import { claimFirstLoginCardAttempts } from '../services/wheelControlService';
import {
  checkAndEnforce900MbCap,
  enqueueSyncEvent,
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
  AndroidBridge,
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
  evaluateSessionToastThresholds,
  type HudToastItem,
} from '../utils/hudThemeLogic';
import { HudAudio } from '../utils/hudAudioEngine';
import {
  authenticateWithMikrotikGateway,
  canProbeMikrotikGateway,
  logoutFromMikrotikGateway,
  pollMikrotikGatewayStatus,
} from '../utils/mikrotikGateway';
import { resolveAuthorizedPortalRoute } from '../utils/adminAuthLogic';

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
  const [isRefreshingTelemetry, setIsRefreshingTelemetry] = useState(false);
  const [alertSettings, setAlertSettings] = useState<SmartAlertSettings>(() =>
    loadSmartAlertSettings()
  );
  const [hudToasts, setHudToasts] = useState<HudToastItem[]>([]);
  const [triggeredAlertKeys, setTriggeredAlertKeys] = useState<string[]>([]);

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
  const activeSessionIdRef = useRef<string>('');
  const telemetryWatermarkRef = useRef<LiveSessionCounterWatermark | null>(null);
  const inFlightTelemetryPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastQueuedTelemetryKeyRef = useRef<string>('');
  const logoutCooldownUntilRef = useRef<number>(0);
  const logoutInFlightRef = useRef<Promise<unknown> | null>(null);

  // Sync Sound Engine setting
  useEffect(() => {
    HudAudio.installGlobalInteractionSounds();
    HudAudio.setEnabled(alertSettings.soundAlertsEnabled !== false);
  }, [alertSettings.soundAlertsEnabled]);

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

        const liveSnapshot = await pollMikrotikGatewayStatus(
          config.loginEndpoint
        );
        if (!liveSnapshot) return false;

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
        currentVouchers = transition.nextVouchers;
        currentSessions = transition.nextSessions;

        if (transition.shouldTransitionToStatus) {
          setFailedAttempts(0);
          setScreen('status');
          AndroidBridge.notifyLoginSuccess(
            transition.resolvedVoucher || 'متصل',
            currentSession.speedValue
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
        setSession(merged.nextSession);

        AndroidBridge.syncLiveHotspotTelemetry({
          loggedIn: true,
          username: merged.nextSession.username,
          bytesIn: merged.nextSession.bytesIn,
          bytesOut: merged.nextSession.bytesOut,
          remainBytes: merged.nextSession.remainBytesTotal,
          uptime: merged.nextSession.uptime,
          timeLeft: merged.nextSession.sessionTimeLeft,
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

            const nextCustVouchers = await upsertLocalCustomerVoucherUsage({
              uid: actorUid,
              customerName,
              voucherCode: merged.activeVoucher,
              dateYmd: todayKey,
              bytesUsed: merged.nextDailyPoint.bytesUsed,
              downloadBytes: merged.nextDailyPoint.rxBytes ?? 0,
              uploadBytes: merged.nextDailyPoint.txBytes ?? 0,
              secondsUsed: merged.nextDailyPoint.secondsUsed,
              remainBytes: merged.nextSession.remainBytesTotal,
              incrementSessions: transition.shouldTransitionToStatus ? 1 : 0,
            });
            setCustomerVoucherUsages(nextCustVouchers);

            await enqueueSyncEvent('DAILY_USAGE_DELTA', {
              ...merged.nextDailyPoint,
              uid: actorUid,
              customerName,
            });
            await checkAndEnforce900MbCap(merged.activeVoucher);

            const refreshedDaily = await loadLocalDailyUsage();
            dailyUsageRecordsRef.current = refreshedDaily;
            setDailyUsageRecords(refreshedDaily);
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
    isVerifiedSession,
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
    const totalBytes =
      session.bytesIn + session.bytesOut + session.remainBytesTotal;
    const hasTimeLimit = session.sessionTimeLeft.trim().length > 0;
    if (totalBytes <= 0 && !hasTimeLimit) return;

    const remainSeconds = hasTimeLimit
      ? parseDurationToSeconds(session.sessionTimeLeft)
      : 0;
    const result = evaluateSessionToastThresholds({
      remainBytes: session.remainBytesTotal,
      totalBytes,
      remainSeconds,
      voucherCode: session.username,
      triggeredKeys: triggeredAlertKeys,
      quotaWarningPercent: alertSettings.quotaWarningPercent ?? 20,
      timeWarningMinutes: alertSettings.timeWarningMinutes ?? 15,
      quotaAlertEnabled: alertSettings.quotaAlertEnabled !== false,
      timeAlertEnabled: alertSettings.timeAlertEnabled !== false,
      hasTimeLimit,
    });
    if (result.newToasts.length > 0) {
      AndroidBridge.haptic('error');
      setTriggeredAlertKeys(result.nextTriggeredKeys);
      setHudToasts((prev) => [...result.newToasts, ...prev].slice(0, 3));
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
    setHudToasts((prev) => prev.filter((item) => item.id !== id));
  }

  function handleVoucherLogout() {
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
    activeSessionIdRef.current = '';
    telemetryWatermarkRef.current = null;
    lastQueuedTelemetryKeyRef.current = '';
    const cleared = createClearedVoucherSession(sessionRef.current);
    sessionRef.current = cleared;
    setSession(cleared);
    setActiveCardVoucherHash('');
    setTriggeredAlertKeys([]);
    setScreen('login');
    setActiveRoute('home');
    onBriefNotice('تم تسجيل الخروج من الكرت في بوابة الهوتسبوت.');
  }

  function handleHudToastAction(toast: HudToastItem) {
    handleDismissHudToast(toast.id);
    if (
      toast.category === 'QUOTA_EXHAUSTED' ||
      toast.category === 'QUOTA_LOW' ||
      toast.category === 'TIME_EXPIRING'
    ) {
      setActiveRoute(
        resolveAuthorizedPortalRoute(
          'usage-analytics',
          isCloudAdmin,
          isVerifiedSession
        )
      );
    } else if (toast.category === 'TIME_EXPIRED') {
      handleVoucherLogout();
    }
  }

  function handleUpdateAlertSettings(next: SmartAlertSettings) {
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

    const authResult = await authenticateWithMikrotikGateway({
      username: creds.username,
      password: creds.password,
      speedValue: selectedSpeedValue,
      blockGoogleUpdates,
      loginEndpoint: config.loginEndpoint,
    });

    if (!authResult.ok || !authResult.liveRouterConnected) {
      setIsConnecting(false);
      AndroidBridge.haptic('error');
      setPopup({
        open: true,
        message:
          authResult.errorMessage ||
          'تعذر تسجيل الدخول في بوابة الشبكة الفعلية (10.0.0.1). تأكد من اتصالك بشبكة نيترو وأن الكرت صالح.',
        isError: true,
      });
      return;
    }

    const liveStatus =
      authResult.statusSnapshot ??
      (await pollMikrotikGatewayStatus(config.loginEndpoint));

    setIsConnecting(false);
    setFailedAttempts(0);
    setSavedCards(saveRecentVoucher(creds.username));

    const freshRemain = liveStatus?.remainBytesTotal ?? 0;
    const freshIn = liveStatus?.bytesIn ?? 0;
    const freshOut = liveStatus?.bytesOut ?? 0;
    const verifiedCode = liveStatus?.username ?? creds.username;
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
    telemetryWatermarkRef.current = {
      sessionId,
      voucherCode: verifiedCode,
      rxBytes: freshOut,
      txBytes: freshIn,
      secondsUsed: initialUptimeSeconds,
    };

    setSession({
      loggedIn: true,
      username: verifiedCode,
      ip: liveStatus?.ip ?? '10.0.0.1',
      speedValue: selectedSpeedValue,
      blockGoogleUpdates,
      bytesIn: freshIn,
      bytesOut: freshOut,
      remainBytesTotal: freshRemain,
      uptime: liveStatus?.uptime ?? '0h0m1s',
      sessionTimeLeft: liveStatus?.sessionTimeLeft ?? '',
    });

    if (authResult.liveRouterConnected) {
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
        sessionTimeLeft: liveStatus?.sessionTimeLeft ?? 'متصل',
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

    AndroidBridge.haptic('success');
    AndroidBridge.notifyLoginSuccess(verifiedCode, selectedSpeedValue);
    setScreen('status');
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
            onBriefNotice('تم تحديث الرصيد وقراءات الاستهلاك من البوابة بنجاح');
          } else if (sessionRef.current.loggedIn) {
            onBriefNotice(
              'تعذر جلب قراءة جديدة من بوابة الشبكة — تم عرض آخر بيانات محفوظة'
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
    isRefreshingTelemetry,
    alertSettings,
    hudToasts,
    sessionSpeedObj,
    realDailyMbSeries,
    cardValidation,
    showCardError,
    showCardSuccess,
    handleDismissHudToast,
    handleHudToastAction,
    handleUpdateAlertSettings,
    handleCardChange,
    handleLoginSubmit,
    handleVoucherLogout,
    handleRemoveSavedCard,
    handleToggleSessionDataSaver,
    handleQrVoucherDetected,
    handleRefreshUsageAnalytics,
  };
}
