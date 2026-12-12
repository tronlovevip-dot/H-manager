import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import type { HotspotConfig } from '../types/hotspot';
import {
  extractDropdownContentFromConfig,
  parsePortalContentDoc,
  sanitizeDropdownContent,
  serializePortalContentDoc,
  validateDropdownContent,
  type PortalDropdownContentConfig,
} from '../utils/dropdownContentLogic';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';

const PORTAL_CONTENT_COLLECTION = 'app_settings';
const PORTAL_CONTENT_DOC_ID = 'portal_content';
export const LOCAL_HOTSPOT_CONFIG_STORAGE_KEY = 'nitro_hotspot_studio_config_v2';

function timestampToMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

export function persistLocalHotspotConfig(config: HotspotConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_HOTSPOT_CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

export function subscribePortalContent(
  onUpdate: (content: PortalDropdownContentConfig) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, PORTAL_CONTENT_COLLECTION, PORTAL_CONTENT_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const parsed = parsePortalContentDoc(
        data,
        extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG)
      );
      onUpdate({
        ...parsed,
        updatedAtMillis: timestampToMillis(data.updated_at, parsed.updatedAtMillis),
      });
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function fetchPortalContentOnce(): Promise<PortalDropdownContentConfig | null> {
  try {
    const snap = await getDoc(
      doc(db, PORTAL_CONTENT_COLLECTION, PORTAL_CONTENT_DOC_ID)
    );
    if (!snap.exists()) return null;
    const data = snap.data();
    const parsed = parsePortalContentDoc(
      data,
      extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG)
    );
    return {
      ...parsed,
      updatedAtMillis: timestampToMillis(data.updated_at, parsed.updatedAtMillis),
    };
  } catch {
    return null;
  }
}

export async function savePortalContentConfig(
  content: PortalDropdownContentConfig,
  adminUid?: string
): Promise<PortalDropdownContentConfig> {
  const uid = adminUid || auth.currentUser?.uid || '';
  if (!uid) {
    throw new Error('يجب تسجيل الدخول بحساب الإدارة (MT) لحفظ تعديلات القائمة المنسدلة.');
  }
  const sanitized = sanitizeDropdownContent({
    ...content,
    updatedByUid: uid,
  });
  const validation = validateDropdownContent(sanitized);
  if (!validation.valid) {
    throw new Error(validation.errorAr || 'بيانات القائمة المنسدلة غير صالحة.');
  }

  const serialized = serializePortalContentDoc(sanitized);
  const path = `${PORTAL_CONTENT_COLLECTION}/${PORTAL_CONTENT_DOC_ID}`;
  try {
    await setDoc(doc(db, PORTAL_CONTENT_COLLECTION, PORTAL_CONTENT_DOC_ID), {
      ...serialized,
      updated_by_uid: uid,
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  return {
    ...sanitized,
    updatedAtMillis: Date.now(),
    updatedByUid: uid,
  };
}
