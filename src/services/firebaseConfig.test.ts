import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import appletConfig from '../../firebase-applet-config.json';
import { resolveFirebaseConfigFromSources } from './firebaseConfigResolver';
import {
  buildPasswordResetSuccessMessage,
  mapFirebaseAuthErrorToArabic,
  mapPasswordResetFirebaseErrorToArabic,
  sanitizeOAuthToken,
} from '../utils/nitroFeaturesLogic';

const ROOT = process.cwd();

test('Firebase Config Resolver defaults to firebase-applet-config.json and honors valid VITE_FIREBASE_* overrides', () => {
  const defaulted = resolveFirebaseConfigFromSources({}, appletConfig);
  assert.equal(defaulted.projectId, 'speedy-surf-98spf');
  assert.equal(defaulted.authDomain, 'speedy-surf-98spf.firebaseapp.com');
  assert.equal(
    defaulted.firestoreDatabaseId,
    'ai-studio-remixnitrohotspo-0e50078b-109d-4e8a-b9ad-ef4565324ab8'
  );
  assert.equal(defaulted.storageBucket, 'speedy-surf-98spf.firebasestorage.app');

  const overridden = resolveFirebaseConfigFromSources(
    {
      VITE_FIREBASE_PROJECT_ID: 'custom-project-id',
      VITE_FIREBASE_DATABASE_URL: 'https://custom-project-id-default-rtdb.firebaseio.com',
      VITE_FIREBASE_API_KEY: 'remixed-api-key',
    },
    appletConfig
  );
  assert.equal(overridden.projectId, 'custom-project-id');
  assert.equal(
    overridden.databaseURL,
    'https://custom-project-id-default-rtdb.firebaseio.com'
  );
  // Placeholder VITE_FIREBASE_API_KEY is rejected so live apiKey remains intact
  assert.equal(overridden.apiKey, appletConfig.apiKey);
});

test('Web and Android builds share identical live Firebase project, API key, appId, databaseId, and storageBucket', () => {
  const googleServicesRaw = fs.readFileSync(
    path.join(ROOT, 'app/google-services.json'),
    'utf8'
  );
  const googleServices = JSON.parse(googleServicesRaw) as {
    project_info: {
      project_number: string;
      project_id: string;
      storage_bucket: string;
    };
    client: Array<{
      client_info: {
        mobilesdk_app_id: string;
        android_client_info: { package_name: string };
      };
      oauth_client: Array<{ client_id: string; client_type: number }>;
      api_key: Array<{ current_key: string }>;
    }>;
  };

  assert.equal(googleServices.project_info.project_id, appletConfig.projectId);
  assert.equal(googleServices.project_info.storage_bucket, appletConfig.storageBucket);
  assert.equal(googleServices.project_info.project_number, appletConfig.messagingSenderId);
  assert.equal(
    googleServices.client[0].client_info.android_client_info.package_name,
    'com.nitro.hotspot.dnaoop'
  );
  assert.equal(googleServices.client[0].api_key[0].current_key, appletConfig.apiKey);
  assert.equal(
    googleServices.client[0].oauth_client[0].client_id,
    appletConfig.oAuthClientId
  );

  const firebaseXml = fs.readFileSync(
    path.join(ROOT, 'app/src/main/res/values/firebase_applet_config.xml'),
    'utf8'
  );
  assert.ok(firebaseXml.includes(`<string name="nitro_firebase_project_id" translatable="false">${appletConfig.projectId}</string>`));
  assert.ok(firebaseXml.includes(`<string name="nitro_firestore_database_id" translatable="false">${appletConfig.firestoreDatabaseId}</string>`));
  assert.ok(firebaseXml.includes(`<string name="nitro_firebase_api_key" translatable="false">${appletConfig.apiKey}</string>`));
  assert.ok(firebaseXml.includes(`<string name="nitro_firebase_app_id" translatable="false">${appletConfig.appId}</string>`));
  assert.ok(firebaseXml.includes(`<string name="nitro_firebase_auth_domain" translatable="false">${appletConfig.authDomain}</string>`));
  assert.ok(firebaseXml.includes(`<string name="nitro_firebase_storage_bucket" translatable="false">${appletConfig.storageBucket}</string>`));
  assert.ok(!firebaseXml.includes('gen-lang-client-0041538166'));
  assert.ok(!firebaseXml.includes('remixed-project-id'));

  const storageRules = fs.readFileSync(path.join(ROOT, 'storage.rules'), 'utf8');
  assert.ok(storageRules.includes(appletConfig.firestoreDatabaseId));
  assert.ok(!storageRules.includes('ai-studio-nitrohotspotstud-3881ef9c-901e-4d9a-b730-470772d97e70'));

  const adRepoKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/data/repository/AdRepository.kt'),
    'utf8'
  );
  assert.ok(!adRepoKt.includes('gen-lang-client-0041538166'));
  assert.ok(adRepoKt.includes('R.string.nitro_firebase_storage_bucket'));

  const hotspotRepoKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/data/repository/HotspotRepository.kt'),
    'utf8'
  );
  assert.ok(!hotspotRepoKt.includes('isLiveRouterSession = false'));

  const nitroAppKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/NitroApplication.kt'),
    'utf8'
  );
  assert.ok(nitroAppKt.includes('PersistentCacheSettings'));
  assert.ok(nitroAppKt.includes('CACHE_SIZE_UNLIMITED'));
});

