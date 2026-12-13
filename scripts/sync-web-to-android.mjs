import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const ANDROID_WEB_ASSETS_DIR = path.resolve(ROOT_DIR, 'app/src/main/assets');
const WEB_FIREBASE_CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
const ANDROID_FIREBASE_XML_PATH = path.resolve(
  ROOT_DIR,
  'app/src/main/res/values/firebase_applet_config.xml'
);
const ANDROID_GOOGLE_SERVICES_PATH = path.resolve(ROOT_DIR, 'app/google-services.json');

const PLACEHOLDER_VALUES = new Set([
  'remixed-project-id',
  'remixed-api-key',
  '1234567890',
  '1:1234567890:android:remixedappid',
  '1234567890-examplewebclientid.apps.googleusercontent.com',
]);

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function collectReferencedAistudioFiles(distDir) {
  const referenced = new Set();
  const scanPattern = /assets\/aistudio\/([A-Za-z0-9._-]+)/g;
  const files = walkFiles(distDir);
  for (const filePath of files) {
    const ext = path.extname(filePath).toLowerCase();
    if (!['.html', '.js', '.mjs', '.css', '.webmanifest', '.json'].includes(ext)) {
      continue;
    }
    const content = fs.readFileSync(filePath, 'utf8');
    let match;
    while ((match = scanPattern.exec(content)) !== null) {
      referenced.add(match[1]);
    }
  }
  return referenced;
}

function parseDotEnvFile(filePath) {
  const env = {};
  if (!fs.existsSync(filePath)) return env;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function pickValid(...candidates) {
  for (const item of candidates) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || PLACEHOLDER_VALUES.has(trimmed)) continue;
    return trimmed;
  }
  return '';
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveCanonicalFirebaseConfig() {
  if (!fs.existsSync(WEB_FIREBASE_CONFIG_PATH)) {
    throw new Error('Missing firebase-applet-config.json in workspace root.');
  }
  const base = JSON.parse(fs.readFileSync(WEB_FIREBASE_CONFIG_PATH, 'utf8'));
  const dotEnv = {
    ...parseDotEnvFile(path.resolve(ROOT_DIR, '.env')),
    ...parseDotEnvFile(path.resolve(ROOT_DIR, '.env.local')),
    ...parseDotEnvFile(path.resolve(ROOT_DIR, '.env.production')),
    ...process.env,
  };

  const resolved = {
    projectId: pickValid(dotEnv.VITE_FIREBASE_PROJECT_ID, base.projectId),
    appId: pickValid(dotEnv.VITE_FIREBASE_APP_ID, base.appId),
    apiKey: pickValid(dotEnv.VITE_FIREBASE_API_KEY, base.apiKey),
    authDomain: pickValid(dotEnv.VITE_FIREBASE_AUTH_DOMAIN, base.authDomain),
    firestoreDatabaseId: pickValid(
      dotEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
      dotEnv.VITE_FIREBASE_DATABASE_ID,
      base.firestoreDatabaseId
    ),
    storageBucket: pickValid(dotEnv.VITE_FIREBASE_STORAGE_BUCKET, base.storageBucket),
    messagingSenderId: pickValid(
      dotEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
      base.messagingSenderId
    ),
    databaseURL: pickValid(dotEnv.VITE_FIREBASE_DATABASE_URL, base.databaseURL),
    oAuthClientId: pickValid(dotEnv.VITE_FIREBASE_OAUTH_CLIENT_ID, base.oAuthClientId),
  };

  if (!resolved.projectId || !resolved.appId || !resolved.apiKey || !resolved.firestoreDatabaseId) {
    throw new Error('Resolved Firebase config is missing required identifiers.');
  }
  return resolved;
}

