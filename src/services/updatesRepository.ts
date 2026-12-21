import {
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  ActiveOtaUpdateConfig,
  ApproveOtaUpdateOptions,
  CreatePendingOtaUpdateInput,
  OtaDemoStorageState,
  OtaUpdateRecord,
  RollbackOtaUpdateOptions,
} from '../types/ota';
import {
  buildSafeRollbackArtifacts,
  canApproveAndPublishOtaUpdate,
  canDeleteOtaUpdate,
  canRejectOtaUpdate,
  canRollbackToOtaUpdate,
  computeNextDeploymentVersion,
  generateOtaUpdateDocId,
  isOtaLocalDemoModeAllowed,
  isValidOtaStatus,
  normalizeOptionalUrl,
  normalizeSha256,
  OTA_DOC_ID_REGEX,
  OTA_HTTPS_URL_REGEX,
  sortOtaUpdatesNewestFirst,
  validateOtaComment,
  validateOtaUpdatePayload,
} from '../utils/otaLogic';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';

export const APP_UPDATES_COLLECTION = 'app_updates';
export const CONFIG_COLLECTION = 'config';
export const ACTIVE_UPDATE_DOC_ID = 'active_update';

export const OTA_DEMO_FLAG_STORAGE_KEY = 'nitro_ota_local_demo_mode_v1';
export const OTA_DEMO_STATE_STORAGE_KEY = 'nitro_ota_local_demo_state_v1';

interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const demoListeners = new Set<() => void>();

function isProductionBuild(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: { PROD?: boolean } })?.env;
    return Boolean(metaEnv?.PROD);
  } catch {
    return false;
  }
}

function resolveBrowserStorage(custom?: StorageAdapter | null): StorageAdapter | null {
  if (custom) return custom;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function generateRandomSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(16).slice(2, 10).padEnd(8, '0');
}

function timestampToMillis(value: unknown, fallback: number = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallback;
}

function mapDocToOtaUpdateRecord(id: string, data: DocumentData): OtaUpdateRecord {
  const apkUrl = normalizeOptionalUrl(
    typeof data.apkUrl === 'string' ? data.apkUrl : undefined
  );
  const status = isValidOtaStatus(data.status) ? data.status : 'pending';
  const createdAt = timestampToMillis(data.createdAt, 0);

  return {
    id,
    deploymentVersion:
      typeof data.deploymentVersion === 'number' ? data.deploymentVersion : 0,
    versionName: typeof data.versionName === 'string' ? data.versionName : '',
    zipUrl: typeof data.zipUrl === 'string' ? data.zipUrl : '',
    sha256: typeof data.sha256 === 'string' ? normalizeSha256(data.sha256) : '',
    minNativeVersionCode:
      typeof data.minNativeVersionCode === 'number' ? data.minNativeVersionCode : 1,
    ...(apkUrl ? { apkUrl } : {}),
    comment: typeof data.comment === 'string' ? data.comment : '',
    mandatory: Boolean(data.mandatory),
    status,
    createdAt,
    ...(data.updatedAt !== undefined
      ? { updatedAt: timestampToMillis(data.updatedAt, createdAt) }
      : {}),
    ...(data.publishedAt !== undefined
      ? { publishedAt: timestampToMillis(data.publishedAt, createdAt) }
      : {}),
    ...(data.rejectedAt !== undefined
      ? { rejectedAt: timestampToMillis(data.rejectedAt, createdAt) }
      : {}),
    ...(typeof data.rollbackFromId === 'string' && data.rollbackFromId.length > 0
      ? { rollbackFromId: data.rollbackFromId }
      : {}),
    ...(typeof data.rollbackFromDeploymentVersion === 'number'
      ? { rollbackFromDeploymentVersion: data.rollbackFromDeploymentVersion }
      : {}),
    ...(typeof data.createdByUid === 'string' && data.createdByUid.length > 0
      ? { createdByUid: data.createdByUid }
      : {}),
  };
}

function mapDocToActiveUpdateConfig(data: DocumentData): ActiveOtaUpdateConfig {
  const apkUrl = normalizeOptionalUrl(
    typeof data.apkUrl === 'string' ? data.apkUrl : undefined
  );
  const deploymentVersion =
    typeof data.deploymentVersion === 'number' ? data.deploymentVersion : 0;
  const highestDeploymentVersion =
    typeof data.highestDeploymentVersion === 'number'
      ? Math.max(data.highestDeploymentVersion, deploymentVersion)
      : deploymentVersion;
  const createdAt = timestampToMillis(data.createdAt, 0);
  const updatedAt = timestampToMillis(data.updatedAt, createdAt);

  return {
    activeUpdateId: typeof data.activeUpdateId === 'string' ? data.activeUpdateId : '',
    deploymentVersion,
    highestDeploymentVersion,
    versionName: typeof data.versionName === 'string' ? data.versionName : '',
    zipUrl: typeof data.zipUrl === 'string' ? data.zipUrl : '',
    sha256: typeof data.sha256 === 'string' ? normalizeSha256(data.sha256) : '',
    minNativeVersionCode:
      typeof data.minNativeVersionCode === 'number' ? data.minNativeVersionCode : 1,
    ...(apkUrl ? { apkUrl } : {}),
    comment: typeof data.comment === 'string' ? data.comment : '',
    mandatory: Boolean(data.mandatory),
    createdAt,
    updatedAt,
    ...(typeof data.rollbackFromId === 'string' && data.rollbackFromId.length > 0
      ? { rollbackFromId: data.rollbackFromId }
      : {}),
    ...(typeof data.rollbackFromDeploymentVersion === 'number'
      ? { rollbackFromDeploymentVersion: data.rollbackFromDeploymentVersion }
      : {}),
  };
}

