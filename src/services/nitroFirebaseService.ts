import {
  EmailAuthProvider,
  GoogleAuthProvider,
  applyActionCode,
  browserPopupRedirectResolver,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  verifyPasswordResetCode,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  PublicWinnerEntry,
  UserProfile,
} from '../types/nitroFeatures';
import {
  mapFirebaseAuthErrorToArabic,
  mapPasswordResetFirebaseErrorToArabic,
  sanitizeOAuthToken,
  validateEmail,
  validateFullName,
  validatePassword,
  validateYemenMobile,
} from '../utils/nitroFeaturesLogic';
import { validateAvatarDataString } from '../utils/profileAvatarLogic';
import {
  isVerifiedMtAdmin,
  SUPER_ADMIN_DISPLAY_NAME,
  SUPER_ADMIN_EMAIL,
} from '../utils/adminAuthLogic';
import {
  saveSupportAdminDisplayName,
  syncSupportProfileIfDifferent,
} from './supportProfileService';
import {
  hasVerifiedTrustedAdminBinding,
  verifyOrBindTrustedAdminDevice,
} from './localNitroDb';
import { AndroidBridge } from '../utils/androidBridge';
import {
  buildPasswordResetActionCodeSettings,
  isContinueUriConfigError,
} from '../utils/passwordResetLogic';
import {
  buildEmailVerificationActionCodeSettings,
  mapEmailVerificationErrorToArabic,
  markEmailVerificationSentNow,
} from '../utils/emailVerificationLogic';
import {
  shouldWriteDeviceRegistryOnSignup,
  shouldWriteUniquenessIndexEntry,
  validateAccountRegistrationInput,
  validateGoogleProfileCompletionInput,
} from '../utils/accountRegistrationLogic';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import {
  DEVICE_REGISTRY_COLLECTION,
  checkDeviceRegistrationEligibility,
  claimAndDeliverWelcomeGiftViaSupportChat,
  getOrCreateStableDeviceHash,
} from './welcomePrizeAndDeviceService';
import { propagateCustomerNameToCloud } from './customerNameSyncService';

export const ANDROID_GOOGLE_AUTH_EVENT = 'nitro:android-google-auth';

interface AndroidGoogleAuthEventDetail {
  ok?: boolean;
  cancelled?: boolean;
  error?: string;
  state?: string;
  idToken?: string;
  accessToken?: string;
}

const UNIQUENESS_COLLECTION = 'uniqueness_index';

async function sha256Hex(value: string): Promise<string> {
  const canonical = value.trim().toLowerCase();
  const encoded = new TextEncoder().encode(canonical);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('تعذر تهيئة التشفير الآمن للتحقق من التفرد.');
}

async function buildUniquenessDocId(
  kind: 'name' | 'phone',
  normalizedValue: string
): Promise<{ docId: string; hash: string }> {
  const canonical =
    kind === 'name'
      ? normalizedValue.replace(/\s+/g, ' ').trim()
      : normalizedValue.trim();
  const hash = await sha256Hex(canonical);
  return {
    docId: `${kind}_${hash}`,
    hash,
  };
}

async function getUniquenessDocServer(docId: string) {
  const ref = doc(db, UNIQUENESS_COLLECTION, docId);
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref);
  }
}

export async function backfillUniquenessIndex(profile: UserProfile): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !profile.uid || user.uid !== profile.uid) {
    return;
  }
  const isMt = profile.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  if (!isMt && profile.fullName.trim().length >= 2) {
    try {
      const { docId, hash } = await buildUniquenessDocId('name', profile.fullName);
      const ref = doc(db, UNIQUENESS_COLLECTION, docId);
      const snap = await getUniquenessDocServer(docId);
      if (!snap.exists()) {
        await setDoc(ref, {
          kind: 'NAME',
          hash,
          uid: profile.uid,
          updated_at: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal background backfill
    }
  }
  if (profile.phone.trim().length === 9 && /^77\d{7}$/.test(profile.phone.trim())) {
    try {
      const { docId, hash } = await buildUniquenessDocId('phone', profile.phone);
      const ref = doc(db, UNIQUENESS_COLLECTION, docId);
      const snap = await getUniquenessDocServer(docId);
      if (!snap.exists()) {
        await setDoc(ref, {
          kind: 'PHONE',
          hash,
          uid: profile.uid,
          updated_at: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal background backfill
    }
  }
}

export async function verifyUserIsCloudAdmin(
  user: FirebaseUser | null
): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  const emailLower = (user.email ?? '').trim().toLowerCase();
  if (emailLower !== SUPER_ADMIN_EMAIL) return false;

  let claimsAdmin = false;
  let claimsRole: string | null = null;
  let hasAdminDoc = false;
  try {
    const tokenResult = await user.getIdTokenResult();
    claimsAdmin = tokenResult.claims?.admin === true;
    claimsRole =
      typeof tokenResult.claims?.role === 'string'
        ? tokenResult.claims.role
        : null;
  } catch {
    // Ignore token refresh errors and verify Firestore doc fallback
  }

  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    hasAdminDoc = adminSnap.exists();
  } catch {
    hasAdminDoc = false;
  }

  // Secure one-time self-bootstrap for the verified Super Admin email (enforced by firestore.rules)
  if (!hasAdminDoc) {
    try {
      await setDoc(doc(db, 'admins', user.uid), {
        email: emailLower,
        tag: 'MT',
        created_at: serverTimestamp(),
      });
      hasAdminDoc = true;
    } catch {
      // Rules will reject if email is unverified or not the authorized MT email;
      // may also fail transiently when reopening the app offline on local Wi-Fi.
    }
  }

  // Offline/cold-start resilience: if this exact verified Super Admin UID already completed
  // cryptographic ECDSA device binding or already holds a verified /users/{uid} admin doc,
  // never degrade the MT operator account into a customer account on app restart.
  let hasPriorTrustedBinding = false;
  if (!claimsAdmin && claimsRole !== 'admin' && !hasAdminDoc) {
    hasPriorTrustedBinding = await hasVerifiedTrustedAdminBinding({
      uid: user.uid,
      email: emailLower,
    });
    if (!hasPriorTrustedBinding) {
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists() && userSnap.data()?.role === 'admin') {
          hasAdminDoc = true;
        }
      } catch {
        // Offline cache miss
      }
    }
  }

  // Verified Super Admin email with Firebase Auth verified token is always authorized by
  // firestore.rules (isVerifiedMtOperatorEmail()). Never demote to customer role.
  const cloudPrivileged = Boolean(
    claimsAdmin === true ||
      claimsRole === 'admin' ||
      hasAdminDoc === true ||
      hasPriorTrustedBinding === true ||
      (user.emailVerified && emailLower === SUPER_ADMIN_EMAIL)
  );
  if (!cloudPrivileged) return false;

  // Keep user profile metadata aligned with admin role without overwriting custom admin display names
  try {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const data = userSnap.data();
      const existingFullName =
        typeof data?.full_name === 'string' ? data.full_name.trim() : '';
      if (data?.role !== 'admin' || existingFullName.length < 2) {
        await updateDoc(userRef, {
          role: 'admin',
          ...(existingFullName.length < 2
            ? { full_name: SUPER_ADMIN_DISPLAY_NAME }
            : {}),
          updated_at: serverTimestamp(),
        });
      }
      const effectiveAdminName =
        existingFullName.length >= 2
          ? existingFullName
          : SUPER_ADMIN_DISPLAY_NAME;
      void syncSupportProfileIfDifferent(effectiveAdminName, user.uid);
    }
  } catch {
    // Non-fatal if user profile sync is deferred while offline
  }

  let trustedDeviceBound = true;
  try {
    trustedDeviceBound = await verifyOrBindTrustedAdminDevice({
      uid: user.uid,
      email: emailLower,
      cloudPrivileged,
    });
  } catch {
    // Never downgrade verified MT admin if WebView IndexedDB crypto key is temporarily unavailable
    trustedDeviceBound = true;
  }

  return isVerifiedMtAdmin({
    authState: user.emailVerified ? 'verified' : 'unverified',
    uid: user.uid,
    email: emailLower,
    claimsAdmin,
    claimsRole,
    hasAdminDoc: hasAdminDoc || hasPriorTrustedBinding || cloudPrivileged,
    trustedDeviceBound,
  });
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid ?? uid),
      fullName: String(d.full_name ?? ''),
      email: String(d.email ?? ''),
      phone: String(d.phone ?? ''),
      role: d.role === 'admin' ? 'admin' : 'user',
      isDeleted: Boolean(d.is_deleted),
      remainingGameAttempts:
        typeof d.remaining_game_attempts === 'number'
          ? d.remaining_game_attempts
          : 3,
      avatarData: typeof d.avatar_data === 'string' ? d.avatar_data : '',
      deviceHash:
        typeof d.device_hash === 'string' && d.device_hash.trim()
          ? d.device_hash.trim().toLowerCase()
          : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerUserAccount(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}): Promise<
  | {
      ok: true;
      uid: string;
      welcomeGiftDelivered?: boolean;
      verificationEmailSent: boolean;
      verificationEmailError?: string;
    }
  | { ok: false; error: string }
