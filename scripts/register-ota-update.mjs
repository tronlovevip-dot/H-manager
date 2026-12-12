import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initializeApp, cert, getApps, getApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const OTA_VERSION_REGEX = /^[A-Za-z0-9._+-]{1,40}$/;

/**
 * Parses a Firebase Service Account JSON from a raw JSON string,
 * base64-encoded JSON string, or path to a local JSON key file.
 */
export function parseServiceAccountInput(rawInput) {
  if (typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    throw new Error(
      'Missing FIREBASE_SERVICE_ACCOUNT. Provide a JSON string, base64-encoded JSON, or file path.'
    );
  }

  let jsonText = rawInput.trim();

  // Support local file path when running outside CI
  if (!jsonText.startsWith('{') && fs.existsSync(jsonText)) {
    jsonText = fs.readFileSync(jsonText, 'utf8').trim();
  }

  // Support base64-encoded service account JSON in GitHub Secrets
  if (!jsonText.startsWith('{')) {
    try {
      const decoded = Buffer.from(jsonText, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        jsonText = decoded;
      }
    } catch {
      // Fall through to JSON.parse error below
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT is not valid JSON (or valid base64-encoded JSON).'
    );
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.project_id !== 'string' ||
    typeof parsed.client_email !== 'string' ||
    typeof parsed.private_key !== 'string'
  ) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT is missing required fields (project_id, client_email, private_key).'
    );
  }

  return parsed;
}

/**
 * Validates and normalizes environment inputs before opening any Firestore transaction.
 */
export function validateRegistrationEnv(env) {
  const versionName = String(env.OTA_VERSION_NAME ?? '').trim();
  const zipUrl = String(env.OTA_ZIP_URL ?? '').trim();
  const sha256 = String(env.OTA_SHA256 ?? '')
    .trim()
    .toLowerCase();
  const minNativeRaw = Number(env.OTA_MIN_NATIVE_VERSION_CODE ?? '1');
  const apkUrlRaw = String(env.OTA_APK_URL ?? '').trim();
  const commentRaw = String(env.OTA_COMMENT ?? '').trim();
  const mandatoryRaw = String(env.OTA_MANDATORY ?? 'true')
    .trim()
    .toLowerCase();

  if (!OTA_VERSION_REGEX.test(versionName)) {
    throw new Error(
      `Invalid OTA_VERSION_NAME "${versionName}". Expected 1-40 chars matching [A-Za-z0-9._+-].`
    );
  }

  if (!zipUrl.startsWith('https://') || zipUrl.length > 1000) {
    throw new Error(
      'Invalid OTA_ZIP_URL. Must be a direct HTTPS GitHub Release download URL.'
    );
  }

  if (!SHA256_HEX_REGEX.test(sha256)) {
    throw new Error(
      'Invalid OTA_SHA256. Expected a 64-character lowercase hex SHA-256 digest.'
    );
  }

  if (
    !Number.isInteger(minNativeRaw) ||
    minNativeRaw < 1 ||
    minNativeRaw > 1_000_000_000
  ) {
    throw new Error(
      `Invalid OTA_MIN_NATIVE_VERSION_CODE "${env.OTA_MIN_NATIVE_VERSION_CODE}". Expected a positive integer.`
    );
  }

  let apkUrl;
  if (apkUrlRaw.length > 0) {
    if (!apkUrlRaw.startsWith('https://') || apkUrlRaw.length > 1000) {
      throw new Error('Invalid OTA_APK_URL. Must be a direct HTTPS URL when provided.');
    }
    apkUrl = apkUrlRaw;
  }

  const comment =
    commentRaw.length > 0
      ? commentRaw.slice(0, 500)
      : `تحديث جديد من GitHub (${versionName}) بانتظار مراجعة وموافقة المدير.`;

  const mandatory = mandatoryRaw !== 'false';

  return {
    versionName,
    zipUrl,
    sha256,
    minNativeVersionCode: minNativeRaw,
    ...(apkUrl ? { apkUrl } : {}),
    comment,
    mandatory,
  };
}

/**
 * Computes strictly monotonic next deploymentVersion across both
 * `app_updates` history and `config/active_update` high-water mark.
 */
export function computeNextMonotonicDeploymentVersion(
  highestFromUpdates,
  activeUpdateData
) {
  let maxVersion = 0;
  if (Number.isInteger(highestFromUpdates) && highestFromUpdates > maxVersion) {
    maxVersion = highestFromUpdates;
  }
  if (activeUpdateData && typeof activeUpdateData === 'object') {
    const activeDep = Number(activeUpdateData.deploymentVersion ?? 0);
    const activeHigh = Number(activeUpdateData.highestDeploymentVersion ?? 0);
    if (Number.isInteger(activeDep) && activeDep > maxVersion) {
      maxVersion = activeDep;
    }
    if (Number.isInteger(activeHigh) && activeHigh > maxVersion) {
      maxVersion = activeHigh;
    }
  }
  return maxVersion + 1;
}

/**
 * Reads optional Firebase project configuration from `firebase-applet-config.json`.
 */
export function readAppletFirebaseConfig(projectRoot) {
  const configPath = path.join(projectRoot, 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return null;
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return cfg && typeof cfg === 'object' ? cfg : null;
  } catch {
    return null;
  }
}

/**
 * Resolves the expected Firebase projectId from env or `firebase-applet-config.json`.
 */
export function resolveExpectedFirebaseProjectId(env, projectRoot) {
  const envProjectId = String(env.FIREBASE_PROJECT_ID ?? '').trim();
  if (envProjectId.length > 0) {
    return envProjectId;
  }
  const cfg = readAppletFirebaseConfig(projectRoot);
  if (cfg && typeof cfg.projectId === 'string' && cfg.projectId.trim().length > 0) {
    return cfg.projectId.trim();
  }
  return null;
}