function syncAndroidFirebaseResources(cfg) {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="nitro_firebase_project_id" translatable="false">${xmlEscape(cfg.projectId)}</string>
    <string name="nitro_firestore_database_id" translatable="false">${xmlEscape(cfg.firestoreDatabaseId)}</string>
    <string name="nitro_firebase_app_id" translatable="false">${xmlEscape(cfg.appId)}</string>
    <string name="nitro_firebase_api_key" translatable="false">${xmlEscape(cfg.apiKey)}</string>
    <string name="nitro_firebase_auth_domain" translatable="false">${xmlEscape(cfg.authDomain)}</string>
    <string name="nitro_firebase_storage_bucket" translatable="false">${xmlEscape(cfg.storageBucket)}</string>
    <string name="nitro_firebase_database_url" translatable="false">${xmlEscape(cfg.databaseURL)}</string>
    <string name="nitro_firebase_messaging_sender_id" translatable="false">${xmlEscape(cfg.messagingSenderId)}</string>
    <string name="nitro_oauth_web_client_id" translatable="false">${xmlEscape(cfg.oAuthClientId)}</string>
</resources>
`;
  fs.mkdirSync(path.dirname(ANDROID_FIREBASE_XML_PATH), { recursive: true });
  fs.writeFileSync(ANDROID_FIREBASE_XML_PATH, xml, 'utf8');

  let existingGoogleServices = {};
  if (fs.existsSync(ANDROID_GOOGLE_SERVICES_PATH)) {
    existingGoogleServices = JSON.parse(fs.readFileSync(ANDROID_GOOGLE_SERVICES_PATH, 'utf8'));
  }

  const existingClient = Array.isArray(existingGoogleServices.client)
    ? existingGoogleServices.client[0] || {}
    : {};
  const existingPackageName =
    existingClient?.client_info?.android_client_info?.package_name || 'com.nitro.hotspot.dnaoop';
  const existingMobileSdkAppId = pickValid(
    existingClient?.client_info?.mobilesdk_app_id,
    `1:${cfg.messagingSenderId}:android:${cfg.appId.split(':').pop() || '000000'}`
  );

  const projectInfo = {
    project_number: cfg.messagingSenderId,
    project_id: cfg.projectId,
    storage_bucket: cfg.storageBucket,
    ...(cfg.databaseURL ? { firebase_url: cfg.databaseURL } : {}),
  };

  const oauthClients = cfg.oAuthClientId
    ? [
        {
          client_id: cfg.oAuthClientId,
          client_type: 3,
        },
      ]
    : [];

  const syncedGoogleServices = {
    project_info: projectInfo,
    client: [
      {
        client_info: {
          mobilesdk_app_id: existingMobileSdkAppId,
          android_client_info: {
            package_name: existingPackageName,
          },
        },
        oauth_client: oauthClients,
        api_key: [
          {
            current_key: cfg.apiKey,
          },
        ],
        services: {
          appinvite_service: {
            other_platform_oauth_client: oauthClients,
          },
        },
      },
    ],
    configuration_version: '1',
  };

  fs.writeFileSync(
    ANDROID_GOOGLE_SERVICES_PATH,
    `${JSON.stringify(syncedGoogleServices, null, 2)}\n`,
    'utf8'
  );
}

const OBSOLETE_LEGACY_PATHS = [
  'app/src/main/java/com/nitro/hotspot/navigation/AppNavGraph.kt',
  'app/src/main/java/com/nitro/hotspot/navigation/NitroNavHost.kt',
  'app/src/main/java/com/nitro/hotspot/ui',
  'app/src/main/java/com/nitro/hotspot/viewmodel/AdminViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/AppDataUsageViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/AppsViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/AuthViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/LuckGameViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/PortalViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/SupportChatViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/UsageAnalyticsViewModel.kt',
  'app/src/main/java/com/nitro/hotspot/viewmodel/VoucherVaultViewModel.kt',
  'app/src/main/res/mipmap-anydpi-v26',
  'app/src/main/res/drawable/ic_launcher_background.xml',
  'app/src/main/res/drawable/ic_launcher_foreground.xml',
  'server/wheelControlHandler.ts',
];

const DIRECTORY_ALLOWLISTS = [
  {
    dir: 'app/src/main/java/com/nitro/hotspot/navigation',
    keep: new Set(['NitroRoutes.kt']),
  },
  {
    dir: 'app/src/main/java/com/nitro/hotspot/viewmodel',
    keep: new Set(['AdminDashboardTab.kt']),
  },
];

function pruneLegacyObsoleteArtifacts() {
  let removedCount = 0;
  for (const relPath of OBSOLETE_LEGACY_PATHS) {
    const targetPath = path.resolve(ROOT_DIR, relPath);
    if (fs.existsSync(targetPath)) {
      fs.rmSync(targetPath, { recursive: true, force: true });
      removedCount += 1;
      console.log(`[sync-web-to-android] Pruned obsolete legacy artifact: ${relPath}`);
    }
  }
  for (const { dir, keep } of DIRECTORY_ALLOWLISTS) {
    const dirPath = path.resolve(ROOT_DIR, dir);
    if (!fs.existsSync(dirPath)) continue;
    for (const entry of fs.readdirSync(dirPath)) {
      if (!keep.has(entry)) {
        const targetPath = path.join(dirPath, entry);
        fs.rmSync(targetPath, { recursive: true, force: true });
        removedCount += 1;
        console.log(`[sync-web-to-android] Pruned unreferenced legacy file: ${dir}/${entry}`);
      }
    }
  }
  return removedCount;
}

function main() {
  pruneLegacyObsoleteArtifacts();

  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.error('[sync-web-to-android] Missing dist/index.html. Run `npm run build` first.');
    process.exit(1);
  }

  const firebaseCfg = resolveCanonicalFirebaseConfig();
  syncAndroidFirebaseResources(firebaseCfg);

  const referencedAistudio = collectReferencedAistudioFiles(DIST_DIR);

  fs.rmSync(ANDROID_WEB_ASSETS_DIR, { recursive: true, force: true });
  fs.mkdirSync(ANDROID_WEB_ASSETS_DIR, { recursive: true });

  const allDistFiles = walkFiles(DIST_DIR);
  let copiedCount = 0;
  let skippedUnreferencedCount = 0;
  let totalBytes = 0;

  for (const srcFile of allDistFiles) {
    const relPath = path.relative(DIST_DIR, srcFile).split(path.sep).join('/');
    if (relPath.startsWith('assets/aistudio/')) {
      const fileName = path.basename(relPath);
      if (!referencedAistudio.has(fileName)) {
        skippedUnreferencedCount += 1;
        continue;
      }
    }

    const destFile = path.join(ANDROID_WEB_ASSETS_DIR, relPath);
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    fs.copyFileSync(srcFile, destFile);
    totalBytes += fs.statSync(destFile).size;
    copiedCount += 1;
  }

  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `[sync-web-to-android] Synced ${copiedCount} files (${totalMb} MB) into app/src/main/assets ` +
      `and unified Android Firebase config (${firebaseCfg.projectId} / ${firebaseCfg.firestoreDatabaseId}) ` +
      `(skipped ${skippedUnreferencedCount} unreferenced assets/aistudio files).`
  );
}

main();
