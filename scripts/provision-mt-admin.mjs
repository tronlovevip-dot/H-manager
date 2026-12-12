import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

function loadFirebaseAppletConfig() {
  const configPath = resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = readFileSync(configPath, 'utf8');
  return JSON.parse(raw);
}

function validatePhone(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (/^77[0-9]{7}$/.test(digits)) return digits;
  throw new Error('MT_ADMIN_PHONE must be a 9-digit Yemen Mobile number starting with 77.');
}

async function main() {
  const email = (process.env.MT_ADMIN_EMAIL || '').trim().toLowerCase();
  const initialPassword = process.env.MT_ADMIN_INITIAL_PASSWORD || '';
  const phone = validatePhone(process.env.MT_ADMIN_PHONE || '770000001');

  if (!email || !email.includes('@')) {
    console.error(
      'Missing or invalid MT_ADMIN_EMAIL environment variable.\n' +
        'Usage: MT_ADMIN_EMAIL="admin@domain.com" MT_ADMIN_INITIAL_PASSWORD="..." node scripts/provision-mt-admin.mjs'
    );
    process.exit(1);
  }

  const appletConfig = loadFirebaseAppletConfig();
  const projectId = appletConfig.projectId;
  const databaseId = appletConfig.firestoreDatabaseId || '(default)';

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: applicationDefault(),
          projectId,
        });

  const adminAuth = getAuth(app);
  const adminDb =
    databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  let userRecord;
  try {
    userRecord = await adminAuth.getUserByEmail(email);
    const updatePayload = {
      displayName: 'MT',
      emailVerified: true,
    };
    if (initialPassword.length >= 8) {
      updatePayload.password = initialPassword;
    }
    userRecord = await adminAuth.updateUser(userRecord.uid, updatePayload);
    console.log(`Updated existing Auth user for MT admin (${userRecord.uid}).`);
  } catch (err) {
    if (err && err.code === 'auth/user-not-found') {
      if (initialPassword.length < 8) {
        console.error(
          'MT_ADMIN_INITIAL_PASSWORD (>= 8 chars) is required when creating a brand new MT Auth account.'
        );
        process.exit(1);
      }
      userRecord = await adminAuth.createUser({
        email,
        password: initialPassword,
        displayName: 'MT',
        emailVerified: true,
      });
      console.log(`Created new Auth user for MT admin (${userRecord.uid}).`);
    } else {
      throw err;
    }
  }

  await adminAuth.setCustomUserClaims(userRecord.uid, {
    admin: true,
    role: 'admin',
    accountTag: 'MT',
  });

  await adminDb
    .collection('admins')
    .doc(userRecord.uid)
    .set(
      {
        email,
        tag: 'MT',
        created_at: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  const userRef = adminDb.collection('users').doc(userRecord.uid);
  const userSnap = await userRef.get();
  if (userSnap.exists) {
    await userRef.update({
      full_name: 'MT',
      email,
      phone,
      role: 'admin',
      is_deleted: false,
      updated_at: FieldValue.serverTimestamp(),
    });
  } else {
    await userRef.set({
      uid: userRecord.uid,
      full_name: 'MT',
      email,
      phone,
      role: 'admin',
      is_deleted: false,
      remaining_game_attempts: 99,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
    });
  }

  console.log(
    `Successfully provisioned sole MT admin account:\n  UID: ${userRecord.uid}\n  DisplayName: MT\n  Database: ${databaseId}\n  Custom Claims: { admin: true, role: 'admin', accountTag: 'MT' }`
  );
}

main().catch((err) => {
  console.error('Failed to provision MT admin:', err?.message || err);
  process.exit(1);
});
