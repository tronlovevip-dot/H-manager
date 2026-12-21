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
  const handleReconnect = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void enableNetwork(db).catch(() => undefined);
  };
  window.addEventListener('online', handleReconnect);
  window.addEventListener('nitro:network-change', (event: Event) => {
    const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
    if (online !== false) {
      handleReconnect();
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleReconnect();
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