> {
  const validation = validateAccountRegistrationInput(params);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error ?? 'يرجى التحقق من صحة جميع الحقول المطلوبة.',
    };
  }

  const {
    fullName: cleanName,
    phone: cleanPhone,
    email: cleanEmail,
    password: cleanPassword,
  } = validation.normalized;

  try {
    const deviceHash = await getOrCreateStableDeviceHash();
    const [{ gate, registry }, nameIdx, phoneIdx] = await Promise.all([
      checkDeviceRegistrationEligibility(deviceHash, undefined, {
        strictServer: true,
      }),
      buildUniquenessDocId('name', cleanName),
      buildUniquenessDocId('phone', cleanPhone),
    ]);

    if (!gate.allowed) {
      return {
        ok: false,
        error:
          gate.reasonAr ??
          'يوجد حساب نشط مسجل مسبقاً على هذا الجهاز. لا يُسمح بتعدد الحسابات.',
      };
    }

    const [nameSnap, phoneSnap] = await Promise.all([
      getUniquenessDocServer(nameIdx.docId),
      getUniquenessDocServer(phoneIdx.docId),
    ]);
    if (nameSnap.exists()) {
      return { ok: false, error: 'الاسم الكامل مسجل مسبقاً لحساب آخر.' };
    }
    if (phoneSnap.exists()) {
      return { ok: false, error: 'رقم يمن موبايل مسجل مسبقاً لحساب آخر.' };
    }

    const cred = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      cleanPassword
    );

    try {
      await updateProfile(cred.user, { displayName: cleanName });
      await cred.user.getIdToken(true).catch(() => undefined);

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', cred.user.uid), {
        uid: cred.user.uid,
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        avatar_data: '',
        device_hash: deviceHash,
        role: 'user',
        is_deleted: false,
        remaining_game_attempts: 3,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, UNIQUENESS_COLLECTION, nameIdx.docId), {
        kind: 'NAME',
        hash: nameIdx.hash,
        uid: cred.user.uid,
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, UNIQUENESS_COLLECTION, phoneIdx.docId), {
        kind: 'PHONE',
        hash: phoneIdx.hash,
        uid: cred.user.uid,
        updated_at: serverTimestamp(),
      });
      if (shouldWriteDeviceRegistryOnSignup(registry, cred.user.uid)) {
        batch.set(doc(db, DEVICE_REGISTRY_COLLECTION, deviceHash), {
          device_hash: deviceHash,
          active_uid: cred.user.uid,
          status: 'ACTIVE',
          welcome_gift_claimed: Boolean(registry?.welcomeGiftClaimed),
          last_deleted_uid: registry?.lastDeletedUid ?? '',
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (writeErr) {
      await cred.user.delete().catch(() => signOut(auth));
      AndroidBridge.signOutNativeAccount();

      const errCode =
        typeof writeErr === 'object' && writeErr !== null && 'code' in writeErr
          ? String((writeErr as { code?: unknown }).code ?? '').toLowerCase()
          : '';
      if (errCode === 'permission-denied' || errCode === 'firestore/permission-denied') {
        try {
          const [recheckName, recheckPhone, recheckDevice] = await Promise.all([
            getUniquenessDocServer(nameIdx.docId).catch(() => null),
            getUniquenessDocServer(phoneIdx.docId).catch(() => null),
            checkDeviceRegistrationEligibility(deviceHash).catch(() => null),
          ]);
          if (recheckDevice && !recheckDevice.gate.allowed) {
            return {
              ok: false,
              error:
                recheckDevice.gate.reasonAr ||
                'يوجد حساب نشط مسجل مسبقاً على هذا الجهاز. لا يُسمح بتعدد الحسابات.',
            };
          }
          if (recheckName?.exists()) {
            return { ok: false, error: 'الاسم الكامل مسجل مسبقاً لحساب آخر.' };
          }
          if (recheckPhone?.exists()) {
            return { ok: false, error: 'رقم يمن موبايل مسجل مسبقاً لحساب آخر.' };
          }
        } catch {
          // Fall through to standard Arabic error mapping
        }
      }
      throw writeErr;
    }

    const giftOutcome = await claimAndDeliverWelcomeGiftViaSupportChat({
      uid: cred.user.uid,
      fullName: cleanName,
      phone: cleanPhone,
      deviceHash,
      eligibleForWelcomeGift: gate.eligibleForWelcomeGift,
    }).catch(() => ({ delivered: false }));

    let verificationEmailSent = false;
    let verificationEmailError: string | undefined;
    try {
      await sendVerificationEmailWithFallback(cred.user);
      verificationEmailSent = true;
      markEmailVerificationSentNow(cred.user.uid);
    } catch (verifyErr: unknown) {
      console.error('[NITRO Auth] registerUserAccount sendEmailVerification error:', verifyErr);
      verificationEmailError = mapEmailVerificationErrorToArabic(verifyErr);
    }

    return {
      ok: true,
      uid: cred.user.uid,
      welcomeGiftDelivered: giftOutcome.delivered,
      verificationEmailSent,
      ...(verificationEmailError ? { verificationEmailError } : {}),
    };
  } catch (err: unknown) {
    console.error('[NITRO Auth] registerUserAccount error:', err);
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(err, 'تعذر إنشاء الحساب حالياً'),
    };
  }
}

