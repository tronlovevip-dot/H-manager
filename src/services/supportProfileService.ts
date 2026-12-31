import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_SUPPORT_ADMIN_NAME,
  normalizeSupportAdminDisplayName,
  parseSupportProfileDoc,
  serializeSupportProfileDoc,
  SUPPORT_PROFILE_SETTING_ID,
} from '../utils/supportProfileLogic';
import { auth, db } from './firebaseClient';

const APP_SETTINGS_COLLECTION = 'app_settings';
const CACHED_SUPPORT_ADMIN_NAME_KEY = 'nitro_support_admin_display_name_v1';

export function loadCachedSupportAdminName(): string {
  if (typeof window === 'undefined') return DEFAULT_SUPPORT_ADMIN_NAME;
  try {
    const raw = window.localStorage.getItem(CACHED_SUPPORT_ADMIN_NAME_KEY);
    if (!raw) return DEFAULT_SUPPORT_ADMIN_NAME;
    return normalizeSupportAdminDisplayName(raw);
  } catch {
    return DEFAULT_SUPPORT_ADMIN_NAME;
  }
}

export function persistCachedSupportAdminName(displayName: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = normalizeSupportAdminDisplayName(displayName);
    window.localStorage.setItem(CACHED_SUPPORT_ADMIN_NAME_KEY, clean);
  } catch {
    // Ignore storage quota or private mode errors
  }
}

/**
 * Subscribes all clients (subscribers & admins) to the live admin display name
 * stored in public `app_settings/support_profile`.
 */
export function subscribeSupportProfile(
  onUpdate: (displayName: string) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, APP_SETTINGS_COLLECTION, SUPPORT_PROFILE_SETTING_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_SUPPORT_ADMIN_NAME);
        return;
      }
      const parsed = parseSupportProfileDoc(snap.data());
      persistCachedSupportAdminName(parsed.displayName);
      onUpdate(parsed.displayName);
    },
    (err) => {
      onError?.(err);
    }
  );
}

/**
 * Saves the admin's public Support display name to `app_settings/support_profile`
 * so every customer's Support section updates in real time.
 */
export async function saveSupportAdminDisplayName(
  displayName: string,
  adminUid?: string
): Promise<string> {
  const clean = normalizeSupportAdminDisplayName(displayName);
  persistCachedSupportAdminName(clean);
  const uid = (adminUid || auth.currentUser?.uid || '').trim();
  if (!uid) return clean;
  const serialized = serializeSupportProfileDoc(clean);
  await setDoc(doc(db, APP_SETTINGS_COLLECTION, SUPPORT_PROFILE_SETTING_ID), {
    ...serialized,
    updated_by_uid: uid,
    updated_at: serverTimestamp(),
  });
  return clean;
}

/**
 * Best-effort reconciliation when the verified admin logs in: ensures
 * `app_settings/support_profile` matches their current `users/{uid}.full_name`.
 */
export async function syncSupportProfileIfDifferent(
  displayName: string,
  adminUid?: string
): Promise<void> {
  const clean = normalizeSupportAdminDisplayName(displayName);
  const uid = (adminUid || auth.currentUser?.uid || '').trim();
  if (!uid) return;
  try {
    const ref = doc(db, APP_SETTINGS_COLLECTION, SUPPORT_PROFILE_SETTING_ID);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const parsed = parseSupportProfileDoc(snap.data());
      if (parsed.displayName === clean) {
        persistCachedSupportAdminName(clean);
        return;
      }
    }
    await saveSupportAdminDisplayName(clean, uid);
  } catch {
    // Non-fatal offline/transient sync
  }
}