/**
 * Returns whether Local Demo Mode is currently active.
 * Always returns `false` when `import.meta.env.PROD` is true.
 */
export function isOtaLocalDemoModeActive(storage?: StorageAdapter | null): boolean {
  const prod = isProductionBuild();
  if (prod) {
    return false;
  }
  const target = resolveBrowserStorage(storage);
  if (!target) return false;
  try {
    const requested = target.getItem(OTA_DEMO_FLAG_STORAGE_KEY) === 'true';
    return isOtaLocalDemoModeAllowed(prod, requested);
  } catch {
    return false;
  }
}

/**
 * Toggles dev-only Local Demo Mode backed by `localStorage`.
 * Throws unconditionally if called with `enabled: true` in production (`import.meta.env.PROD`).
 */
export function setOtaLocalDemoModeEnabled(
  enabled: boolean,
  storage?: StorageAdapter | null
): void {
  const prod = isProductionBuild();
  if (enabled && !isOtaLocalDemoModeAllowed(prod, true)) {
    throw new Error(
      'وضع المعاينة المحلي (Local Demo Mode) ممنوع نهائياً في بيئة الإنتاج (PROD).'
    );
  }
  const target = resolveBrowserStorage(storage);
  if (!target) return;
  try {
    if (enabled) {
      target.setItem(OTA_DEMO_FLAG_STORAGE_KEY, 'true');
    } else if (typeof target.removeItem === 'function') {
      target.removeItem(OTA_DEMO_FLAG_STORAGE_KEY);
    } else {
      target.setItem(OTA_DEMO_FLAG_STORAGE_KEY, 'false');
    }
    notifyDemoListeners();
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

function notifyDemoListeners(): void {
  for (const listener of demoListeners) {
    try {
      listener();
    } catch {
      // Keep notifying other subscribers
    }
  }
}

export function readDemoOtaState(storage?: StorageAdapter | null): OtaDemoStorageState {
  if (isProductionBuild()) {
    return { updates: [], activeUpdate: null };
  }
  const target = resolveBrowserStorage(storage);
  if (!target) return { updates: [], activeUpdate: null };
  try {
    const raw = target.getItem(OTA_DEMO_STATE_STORAGE_KEY);
    if (!raw) return { updates: [], activeUpdate: null };
    const parsed = JSON.parse(raw) as Partial<OtaDemoStorageState>;
    const updates = Array.isArray(parsed.updates)
      ? sortOtaUpdatesNewestFirst(parsed.updates)
      : [];
    const activeUpdate =
      parsed.activeUpdate && typeof parsed.activeUpdate === 'object'
        ? parsed.activeUpdate
        : null;
    return { updates, activeUpdate };
  } catch {
    return { updates: [], activeUpdate: null };
  }
}

export function writeDemoOtaState(
  state: OtaDemoStorageState,
  storage?: StorageAdapter | null
): void {
  if (isProductionBuild()) {
    throw new Error(
      'وضع المعاينة المحلي (Local Demo Mode) ممنوع نهائياً في بيئة الإنتاج (PROD).'
    );
  }
  const target = resolveBrowserStorage(storage);
  if (!target) return;
  const normalized: OtaDemoStorageState = {
    updates: sortOtaUpdatesNewestFirst(state.updates),
    activeUpdate: state.activeUpdate,
  };
  target.setItem(OTA_DEMO_STATE_STORAGE_KEY, JSON.stringify(normalized));
  notifyDemoListeners();
}

/**
 * Pure Local Demo Mode atomic state engine (dev-only & unit-testable).
 * Mirrors the exact Firestore transaction invariants used in production.
 */
export function createDemoOtaController(storage?: StorageAdapter | null) {
  function assertDevAllowed(): void {
    if (isProductionBuild()) {
      throw new Error(
        'وضع المعاينة المحلي (Local Demo Mode) ممنوع نهائياً في بيئة الإنتاج (PROD).'
      );
    }
  }

  return {
    createPendingUpdate(
      input: CreatePendingOtaUpdateInput,
      nowMillis: number = Date.now()
    ): OtaUpdateRecord {
      assertDevAllowed();
      const validation = validateOtaUpdatePayload(input);
      if (!validation.valid) {
        throw new Error(validation.errors[0]);
      }

      const state = readDemoOtaState(storage);
      const nextMonotonic = computeNextDeploymentVersion(
        state.updates,
        state.activeUpdate
      );
      const deploymentVersion = input.deploymentVersion ?? nextMonotonic;
      const minRequired = state.activeUpdate?.deploymentVersion ?? 0;
      if (deploymentVersion <= minRequired) {
        throw new Error(
          `رقم نشر الويب (${deploymentVersion}) يجب أن يكون أعلى من التحديث النشط حالياً (${minRequired}).`
        );
      }

      const docId =
        input.id?.trim() ||
        generateOtaUpdateDocId(
          deploymentVersion,
          'ota',
          nowMillis,
          generateRandomSuffix()
        );
      if (state.updates.some((item) => item.id === docId)) {
        throw new Error(`معرّف التحديث (${docId}) مستخدم بالفعل.`);
      }

      const apkUrl = normalizeOptionalUrl(input.apkUrl);
      const record: OtaUpdateRecord = {
        id: docId,
        deploymentVersion,
        versionName: input.versionName.trim(),
        zipUrl: input.zipUrl.trim(),
        sha256: normalizeSha256(input.sha256),
        minNativeVersionCode: input.minNativeVersionCode,
        ...(apkUrl ? { apkUrl } : {}),
        comment: input.comment.trim(),
        mandatory: input.mandatory,
        status: 'pending',
        createdAt: nowMillis,
        updatedAt: nowMillis,
      };

      writeDemoOtaState(
        {
          updates: [record, ...state.updates],
          activeUpdate: state.activeUpdate,
        },
        storage
      );
      return record;
    },

    approveAndPublishUpdate(
      updateId: string,
      options?: ApproveOtaUpdateOptions,
      nowMillis: number = Date.now()
    ): { record: OtaUpdateRecord; activeUpdate: ActiveOtaUpdateConfig } {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      const target = state.updates.find((item) => item.id === updateId);
      const guard = canApproveAndPublishOtaUpdate(target);
      if (!guard.allowed || !target) {
        throw new Error(guard.reason ?? 'تعذر نشر التحديث المحدد.');
      }

      const nextComment =
        options?.comment !== undefined ? options.comment.trim() : target.comment;
      if (nextComment.length > 500) {
        throw new Error('التعليق يتجاوز الحد الأقصى (500 حرف).');
      }
      const nextMandatory =
        options?.mandatory !== undefined ? options.mandatory : target.mandatory;
      const nextApkUrl =
        options?.apkUrl !== undefined
          ? normalizeOptionalUrl(options.apkUrl)
          : target.apkUrl;
      if (nextApkUrl && !OTA_HTTPS_URL_REGEX.test(nextApkUrl)) {
        throw new Error('رابط ملف APK يجب أن يكون رابط HTTPS صالحاً.');
      }

      const currentFloor = Math.max(
        state.activeUpdate?.deploymentVersion ?? 0,
        state.activeUpdate?.highestDeploymentVersion ?? 0
      );
      const effectiveDeploymentVersion =
        target.deploymentVersion > currentFloor
          ? target.deploymentVersion
          : computeNextDeploymentVersion(state.updates, state.activeUpdate);

      const updatedRecord: OtaUpdateRecord = {
        ...target,
        deploymentVersion: effectiveDeploymentVersion,
        comment: nextComment,
        mandatory: nextMandatory,
        ...(nextApkUrl ? { apkUrl: nextApkUrl } : { apkUrl: undefined }),
        status: 'published',
        publishedAt: nowMillis,
        updatedAt: nowMillis,
      };
      if (!nextApkUrl) {
        delete updatedRecord.apkUrl;
      }

      const highestDeploymentVersion = Math.max(
        effectiveDeploymentVersion,
        ...state.updates.map((u) => u.deploymentVersion),
        state.activeUpdate?.highestDeploymentVersion ?? 0
      );

      const nextActive: ActiveOtaUpdateConfig = {
        activeUpdateId: updatedRecord.id,
        deploymentVersion: updatedRecord.deploymentVersion,
        highestDeploymentVersion,
        versionName: updatedRecord.versionName,
        zipUrl: updatedRecord.zipUrl,
        sha256: updatedRecord.sha256,
        minNativeVersionCode: updatedRecord.minNativeVersionCode,
        ...(updatedRecord.apkUrl ? { apkUrl: updatedRecord.apkUrl } : {}),
        comment: updatedRecord.comment,
        mandatory: updatedRecord.mandatory,
        createdAt: updatedRecord.createdAt,
        updatedAt: nowMillis,
      };

      const nextUpdates = state.updates.map((item) =>
        item.id === updateId ? updatedRecord : item
      );
      writeDemoOtaState({ updates: nextUpdates, activeUpdate: nextActive }, storage);
      return { record: updatedRecord, activeUpdate: nextActive };
    },

    rollbackToUpdate(
      stableUpdateId: string,
      options?: RollbackOtaUpdateOptions,
      nowMillis: number = Date.now()
    ): { record: OtaUpdateRecord; activeUpdate: ActiveOtaUpdateConfig } {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      const stableTarget = state.updates.find((item) => item.id === stableUpdateId);
      const guard = canRollbackToOtaUpdate(stableTarget, state.activeUpdate);
      if (!guard.allowed || !stableTarget) {
        throw new Error(guard.reason ?? 'تعذر التراجع إلى النسخة المحددة.');
      }

      const nextDeploymentVersion = computeNextDeploymentVersion(
        state.updates,
        state.activeUpdate
      );
      const newId = generateOtaUpdateDocId(
        nextDeploymentVersion,
        'rb',
        nowMillis,
        generateRandomSuffix()
      );
      const { newRecord, nextActiveConfig } = buildSafeRollbackArtifacts({
        newId,
        stableTarget,
        nextDeploymentVersion,
        nowMillis,
        options,
      });

      writeDemoOtaState(
        {
          updates: [newRecord, ...state.updates],
          activeUpdate: nextActiveConfig,
        },
        storage
      );
      return { record: newRecord, activeUpdate: nextActiveConfig };
    },

    updateActiveUpdateComment(
      nextComment: string,
      nowMillis: number = Date.now()
    ): ActiveOtaUpdateConfig {
      assertDevAllowed();
      const validation = validateOtaComment(nextComment);
      if (!validation.valid) {
        throw new Error(validation.errors[0]);
      }
      const trimmed = nextComment.trim();
      const state = readDemoOtaState(storage);
      if (!state.activeUpdate) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل تعليقه.');
      }

      const nextActive: ActiveOtaUpdateConfig = {
        ...state.activeUpdate,
        comment: trimmed,
        updatedAt: nowMillis,
      };

      const nextUpdates = state.updates.map((item) =>
        item.id === state.activeUpdate?.activeUpdateId
          ? { ...item, comment: trimmed, updatedAt: nowMillis }
          : item
      );

      writeDemoOtaState({ updates: nextUpdates, activeUpdate: nextActive }, storage);
      return nextActive;
    },

    updateActiveUpdateMandatory(
      nextMandatory: boolean,
      nowMillis: number = Date.now()
    ): ActiveOtaUpdateConfig {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      if (!state.activeUpdate) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل إلزاميته.');
      }

      const flag = Boolean(nextMandatory);
      const nextActive: ActiveOtaUpdateConfig = {
        ...state.activeUpdate,
        mandatory: flag,
        updatedAt: nowMillis,
      };

      const nextUpdates = state.updates.map((item) =>
        item.id === state.activeUpdate?.activeUpdateId
          ? { ...item, mandatory: flag, updatedAt: nowMillis }
          : item
      );

      writeDemoOtaState({ updates: nextUpdates, activeUpdate: nextActive }, storage);
      return nextActive;
    },

    updateActiveUpdateApkUrl(
      nextApkUrlRaw: string,
      nowMillis: number = Date.now()
    ): ActiveOtaUpdateConfig {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      if (!state.activeUpdate) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل رابط الحزمة.');
      }
      const normalized = normalizeOptionalUrl(nextApkUrlRaw);
      if (normalized && !OTA_HTTPS_URL_REGEX.test(normalized)) {
        throw new Error('رابط ملف APK يجب أن يكون رابط HTTPS صالحاً.');
      }
      const nextMandatory = normalized ? state.activeUpdate.mandatory : false;
      const nextActive: ActiveOtaUpdateConfig = {
        ...state.activeUpdate,
        mandatory: nextMandatory,
        updatedAt: nowMillis,
      };
      if (normalized) {
        nextActive.apkUrl = normalized;
      } else {
        delete nextActive.apkUrl;
      }
      const nextUpdates = state.updates.map((item) => {
        if (item.id !== state.activeUpdate?.activeUpdateId) return item;
        const copy: OtaUpdateRecord = {
          ...item,
          mandatory: nextMandatory,
          updatedAt: nowMillis,
        };
        if (normalized) {
          copy.apkUrl = normalized;
        } else {
          delete copy.apkUrl;
        }
        return copy;
      });
      writeDemoOtaState({ updates: nextUpdates, activeUpdate: nextActive }, storage);
      return nextActive;
    },

    clearActiveUpdate(nowMillis: number = Date.now()): void {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      if (!state.activeUpdate) return;
      const activeId = state.activeUpdate.activeUpdateId;
      const nextUpdates = state.updates.map((item) =>
        item.id === activeId
          ? { ...item, mandatory: false, updatedAt: nowMillis }
          : item
      );
      writeDemoOtaState({ updates: nextUpdates, activeUpdate: null }, storage);
    },

    rejectPendingUpdate(
      updateId: string,
      reason?: string,
      nowMillis: number = Date.now()
    ): OtaUpdateRecord {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      const target = state.updates.find((item) => item.id === updateId);
      const guard = canRejectOtaUpdate(target, state.activeUpdate);
      if (!guard.allowed || !target) {
        throw new Error(guard.reason ?? 'تعذر رفض التحديث المحدد.');
      }

      const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
      if (trimmedReason.length > 500) {
        throw new Error('سبب الرفض يتجاوز الحد الأقصى (500 حرف).');
      }

      const rejected: OtaUpdateRecord = {
        ...target,
        status: 'rejected',
        comment: trimmedReason.length > 0 ? trimmedReason : target.comment,
        rejectedAt: nowMillis,
        updatedAt: nowMillis,
      };

      const nextUpdates = state.updates.map((item) =>
        item.id === updateId ? rejected : item
      );
      writeDemoOtaState(
        { updates: nextUpdates, activeUpdate: state.activeUpdate },
        storage
      );
      return rejected;
    },

    deleteInactiveUpdate(updateId: string): void {
      assertDevAllowed();
      const state = readDemoOtaState(storage);
      const guard = canDeleteOtaUpdate(updateId, state.activeUpdate);
      if (!guard.allowed) {
        throw new Error(guard.reason ?? 'ممنوع حذف التحديث النشط حالياً.');
      }
      if (!state.updates.some((item) => item.id === updateId)) {
        throw new Error('سجل التحديث المطلوب حذفه غير موجود.');
      }
      const nextUpdates = state.updates.filter((item) => item.id !== updateId);
      writeDemoOtaState(
        { updates: nextUpdates, activeUpdate: state.activeUpdate },
        storage
      );
    },
  };
}

