import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { resolvedFirebaseConfig } from './firebaseConfigResolver';

export const firebaseConfig = resolvedFirebaseConfig;

const app =
  getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

function createPersistentFirestore(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  const isBrowser = typeof window !== 'undefined';
  const transportSettings: Partial<FirestoreSettings> = isBrowser
    ? {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 20,
        },
      }
    : {};

  try {
    return initializeFirestore(
      app,
      {
        ...transportSettings,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      dbId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          ...transportSettings,
          localCache: memoryLocalCache(),
        },
        dbId
      );
    } catch {
      return getFirestore(app, dbId);
    }
  }
}

function createPersistentAuth(): Auth {
  if (!app) {
    throw new Error('Firebase app instance is not initialized.');
  }
  let instance: Auth;
  try {
    instance = initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    instance = getAuth(app);
    void setPersistence(instance, indexedDBLocalPersistence).catch(() =>
      setPersistence(instance, browserLocalPersistence).catch(() => undefined)
    );
  }
  instance.languageCode = 'ar';
  return instance;
}

export const db: Firestore = createPersistentFirestore();
export const auth: Auth = createPersistentAuth();
export const storage = getStorage(app, `gs://${firebaseConfig.storageBucket}`);
storage.maxUploadRetryTime = 8000;
storage.maxOperationRetryTime = 8000;

if (typeof window !== 'undefined') {
  let sawOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let lastReconnectAt = 0;
  const RECONNECT_COOLDOWN_MS = 15_000;
  const ASSERTION_RECOVERY_KEY = 'nitro_fs_assertion_recovery_at';
  const ASSERTION_RECOVERY_COOLDOWN_MS = 30_000;

  const isFatalFirestoreAssertion = (value: unknown): boolean => {
    const text =
      value instanceof Error
        ? `${value.message}\n${value.stack ?? ''}`
        : String(value ?? '');
    return (
      text.includes('INTERNAL ASSERTION FAILED') &&
      (text.includes('ID: ca9') || text.includes('ID: b815'))
    );
  };

  let recoveryTriggered = false;
  const handleFatalFirestoreAssertion = (value: unknown) => {
    if (recoveryTriggered || !isFatalFirestoreAssertion(value)) return;
    const now = Date.now();
    try {
      const last = Number(window.sessionStorage.getItem(ASSERTION_RECOVERY_KEY) || '0');
      if (Number.isFinite(last) && now - last < ASSERTION_RECOVERY_COOLDOWN_MS) {
        return;
      }
      window.sessionStorage.setItem(ASSERTION_RECOVERY_KEY, String(now));
    } catch {
      return;
    }
    recoveryTriggered = true;
    window.setTimeout(() => {
      window.location.reload();
    }, 250);
  };

  const handleReconnect = (force = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      sawOffline = true;
      return;
    }
    const now = Date.now();
    if (!force && !sawOffline) return;
    if (now - lastReconnectAt < RECONNECT_COOLDOWN_MS) return;
    sawOffline = false;
    lastReconnectAt = now;
    void enableNetwork(db).catch(() => undefined);
  };

  window.addEventListener('offline', () => {
    sawOffline = true;
  });
  window.addEventListener('online', () => handleReconnect(true));
  window.addEventListener('nitro:network-change', (event: Event) => {
    const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
    if (online === false) {
      sawOffline = true;
    } else {
      handleReconnect(false);
    }
  });
  window.addEventListener('error', (event: ErrorEvent) => {
    handleFatalFirestoreAssertion(event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    handleFatalFirestoreAssertion(event.reason);
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleReconnect(false);
      }
    });
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

void testFirestoreConnection();
