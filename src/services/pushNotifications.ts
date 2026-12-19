import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { AndroidBridge } from '../utils/androidBridge';
import {
  DEFAULT_BROADCAST_DURATION_MINUTES,
  DEVICE_TOKENS_COLLECTION,
  NOTIFICATIONS_COLLECTION,
  PUSH_HIGH_IMPORTANCE_CHANNEL_DESC,
  PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
  PUSH_HIGH_IMPORTANCE_CHANNEL_NAME,
  computeBroadcastExpiresAtMillis,
  isValidFcmToken,
  resolvePushActionDestination,
  validateBroadcastNotificationInput,
  type ActiveBroadcastBannerRecord,
  type BroadcastNotificationInput,
  type BroadcastNotificationRecord,
  type ForegroundPushMessage,
  type PushActionDestination,
  type PushDeliveryStatus,
  type PushDeviceRole,
  type PushRegistrationSnapshot,
  type PushTargetAudience,
} from '../utils/pushNotificationsLogic';
import type { PortalSubRoute } from '../types/nitroFeatures';

export const ACTIVE_BROADCAST_DOC_PATH = 'config/active_broadcast';

const CACHED_FCM_TOKEN_STORAGE_KEY = 'nitro_fcm_device_token_v1';

type SnapshotListener = (snapshot: PushRegistrationSnapshot) => void;
type ForegroundMessageListener = (message: ForegroundPushMessage) => void;
type ActionDestinationListener = (destination: PushActionDestination) => void;

const snapshotListeners = new Set<SnapshotListener>();
const foregroundListeners = new Set<ForegroundMessageListener>();
const actionListeners = new Set<ActionDestinationListener>();

let nativeListenersAttached = false;
let androidBridgeFcmListenerAttached = false;
let nativeHandles: PluginListenerHandle[] = [];
let currentIsAdmin = false;
let currentUid: string | null = null;

function hasNativeAndroidWebViewBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidBridge);
}

function isAnyNativePushHost(): boolean {
  return Capacitor.isNativePlatform() || hasNativeAndroidWebViewBridge();
}