export async function loginUserAccount(
  emailRaw: string,
  password: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const emailCheck = validateEmail(emailRaw);
  if (!emailCheck.valid || !emailCheck.normalized) {
    return { ok: false, error: emailCheck.error ?? 'البريد غير صالح' };
  }
  const cleanPassword = typeof password === 'string' ? password.trim() : '';
  if (!cleanPassword) {
    return { ok: false, error: 'يرجى إدخال كلمة المرور' };
  }

  try {
    const cred = await signInWithEmailAndPassword(
      auth,
      emailCheck.normalized,
      cleanPassword
    );
    const snap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
    if (snap?.exists() && Boolean(snap.data()?.is_deleted)) {
      await signOut(auth).catch(() => undefined);
      AndroidBridge.signOutNativeAccount();
      return {
        ok: false,
        error: 'تم إغلاق هذا الحساب من قِبل الإدارة.',
      };
    }
    return { ok: true };
  } catch (err: unknown) {
    console.error('[NITRO Auth] loginUserAccount error:', err);
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(err, 'تعذر تسجيل الدخول'),
    };
  }
}

export function isUserProfileComplete(data: {
  fullName?: string;
  email?: string;
  phone?: string;
} | null | undefined): boolean {
  if (!data) return false;
  const fullName = String(data.fullName ?? '').trim();
  const email = String(data.email ?? '').trim().toLowerCase();
  const phone = String(data.phone ?? '').trim();
  return (
    fullName.length >= 2 &&
    /^77\d{7}$/.test(phone) &&
    email.length >= 5 &&
    !email.endsWith('@nitro.local')
  );
}

function createRandomOAuthState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

export const PERMANENT_CLOUDFLARE_APP_URL =
  'https://nitronet.tronlovevip.workers.dev';

function isValidPublicOAuthOrigin(rawUrl: string): boolean {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'appassets.androidplatform.net' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function resolveGoogleOAuthBridgeBaseUrl(): string {
  const env =
    (import.meta as unknown as { env?: Record<string, string | undefined> })
      .env ?? {};

  const publicAppUrl = env.VITE_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') ?? '';
  if (publicAppUrl && isValidPublicOAuthOrigin(publicAppUrl)) {
    return publicAppUrl;
  }

  const nativeApiUrl =
    typeof window !== 'undefined'
      ? window.AndroidBridge?.getApiBaseUrl?.()?.trim().replace(/\/+$/, '') ?? ''
      : '';
  if (nativeApiUrl && isValidPublicOAuthOrigin(nativeApiUrl)) {
    return nativeApiUrl;
  }

  const envApiUrl = env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? '';
  if (envApiUrl && isValidPublicOAuthOrigin(envApiUrl)) {
    return envApiUrl;
  }

  return PERMANENT_CLOUDFLARE_APP_URL;
}

function requestGoogleTokensViaAndroidBridge(): Promise<
  | { ok: true; idToken: string; accessToken: string }
  | { ok: false; error: string }
> {
  if (typeof window === 'undefined' || !window.AndroidBridge?.startGoogleSignIn) {
    return Promise.resolve({
      ok: false,
      error: 'جسر تسجيل دخول Google غير متاح على هذا الجهاز.',
    });
  }

  const state = createRandomOAuthState();
  const baseUrl = resolveGoogleOAuthBridgeBaseUrl();

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      window.removeEventListener(ANDROID_GOOGLE_AUTH_EVENT, onAuthEvent);
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const finish = (
      result:
        | { ok: true; idToken: string; accessToken: string }
        | { ok: false; error: string }
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAuthEvent = (event: Event) => {
      const detail = (event as CustomEvent<AndroidGoogleAuthEventDetail>)?.detail;
      if (!detail) return;
      if (detail.state && detail.state !== state) return;

      const cleanIdToken = sanitizeOAuthToken(detail.idToken);
      const cleanAccessToken = sanitizeOAuthToken(detail.accessToken);

      if (detail.cancelled) {
        finish({ ok: false, error: 'تم إلغاء تسجيل الدخول بحساب Google' });
        return;
      }
      if (!detail.ok || (!cleanIdToken && !cleanAccessToken)) {
        const rawErr = typeof detail.error === 'string' ? detail.error.trim() : '';
        finish({
          ok: false,
          error: rawErr || 'تم إلغاء تسجيل الدخول بحساب Google',
        });
        return;
      }
      finish({
        ok: true,
        idToken: cleanIdToken ?? '',
        accessToken: cleanAccessToken ?? '',
      });
    };

    window.addEventListener(ANDROID_GOOGLE_AUTH_EVENT, onAuthEvent);
    timeoutId = setTimeout(() => {
      finish({
        ok: false,
        error: 'انتهت مهلة انتظار تسجيل الدخول عبر Google. حاول مرة أخرى.',
      });
    }, 180_000);

    const launched = AndroidBridge.startGoogleSignIn(state, baseUrl);
    if (!launched) {
      finish({
        ok: false,
        error: 'تعذر فتح متصفح تسجيل الدخول الآمن لتوثيق حساب Google.',
      });
    }
  });
}

export async function loginWithGooglePopup(): Promise<
  { ok: true; needsProfileCompletion: boolean } | { ok: false; error: string }
