import {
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
import { recordVerifiedLoginVoucher } from '../utils/usageReorgLogic';
import {
  evaluateSessionToastThresholds,
  type HudToastItem,
} from '../utils/hudThemeLogic';
import { HudAudio } from '../utils/hudAudioEngine';
import {
  authenticateWithMikrotikGateway,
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

  // Real 10.0.0.1 Gateway Polling (uses sessionRef so 1s uptime tick never resets the 30s interval)
  useEffect(() => {
    if (screen !== 'status' || !session.loggedIn) return;
    let cancelled = false;
    let inFlight = false;
    let lastTelemetryKey = '';

    const quotaTimer = window.setInterval(async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const liveSnapshot = await pollMikrotikGatewayStatus(
          config.loginEndpoint
        );
        if (!liveSnapshot || cancelled) return;

        const currentSession = sessionRef.current;
        const rx = liveSnapshot.bytesOut ?? currentSession.bytesOut;
        const tx = liveSnapshot.bytesIn ?? currentSession.bytesIn;
        const activeVoucher = liveSnapshot.username ?? currentSession.username;

        setSession((prev) => ({
          ...prev,
          username: activeVoucher,
          ip: liveSnapshot.ip ?? prev.ip,
          bytesIn: tx,
          bytesOut: rx,
          remainBytesTotal:
            liveSnapshot.remainBytesTotal ?? prev.remainBytesTotal,
          sessionTimeLeft:
            liveSnapshot.sessionTimeLeft ?? prev.sessionTimeLeft,
          uptime: liveSnapshot.uptime ?? prev.uptime,
        }));

        const todayKey = formatDateYmd();
        const secondsUsed = parseDurationToSeconds(
          liveSnapshot.uptime ?? currentSession.uptime
        );
        const point: DailyUsagePoint = {
          date: todayKey,
          voucherCode: activeVoucher,
          bytesUsed: rx + tx,
          rxBytes: rx,
          txBytes: tx,
          secondsUsed,
        };
        const telemetryKey = `${todayKey}|${activeVoucher}|${point.bytesUsed}|${secondsUsed}`;
        if (telemetryKey !== lastTelemetryKey) {
          lastTelemetryKey = telemetryKey;
          const actorUid = localActorUidRef.current;
          const customerName = userProfileRef.current?.fullName || 'مشترك نيترو';
          await saveLocalDailyUsagePoint(point);
          const nextCustVouchers = await upsertLocalCustomerVoucherUsage({
            uid: actorUid,
            customerName,
            voucherCode: activeVoucher,
            dateYmd: todayKey,
            bytesUsed: point.bytesUsed,
            downloadBytes: rx,
            uploadBytes: tx,
            secondsUsed,
            remainBytes:
              liveSnapshot.remainBytesTotal ?? currentSession.remainBytesTotal,
          });
          setCustomerVoucherUsages(nextCustVouchers);
          await enqueueSyncEvent('DAILY_USAGE_DELTA', {
            ...point,
            uid: actorUid,
            customerName,
          });
          await checkAndEnforce900MbCap(activeVoucher);
          if (!cancelled) {
            setDailyUsageRecords(await loadLocalDailyUsage());
          }
        }
      } finally {
        inFlight = false;
      }
    }, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(quotaTimer);
    };
  }, [
    screen,
    session.loggedIn,
    config.loginEndpoint,
    setCustomerVoucherUsages,
    setDailyUsageRecords,
  ]);

  // Specialized Quota & Time Alert Watcher using user-customized settings
  useEffect(() => {
    if (screen !== 'status' || !session.loggedIn) return;
    const totalBytes =
      session.bytesIn + session.bytesOut + session.remainBytesTotal;
    if (totalBytes <= 0) return;

    const remainSeconds = parseDurationToSeconds(session.sessionTimeLeft);
    const result = evaluateSessionToastThresholds({
      remainBytes: session.remainBytesTotal,
      totalBytes,
      remainSeconds,
      voucherCode: session.username,
      triggeredKeys: triggeredAlertKeys,
      quotaWarningPercent: alertSettings.quotaWarningPercent ?? 15,
      timeWarningMinutes: alertSettings.timeWarningMinutes ?? 15,
      quotaAlertEnabled: alertSettings.quotaAlertEnabled !== false,
      timeAlertEnabled: alertSettings.timeAlertEnabled !== false,
    });
    if (result.newToasts.length > 0) {
      AndroidBridge.haptic('error');
      setTriggeredAlertKeys(result.nextTriggeredKeys);
      setHudToasts((prev) => [...result.newToasts, ...prev].slice(0, 3));
    }
  }, [
    screen,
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
    void logoutFromMikrotikGateway(config.loginEndpoint);
    setSession((prev) => createClearedVoucherSession(prev));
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

    const creds = buildUniformCardCredentials(cardInput);
    AndroidBridge.haptic('medium');
    setIsConnecting(true);

    const authResult = await authenticateWithMikrotikGateway({
      username: creds.username,
      password: creds.password,
      speedValue: selectedSpeedValue,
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

    const liveStatus = await pollMikrotikGatewayStatus(config.loginEndpoint);

    setIsConnecting(false);
    setFailedAttempts(0);
    setSavedCards(saveRecentVoucher(creds.username));

    const isLiveSession = liveStatus !== null;
    const freshRemain = isLiveSession ? liveStatus.remainBytesTotal ?? 0 : 0;
    const freshIn = isLiveSession ? liveStatus.bytesIn ?? 0 : 0;
    const freshOut = isLiveSession ? liveStatus.bytesOut ?? 0 : 0;
    const verifiedCode = isLiveSession
      ? liveStatus.username ?? creds.username
      : creds.username;
    const speedOption = visibleSpeeds.find(
      (s) => s.value === selectedSpeedValue
    );
    const speedLabel =
      speedOption?.name || selectedSpeedValue || 'السرعة الافتراضية';
    const sessionId = `sess_${verifiedCode}_${Date.now()}`;

    setSession({
      loggedIn: true,
      username: verifiedCode,
      ip: isLiveSession ? liveStatus.ip ?? '10.0.0.1' : '10.0.0.1',
      speedValue: selectedSpeedValue,
      blockGoogleUpdates,
      bytesIn: freshIn,
      bytesOut: freshOut,
      remainBytesTotal: freshRemain,
      uptime: isLiveSession ? liveStatus.uptime ?? '0h0m1s' : '0h0m1s',
      sessionTimeLeft: isLiveSession ? liveStatus.sessionTimeLeft ?? '' : '',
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
      const dailyPoint: DailyUsagePoint = {
        date: todayKey,
        voucherCode: verifiedCode,
        bytesUsed: freshIn + freshOut,
        rxBytes: freshOut,
        txBytes: freshIn,
        secondsUsed: parseDurationToSeconds(liveStatus?.uptime ?? '0h0m1s'),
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
    setPopup({
      open: true,
      message: `تم مسح الكرت (${voucherCode}) بنجاح — اضغط لتسجيل الدخول`,
      isError: false,
    });
  }

  async function handleRefreshUsageAnalytics() {
    if (!isVerifiedSession) return;
    if (session.loggedIn) {
      const liveSnapshot = await pollMikrotikGatewayStatus(
        config.loginEndpoint
      );
      if (liveSnapshot) {
        const rx = liveSnapshot.bytesOut ?? session.bytesOut;
        const tx = liveSnapshot.bytesIn ?? session.bytesIn;
        const activeVoucher = liveSnapshot.username ?? session.username;
        await saveLocalDailyUsagePoint({
          date: formatDateYmd(),
          voucherCode: activeVoucher,
          bytesUsed: rx + tx,
          rxBytes: rx,
          txBytes: tx,
          secondsUsed: parseDurationToSeconds(
            liveSnapshot.uptime ?? session.uptime
          ),
        });
      }
    }
    await hydrateFromLocalStore();
    onBriefNotice('تم تحديث قراءات الاستهلاك المحلية');
  }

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