test('Web & Android wire Firebase offline persistence, network permissions, CookieManager flush, and Google OAuth Custom Tabs bridge', () => {
  const firebaseClientTs = fs.readFileSync(
    path.join(ROOT, 'src/services/firebaseClient.ts'),
    'utf8'
  );
  assert.ok(firebaseClientTs.includes('persistentLocalCache'));
  assert.ok(firebaseClientTs.includes('persistentMultipleTabManager'));
  assert.ok(firebaseClientTs.includes('indexedDBLocalPersistence'));
  assert.ok(firebaseClientTs.includes('enableNetwork'));
  assert.ok(firebaseClientTs.includes('nitro:network-change'));

  const manifestXml = fs.readFileSync(
    path.join(ROOT, 'app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifestXml.includes('android.permission.INTERNET'));
  assert.ok(manifestXml.includes('android.permission.ACCESS_NETWORK_STATE'));
  assert.ok(manifestXml.includes('android:scheme="nitrohotspot"'));
  assert.ok(manifestXml.includes('android:host="auth-callback"'));
  assert.ok(manifestXml.includes('android.support.customtabs.action.CustomTabsService'));

  const mainActivityKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivityKt.includes('settings.domStorageEnabled = true'));
  assert.ok(mainActivityKt.includes('settings.databaseEnabled = true'));
  assert.ok(mainActivityKt.includes('CookieManager.getInstance().flush()'));
  assert.ok(mainActivityKt.includes('CustomTabsIntent'));
  assert.ok(mainActivityKt.includes('nitro:android-google-auth'));
  assert.ok(mainActivityKt.includes('nitro:network-change'));
  assert.ok(
    !mainActivityKt.includes('host == "accounts.google.com"'),
    'accounts.google.com must never be trapped inside WebView (403 disallowed_useragent)'
  );

  const webBridgeKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridgeKt.includes('fun startGoogleSignIn'));
  assert.ok(webBridgeKt.includes('fun syncGoogleCredential'));

  const nitroFirebaseServiceTs = fs.readFileSync(
    path.join(ROOT, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(nitroFirebaseServiceTs.includes('signInWithCredential'));
  assert.ok(nitroFirebaseServiceTs.includes('ANDROID_GOOGLE_AUTH_EVENT'));
  assert.ok(nitroFirebaseServiceTs.includes('signInWithPopup'));

  const handoffTsx = fs.readFileSync(
    path.join(ROOT, 'src/components/portal/MobileGoogleOAuthHandoff.tsx'),
    'utf8'
  );
  assert.ok(handoffTsx.includes('nitrohotspot://auth-callback'));
  assert.ok(handoffTsx.includes('GoogleAuthProvider.credentialFromResult'));
  assert.ok(handoffTsx.includes('signInWithRedirect'));

  const buildGradleKts = fs.readFileSync(
    path.join(ROOT, 'app/build.gradle.kts'),
    'utf8'
  );
  assert.ok(buildGradleKts.includes('https://nitronet.tronlovevip.workers.dev'));
  assert.ok(!buildGradleKts.includes('ais-pre-'));
  assert.ok(mainActivityKt.includes('https://nitronet.tronlovevip.workers.dev'));
  assert.ok(mainActivityKt.includes('host.endsWith(".run.app")'));
  assert.ok(nitroFirebaseServiceTs.includes('https://nitronet.tronlovevip.workers.dev'));
  assert.ok(nitroFirebaseServiceTs.includes('VITE_PUBLIC_APP_URL'));
  assert.ok(nitroFirebaseServiceTs.includes("host.endsWith('.run.app')"));
});

test('End-to-end dist/ and app/src/main/assets/ share identical relative-path Web bundle & compiled Firebase config', () => {
  const distDir = path.join(ROOT, 'dist');
  const androidAssetsDir = path.join(ROOT, 'app/src/main/assets');

  const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const androidHtml = fs.readFileSync(path.join(androidAssetsDir, 'index.html'), 'utf8');
  assert.equal(
    androidHtml,
    distHtml,
    'app/src/main/assets/index.html must match dist/index.html byte-for-byte'
  );
  assert.ok(!distHtml.includes('"/assets/'), 'Compiled index.html must not use root-relative /assets/ paths');
  assert.ok(distHtml.includes('"./assets/'), 'Compiled index.html must use relative ./assets/ paths');

  const distAssets = fs
    .readdirSync(path.join(distDir, 'assets'))
    .filter((name) => name !== 'aistudio')
    .sort();
  const androidAssets = fs
    .readdirSync(path.join(androidAssetsDir, 'assets'))
    .filter((name) => name !== 'aistudio')
    .sort();
  assert.deepEqual(
    androidAssets,
    distAssets,
    'Android assets/ must match dist/assets/ hashed filenames identically'
  );

  for (const fileName of distAssets) {
    const distBytes = fs.readFileSync(path.join(distDir, 'assets', fileName));
    const androidBytes = fs.readFileSync(path.join(androidAssetsDir, 'assets', fileName));
    assert.equal(
      Buffer.compare(distBytes, androidBytes),
      0,
      `Synced asset ${fileName} differs between dist/ and app/src/main/assets/`
    );
  }

  const combinedBundleJs = androidAssets
    .filter((name) => name.endsWith('.js'))
    .map((name) => fs.readFileSync(path.join(androidAssetsDir, 'assets', name), 'utf8'))
    .join('\n');

  assert.ok(combinedBundleJs.includes(appletConfig.projectId));
  assert.ok(combinedBundleJs.includes(appletConfig.apiKey));
  assert.ok(combinedBundleJs.includes(appletConfig.authDomain));
  assert.ok(combinedBundleJs.includes(appletConfig.appId));
  assert.ok(combinedBundleJs.includes(appletConfig.firestoreDatabaseId));
  assert.ok(combinedBundleJs.includes(appletConfig.storageBucket));
});

test('Forgot Password uses real Firebase sendPasswordResetEmail with Arabic languageCode, honest error codes, and Spam/Junk guidance', () => {
  assert.equal(
    mapPasswordResetFirebaseErrorToArabic({ code: 'auth/user-not-found' }),
    'هذا البريد الإلكتروني غير مسجل لدينا'
  );
  assert.equal(
    mapPasswordResetFirebaseErrorToArabic({ code: 'auth/invalid-email' }),
    'صيغة البريد الإلكتروني غير صحيحة'
  );
  assert.equal(
    mapPasswordResetFirebaseErrorToArabic({ code: 'auth/too-many-requests' }),
    'تم إرسال محاولات كثيرة، يرجى الانتظار قليلاً'
  );
  assert.equal(
    mapPasswordResetFirebaseErrorToArabic({ code: 'auth/network-request-failed' }),
    'تعذر الاتصال بالإنترنت لإرسال الرابط'
  );
  assert.ok(
    mapPasswordResetFirebaseErrorToArabic({ code: 'auth/internal-error' }).includes(
      'auth/internal-error'
    )
  );

  const successMsg = buildPasswordResetSuccessMessage('user@example.com');
  assert.ok(successMsg.includes('user@example.com'));
  assert.ok(successMsg.includes('Spam / Junk'));

  const firebaseClientTs = fs.readFileSync(
    path.join(ROOT, 'src/services/firebaseClient.ts'),
    'utf8'
  );
  assert.ok(firebaseClientTs.includes("instance.languageCode = 'ar'"));

  const nitroFirebaseServiceTs = fs.readFileSync(
    path.join(ROOT, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(nitroFirebaseServiceTs.includes("auth.languageCode = 'ar'"));
  assert.ok(nitroFirebaseServiceTs.includes('sendPasswordResetEmail(auth, trimmedEmail)'));
  assert.ok(nitroFirebaseServiceTs.includes('mapPasswordResetFirebaseErrorToArabic'));

  const profileAuthTsx = fs.readFileSync(
    path.join(ROOT, 'src/components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(profileAuthTsx.includes('buildPasswordResetSuccessMessage'));
  assert.ok(profileAuthTsx.includes('Spam / Junk'));

  const authRepoKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/data/repository/AuthRepository.kt'),
    'utf8'
  );
  assert.ok(authRepoKt.includes('firebaseAuth.setLanguageCode("ar")'));
  assert.ok(authRepoKt.includes('firebaseAuth.sendPasswordResetEmail(trimmedEmail)'));
  assert.ok(authRepoKt.includes('mapPasswordResetExceptionToArabic'));
  assert.ok(authRepoKt.includes('Spam / Junk'));
});

test('Firebase Auth prevents auth/argument-error with browserPopupRedirectResolver, strict token guards, and Arabic error mapping', () => {
  assert.equal(sanitizeOAuthToken(''), null);
  assert.equal(sanitizeOAuthToken('   '), null);
  assert.equal(sanitizeOAuthToken('null'), null);
  assert.equal(sanitizeOAuthToken('undefined'), null);
  assert.equal(sanitizeOAuthToken(null), null);
  assert.equal(sanitizeOAuthToken(undefined), null);
  assert.equal(sanitizeOAuthToken('  valid-token-123  '), 'valid-token-123');

  const argErrArabic = mapFirebaseAuthErrorToArabic({ code: 'auth/argument-error' });
  assert.ok(!argErrArabic.includes('Firebase: Error'));
  assert.ok(argErrArabic.includes('بيانات الدخول'));
  assert.equal(
    mapFirebaseAuthErrorToArabic(new Error('Firebase: Error (auth/argument-error).')),
    argErrArabic
  );

  const firebaseClientTs = fs.readFileSync(
    path.join(ROOT, 'src/services/firebaseClient.ts'),
    'utf8'
  );
  assert.ok(firebaseClientTs.includes('popupRedirectResolver: browserPopupRedirectResolver'));

  const handoffTsx = fs.readFileSync(
    path.join(ROOT, 'src/components/portal/MobileGoogleOAuthHandoff.tsx'),
    'utf8'
  );
  assert.ok(handoffTsx.includes('getRedirectResult(\n          auth,\n          browserPopupRedirectResolver'));
  assert.ok(handoffTsx.includes('signInWithPopup(\n        auth,\n        provider,\n        browserPopupRedirectResolver'));
  assert.ok(handoffTsx.includes('signInWithRedirect(\n            auth,\n            redirectProvider,\n            browserPopupRedirectResolver'));
  assert.ok(handoffTsx.includes('sanitizeOAuthToken'));

  const nitroFirebaseServiceTs = fs.readFileSync(
    path.join(ROOT, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(nitroFirebaseServiceTs.includes('sanitizeOAuthToken'));
  assert.ok(nitroFirebaseServiceTs.includes('browserPopupRedirectResolver'));
  assert.ok(nitroFirebaseServiceTs.includes('mapFirebaseAuthErrorToArabic'));

  const mainActivityKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivityKt.includes('fun sanitizeOAuthToken'));
  assert.ok(mainActivityKt.includes('CredentialManager.create'));
  assert.ok(mainActivityKt.includes('GetGoogleIdOption'));
  assert.ok(mainActivityKt.includes('startNativeGoogleSignInOrFallback'));
  assert.ok(mainActivityKt.includes('isCustomTabAuthActive'));
  assert.ok(!mainActivityKt.includes('}, 450L)'));

  const buildGradleKts = fs.readFileSync(
    path.join(ROOT, 'app/build.gradle.kts'),
    'utf8'
  );
  assert.ok(buildGradleKts.includes('libs.androidx.credentials'));
  assert.ok(buildGradleKts.includes('libs.googleid'));

  const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(appTsx.includes('PasswordResetActionView'));
  assert.ok(appTsx.includes('parseFirebaseActionUrl'));
});

test('Android Native Wi-Fi reader exposes SSID/BSSID bridge safely without affecting Web behavior', () => {
  const manifestXml = fs.readFileSync(
    path.join(ROOT, 'app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifestXml.includes('android.permission.ACCESS_WIFI_STATE'));
  assert.ok(manifestXml.includes('android.permission.ACCESS_FINE_LOCATION'));

  const systemBridgeKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/utils/AndroidSystemBridge.kt'),
    'utf8'
  );
  assert.ok(systemBridgeKt.includes('fun extractWifiSnapshot'));
  assert.ok(systemBridgeKt.includes('02:00:00:00:00:00'));

  const netRepoKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/data/repository/NetworkMonitorRepository.kt'),
    'utf8'
  );
  assert.ok(netRepoKt.includes('FLAG_INCLUDE_LOCATION_INFO'));
  assert.ok(netRepoKt.includes('val wifiStateFlow'));

  const webBridgeKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridgeKt.includes('fun getConnectedWifiInfoJson'));
  assert.ok(webBridgeKt.includes('fun requestWifiLocationPermission'));

  const mainActivityKt = fs.readFileSync(
    path.join(ROOT, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivityKt.includes('nitro:wifi-change'));
  assert.ok(mainActivityKt.includes('wifiLocationPermissionLauncher'));

  const androidBridgeTs = fs.readFileSync(
    path.join(ROOT, 'src/utils/androidBridge.ts'),
    'utf8'
  );
  assert.ok(androidBridgeTs.includes('hasWifiConnectionInfoSupport'));
  assert.ok(androidBridgeTs.includes('getConnectedWifiInfo'));
});