> {
  try {
    let user: FirebaseUser;

    if (
      AndroidBridge.hasNativeInterface() &&
      typeof window !== 'undefined' &&
      Boolean(window.AndroidBridge?.startGoogleSignIn)
    ) {
      const bridgeResult = await requestGoogleTokensViaAndroidBridge();
      if (!bridgeResult.ok) {
        return { ok: false, error: bridgeResult.error };
      }
      const cleanIdToken = sanitizeOAuthToken(bridgeResult.idToken);
      const cleanAccessToken = sanitizeOAuthToken(bridgeResult.accessToken);
      if (!cleanIdToken && !cleanAccessToken) {
        return { ok: false, error: 'تم إلغاء تسجيل الدخول بحساب Google' };
      }
      const credential = GoogleAuthProvider.credential(
        cleanIdToken,
        cleanAccessToken
      );
      const res = await signInWithCredential(auth, credential);
      user = res.user;
      AndroidBridge.syncGoogleCredential(
        cleanIdToken ?? '',
        cleanAccessToken ?? ''
      );
    } else {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const res = await signInWithPopup(
        auth,
        provider,
        browserPopupRedirectResolver
      );
      user = res.user;
    }

    const existing = await getDoc(doc(db, 'users', user.uid));
    if (!existing.exists()) {
      return { ok: true, needsProfileCompletion: true };
    }
    const d = existing.data();
    if (Boolean(d?.is_deleted)) {
      await signOut(auth).catch(() => undefined);
      AndroidBridge.signOutNativeAccount();
      return {
        ok: false,
        error: 'تم إغلاق هذا الحساب من قِبل الإدارة.',
      };
    }
    const complete = isUserProfileComplete({
      fullName: String(d?.full_name ?? ''),
      email: String(d?.email ?? ''),
      phone: String(d?.phone ?? ''),
    });
    return { ok: true, needsProfileCompletion: !complete };
  } catch (err: unknown) {
    console.error('[NITRO Auth] loginWithGooglePopup error:', err);
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(err, 'تعذر تسجيل الدخول عبر جوجل'),
    };
  }
}

export async function completeGoogleUserProfile(params: {
  fullName: string;
  email: string;
  phone: string;
}): Promise<
  | { ok: true; profile: UserProfile; welcomeGiftDelivered?: boolean }
  | { ok: false; error: string }
> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'يجب تسجيل الدخول عبر جوجل أولاً.' };
  }

  const validation = validateGoogleProfileCompletionInput({
    fullName: params.fullName,
    phone: params.phone,
    email: params.email || user.email || '',
  });
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error ?? 'يرجى التحقق من صحة البيانات المدخلة.',
    };
  }
  const {
    fullName: cleanName,
    phone: cleanPhone,
    email: cleanEmail,
  } = validation.normalized;

  try {
    const userRef = doc(db, 'users', user.uid);
    const existingSnap = await getDocFromServer(userRef).catch(() => getDoc(userRef));
    const existingData = existingSnap.exists() ? existingSnap.data() : null;
    const isMt =
      cleanEmail === SUPER_ADMIN_EMAIL ||
      String(user.email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
    const targetName = cleanName || (isMt ? SUPER_ADMIN_DISPLAY_NAME : cleanName);

    const [nameIdx, phoneIdx] = await Promise.all([
      buildUniquenessDocId('name', targetName),
      buildUniquenessDocId('phone', cleanPhone),
    ]);

    let shouldWriteNameIdx = false;
    if (!isMt) {
      const dupNameSnap = await getUniquenessDocServer(nameIdx.docId);
      const dupNameOwner =
        dupNameSnap.exists() ? String(dupNameSnap.data()?.uid ?? '') : null;
      if (dupNameSnap.exists() && dupNameOwner !== user.uid) {
        return { ok: false, error: 'الاسم الكامل مسجل مسبقاً لحساب آخر.' };
      }
      shouldWriteNameIdx = shouldWriteUniquenessIndexEntry({
        exists: dupNameSnap.exists(),
        ownerUid: dupNameOwner,
        currentUid: user.uid,
      });
    }

    const dupPhoneSnap = await getUniquenessDocServer(phoneIdx.docId);
    const dupPhoneOwner =
      dupPhoneSnap.exists() ? String(dupPhoneSnap.data()?.uid ?? '') : null;
    if (dupPhoneSnap.exists() && dupPhoneOwner !== user.uid) {
      return { ok: false, error: 'رقم الهاتف مسجل مسبقاً لحساب آخر.' };
    }
    const shouldWritePhoneIdx = shouldWriteUniquenessIndexEntry({
      exists: dupPhoneSnap.exists(),
      ownerUid: dupPhoneOwner,
      currentUid: user.uid,
    });

    const isNewGoogleAccount = !existingSnap.exists();
    const deviceHash = await getOrCreateStableDeviceHash();
    const { gate: deviceGate, registry: deviceRegistry } =
      isNewGoogleAccount && !isMt
        ? await checkDeviceRegistrationEligibility(deviceHash, user.uid, {
            strictServer: true,
          })
        : {
            gate: {
              allowed: true,
              isMultiAccount: false,
              eligibleForWelcomeGift: false,
              reasonAr: '',
            },
            registry: null,
          };

    if (isNewGoogleAccount && !isMt && !deviceGate.allowed) {
      return {
        ok: false,
        error:
          deviceGate.reasonAr ||
          'هذا الجهاز مرتبط بالفعل بحساب مشترك نشط. لا يُسمح بإنشاء حسابات متعددة من نفس الجهاز.',
      };
    }

    await updateProfile(user, { displayName: targetName });
    await user.getIdToken(true).catch(() => undefined);

    const batch = writeBatch(db);
    if (isNewGoogleAccount) {
      batch.set(userRef, {
        uid: user.uid,
        full_name: targetName,
        email: cleanEmail,
        phone: cleanPhone,
        avatar_data: '',
        role: isMt ? 'admin' : 'user',
        is_deleted: false,
        remaining_game_attempts: 3,
        device_hash: deviceHash,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      if (!isMt && shouldWriteDeviceRegistryOnSignup(deviceRegistry, user.uid)) {
        batch.set(doc(db, DEVICE_REGISTRY_COLLECTION, deviceHash), {
          device_hash: deviceHash,
          active_uid: user.uid,
          status: 'ACTIVE',
          welcome_gift_claimed: Boolean(deviceRegistry?.welcomeGiftClaimed),
          last_deleted_uid: deviceRegistry?.lastDeletedUid ?? '',
          updated_at: serverTimestamp(),
        });
      }
    } else {
      const prevName = String(existingData?.full_name ?? '').trim();
      const prevPhone = String(existingData?.phone ?? '').trim();
      batch.update(userRef, {
        full_name: targetName,
        phone: cleanPhone,
        updated_at: serverTimestamp(),
      });
      if (!isMt && prevName) {
        const prevNameIdx = await buildUniquenessDocId('name', prevName);
        if (prevNameIdx.docId !== nameIdx.docId) {
          const oldNameSnap = await getUniquenessDocServer(prevNameIdx.docId);
          if (oldNameSnap.exists() && oldNameSnap.data()?.uid === user.uid) {
            batch.delete(doc(db, UNIQUENESS_COLLECTION, prevNameIdx.docId));
          }
        }
      }
      if (prevPhone && /^77\d{7}$/.test(prevPhone)) {
        const prevPhoneIdx = await buildUniquenessDocId('phone', prevPhone);
        if (prevPhoneIdx.docId !== phoneIdx.docId) {
          const oldPhoneSnap = await getUniquenessDocServer(prevPhoneIdx.docId);
          if (oldPhoneSnap.exists() && oldPhoneSnap.data()?.uid === user.uid) {
            batch.delete(doc(db, UNIQUENESS_COLLECTION, prevPhoneIdx.docId));
          }
        }
      }
    }

    if (!isMt && shouldWriteNameIdx) {
      batch.set(doc(db, UNIQUENESS_COLLECTION, nameIdx.docId), {
        kind: 'NAME',
        hash: nameIdx.hash,
        uid: user.uid,
        updated_at: serverTimestamp(),
      });
    }
    if (shouldWritePhoneIdx) {
      batch.set(doc(db, UNIQUENESS_COLLECTION, phoneIdx.docId), {
        kind: 'PHONE',
        hash: phoneIdx.hash,
        uid: user.uid,
        updated_at: serverTimestamp(),
      });
    }

    await batch.commit();
    if (isMt) {
      await saveSupportAdminDisplayName(targetName, user.uid).catch(
        () => undefined
      );
    }

    let welcomeGiftDelivered = false;
    if (isNewGoogleAccount && !isMt) {
      try {
        const giftOutcome = await claimAndDeliverWelcomeGiftViaSupportChat({
          uid: user.uid,
          fullName: targetName,
          phone: cleanPhone,
          deviceHash,
          eligibleForWelcomeGift: deviceGate.eligibleForWelcomeGift,
        });
        welcomeGiftDelivered = Boolean(giftOutcome.delivered);
      } catch {
        // Non-fatal: registration already succeeded
      }
    }

    const persistedEmail =
      existingSnap.exists() && typeof existingData?.email === 'string' && existingData.email.trim()
        ? existingData.email.trim()
        : cleanEmail;

    return {
      ok: true,
      welcomeGiftDelivered,
      profile: {
        uid: user.uid,
        fullName: targetName,
        email: persistedEmail,
        phone: cleanPhone,
        role: isMt || existingData?.role === 'admin' ? 'admin' : 'user',
        isDeleted: false,
        remainingGameAttempts:
          typeof existingData?.remaining_game_attempts === 'number'
            ? existingData.remaining_game_attempts
            : 3,
        avatarData:
          typeof existingData?.avatar_data === 'string' ? existingData.avatar_data : '',
        deviceHash,
      },
    };
  } catch (err: unknown) {
    console.error('[NITRO Auth] completeGoogleUserProfile error:', err);
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(err, 'تعذر حفظ بيانات الحساب الحقيقية'),
    };
  }
}

async function sendVerificationEmailWithFallback(
  user: FirebaseUser
): Promise<void> {
  auth.languageCode = 'ar';
  const actionCodeSettings = buildEmailVerificationActionCodeSettings(
    resolveGoogleOAuthBridgeBaseUrl()
  );
  try {
    await sendEmailVerification(user, actionCodeSettings);
  } catch (err: unknown) {
    if (isContinueUriConfigError(err)) {
      await sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

export async function checkCurrentEmailVerification(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    await reload(user);
    const refreshed = auth.currentUser;
    if (refreshed?.emailVerified) {
      await refreshed.getIdToken(true).catch(() => undefined);
      return true;
    }
    return false;
  } catch (err: unknown) {
    console.error('[NITRO Auth] checkCurrentEmailVerification error:', err);
    throw new Error(mapEmailVerificationErrorToArabic(err));
  }
}

export async function resendCurrentVerificationEmail(): Promise<{
  status: 'sent' | 'already_verified';
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('لا يوجد مستخدم مسجل حالياً، يرجى تسجيل الدخول مجدداً.');
  try {
    await reload(user).catch(() => undefined);
    const refreshed = auth.currentUser ?? user;
    if (refreshed.emailVerified) {
      await refreshed.getIdToken(true).catch(() => undefined);
      return { status: 'already_verified' };
    }
    await sendVerificationEmailWithFallback(refreshed);
    markEmailVerificationSentNow(refreshed.uid);
    return { status: 'sent' };
  } catch (err: unknown) {
    console.error('[NITRO Auth] resendCurrentVerificationEmail error:', err);
    throw new Error(mapEmailVerificationErrorToArabic(err));
  }
}

export async function applyEmailVerificationActionCode(
  oobCodeRaw: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = typeof oobCodeRaw === 'string' ? oobCodeRaw.trim() : '';
  if (!code) {
    return { ok: false, error: 'رمز تفعيل البريد الإلكتروني غير صالح أو مفقود.' };
  }
  try {
    auth.languageCode = 'ar';
    await applyActionCode(auth, code);
    const current = auth.currentUser;
    if (current) {
      await reload(current).catch(() => undefined);
      await auth.currentUser?.getIdToken(true).catch(() => undefined);
    }
    return { ok: true };
  } catch (err: unknown) {
    console.error('[NITRO Auth] applyEmailVerificationActionCode error:', err);
    return {
      ok: false,
      error: mapEmailVerificationErrorToArabic(err),
    };
  }
}

export async function sendPasswordReset(emailRaw: string): Promise<void> {
  const trimmedEmail = typeof emailRaw === 'string' ? emailRaw.trim() : '';
  const emailCheck = validateEmail(trimmedEmail);
  if (!emailCheck.valid || !trimmedEmail) {
    throw new Error(emailCheck.error ?? 'صيغة البريد الإلكتروني غير صحيحة');
  }
  auth.languageCode = 'ar';
  const actionCodeSettings = buildPasswordResetActionCodeSettings(
    resolveGoogleOAuthBridgeBaseUrl()
  );
  try {
    await sendPasswordResetEmail(auth, trimmedEmail, actionCodeSettings);
  } catch (err: unknown) {
    if (isContinueUriConfigError(err)) {
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        return;
      } catch (fallbackErr: unknown) {
        console.error('[NITRO Auth] sendPasswordReset fallback error:', fallbackErr);
        throw new Error(mapPasswordResetFirebaseErrorToArabic(fallbackErr));
      }
    }
    console.error('[NITRO Auth] sendPasswordReset error:', err);
    throw new Error(mapPasswordResetFirebaseErrorToArabic(err));
  }
}

export async function verifyPasswordResetActionCode(
  oobCodeRaw: string
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const code = typeof oobCodeRaw === 'string' ? oobCodeRaw.trim() : '';
  if (!code) {
    return { ok: false, error: 'رمز إعادة التعيين غير صالح أو مفقود.' };
  }
  try {
    auth.languageCode = 'ar';
    const email = await verifyPasswordResetCode(auth, code);
    return { ok: true, email };
  } catch (err: unknown) {
    const errCode = String((err as { code?: string })?.code ?? '').toLowerCase();
    if (errCode === 'auth/expired-action-code') {
      return {
        ok: false,
        error: 'انتهت صلاحية رابط إعادة تعيين كلمة المرور. يرجى طلب رابط جديد.',
      };
    }
    if (errCode === 'auth/invalid-action-code') {
      return {
        ok: false,
        error: 'رابط إعادة التعيين غير صالح أو تم استخدامه مسبقاً.',
      };
    }
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(
        err,
        'تعذر التحقق من صلاحية رابط إعادة تعيين كلمة المرور.'
      ),
    };
  }
}

export async function confirmPasswordResetAction(
  oobCodeRaw: string,
  newPasswordRaw: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = typeof oobCodeRaw === 'string' ? oobCodeRaw.trim() : '';
  if (!code) {
    return { ok: false, error: 'رمز إعادة التعيين غير صالح أو مفقود.' };
  }
  const passCheck = validatePassword(newPasswordRaw);
  if (!passCheck.valid || !passCheck.normalized) {
    return {
      ok: false,
      error: passCheck.error ?? 'كلمة المرور يجب أن لا تقل عن 6 أحرف.',
    };
  }
  try {
    auth.languageCode = 'ar';
    await confirmPasswordReset(auth, code, passCheck.normalized);
    return { ok: true };
  } catch (err: unknown) {
    const errCode = String((err as { code?: string })?.code ?? '').toLowerCase();
    if (errCode === 'auth/expired-action-code') {
      return {
        ok: false,
        error: 'انتهت صلاحية الرابط أثناء الحفظ. يرجى طلب رابط استعادة جديد.',
      };
    }
    if (errCode === 'auth/invalid-action-code') {
      return {
        ok: false,
        error: 'هذا الرابط تم استخدامه بالفعل أو لم يعد صالحاً.',
      };
    }
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(
        err,
        'تعذر تحديث كلمة المرور حالياً. حاول مرة أخرى.'
      ),
    };
  }
}