function readCachedToken(): string | null {
  if (typeof window === 'undefined') return null;
  const nativeToken = AndroidBridge.getFcmToken();
  if (isValidFcmToken(nativeToken)) return nativeToken;
  if (!window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CACHED_FCM_TOKEN_STORAGE_KEY);
    return isValidFcmToken(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeCachedToken(token: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CACHED_FCM_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

function detectPlatform(): 'android' | 'ios' | 'web' {
  if (hasNativeAndroidWebViewBridge()) return 'android';
  const raw = Capacitor.getPlatform();
  if (raw === 'android' || raw === 'ios') return raw;
  return 'web';
}

let currentSnapshot: PushRegistrationSnapshot = {
  isNativePlatform: isAnyNativePushHost(),
  platform: detectPlatform(),
  permissionState: isAnyNativePushHost() ? 'prompt' : 'web_unsupported',
  channelCreated: hasNativeAndroidWebViewBridge(),
  token: readCachedToken(),
  role: 'client',
  syncedToFirestore: false,
  lastSyncedAtMillis: null,
  errorMessage: null,
};

function updateSnapshot(patch: Partial<PushRegistrationSnapshot>): PushRegistrationSnapshot {
  currentSnapshot = {
    ...currentSnapshot,
    ...patch,
  };
  for (const listener of snapshotListeners) {
    try {
      listener(currentSnapshot);
    } catch {
      // Keep notifying other subscribers
    }
  }
  return currentSnapshot;
}

export function getPushRegistrationSnapshot(): PushRegistrationSnapshot {
  return currentSnapshot;
}

export function subscribePushRegistrationSnapshot(
  listener: SnapshotListener
): () => void {
  snapshotListeners.add(listener);
  listener(currentSnapshot);
  return () => {
    snapshotListeners.delete(listener);
  };
}

export function subscribeForegroundPushMessages(
  listener: ForegroundMessageListener
): () => void {
  foregroundListeners.add(listener);
  return () => {
    foregroundListeners.delete(listener);
  };
}

export function subscribePushActionNavigation(
  listener: ActionDestinationListener
): () => void {
  actionListeners.add(listener);
  return () => {
    actionListeners.delete(listener);
  };
}

function emitForegroundMessage(message: ForegroundPushMessage): void {
  for (const listener of foregroundListeners) {
    try {
      listener(message);
    } catch {
      // Isolate listener errors
    }
  }
}

function emitActionDestination(destination: PushActionDestination): void {
  for (const listener of actionListeners) {
    try {
      listener(destination);
    } catch {
      // Isolate listener errors
    }
  }
}

/**
 * Persists the native device's FCM token to `device_tokens/{token}` in Firestore.
 * Keeps `role` (`admin` | `client`) and `updatedAt` continuously up to date.
 */
export async function persistDeviceTokenToFirestore(
  token: string,
  role: PushDeviceRole,
  uid: string | null = auth.currentUser?.uid ?? null
): Promise<boolean> {
  if (!isValidFcmToken(token)) {
    return false;
  }

  const normalizedToken = token.trim();
  const safeRole: PushDeviceRole = role === 'admin' ? 'admin' : 'client';
  const platform = detectPlatform();
  AndroidBridge.setPushDeviceRole(safeRole);

  try {
    const tokenRef = doc(db, DEVICE_TOKENS_COLLECTION, normalizedToken);
    await setDoc(
      tokenRef,
      {
        token: normalizedToken,
        role: safeRole,
        platform,
        channelId: PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
        uid: uid && uid.length > 0 ? uid : null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    writeCachedToken(normalizedToken);
    updateSnapshot({
      token: normalizedToken,
      role: safeRole,
      syncedToFirestore: true,
      lastSyncedAtMillis: Date.now(),
      errorMessage: null,
    });
    return true;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'تعذر حفظ رمز إشعارات الجهاز في Firestore.';
    updateSnapshot({
      token: normalizedToken,
      role: safeRole,
      syncedToFirestore: false,
      errorMessage: message,
    });
    return false;
  }
}

/**
 * Ensures the Android High-Importance Notification Channel exists so FCM notifications
 * wake up the device with sound, vibration, and heads-up banners even when locked/killed.
 */
async function ensureAndroidHighImportanceChannel(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }

  try {
    await PushNotifications.createChannel({
      id: PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
      name: PUSH_HIGH_IMPORTANCE_CHANNEL_NAME,
      description: PUSH_HIGH_IMPORTANCE_CHANNEL_DESC,
      importance: 5, // IMPORTANCE_HIGH -> heads-up popup + sound + vibration
      visibility: 1, // VISIBILITY_PUBLIC -> visible on lock screen
      sound: 'default',
      vibration: true,
      lights: true,
    });
    updateSnapshot({ channelCreated: true });
    return true;
  } catch {
    return false;
  }
}

async function attachNativePushListeners(): Promise<void> {
  if (nativeListenersAttached || !Capacitor.isNativePlatform()) {
    return;
  }
  nativeListenersAttached = true;

  const regHandle = await PushNotifications.addListener(
    'registration',
    async (tokenData: Token) => {
      const fcmToken = tokenData?.value?.trim() ?? '';
      if (!isValidFcmToken(fcmToken)) {
        updateSnapshot({
          errorMessage: 'تم استلام رمز FCM غير صالح من النظام.',
        });
        return;
      }
      writeCachedToken(fcmToken);
      updateSnapshot({ token: fcmToken, errorMessage: null });
      await persistDeviceTokenToFirestore(
        fcmToken,
        currentIsAdmin ? 'admin' : 'client',
        currentUid ?? auth.currentUser?.uid ?? null
      );
    }
  );

  const errHandle = await PushNotifications.addListener(
    'registrationError',
    (err: unknown) => {
      const detail =
        err && typeof err === 'object' && 'error' in err
          ? String((err as { error: unknown }).error)
          : 'تعذر تسجيل الجهاز في خدمة إشعارات FCM.';
      updateSnapshot({
        permissionState: 'error',
        syncedToFirestore: false,
        errorMessage: detail,
      });
    }
  );

  const receivedHandle = await PushNotifications.addListener(
    'pushNotificationReceived',
    (notification: PushNotificationSchema) => {
      const data =
        notification.data && typeof notification.data === 'object'
          ? (notification.data as Record<string, unknown>)
          : {};
      emitForegroundMessage({
        id: notification.id || `push_${Date.now()}`,
        title:
          notification.title?.trim() ||
          (typeof data.title === 'string' ? data.title.trim() : '') ||
          'إشعار جديد من نيترو',
        body:
          notification.body?.trim() ||
          (typeof data.body === 'string' ? data.body.trim() : '') ||
          '',
        data,
        receivedAtMillis: Date.now(),
      });
    }
  );

  const actionHandle = await PushNotifications.addListener(
    'pushNotificationActionPerformed',
    (action: ActionPerformed) => {
      const data =
        action?.notification?.data && typeof action.notification.data === 'object'
          ? (action.notification.data as Record<string, unknown>)
          : {};
      const destination = resolvePushActionDestination(data, currentIsAdmin);
      emitActionDestination(destination);
    }
  );

  nativeHandles = [regHandle, errHandle, receivedHandle, actionHandle];
}

function attachAndroidWebViewFcmListener(): void {
  if (androidBridgeFcmListenerAttached || typeof window === 'undefined') return;
  androidBridgeFcmListenerAttached = true;

  window.addEventListener('nitro:fcm-token', (event: Event) => {
    const detail = (event as CustomEvent<{ token?: string }>).detail;
    const fcmToken = typeof detail?.token === 'string' ? detail.token.trim() : '';
    if (!isValidFcmToken(fcmToken)) return;
    writeCachedToken(fcmToken);
    updateSnapshot({
      isNativePlatform: true,
      platform: 'android',
      channelCreated: true,
      token: fcmToken,
      errorMessage: null,
    });
    void persistDeviceTokenToFirestore(
      fcmToken,
      currentIsAdmin ? 'admin' : 'client',
      currentUid ?? auth.currentUser?.uid ?? null
    );
  });

  window.addEventListener('nitro:fcm-message', (event: Event) => {
    const detail = (
      event as CustomEvent<{
        id?: string;
        title?: string;
        body?: string;
        data?: Record<string, unknown>;
        receivedAtMillis?: number;
      }>
    ).detail;
    if (!detail || typeof detail !== 'object') return;
    const data =
      detail.data && typeof detail.data === 'object' ? detail.data : {};
    const title =
      typeof detail.title === 'string' && detail.title.trim().length > 0
        ? detail.title.trim()
        : typeof data.title === 'string' && data.title.trim().length > 0
          ? data.title.trim()
          : 'إشعار جديد من نيترو';
    const body =
      typeof detail.body === 'string' && detail.body.trim().length > 0
        ? detail.body.trim()
        : typeof data.body === 'string'
          ? data.body.trim()
          : '';
    if (!body && !title) return;
    emitForegroundMessage({
      id:
        typeof detail.id === 'string' && detail.id.trim().length > 0
          ? detail.id.trim()
          : `fcm_${Date.now()}`,
      title,
      body,
      data,
      receivedAtMillis:
        typeof detail.receivedAtMillis === 'number' &&
        Number.isFinite(detail.receivedAtMillis)
          ? detail.receivedAtMillis
          : Date.now(),
    });
  });

  window.addEventListener('nitro:permissions-updated', (event: Event) => {
    const detail = (event as CustomEvent<{ notificationsGranted?: boolean }>).detail;
    if (typeof detail?.notificationsGranted === 'boolean') {
      updateSnapshot({
        isNativePlatform: true,
        platform: 'android',
        channelCreated: true,
        permissionState: detail.notificationsGranted ? 'granted' : 'denied',
        errorMessage: detail.notificationsGranted
          ? null
          : 'إذن الإشعارات غير مفعّل بعد على هذا الهاتف.',
      });
    }
  });
}

/**
 * Initializes native Push Notifications across BOTH our custom Kotlin Android WebView
 * (`window.AndroidBridge` + `NitroFirebaseMessagingService`) and Capacitor hosts.
 * No-ops gracefully in Web browsers / AI Studio Preview without throwing.
 */
export async function initializePushNotifications(options?: {
  isAdmin?: boolean;
  uid?: string | null;
}): Promise<PushRegistrationSnapshot> {
  currentIsAdmin = Boolean(options?.isAdmin);
  currentUid = options?.uid ?? auth.currentUser?.uid ?? null;
  const role: PushDeviceRole = currentIsAdmin ? 'admin' : 'client';

  // Path 1: Native Kotlin Android WebView Host (Primary APK runtime)
  if (hasNativeAndroidWebViewBridge() && !Capacitor.isNativePlatform()) {
    attachAndroidWebViewFcmListener();
    const permSnapshot = AndroidBridge.getPermissionsStatus();
    const notifGranted = permSnapshot.supported ? permSnapshot.notificationsGranted : true;

    updateSnapshot({
      isNativePlatform: true,
      platform: 'android',
      channelCreated: true,
      permissionState: notifGranted ? 'granted' : 'denied',
      role,
      errorMessage: notifGranted
        ? null
        : 'إذن الإشعارات غير مفعّل بعد؛ فعّله من إعدادات الأذونات لاستلام التنبيهات الفورية.',
    });

    AndroidBridge.requestFcmTokenRefresh();

    const nativeToken = AndroidBridge.getFcmToken() || readCachedToken();
    if (nativeToken && isValidFcmToken(nativeToken)) {
      await persistDeviceTokenToFirestore(nativeToken, role, currentUid);
    }

    return getPushRegistrationSnapshot();
  }

  // Path 2: Pure Web Preview
  if (!Capacitor.isNativePlatform()) {
    return updateSnapshot({
      isNativePlatform: false,
      platform: 'web',
      permissionState: 'web_unsupported',
      role,
      errorMessage: null,
    });
  }

  // Path 3: Capacitor Native Host
  updateSnapshot({
    isNativePlatform: true,
    platform: detectPlatform(),
    role,
    errorMessage: null,
  });

  try {
    await ensureAndroidHighImportanceChannel();
    await attachNativePushListeners();

    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
      permStatus = await PushNotifications.requestPermissions();
    }

    if (permStatus.receive !== 'granted') {
      return updateSnapshot({
        permissionState: 'denied',
        errorMessage:
          'تم رفض إذن الإشعارات. يرجى تفعيله من إعدادات تطبيق الأندرويد لاستلام التنبيهات الفورية.',
      });
    }

    updateSnapshot({ permissionState: 'granted', errorMessage: null });
    await PushNotifications.register();

    const existingToken = currentSnapshot.token ?? readCachedToken();
    if (existingToken) {
      await persistDeviceTokenToFirestore(existingToken, role, currentUid);
    }

    return getPushRegistrationSnapshot();
  } catch (err) {
    return updateSnapshot({
      permissionState: 'error',
      errorMessage:
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء تهيئة إشعارات الجهاز.',
    });
  }
}

/**
 * Updates the stored role (`admin` | `client`) and `uid` for the currently registered
 * native device token whenever the user's authentication state changes.
 */
export async function syncRegisteredDeviceTokenRole(params: {
  isAdmin: boolean;
  uid: string | null;
}): Promise<void> {
  currentIsAdmin = params.isAdmin;
  currentUid = params.uid;
  const role: PushDeviceRole = params.isAdmin ? 'admin' : 'client';
  AndroidBridge.setPushDeviceRole(role);
  updateSnapshot({ role });

  if (!isAnyNativePushHost()) {
    return;
  }

  const token = currentSnapshot.token ?? readCachedToken();
  if (token && isValidFcmToken(token)) {
    await persistDeviceTokenToFirestore(token, role, params.uid);
  }
}

export async function teardownPushNotificationListeners(): Promise<void> {
  const handles = nativeHandles;
  nativeHandles = [];
  nativeListenersAttached = false;
  for (const handle of handles) {
    try {
      await handle.remove();
    } catch {
      // Ignore cleanup errors
    }
  }
}

function timestampToMillis(value: unknown, fallback: number = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

function mapDocToBroadcastRecord(
  id: string,
  data: DocumentData
): BroadcastNotificationRecord {
  const rawAudience = data.targetAudience;
  const targetAudience: PushTargetAudience =
    rawAudience === 'client' || rawAudience === 'admin' || rawAudience === 'all'
      ? rawAudience
      : 'all';

  const rawStatus = data.deliveryStatus;
  const deliveryStatus: PushDeliveryStatus =
    rawStatus === 'sent' ||
    rawStatus === 'partial' ||
    rawStatus === 'failed' ||
    rawStatus === 'queued'
      ? rawStatus
      : 'queued';

  const createdAtMillis = timestampToMillis(data.createdAt, 0);
  const durationMinutes =
    typeof data.durationMinutes === 'number' && data.durationMinutes >= 1
      ? Math.round(data.durationMinutes)
      : DEFAULT_BROADCAST_DURATION_MINUTES;
  const expiresAtMillis =
    typeof data.expiresAtMillis === 'number' && data.expiresAtMillis > 0
      ? Math.floor(data.expiresAtMillis)
      : createdAtMillis > 0
        ? computeBroadcastExpiresAtMillis(createdAtMillis, durationMinutes)
        : 0;

  return {
    id,
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    targetAudience,
    targetRoute:
      typeof data.targetRoute === 'string'
        ? (data.targetRoute as PortalSubRoute)
        : 'home',
    channelId:
      typeof data.channelId === 'string'
        ? data.channelId
        : PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
    deliveryStatus,
    sentCount: typeof data.sentCount === 'number' ? data.sentCount : 0,
    failureCount: typeof data.failureCount === 'number' ? data.failureCount : 0,
    durationMinutes,
    expiresAtMillis,
    ...(typeof data.createdByUid === 'string' ? { createdByUid: data.createdByUid } : {}),
    createdAtMillis,
    ...(data.processedAt !== undefined
      ? { processedAtMillis: timestampToMillis(data.processedAt, 0) }
      : {}),
    ...(typeof data.lastError === 'string' && data.lastError.length > 0
      ? { lastError: data.lastError }
      : {}),
  };
}

/**
 * Queues a broadcast push notification by creating a document in `notifications`
 * AND publishing the live marquee ticker document in `config/active_broadcast`
 * (for `'all'` or `'client'` audiences) so customers see it immediately as an
 * animated ticker and receive native Android notifications.
 */
export async function queueBroadcastPushNotification(
  input: BroadcastNotificationInput
): Promise<BroadcastNotificationRecord> {
  const validation = validateBroadcastNotificationInput(input);
  if (!validation.valid || !validation.sanitized) {
    throw new Error(validation.errors[0] || 'بيانات الإشعار غير صالحة.');
  }

  const actorUid = auth.currentUser?.uid;
  if (!actorUid) {
    throw new Error('يجب تسجيل الدخول بحساب مدير لإرسال إشعارات الدفع.');
  }

  const { title, body, targetAudience, targetRoute, durationMinutes } = validation.sanitized;
  const nowMillis = Date.now();
  const expiresAtMillis = computeBroadcastExpiresAtMillis(nowMillis, durationMinutes);

  try {
    const docRef = await addDoc(collection(db, NOTIFICATIONS_COLLECTION), {
      title,
      body,
      targetAudience,
      targetRoute,
      channelId: PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
      deliveryStatus: 'queued',
      sentCount: 0,
      failureCount: 0,
      durationMinutes,
      expiresAtMillis,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });

    if (targetAudience === 'all' || targetAudience === 'client') {
      const safePublicRoute = targetRoute === 'admin' ? 'home' : targetRoute;
      await setDoc(doc(db, 'config', 'active_broadcast'), {
        id: docRef.id,
        isActive: true,
        title,
        body,
        targetAudience,
        targetRoute: safePublicRoute,
        durationMinutes,
        createdAtMillis: nowMillis,
        expiresAtMillis,
        updatedByUid: actorUid,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      id: docRef.id,
      title,
      body,
      targetAudience,
      targetRoute,
      channelId: PUSH_HIGH_IMPORTANCE_CHANNEL_ID,
      deliveryStatus: 'queued',
      sentCount: 0,
      failureCount: 0,
      durationMinutes,
      expiresAtMillis,
      createdByUid: actorUid,
      createdAtMillis: nowMillis,
    };
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, NOTIFICATIONS_COLLECTION);
  }
}

export function subscribeActiveBroadcastBanner(
  onData: (alert: ActiveBroadcastBannerRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const ref = doc(db, 'config', 'active_broadcast');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      if (!data || data.isActive !== true) {
        onData(null);
        return;
      }
      const id = typeof data.id === 'string' ? data.id.trim() : '';
      const title = typeof data.title === 'string' ? data.title.trim() : '';
      const body = typeof data.body === 'string' ? data.body.trim() : '';
      if (!id || !title || !body) {
        onData(null);
        return;
      }
      const createdAtMillis =
        typeof data.createdAtMillis === 'number' && data.createdAtMillis > 0
          ? data.createdAtMillis
          : Date.now();
      const durationMinutes =
        typeof data.durationMinutes === 'number' && data.durationMinutes >= 1
          ? Math.round(data.durationMinutes)
          : DEFAULT_BROADCAST_DURATION_MINUTES;
      const expiresAtMillis =
        typeof data.expiresAtMillis === 'number' && data.expiresAtMillis > 0
          ? Math.floor(data.expiresAtMillis)
          : computeBroadcastExpiresAtMillis(createdAtMillis, durationMinutes);

      onData({
        id,
        isActive: true,
        title,
        body,
        targetAudience: data.targetAudience === 'client' ? 'client' : 'all',
        targetRoute:
          typeof data.targetRoute === 'string'
            ? (data.targetRoute as PortalSubRoute)
            : 'home',
        durationMinutes,
        createdAtMillis,
        expiresAtMillis,
      });
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function clearActiveBroadcastBanner(): Promise<void> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) return;
  try {
    await setDoc(doc(db, 'config', 'active_broadcast'), {
      id: '',
      isActive: false,
      title: '',
      body: '',
      targetAudience: 'all',
      targetRoute: 'home',
      durationMinutes: 1,
      createdAtMillis: 0,
      expiresAtMillis: 0,
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if doc cannot be cleared
  }
}

export function subscribeBroadcastNotifications(
  onData: (items: BroadcastNotificationRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, NOTIFICATIONS_COLLECTION),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapDocToBroadcastRecord(d.id, d.data()));
      onData(items);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function deleteBroadcastNotificationRecord(
  notificationId: string
): Promise<void> {
  if (!notificationId || notificationId.includes('/')) {
    throw new Error('معرّف الإشعار غير صالح.');
  }
  try {
    await deleteDoc(doc(db, NOTIFICATIONS_COLLECTION, notificationId));
    const activeSnap = await getDoc(doc(db, 'config', 'active_broadcast'));
    if (activeSnap.exists() && activeSnap.data()?.id === notificationId) {
      await clearActiveBroadcastBanner();
    }
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `${NOTIFICATIONS_COLLECTION}/${notificationId}`
    );
  }
}

export function subscribeRegisteredDeviceTokensCount(
  onData: (summary: { total: number; clients: number; admins: number }) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, DEVICE_TOKENS_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      let clients = 0;
      let admins = 0;
      for (const docSnap of snapshot.docs) {
        const role = docSnap.data()?.role;
        if (role === 'admin') {
          admins += 1;
        } else {
          clients += 1;
        }
      }
      onData({
        total: snapshot.docs.length,
        clients,
        admins,
      });
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}
