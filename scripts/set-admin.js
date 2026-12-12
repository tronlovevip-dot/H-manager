/**
 * Local operator utility to grant (or revoke) the `admin: true` Firebase Auth
 * Custom Claim required by `firestore.rules` for OTA release management.
 *
 * Usage examples:
 *   FIREBASE_SERVICE_ACCOUNT=./serviceAccountKey.json node scripts/set-admin.js --email=admin@example.com
 *   GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json node scripts/set-admin.js --uid=USER_UID
 *   FIREBASE_SERVICE_ACCOUNT=./serviceAccountKey.json node scripts/set-admin.js --email=admin@example.com --revoke
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, cert, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { parseServiceAccountInput } from './register-ota-update.mjs';

export function parseSetAdminArgs(argv) {
  let email = '';
  let uid = '';
  let serviceAccountArg = '';
  let revoke = false;

  for (const arg of argv) {
    if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length).trim();
    } else if (arg.startsWith('--uid=')) {
      uid = arg.slice('--uid='.length).trim();
    } else if (arg.startsWith('--service-account=')) {
      serviceAccountArg = arg.slice('--service-account='.length).trim();
    } else if (arg === '--revoke') {
      revoke = true;
    }
  }

  if (!email && !uid) {
    throw new Error(
      'Specify either --email=<admin@example.com> or --uid=<firebase_uid>.'
    );
  }
  if (email && uid) {
    throw new Error('Provide only one of --email or --uid, not both.');
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`Invalid email format: "${email}".`);
  }

  return {
    email: email || null,
    uid: uid || null,
    serviceAccountArg: serviceAccountArg || null,
    revoke,
  };
}

export function buildUpdatedAdminClaims(existingClaims, revoke) {
  const next = {
    ...(existingClaims && typeof existingClaims === 'object' ? existingClaims : {}),
  };
  if (revoke) {
    delete next.admin;
  } else {
    next.admin = true;
  }
  return next;
}

export async function runSetAdmin(argv = process.argv.slice(2), env = process.env) {
  const opts = parseSetAdminArgs(argv);
  const rawCredential =
    opts.serviceAccountArg ||
    env.FIREBASE_SERVICE_ACCOUNT ||
    env.GOOGLE_APPLICATION_CREDENTIALS ||
    '';

  const serviceAccount = parseServiceAccountInput(rawCredential);

  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.project_id,
      });

  const auth = getAuth(app);

  const userRecord = opts.email
    ? await auth.getUserByEmail(opts.email)
    : await auth.getUser(opts.uid);

  const nextClaims = buildUpdatedAdminClaims(userRecord.customClaims, opts.revoke);
  await auth.setCustomUserClaims(userRecord.uid, nextClaims);

  const actionLabel = opts.revoke ? 'REVOKED admin claim from' : 'GRANTED admin: true claim to';
  console.log(
    `[SET-ADMIN] Successfully ${actionLabel} user "${userRecord.email ?? userRecord.uid}" (uid: ${userRecord.uid}).`
  );
  console.log('[SET-ADMIN] Current customClaims:', JSON.stringify(nextClaims));
  console.log(
    '[SET-ADMIN] Reminder: The user must sign out and sign in again (or call user.getIdToken(true)) for the new JWT claim to take effect.'
  );
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runSetAdmin().catch((err) => {
    console.error('[SET-ADMIN] ERROR:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