export async function logoutAccount(): Promise<void> {
  try {
    await signOut(auth);
  } finally {
    AndroidBridge.signOutNativeAccount();
  }
}

export async function updateUserProfileDetails(params: {
  uid: string;
  fullName: string;
  phone: string;
  avatarData?: string | null;
}): Promise<
  | { ok: true; fullName: string; phone: string; avatarData: string }
  | { ok: false; error: string }
> {
  const nameCheck = validateFullName(params.fullName);
  if (!nameCheck.valid) {
    return { ok: false, error: nameCheck.error ?? 'الاسم غير صالح' };
  }

  const phoneCheck = validateYemenMobile(params.phone);
  if (!phoneCheck.valid) {
    return { ok: false, error: phoneCheck.error ?? 'رقم الهاتف غير صالح' };
  }

  const avatarCheck = validateAvatarDataString(params.avatarData);
  if (!avatarCheck.valid) {
    return { ok: false, error: avatarCheck.error ?? 'صورة الحساب غير صالحة' };
  }

  const path = `users/${params.uid}`;
  try {
    const userRef = doc(db, 'users', params.uid);
    const currentSnap = await getDoc(userRef);
    const currentData = currentSnap.exists() ? currentSnap.data() : null;
    const isMt =
      ((currentData?.email as string | undefined) || auth.currentUser?.email || '')
        .trim()
        .toLowerCase() === SUPER_ADMIN_EMAIL;
    const isAdminAccount = isMt || currentData?.role === 'admin';

    const targetName = nameCheck.normalized;
    const [nameIdx, phoneIdx] = await Promise.all([
      buildUniquenessDocId('name', targetName),
      buildUniquenessDocId('phone', phoneCheck.normalized),
    ]);

    let nameIdxAlreadyOwned = false;
    if (!isMt) {
      const dupNameSnap = await getUniquenessDocServer(nameIdx.docId);
      if (dupNameSnap.exists()) {
        if (dupNameSnap.data()?.uid !== params.uid) {
          return { ok: false, error: 'اسم المستخدم مسجل مسبقاً لحساب آخر.' };
        }
        nameIdxAlreadyOwned = true;
      }
    }

    let phoneIdxAlreadyOwned = false;
    const dupPhoneSnap = await getUniquenessDocServer(phoneIdx.docId);
    if (dupPhoneSnap.exists()) {
      if (dupPhoneSnap.data()?.uid !== params.uid) {
        return { ok: false, error: 'رقم الهاتف مسجل مسبقاً لحساب آخر.' };
      }
      phoneIdxAlreadyOwned = true;
    }

    const currentUser = auth.currentUser;
    if (currentUser && currentUser.uid === params.uid) {
      await updateProfile(currentUser, { displayName: targetName }).catch(() => undefined);
    }

    const prevName = String(currentData?.full_name ?? '').trim();
    const prevPhone = String(currentData?.phone ?? '').trim();

    // Commit primary profile update directly so stale uniqueness_index docs never block saving settings
    await updateDoc(userRef, {
      full_name: targetName,
      phone: phoneCheck.normalized,
      avatar_data: avatarCheck.normalized,
      updated_at: serverTimestamp(),
    });

    // Synchronize uniqueness_index best-effort in a separate batch (only touching changed/missing entries)
    try {
      const idxBatch = writeBatch(db);
      let hasIdxOps = false;

      if (!isMt) {
        if (prevName) {
          const prevNameIdx = await buildUniquenessDocId('name', prevName);
          if (prevNameIdx.docId !== nameIdx.docId) {
            const oldNameSnap = await getUniquenessDocServer(prevNameIdx.docId);
            if (oldNameSnap.exists() && oldNameSnap.data()?.uid === params.uid) {
              idxBatch.delete(doc(db, UNIQUENESS_COLLECTION, prevNameIdx.docId));
              hasIdxOps = true;
            }
          }
        }
        if (!nameIdxAlreadyOwned) {
          idxBatch.set(doc(db, UNIQUENESS_COLLECTION, nameIdx.docId), {
            kind: 'NAME',
            hash: nameIdx.hash,
            uid: params.uid,
            updated_at: serverTimestamp(),
          });
          hasIdxOps = true;
        }
      }

      if (prevPhone && /^77\d{7}$/.test(prevPhone)) {
        const prevPhoneIdx = await buildUniquenessDocId('phone', prevPhone);
        if (prevPhoneIdx.docId !== phoneIdx.docId) {
          const oldPhoneSnap = await getUniquenessDocServer(prevPhoneIdx.docId);
          if (oldPhoneSnap.exists() && oldPhoneSnap.data()?.uid === params.uid) {
            idxBatch.delete(doc(db, UNIQUENESS_COLLECTION, prevPhoneIdx.docId));
            hasIdxOps = true;
          }
        }
      }
      if (!phoneIdxAlreadyOwned) {
        idxBatch.set(doc(db, UNIQUENESS_COLLECTION, phoneIdx.docId), {
          kind: 'PHONE',
          hash: phoneIdx.hash,
          uid: params.uid,
          updated_at: serverTimestamp(),
        });
        hasIdxOps = true;
      }

      if (hasIdxOps) {
        await idxBatch.commit();
      }
    } catch {
      // Primary profile update already committed; uniqueness_index will self-heal on next backfill
    }

    if (isAdminAccount) {
      await saveSupportAdminDisplayName(targetName, params.uid).catch(
        () => undefined
      );
    }

    if (prevName !== targetName || prevPhone !== phoneCheck.normalized) {
      await propagateCustomerNameToCloud({
        uid: params.uid,
        fullName: targetName,
        prevName: prevName || undefined,
        phone: phoneCheck.normalized,
        isAdminActor: isAdminAccount,
        adminActorUid: isAdminAccount ? params.uid : undefined,
      });
    }

    return {
      ok: true,
      fullName: targetName,
      phone: phoneCheck.normalized,
      avatarData: avatarCheck.normalized,
    };
  } catch (err: unknown) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch {
      // Fall through to clean Arabic user-facing message
    }
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(
        err,
        'تعذر تحديث بيانات الحساب، حاول مرة أخرى.'
      ),
    };
  }
}

