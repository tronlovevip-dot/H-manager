import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { AdminTabSection } from '../types/nitroFeatures';
import { db, handleFirestoreError, OperationType } from './firebaseClient';
import {
  MAX_PINNED_ADMIN_SECTIONS,
  sanitizePinnedSections,
} from '../utils/adminControlHubLogic';
import {
  createEmptyUnseenCounts,
  sanitizeNotificationLog,
  sanitizeUnseenCounts,
  type AdminNotificationLogEntry,
  type AdminSectionUnseenCounts,
} from '../utils/adminSectionAlertsLogic';

const PINNED_STORAGE_PREFIX = 'nitro_admin_pinned_sections_';
const UNSEEN_STORAGE_PREFIX = 'nitro_admin_section_unseen_';
const NOTIFICATION_LOG_STORAGE_PREFIX = 'nitro_admin_notifications_log_';
const ADMIN_PREFS_COLLECTION = 'admin_preferences';

export function loadLocalPinnedSections(uid: string): AdminTabSection[] {
  if (!uid) return [];
  try {
    const raw = window.localStorage.getItem(`${PINNED_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    return sanitizePinnedSections(JSON.parse(raw), MAX_PINNED_ADMIN_SECTIONS);
  } catch {
    return [];
  }
}

export function persistLocalPinnedSections(
  uid: string,
  sections: AdminTabSection[]
): AdminTabSection[] {
  const clean = sanitizePinnedSections(sections, MAX_PINNED_ADMIN_SECTIONS);
  if (!uid) return clean;
  try {
    window.localStorage.setItem(
      `${PINNED_STORAGE_PREFIX}${uid}`,
      JSON.stringify(clean)
    );
  } catch {
    // Ignore storage quota restrictions
  }
  return clean;
}

export function loadLocalSectionUnseenCounts(
  uid: string
): AdminSectionUnseenCounts {
  if (!uid) return createEmptyUnseenCounts();
  try {
    const raw = window.localStorage.getItem(`${UNSEEN_STORAGE_PREFIX}${uid}`);
    if (!raw) return createEmptyUnseenCounts();
    return sanitizeUnseenCounts(JSON.parse(raw));
  } catch {
    return createEmptyUnseenCounts();
  }
}

export function persistLocalSectionUnseenCounts(
  uid: string,
  counts: AdminSectionUnseenCounts
): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(
      `${UNSEEN_STORAGE_PREFIX}${uid}`,
      JSON.stringify(sanitizeUnseenCounts(counts))
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadLocalNotificationLog(
  uid: string
): AdminNotificationLogEntry[] {
  if (!uid) return [];
  try {
    const raw = window.localStorage.getItem(
      `${NOTIFICATION_LOG_STORAGE_PREFIX}${uid}`
    );
    if (!raw) return [];
    return sanitizeNotificationLog(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function persistLocalNotificationLog(
  uid: string,
  entries: ReadonlyArray<AdminNotificationLogEntry>
): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(
      `${NOTIFICATION_LOG_STORAGE_PREFIX}${uid}`,
      JSON.stringify(sanitizeNotificationLog(entries))
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

export function subscribeAdminPinnedSections(
  uid: string,
  onUpdate: (sections: AdminTabSection[]) => void
): Unsubscribe {
  if (!uid) {
    return () => {};
  }
  const ref = doc(db, ADMIN_PREFS_COLLECTION, uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { pinned_sections?: unknown };
      const clean = sanitizePinnedSections(
        data.pinned_sections,
        MAX_PINNED_ADMIN_SECTIONS
      );
      persistLocalPinnedSections(uid, clean);
      onUpdate(clean);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${ADMIN_PREFS_COLLECTION}/${uid}`
      );
    }
  );
}

export async function saveAdminPinnedSections(
  uid: string,
  sections: AdminTabSection[]
): Promise<AdminTabSection[]> {
  const clean = persistLocalPinnedSections(uid, sections);
  if (!uid) return clean;
  const path = `${ADMIN_PREFS_COLLECTION}/${uid}`;
  try {
    await setDoc(doc(db, ADMIN_PREFS_COLLECTION, uid), {
      uid,
      pinned_sections: clean,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return clean;
}