/**
 * Verifies that the Service Account JSON belongs to the app's Firebase project
 * (unless ALLOW_CROSS_PROJECT_SA=true is explicitly set).
 */
export function assertMatchingFirebaseProject(serviceAccount, expectedProjectId, env = {}) {
  const allowCrossProject =
    String(env.ALLOW_CROSS_PROJECT_SA ?? '').trim().toLowerCase() === 'true';
  if (!expectedProjectId || allowCrossProject) {
    return expectedProjectId || serviceAccount.project_id;
  }
  if (serviceAccount.project_id !== expectedProjectId) {
    throw new Error(
      `FIREBASE_SERVICE_ACCOUNT belongs to project "${serviceAccount.project_id}", ` +
        `but this app's Firestore database is in Firebase project "${expectedProjectId}" (see firebase-applet-config.json). ` +
        `Please generate the Service Account private key from project "${expectedProjectId}" ` +
        `(https://console.firebase.google.com/project/${expectedProjectId}/settings/serviceaccounts/adminsdk) ` +
        `and update the FIREBASE_SERVICE_ACCOUNT GitHub Secret.`
    );
  }
  return expectedProjectId;
}

/**
 * Resolves the target Firestore databaseId from env or `firebase-applet-config.json`.
 */
export function resolveFirestoreDatabaseId(env, projectRoot) {
  const envDbId = String(env.FIREBASE_DATABASE_ID ?? '').trim();
  if (envDbId.length > 0) {
    return envDbId;
  }

  const cfg = readAppletFirebaseConfig(projectRoot);
  if (
    cfg &&
    typeof cfg.firestoreDatabaseId === 'string' &&
    cfg.firestoreDatabaseId.trim().length > 0
  ) {
    return cfg.firestoreDatabaseId.trim();
  }

  return '(default)';
}

function generateOtaDocId(deploymentVersion) {
  const suffix = crypto.randomBytes(4).toString('hex');
  return `ota_v${deploymentVersion}_${suffix}`;
}

export async function runRegisterOtaUpdate() {
  console.log('[OTA-CI] Step 1/4: Validating release metadata and environment inputs...');
  const payload = validateRegistrationEnv(process.env);
  const serviceAccount = parseServiceAccountInput(process.env.FIREBASE_SERVICE_ACCOUNT);

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const projectRoot = path.resolve(currentDir, '..');
  const expectedProjectId = resolveExpectedFirebaseProjectId(process.env, projectRoot);
  const targetProjectId = assertMatchingFirebaseProject(
    serviceAccount,
    expectedProjectId,
    process.env
  );
  const databaseId = resolveFirestoreDatabaseId(process.env, projectRoot);

  console.log(
    `[OTA-CI] Step 2/4: Initializing Firebase Admin SDK (project: ${targetProjectId}, database: ${databaseId})...`
  );
  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: cert(serviceAccount),
        projectId: targetProjectId,
      });

  const db =
    databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  console.log(
    '[OTA-CI] Step 3/4: Running Firestore transaction to allocate next monotonic deploymentVersion...'
  );

  const activeRef = db.collection('config').doc('active_update');
  const updatesCol = db.collection('app_updates');

  let registered;
  try {
    registered = await db.runTransaction(async (tx) => {
    const [activeSnap, latestQuerySnap] = await Promise.all([
      tx.get(activeRef),
      tx.get(updatesCol.orderBy('deploymentVersion', 'desc').limit(1)),
    ]);

    const highestFromUpdates = latestQuerySnap.empty
      ? 0
      : Number(latestQuerySnap.docs[0].data()?.deploymentVersion ?? 0);

    const activeData = activeSnap.exists ? activeSnap.data() : null;
    const deploymentVersion = computeNextMonotonicDeploymentVersion(
      highestFromUpdates,
      activeData
    );

    const docId = generateOtaDocId(deploymentVersion);
    const newDocRef = updatesCol.doc(docId);

    const record = {
      id: docId,
      deploymentVersion,
      versionName: payload.versionName,
      zipUrl: payload.zipUrl,
      sha256: payload.sha256,
      minNativeVersionCode: payload.minNativeVersionCode,
      ...(payload.apkUrl ? { apkUrl: payload.apkUrl } : {}),
      comment: payload.comment,
      mandatory: payload.mandatory,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    tx.create(newDocRef, record);

    return {
      docId,
      deploymentVersion,
      versionName: payload.versionName,
      minNativeVersionCode: payload.minNativeVersionCode,
      hasApkUrl: Boolean(payload.apkUrl),
    };
  });
  } catch (err) {
    const code = err && typeof err === 'object' ? err.code : undefined;
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 5 || msg.includes('NOT_FOUND')) {
      throw new Error(
        `Firestore NOT_FOUND (code 5) for project "${targetProjectId}", database "${databaseId}". ` +
          `Verify that the database "${databaseId}" exists inside project "${targetProjectId}" ` +
          `and that the Service Account has Firestore access (${msg}).`
      );
    }
    throw err;
  }

  console.log('[OTA-CI] Step 4/4: Pending OTA release registered successfully!');
  console.log(
    JSON.stringify(
      {
        status: 'pending',
        docId: registered.docId,
        deploymentVersion: registered.deploymentVersion,
        versionName: registered.versionName,
        minNativeVersionCode: registered.minNativeVersionCode,
        hasApkUrl: registered.hasApkUrl,
      },
      null,
      2
    )
  );
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runRegisterOtaUpdate().catch((err) => {
    console.error('[OTA-CI] ERROR:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