export async function changeUserPassword(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return { ok: false, error: 'يجب تسجيل الدخول أولاً لتغيير كلمة السر.' };
  }

  const hasPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (!hasPasswordProvider) {
    return {
      ok: false,
      error:
        'هذا الحساب مرتبط بتسجيل دخول Google. استخدم خيار إعادة تعيين كلمة السر عبر البريد الإلكتروني.',
    };
  }

  const currentPassword =
    typeof params.currentPassword === 'string' ? params.currentPassword.trim() : '';
  if (!currentPassword) {
    return { ok: false, error: 'يرجى إدخال كلمة السر الحالية للتحقق.' };
  }

  const passCheck = validatePassword(params.newPassword);
  if (!passCheck.valid) {
    return { ok: false, error: passCheck.error ?? 'كلمة السر الجديدة غير صالحة.' };
  }

  if (currentPassword === passCheck.normalized) {
    return {
      ok: false,
      error: 'كلمة السر الجديدة مطابقة للحالية، يرجى اختيار كلمة سر مختلفة.',
    };
  }

  const cleanEmail = user.email.trim();
  if (!cleanEmail) {
    return { ok: false, error: 'بيانات البريد الإلكتروني للحساب غير صالحة.' };
  }

  try {
    const credential = EmailAuthProvider.credential(cleanEmail, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, passCheck.normalized);
    return { ok: true };
  } catch (err: unknown) {
    console.error('[NITRO Auth] changeUserPassword error:', err);
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential'
    ) {
      return { ok: false, error: 'كلمة السر الحالية غير صحيحة.' };
    }
    return {
      ok: false,
      error: mapFirebaseAuthErrorToArabic(err, 'تعذر تحديث كلمة السر حالياً.'),
    };
  }
}

export async function reauthenticateCurrentUserPassword(
  currentPassword: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = auth.currentUser;
  const cleanEmail = user?.email?.trim() ?? '';
  if (!user || !cleanEmail) {
    return { ok: false, error: 'يجب تسجيل دخول حساب الإدارة أولاً.' };
  }
  const cleanPassword =
    typeof currentPassword === 'string' ? currentPassword.trim() : '';
  if (!cleanPassword) {
    return { ok: false, error: 'أدخل كلمة سر حساب المدير MT للتحقق.' };
  }
  const hasPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (!hasPasswordProvider) {
    // Google-only signed-in MT admin verified session check
    try {
      await user.getIdToken(true);
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذر تجديد جلسة الدخول للتحقق.' };
    }
  }
  try {
    const credential = EmailAuthProvider.credential(cleanEmail, cleanPassword);
    await reauthenticateWithCredential(user, credential);
    return { ok: true };
  } catch (err: unknown) {
    console.error('[NITRO Auth] reauthenticateCurrentUserPassword error:', err);
    return { ok: false, error: 'كلمة السر المدخلة غير صحيحة.' };
  }
}

export function subscribePublicRecentWinners(
  onData: (entries: PublicWinnerEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'public_winners';
  const q = query(
    collection(db, 'public_winners'),
    orderBy('won_at', 'desc'),
    limit(10)
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries: PublicWinnerEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : undefined,
          accountName: String(data.account_name ?? 'مشترك نيترو'),
          gameType:
            data.game_type === 'ARROW'
              ? 'ARROW'
              : data.game_type === 'NITRO_CARDS'
                ? 'NITRO_CARDS'
                : 'WHEEL',
          prizeProfile: String(data.prize_profile ?? 'هدية نيترو'),
          wonAtMillis: Number(data.won_at?.toMillis?.() ?? Date.now()),
        };
      });
      onData(entries);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

