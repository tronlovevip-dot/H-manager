import defaultAppletConfig from '../../firebase-applet-config.json';

export interface ResolvedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  databaseURL?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

const PLACEHOLDER_VALUES = new Set([
  'remixed-project-id',
  'remixed-api-key',
  '1234567890',
  '1:1234567890:android:remixedappid',
  '1234567890-examplewebclientid.apps.googleusercontent.com',
]);

function pickValidString(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed || PLACEHOLDER_VALUES.has(trimmed)) continue;
    return trimmed;
  }
  return '';
}

export function resolveFirebaseConfigFromSources(
  envSource?: Record<string, unknown> | null,
  baseConfig: Partial<ResolvedFirebaseConfig> = defaultAppletConfig
): ResolvedFirebaseConfig {
  const env = envSource ?? {};

  const projectId = pickValidString(env.VITE_FIREBASE_PROJECT_ID, baseConfig.projectId);
  const appId = pickValidString(env.VITE_FIREBASE_APP_ID, baseConfig.appId);
  const apiKey = pickValidString(env.VITE_FIREBASE_API_KEY, baseConfig.apiKey);
  const authDomain = pickValidString(env.VITE_FIREBASE_AUTH_DOMAIN, baseConfig.authDomain);
  const firestoreDatabaseId = pickValidString(
    env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    env.VITE_FIREBASE_DATABASE_ID,
    baseConfig.firestoreDatabaseId
  );
  const storageBucket = pickValidString(
    env.VITE_FIREBASE_STORAGE_BUCKET,
    baseConfig.storageBucket
  );
  const messagingSenderId = pickValidString(
    env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    baseConfig.messagingSenderId
  );
  const measurementId = pickValidString(
    env.VITE_FIREBASE_MEASUREMENT_ID,
    baseConfig.measurementId
  );
  const databaseURL = pickValidString(
    env.VITE_FIREBASE_DATABASE_URL,
    baseConfig.databaseURL
  );
  const oAuthClientId = pickValidString(
    env.VITE_FIREBASE_OAUTH_CLIENT_ID,
    baseConfig.oAuthClientId
  );
  const recaptchaSiteKey = pickValidString(
    env.VITE_FIREBASE_RECAPTCHA_SITE_KEY,
    baseConfig.recaptchaSiteKey
  );

  if (!projectId || !appId || !apiKey || !authDomain || !firestoreDatabaseId) {
    throw new Error(
      'Missing required Firebase configuration fields (projectId, appId, apiKey, authDomain, firestoreDatabaseId).'
    );
  }

  return {
    projectId,
    appId,
    apiKey,
    authDomain,
    firestoreDatabaseId,
    storageBucket,
    messagingSenderId,
    ...(measurementId ? { measurementId } : {}),
    ...(databaseURL ? { databaseURL } : {}),
    ...(oAuthClientId ? { oAuthClientId } : {}),
    ...(recaptchaSiteKey ? { recaptchaSiteKey } : {}),
  };
}

export function readViteFirebaseEnv(): Record<string, unknown> {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    return metaEnv ?? {};
  } catch {
    return {};
  }
}

export const resolvedFirebaseConfig: ResolvedFirebaseConfig =
  resolveFirebaseConfigFromSources(readViteFirebaseEnv(), defaultAppletConfig);