async function fetchHighestCollectionDeploymentVersion(): Promise<number> {
  try {
    const q = query(
      collection(db, APP_UPDATES_COLLECTION),
      orderBy('deploymentVersion', 'desc'),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;
    const topData = snap.docs[0].data();
    return typeof topData.deploymentVersion === 'number' &&
      Number.isInteger(topData.deploymentVersion)
      ? topData.deploymentVersion
      : 0;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, APP_UPDATES_COLLECTION);
  }
}

/**
 * Real-time listener (`onSnapshot`) for `app_updates` collection ordered by `deploymentVersion` desc.
 * Falls back to dev-only `localStorage` demo mode ONLY when not in `import.meta.env.PROD`.
 */
export function subscribeAppUpdates(
  onUpdate: (updates: OtaUpdateRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (isOtaLocalDemoModeActive()) {
    const emit = () => {
      onUpdate(readDemoOtaState().updates);
    };
    emit();
    demoListeners.add(emit);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === OTA_DEMO_STATE_STORAGE_KEY ||
        event.key === OTA_DEMO_FLAG_STORAGE_KEY
      ) {
        emit();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    return () => {
      demoListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const updatesQuery = query(
    collection(db, APP_UPDATES_COLLECTION),
    orderBy('deploymentVersion', 'desc'),
    limit(100)
  );

  return onSnapshot(
    updatesQuery,
    (snapshot) => {
      const records = snapshot.docs.map((docSnap) =>
        mapDocToOtaUpdateRecord(docSnap.id, docSnap.data())
      );
      onUpdate(sortOtaUpdatesNewestFirst(records));
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.error('OTA app_updates snapshot error:', error);
      }
    }
  );
}

/**
 * Real-time listener (`onSnapshot`) for `config/active_update`.
 * Falls back to dev-only `localStorage` demo mode ONLY when not in `import.meta.env.PROD`.
 */
export function subscribeActiveUpdate(
  onUpdate: (activeUpdate: ActiveOtaUpdateConfig | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (isOtaLocalDemoModeActive()) {
    const emit = () => {
      onUpdate(readDemoOtaState().activeUpdate);
    };
    emit();
    demoListeners.add(emit);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === OTA_DEMO_STATE_STORAGE_KEY ||
        event.key === OTA_DEMO_FLAG_STORAGE_KEY
      ) {
        emit();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    return () => {
      demoListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const activeDocRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);
  return onSnapshot(
    activeDocRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapDocToActiveUpdateConfig(snapshot.data()));
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.error('OTA config/active_update snapshot error:', error);
      }
    }
  );
}

/**
 * Registers a new `pending` OTA update candidate inside `app_updates`.
 */
export async function createPendingUpdate(
  input: CreatePendingOtaUpdateInput
): Promise<OtaUpdateRecord> {
  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().createPendingUpdate(input);
  }

  const validation = validateOtaUpdatePayload(input);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const highestExisting = await fetchHighestCollectionDeploymentVersion();
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);
  const actorUid = auth.currentUser?.uid;

  try {
    return await runTransaction(db, async (tx) => {
      const activeSnap = await tx.get(activeRef);
      const activeConfig = activeSnap.exists()
        ? mapDocToActiveUpdateConfig(activeSnap.data())
        : null;

      const floorVersion = Math.max(
        highestExisting,
        activeConfig?.deploymentVersion ?? 0,
        activeConfig?.highestDeploymentVersion ?? 0
      );

      const deploymentVersion = input.deploymentVersion ?? floorVersion + 1;
      if (deploymentVersion <= (activeConfig?.deploymentVersion ?? 0)) {
        throw new Error(
          `رقم نشر الويب (${deploymentVersion}) يجب أن يكون أعلى من التحديث النشط حالياً (${activeConfig?.deploymentVersion ?? 0}).`
        );
      }

      const nowMillis = Date.now();
      const docId =
        input.id?.trim() ||
        generateOtaUpdateDocId(
          deploymentVersion,
          'ota',
          nowMillis,
          generateRandomSuffix()
        );
      const updateRef = doc(db, APP_UPDATES_COLLECTION, docId);
      const existingSnap = await tx.get(updateRef);
      if (existingSnap.exists()) {
        throw new Error(`معرّف التحديث (${docId}) مستخدم بالفعل.`);
      }

      const apkUrl = normalizeOptionalUrl(input.apkUrl);
      const sha256 = normalizeSha256(input.sha256);
      const payload: Record<string, unknown> = {
        id: docId,
        deploymentVersion,
        versionName: input.versionName.trim(),
        zipUrl: input.zipUrl.trim(),
        sha256,
        minNativeVersionCode: input.minNativeVersionCode,
        comment: input.comment.trim(),
        mandatory: input.mandatory,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (apkUrl) {
        payload.apkUrl = apkUrl;
      }
      if (actorUid) {
        payload.createdByUid = actorUid;
      }

      tx.set(updateRef, payload);

      return {
        id: docId,
        deploymentVersion,
        versionName: input.versionName.trim(),
        zipUrl: input.zipUrl.trim(),
        sha256,
        minNativeVersionCode: input.minNativeVersionCode,
        ...(apkUrl ? { apkUrl } : {}),
        comment: input.comment.trim(),
        mandatory: input.mandatory,
        status: 'pending',
        createdAt: nowMillis,
        updatedAt: nowMillis,
        ...(actorUid ? { createdByUid: actorUid } : {}),
      };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, APP_UPDATES_COLLECTION);
  }
}

/**
 * Atomic Approve & Publish via Firestore `runTransaction`:
 * Marks `app_updates/{updateId}` as `published` AND updates `config/active_update` together.
 */
export async function approveAndPublishUpdate(
  updateId: string,
  options?: ApproveOtaUpdateOptions
): Promise<{ record: OtaUpdateRecord; activeUpdate: ActiveOtaUpdateConfig }> {
  if (!OTA_DOC_ID_REGEX.test(updateId)) {
    throw new Error('معرّف التحديث غير صالح.');
  }

  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().approveAndPublishUpdate(updateId, options);
  }

  const highestExisting = await fetchHighestCollectionDeploymentVersion();
  const updateRef = doc(db, APP_UPDATES_COLLECTION, updateId);
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    return await runTransaction(db, async (tx) => {
      const [updateSnap, activeSnap] = await Promise.all([
        tx.get(updateRef),
        tx.get(activeRef),
      ]);

      if (!updateSnap.exists()) {
        throw new Error('سجل التحديث المطلوب غير موجود.');
      }

      const rawTarget = updateSnap.data();
      const targetRecord = mapDocToOtaUpdateRecord(updateSnap.id, rawTarget);
      const activeConfig = activeSnap.exists()
        ? mapDocToActiveUpdateConfig(activeSnap.data())
        : null;

      const guard = canApproveAndPublishOtaUpdate(targetRecord);
      if (!guard.allowed) {
        throw new Error(guard.reason ?? 'تعذر نشر التحديث المحدد.');
      }

      const nextComment =
        options?.comment !== undefined
          ? options.comment.trim()
          : targetRecord.comment;
      if (nextComment.length > 500) {
        throw new Error('التعليق يتجاوز الحد الأقصى (500 حرف).');
      }
      const nextMandatory =
        options?.mandatory !== undefined ? options.mandatory : targetRecord.mandatory;
      const nextApkUrl =
        options?.apkUrl !== undefined
          ? normalizeOptionalUrl(options.apkUrl)
          : targetRecord.apkUrl;
      if (nextApkUrl && !OTA_HTTPS_URL_REGEX.test(nextApkUrl)) {
        throw new Error('رابط ملف APK يجب أن يكون رابط HTTPS صالحاً.');
      }

      const currentFloor = Math.max(
        activeConfig?.deploymentVersion ?? 0,
        activeConfig?.highestDeploymentVersion ?? 0
      );
      const effectiveDeploymentVersion =
        targetRecord.deploymentVersion > currentFloor
          ? targetRecord.deploymentVersion
          : Math.max(currentFloor, highestExisting) + 1;

      const nextHighWater = Math.max(
        effectiveDeploymentVersion,
        highestExisting,
        currentFloor
      );

      const updateFields: Record<string, unknown> = {
        status: 'published',
        deploymentVersion: effectiveDeploymentVersion,
        comment: nextComment,
        mandatory: nextMandatory,
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (options?.apkUrl !== undefined) {
        updateFields.apkUrl = nextApkUrl ? nextApkUrl : deleteField();
      }
      tx.update(updateRef, updateFields);

      const activePayload: Record<string, unknown> = {
        activeUpdateId: updateId,
        deploymentVersion: effectiveDeploymentVersion,
        highestDeploymentVersion: nextHighWater,
        versionName: targetRecord.versionName,
        zipUrl: targetRecord.zipUrl,
        sha256: targetRecord.sha256,
        minNativeVersionCode: targetRecord.minNativeVersionCode,
        comment: nextComment,
        mandatory: nextMandatory,
        createdAt:
          rawTarget.createdAt instanceof Timestamp
            ? rawTarget.createdAt
            : serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (nextApkUrl) {
        activePayload.apkUrl = nextApkUrl;
      }

      tx.set(activeRef, activePayload);

      const nowMillis = Date.now();
      const publishedRecord: OtaUpdateRecord = {
        ...targetRecord,
        deploymentVersion: effectiveDeploymentVersion,
        comment: nextComment,
        mandatory: nextMandatory,
        status: 'published',
        publishedAt: nowMillis,
        updatedAt: nowMillis,
      };
      if (nextApkUrl) {
        publishedRecord.apkUrl = nextApkUrl;
      } else {
        delete publishedRecord.apkUrl;
      }
      const nextActive: ActiveOtaUpdateConfig = {
        activeUpdateId: updateId,
        deploymentVersion: effectiveDeploymentVersion,
        highestDeploymentVersion: nextHighWater,
        versionName: targetRecord.versionName,
        zipUrl: targetRecord.zipUrl,
        sha256: targetRecord.sha256,
        minNativeVersionCode: targetRecord.minNativeVersionCode,
        ...(nextApkUrl ? { apkUrl: nextApkUrl } : {}),
        comment: nextComment,
        mandatory: nextMandatory,
        createdAt: targetRecord.createdAt || nowMillis,
        updatedAt: nowMillis,
      };

      return { record: publishedRecord, activeUpdate: nextActive };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${APP_UPDATES_COLLECTION}/${updateId}`
    );
  }
}

/**
 * Atomic Safe Rollback via Firestore `runTransaction`:
 * NEVER reactivates the historical document with its old `deploymentVersion`.
 * Instead creates a BRAND NEW `app_updates` document with a strictly higher
 * `deploymentVersion` than all previous deployments pointing to the stable
 * release's exact `zipUrl` and `sha256`, preserving the full release history
 * and atomically updating `config/active_update`.
 */
export async function rollbackToUpdate(
  stableUpdateId: string,
  options?: RollbackOtaUpdateOptions
): Promise<{ record: OtaUpdateRecord; activeUpdate: ActiveOtaUpdateConfig }> {
  if (!OTA_DOC_ID_REGEX.test(stableUpdateId)) {
    throw new Error('معرّف النسخة المستقرة غير صالح.');
  }

  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().rollbackToUpdate(stableUpdateId, options);
  }

  const highestExisting = await fetchHighestCollectionDeploymentVersion();
  const stableRef = doc(db, APP_UPDATES_COLLECTION, stableUpdateId);
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);
  const actorUid = auth.currentUser?.uid;

  try {
    return await runTransaction(db, async (tx) => {
      const [stableSnap, activeSnap] = await Promise.all([
        tx.get(stableRef),
        tx.get(activeRef),
      ]);

      if (!stableSnap.exists()) {
        throw new Error('النسخة المستقرة المستهدفة للتراجع غير موجودة.');
      }

      const stableRecord = mapDocToOtaUpdateRecord(stableSnap.id, stableSnap.data());
      const activeConfig = activeSnap.exists()
        ? mapDocToActiveUpdateConfig(activeSnap.data())
        : null;

      const guard = canRollbackToOtaUpdate(stableRecord, activeConfig);
      if (!guard.allowed) {
        throw new Error(guard.reason ?? 'تعذر التراجع إلى النسخة المحددة.');
      }

      const nextDeploymentVersion =
        Math.max(
          highestExisting,
          stableRecord.deploymentVersion,
          activeConfig?.deploymentVersion ?? 0,
          activeConfig?.highestDeploymentVersion ?? 0
        ) + 1;

      const nowMillis = Date.now();
      const newDocId = generateOtaUpdateDocId(
        nextDeploymentVersion,
        'rb',
        nowMillis,
        generateRandomSuffix()
      );
      const newDocRef = doc(db, APP_UPDATES_COLLECTION, newDocId);

      const { newRecord, nextActiveConfig } = buildSafeRollbackArtifacts({
        newId: newDocId,
        stableTarget: stableRecord,
        nextDeploymentVersion,
        nowMillis,
        options,
        actorUid,
      });

      const newDocPayload: Record<string, unknown> = {
        id: newRecord.id,
        deploymentVersion: newRecord.deploymentVersion,
        versionName: newRecord.versionName,
        zipUrl: newRecord.zipUrl,
        sha256: newRecord.sha256,
        minNativeVersionCode: newRecord.minNativeVersionCode,
        comment: newRecord.comment,
        mandatory: newRecord.mandatory,
        status: 'published',
        rollbackFromId: stableRecord.id,
        rollbackFromDeploymentVersion: stableRecord.deploymentVersion,
        createdAt: serverTimestamp(),
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (newRecord.apkUrl) {
        newDocPayload.apkUrl = newRecord.apkUrl;
      }
      if (actorUid) {
        newDocPayload.createdByUid = actorUid;
      }

      const activePayload: Record<string, unknown> = {
        activeUpdateId: newRecord.id,
        deploymentVersion: newRecord.deploymentVersion,
        highestDeploymentVersion: newRecord.deploymentVersion,
        versionName: newRecord.versionName,
        zipUrl: newRecord.zipUrl,
        sha256: newRecord.sha256,
        minNativeVersionCode: newRecord.minNativeVersionCode,
        comment: newRecord.comment,
        mandatory: newRecord.mandatory,
        rollbackFromId: stableRecord.id,
        rollbackFromDeploymentVersion: stableRecord.deploymentVersion,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (newRecord.apkUrl) {
        activePayload.apkUrl = newRecord.apkUrl;
      }

      // Old document `stableRef` is deliberately untouched — history remains intact.
      tx.set(newDocRef, newDocPayload);
      tx.set(activeRef, activePayload);

      return { record: newRecord, activeUpdate: nextActiveConfig };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${APP_UPDATES_COLLECTION}/${stableUpdateId}`
    );
  }
}

/**
 * Updates the release comment of `config/active_update` and its linked
 * active `app_updates/{activeUpdateId}` record atomically.
 */
export async function updateActiveUpdateComment(
  nextComment: string
): Promise<ActiveOtaUpdateConfig> {
  const validation = validateOtaComment(nextComment);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().updateActiveUpdateComment(nextComment);
  }

  const trimmed = nextComment.trim();
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    return await runTransaction(db, async (tx) => {
      const activeSnap = await tx.get(activeRef);
      if (!activeSnap.exists()) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل تعليقه.');
      }

      const currentActive = mapDocToActiveUpdateConfig(activeSnap.data());
      const linkedUpdateRef =
        currentActive.activeUpdateId && OTA_DOC_ID_REGEX.test(currentActive.activeUpdateId)
          ? doc(db, APP_UPDATES_COLLECTION, currentActive.activeUpdateId)
          : null;
      const linkedSnap = linkedUpdateRef ? await tx.get(linkedUpdateRef) : null;

      tx.update(activeRef, {
        comment: trimmed,
        updatedAt: serverTimestamp(),
      });

      if (linkedUpdateRef && linkedSnap?.exists()) {
        tx.update(linkedUpdateRef, {
          comment: trimmed,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        ...currentActive,
        comment: trimmed,
        updatedAt: Date.now(),
      };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${CONFIG_COLLECTION}/${ACTIVE_UPDATE_DOC_ID}`
    );
  }
}

/**
 * Atomically toggles whether `config/active_update` (and its linked active
 * `app_updates/{activeUpdateId}` record) is mandatory or optional.
 */
export async function updateActiveUpdateMandatory(
  nextMandatory: boolean
): Promise<ActiveOtaUpdateConfig> {
  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().updateActiveUpdateMandatory(nextMandatory);
  }

  const flag = Boolean(nextMandatory);
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    return await runTransaction(db, async (tx) => {
      const activeSnap = await tx.get(activeRef);
      if (!activeSnap.exists()) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل إلزاميته.');
      }

      const currentActive = mapDocToActiveUpdateConfig(activeSnap.data());
      const linkedUpdateRef =
        currentActive.activeUpdateId && OTA_DOC_ID_REGEX.test(currentActive.activeUpdateId)
          ? doc(db, APP_UPDATES_COLLECTION, currentActive.activeUpdateId)
          : null;
      const linkedSnap = linkedUpdateRef ? await tx.get(linkedUpdateRef) : null;

      tx.update(activeRef, {
        mandatory: flag,
        updatedAt: serverTimestamp(),
      });

      if (linkedUpdateRef && linkedSnap?.exists()) {
        tx.update(linkedUpdateRef, {
          mandatory: flag,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        ...currentActive,
        mandatory: flag,
        updatedAt: Date.now(),
      };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${CONFIG_COLLECTION}/${ACTIVE_UPDATE_DOC_ID}`
    );
  }
}

/**
 * Atomically sets or removes the HTTPS `apkUrl` on `config/active_update` and its linked
 * `app_updates/{activeUpdateId}` document. Removing the APK bundle (`""`) automatically
 * disables `mandatory` so clients are never trapped by an un-installable forced update.
 */
export async function updateActiveUpdateApkUrl(
  nextApkUrlRaw: string
): Promise<ActiveOtaUpdateConfig> {
  const normalized = normalizeOptionalUrl(nextApkUrlRaw);
  if (normalized && !OTA_HTTPS_URL_REGEX.test(normalized)) {
    throw new Error('رابط ملف APK يجب أن يكون رابط HTTPS صالحاً.');
  }

  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().updateActiveUpdateApkUrl(nextApkUrlRaw);
  }

  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    return await runTransaction(db, async (tx) => {
      const activeSnap = await tx.get(activeRef);
      if (!activeSnap.exists()) {
        throw new Error('لا يوجد تحديث نشط حالياً لتعديل رابط الحزمة.');
      }

      const currentActive = mapDocToActiveUpdateConfig(activeSnap.data());
      const linkedUpdateRef =
        currentActive.activeUpdateId && OTA_DOC_ID_REGEX.test(currentActive.activeUpdateId)
          ? doc(db, APP_UPDATES_COLLECTION, currentActive.activeUpdateId)
          : null;
      const linkedSnap = linkedUpdateRef ? await tx.get(linkedUpdateRef) : null;

      const nextMandatory = normalized ? currentActive.mandatory : false;
      const patch: Record<string, unknown> = {
        apkUrl: normalized ? normalized : deleteField(),
        mandatory: nextMandatory,
        updatedAt: serverTimestamp(),
      };

      tx.update(activeRef, patch);
      if (linkedUpdateRef && linkedSnap?.exists()) {
        tx.update(linkedUpdateRef, patch);
      }

      const updated: ActiveOtaUpdateConfig = {
        ...currentActive,
        mandatory: nextMandatory,
        updatedAt: Date.now(),
      };
      if (normalized) {
        updated.apkUrl = normalized;
      } else {
        delete updated.apkUrl;
      }
      return updated;
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${CONFIG_COLLECTION}/${ACTIVE_UPDATE_DOC_ID}`
    );
  }
}

/**
 * Atomically cancels and removes `config/active_update`, clearing mandatory updates
 * across all client devices immediately and unlocking the former active record for deletion.
 */
export async function clearActiveUpdate(): Promise<void> {
  if (isOtaLocalDemoModeActive()) {
    createDemoOtaController().clearActiveUpdate();
    return;
  }

  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    await runTransaction(db, async (tx) => {
      const activeSnap = await tx.get(activeRef);
      if (!activeSnap.exists()) {
        return;
      }
      const currentActive = mapDocToActiveUpdateConfig(activeSnap.data());
      const linkedUpdateRef =
        currentActive.activeUpdateId && OTA_DOC_ID_REGEX.test(currentActive.activeUpdateId)
          ? doc(db, APP_UPDATES_COLLECTION, currentActive.activeUpdateId)
          : null;
      const linkedSnap = linkedUpdateRef ? await tx.get(linkedUpdateRef) : null;

      if (linkedUpdateRef && linkedSnap?.exists()) {
        tx.update(linkedUpdateRef, {
          mandatory: false,
          updatedAt: serverTimestamp(),
        });
      }
      tx.delete(activeRef);
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `${CONFIG_COLLECTION}/${ACTIVE_UPDATE_DOC_ID}`
    );
  }
}

/**
 * Rejects a `pending` update candidate inside an atomic transaction.
 */
export async function rejectPendingUpdate(
  updateId: string,
  reason?: string
): Promise<OtaUpdateRecord> {
  if (!OTA_DOC_ID_REGEX.test(updateId)) {
    throw new Error('معرّف التحديث غير صالح.');
  }

  if (isOtaLocalDemoModeActive()) {
    return createDemoOtaController().rejectPendingUpdate(updateId, reason);
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length > 500) {
    throw new Error('سبب الرفض يتجاوز الحد الأقصى (500 حرف).');
  }

  const updateRef = doc(db, APP_UPDATES_COLLECTION, updateId);
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    return await runTransaction(db, async (tx) => {
      const [updateSnap, activeSnap] = await Promise.all([
        tx.get(updateRef),
        tx.get(activeRef),
      ]);

      if (!updateSnap.exists()) {
        throw new Error('سجل التحديث المطلوب رفضه غير موجود.');
      }

      const targetRecord = mapDocToOtaUpdateRecord(updateSnap.id, updateSnap.data());
      const activeConfig = activeSnap.exists()
        ? mapDocToActiveUpdateConfig(activeSnap.data())
        : null;

      const guard = canRejectOtaUpdate(targetRecord, activeConfig);
      if (!guard.allowed) {
        throw new Error(guard.reason ?? 'تعذر رفض التحديث المحدد.');
      }

      const nextComment =
        trimmedReason.length > 0 ? trimmedReason : targetRecord.comment;

      tx.update(updateRef, {
        status: 'rejected',
        comment: nextComment,
        rejectedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const nowMillis = Date.now();
      return {
        ...targetRecord,
        status: 'rejected',
        comment: nextComment,
        rejectedAt: nowMillis,
        updatedAt: nowMillis,
      };
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${APP_UPDATES_COLLECTION}/${updateId}`
    );
  }
}

/**
 * Deletes any non-active update document inside an atomic transaction.
 * Strictly blocks deleting the currently active update (`config/active_update.activeUpdateId`).
 */
export async function deleteInactiveUpdate(updateId: string): Promise<void> {
  if (!OTA_DOC_ID_REGEX.test(updateId)) {
    throw new Error('معرّف التحديث غير صالح.');
  }

  if (isOtaLocalDemoModeActive()) {
    createDemoOtaController().deleteInactiveUpdate(updateId);
    return;
  }

  const updateRef = doc(db, APP_UPDATES_COLLECTION, updateId);
  const activeRef = doc(db, CONFIG_COLLECTION, ACTIVE_UPDATE_DOC_ID);

  try {
    await runTransaction(db, async (tx) => {
      const [updateSnap, activeSnap] = await Promise.all([
        tx.get(updateRef),
        tx.get(activeRef),
      ]);

      const activeConfig = activeSnap.exists()
        ? mapDocToActiveUpdateConfig(activeSnap.data())
        : null;

      const guard = canDeleteOtaUpdate(updateId, activeConfig);
      if (!guard.allowed) {
        throw new Error(guard.reason ?? 'ممنوع حذف التحديث النشط حالياً.');
      }

      if (!updateSnap.exists()) {
        throw new Error('سجل التحديث المطلوب حذفه غير موجود.');
      }

      tx.delete(updateRef);
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `${APP_UPDATES_COLLECTION}/${updateId}`
    );
  }
}