export async function syncUserRemainingAttemptsInFirestore(
  uid: string,
  remainingAttempts: number
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      remaining_game_attempts: Math.max(0, Math.min(1_000_000, Math.floor(remainingAttempts))),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncAdminCustomerCloudUpdates(
  uid: string,
  updates: {
    fullName?: string;
    prevName?: string;
    email?: string;
    phone?: string;
    role?: 'user' | 'admin';
    isDeleted?: boolean;
    remainingAttempts?: number;
  }
): Promise<{
  userUpdated: boolean;
  conflictError?: string;
  showcaseUpdated: boolean;
  showcaseError: boolean;
  archiveSyncError: boolean;
  updatedShowcase: import('../types/nitroFeatures').WeeklyWinnerShowcaseConfig | null;
}> {
  const outcome: {
    userUpdated: boolean;
    conflictError?: string;
    showcaseUpdated: boolean;
    showcaseError: boolean;
    archiveSyncError: boolean;
    updatedShowcase: import('../types/nitroFeatures').WeeklyWinnerShowcaseConfig | null;
  } = {
    userUpdated: false,
    showcaseUpdated: false,
    showcaseError: false,
    archiveSyncError: false,
    updatedShowcase: null,
  };
  if (!uid.trim()) return outcome;

  const nextName =
    updates.fullName !== undefined ? updates.fullName.trim() : undefined;
  const nextPhone =
    updates.phone !== undefined ? updates.phone.trim() : undefined;
  const callerPrevName = (updates.prevName ?? '').trim();
  let prevName = callerPrevName;
  let prevPhone = '';

  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const currentData = snap.data() as Record<string, unknown>;
      const remotePrevName = String(currentData.full_name ?? '').trim();
      prevName =
        remotePrevName && remotePrevName !== nextName
          ? remotePrevName
          : callerPrevName || remotePrevName;
      prevPhone = String(currentData.phone ?? '').trim();

      // Reject colliding name/phone claims owned by another subscriber
      let precomputedNewNameIdx: { docId: string; hash: string } | null = null;
      let precomputedNewPhoneIdx: { docId: string; hash: string } | null = null;
      if (nextName && nextName !== remotePrevName) {
        precomputedNewNameIdx = await buildUniquenessDocId('name', nextName);
        const dupNameSnap = await getUniquenessDocServer(precomputedNewNameIdx.docId);
        if (dupNameSnap.exists() && dupNameSnap.data()?.uid !== uid) {
          outcome.conflictError = 'اسم المستخدم مسجل مسبقاً لحساب عميل آخر.';
          return outcome;
        }
      }
      if (nextPhone && nextPhone !== prevPhone && /^77\d{7}$/.test(nextPhone)) {
        precomputedNewPhoneIdx = await buildUniquenessDocId('phone', nextPhone);
        const dupPhoneSnap = await getUniquenessDocServer(precomputedNewPhoneIdx.docId);
        if (dupPhoneSnap.exists() && dupPhoneSnap.data()?.uid !== uid) {
          outcome.conflictError = 'رقم الهاتف مسجل مسبقاً لحساب عميل آخر.';
          return outcome;
        }
      }

      const payload: Record<string, unknown> = {
        updated_at: serverTimestamp(),
      };
      if (nextName !== undefined) payload.full_name = nextName;
      if (updates.email !== undefined) payload.email = updates.email;
      if (nextPhone !== undefined) payload.phone = nextPhone;
      if (updates.role !== undefined) payload.role = updates.role;
      if (updates.isDeleted !== undefined) payload.is_deleted = updates.isDeleted;
      if (updates.remainingAttempts !== undefined) {
        payload.remaining_game_attempts = Math.max(
          0,
          Math.min(1_000_000, Math.floor(updates.remainingAttempts))
        );
      }
      await updateDoc(ref, payload);
      outcome.userUpdated = true;

      const isTargetAdminAccount =
        updates.role === 'admin' ||
        currentData.role === 'admin' ||
        String(currentData.email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
      if (nextName && isTargetAdminAccount) {
        const currentUser = auth.currentUser;
        if (currentUser && currentUser.uid === uid) {
          await updateProfile(currentUser, { displayName: nextName }).catch(
            () => undefined
          );
        }
        await saveSupportAdminDisplayName(
          nextName,
          currentUser?.uid || uid
        ).catch(() => undefined);
      }

      // Keep uniqueness_index synchronized when Admin renames a customer or changes phone
      if (
        (nextName && nextName !== remotePrevName) ||
        (nextPhone && nextPhone !== prevPhone)
      ) {
        try {
          const idxBatch = writeBatch(db);
          let hasIdxOps = false;
          if (nextName && nextName !== remotePrevName) {
            const newNameIdx =
              precomputedNewNameIdx ?? (await buildUniquenessDocId('name', nextName));
            if (remotePrevName) {
              const oldNameIdx = await buildUniquenessDocId('name', remotePrevName);
              if (oldNameIdx.docId !== newNameIdx.docId) {
                const oldSnap = await getUniquenessDocServer(oldNameIdx.docId);
                if (oldSnap.exists() && oldSnap.data()?.uid === uid) {
                  idxBatch.delete(doc(db, UNIQUENESS_COLLECTION, oldNameIdx.docId));
                  hasIdxOps = true;
                }
              }
            }
            const newNameSnap = await getUniquenessDocServer(newNameIdx.docId);
            if (!newNameSnap.exists() || newNameSnap.data()?.uid === uid) {
              idxBatch.set(doc(db, UNIQUENESS_COLLECTION, newNameIdx.docId), {
                kind: 'NAME',
                hash: newNameIdx.hash,
                uid,
                updated_at: serverTimestamp(),
              });
              hasIdxOps = true;
            }
          }
          if (nextPhone && nextPhone !== prevPhone && /^77\d{7}$/.test(nextPhone)) {
            const newPhoneIdx =
              precomputedNewPhoneIdx ?? (await buildUniquenessDocId('phone', nextPhone));
            if (prevPhone && /^77\d{7}$/.test(prevPhone)) {
              const oldPhoneIdx = await buildUniquenessDocId('phone', prevPhone);
              if (oldPhoneIdx.docId !== newPhoneIdx.docId) {
                const oldSnap = await getUniquenessDocServer(oldPhoneIdx.docId);
                if (oldSnap.exists() && oldSnap.data()?.uid === uid) {
                  idxBatch.delete(doc(db, UNIQUENESS_COLLECTION, oldPhoneIdx.docId));
                  hasIdxOps = true;
                }
              }
            }
            const newPhoneSnap = await getUniquenessDocServer(newPhoneIdx.docId);
            if (!newPhoneSnap.exists() || newPhoneSnap.data()?.uid === uid) {
              idxBatch.set(doc(db, UNIQUENESS_COLLECTION, newPhoneIdx.docId), {
                kind: 'PHONE',
                hash: newPhoneIdx.hash,
                uid,
                updated_at: serverTimestamp(),
              });
              hasIdxOps = true;
            }
          }
          if (hasIdxOps) {
            await idxBatch.commit();
          }
        } catch {
          // Non-fatal; uniqueness_index self-heals on next backfill
        }
      }
    }
  } catch {
    // Non-fatal when offline or legacy user doc fails validation; still propagate rename below
  }

  if (
    nextName &&
    (updates.fullName !== undefined ||
      nextName !== prevName ||
      (nextPhone && nextPhone !== prevPhone))
  ) {
    try {
      const prop = await propagateCustomerNameToCloud({
        uid,
        fullName: nextName,
        prevName: prevName || updates.prevName,
        phone: nextPhone || prevPhone,
        isAdminActor: true,
        adminActorUid: auth.currentUser?.uid || 'mt-admin',
      });
      outcome.showcaseUpdated = prop.showcaseUpdated;
      outcome.showcaseError = prop.showcaseError;
      outcome.archiveSyncError = prop.archiveSyncError;
      outcome.updatedShowcase = prop.updatedShowcase;
    } catch {
      outcome.showcaseError = true;
    }
  }

  return outcome;
}


