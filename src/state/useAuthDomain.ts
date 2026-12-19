import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import type { AuthSessionState, UserProfile } from '../types/nitroFeatures';
import { auth, db } from '../services/firebaseClient';
import {
  backfillUniquenessIndex,
  isUserProfileComplete,
  logoutAccount,
  verifyUserIsCloudAdmin,
} from '../services/nitroFirebaseService';
import { SUPER_ADMIN_EMAIL } from '../utils/adminAuthLogic';

export interface UseAuthDomainParams {
  onBriefNotice: (msg: string) => void;
}

const CACHED_USER_PROFILE_PREFIX = 'nitro_cached_user_profile_v1:';

function readCachedUserProfile(uid: string): UserProfile | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHED_USER_PROFILE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== uid) return null;
    const cachedEmail = typeof parsed.email === 'string' ? parsed.email : '';
    const isMtEmail = cachedEmail.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
    return {
      uid,
      fullName: isMtEmail
        ? 'MT'
        : typeof parsed.fullName === 'string'
        ? parsed.fullName
        : '',
      email: cachedEmail,
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      role: isMtEmail || parsed.role === 'admin' ? 'admin' : 'user',
      isDeleted: false,
      remainingGameAttempts:
        typeof parsed.remainingGameAttempts === 'number'
          ? parsed.remainingGameAttempts
          : 3,
      avatarData: typeof parsed.avatarData === 'string' ? parsed.avatarData : '',
      deviceHash:
        typeof parsed.deviceHash === 'string' && parsed.deviceHash.trim()
          ? parsed.deviceHash.trim().toLowerCase()
          : null,
    };
  } catch {
    return null;
  }
}

function writeCachedUserProfile(profile: UserProfile): void {
  if (!profile.uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${CACHED_USER_PROFILE_PREFIX}${profile.uid}`,
      JSON.stringify(profile)
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function clearCachedUserProfile(uid: string): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${CACHED_USER_PROFILE_PREFIX}${uid}`);
  } catch {
    // Ignore storage access failures
  }
}

function mapFirestoreUserDocToProfile(
  d: Record<string, unknown>,
  firebaseUser: FirebaseUser
): UserProfile {
  const docFullName = typeof d.full_name === 'string' ? d.full_name.trim() : '';
  const authDisplayName =
    typeof firebaseUser.displayName === 'string'
      ? firebaseUser.displayName.trim()
      : '';
  const resolvedEmail = String(d.email ?? firebaseUser.email ?? '');
  const isMtEmail =
    resolvedEmail.trim().toLowerCase() === SUPER_ADMIN_EMAIL &&
    firebaseUser.emailVerified;
  return {
    uid: String(d.uid ?? firebaseUser.uid),
    fullName: isMtEmail ? 'MT' : docFullName || authDisplayName,
    email: resolvedEmail,
    phone: String(d.phone ?? ''),
    role: isMtEmail || d.role === 'admin' ? 'admin' : 'user',
    isDeleted: false,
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
}

export function useAuthDomain({ onBriefNotice }: UseAuthDomainParams) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authState, setAuthState] = useState<AuthSessionState>('unauthenticated');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userProfileLoaded, setUserProfileLoaded] = useState<boolean>(false);
  const [profileFetchFailed, setProfileFetchFailed] = useState<boolean>(false);
  const [verifiedCloudAdmin, setVerifiedCloudAdmin] = useState<boolean>(false);
  const [adminCheckResolvedUid, setAdminCheckResolvedUid] = useState<string | null>(
    null
  );

  const uniquenessBackfilledUidRef = useRef<string | null>(null);
  const lastSignedInUidRef = useRef<string | null>(null);
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  // Firebase Auth Observer (Auth identity & verification only)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        if (lastSignedInUidRef.current) {
          clearCachedUserProfile(lastSignedInUidRef.current);
          lastSignedInUidRef.current = null;
        }
        uniquenessBackfilledUidRef.current = null;
        setAuthState('unauthenticated');
        setUserProfile(null);
        setUserProfileLoaded(false);
        setProfileFetchFailed(false);
        return;
      }
      lastSignedInUidRef.current = user.uid;
      setAuthState(user.emailVerified ? 'verified' : 'unverified');
    });
    return () => unsubAuth();
  }, []);

  // Real-time User Profile Snapshot (with instant local cache hydration + getDoc retry)
  useEffect(() => {
    if (!firebaseUser) {
      setUserProfile(null);
      setUserProfileLoaded(false);
      setProfileFetchFailed(false);
      return;
    }

    let cancelled = false;
    const cached = readCachedUserProfile(firebaseUser.uid);
    setUserProfile((prev) =>
      prev?.uid === firebaseUser.uid ? prev : cached
    );
    setUserProfileLoaded(false);
    setProfileFetchFailed(false);

    const applySnapshotData = (d: Record<string, unknown>) => {
      if (cancelled) return;
      const deleted = Boolean(d.is_deleted);
      if (deleted) {
        clearCachedUserProfile(firebaseUser.uid);
        void logoutAccount();
        onBriefNoticeRef.current('تم إغلاق الحساب من قبل الإدارة.');
        return;
      }
      const profile = mapFirestoreUserDocToProfile(d, firebaseUser);
      setUserProfile(profile);
      writeCachedUserProfile(profile);
      setProfileFetchFailed(false);
      if (
        firebaseUser.emailVerified &&
        uniquenessBackfilledUidRef.current !== profile.uid
      ) {
        uniquenessBackfilledUidRef.current = profile.uid;
        void backfillUniquenessIndex(profile);
      }
    };

    const userDocRef = doc(db, 'users', firebaseUser.uid);
    const unsubProfile = onSnapshot(
      userDocRef,
      (snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          // If Firestore returned an empty local-cache miss while offline, keep cached profile.
          if (snap.metadata.fromCache && cached) {
            setUserProfile(cached);
            setUserProfileLoaded(true);
            setProfileFetchFailed(false);
            return;
          }
          clearCachedUserProfile(firebaseUser.uid);
          setUserProfile(null);
          setUserProfileLoaded(true);
          setProfileFetchFailed(false);
          return;
        }
        setUserProfileLoaded(true);
        applySnapshotData(snap.data() as Record<string, unknown>);
      },
      () => {
        if (cancelled) return;
        // One-shot fallback fetch in case real-time listener hit an auth/network race.
        void getDoc(userDocRef)
          .then((fallbackSnap) => {
            if (cancelled) return;
            setUserProfileLoaded(true);
            if (fallbackSnap.exists()) {
              applySnapshotData(fallbackSnap.data() as Record<string, unknown>);
              return;
            }
            if (!fallbackSnap.metadata.fromCache) {
              clearCachedUserProfile(firebaseUser.uid);
              setUserProfile(null);
              setProfileFetchFailed(false);
            } else if (cached) {
              setUserProfile(cached);
              setProfileFetchFailed(false);
            } else {
              setProfileFetchFailed(true);
            }
          })
          .catch(() => {
            if (cancelled) return;
            if (cached) {
              setUserProfile(cached);
            }
            setUserProfileLoaded(true);
            setProfileFetchFailed(true);
          });
      }
    );
    return () => {
      cancelled = true;
      unsubProfile();
    };
  }, [firebaseUser]);

  // Strict MT Super Admin Privilege Check (Firebase Claims / /admins/{uid} + Trusted Device ECDSA Key)
  const isVerifiedSuperAdminEmail = Boolean(
    authState === 'verified' &&
      firebaseUser &&
      firebaseUser.emailVerified &&
      (firebaseUser.email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL
  );

  useEffect(() => {
    let cancelled = false;
    if (authState !== 'verified' || !firebaseUser) {
      setVerifiedCloudAdmin(false);
      setAdminCheckResolvedUid(null);
      return;
    }

    const runVerification = () => {
      void verifyUserIsCloudAdmin(firebaseUser)
        .then((ok) => {
          if (!cancelled) {
            setVerifiedCloudAdmin(ok || isVerifiedSuperAdminEmail);
            setAdminCheckResolvedUid(firebaseUser.uid);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setVerifiedCloudAdmin(isVerifiedSuperAdminEmail);
            setAdminCheckResolvedUid(firebaseUser.uid);
          }
        });
    };

    runVerification();

    const handleOnline = () => {
      if (!cancelled) runVerification();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [authState, firebaseUser, isVerifiedSuperAdminEmail]);

  const isCloudAdmin = verifiedCloudAdmin || isVerifiedSuperAdminEmail;
  const isVerifiedSession =
    authState === 'verified' &&
    firebaseUser !== null &&
    !firebaseUser.isAnonymous;
  const needsGoogleProfileCompletion = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      !isCloudAdmin &&
      adminCheckResolvedUid === firebaseUser.uid &&
      userProfileLoaded &&
      !profileFetchFailed &&
      !isUserProfileComplete(userProfile)
  );
  const localActorUid = firebaseUser?.uid || 'local-device-subscriber';
  const resolvedAccountName = isCloudAdmin
    ? 'MT'
    : userProfile?.fullName?.trim() ||
      firebaseUser?.displayName?.trim() ||
      (firebaseUser?.email && !firebaseUser.email.endsWith('@nitro.local')
        ? firebaseUser.email.split('@')[0]?.trim() || ''
        : '');

  return {
    firebaseUser,
    authState,
    setAuthState,
    userProfile,
    setUserProfile,
    userProfileLoaded,
    isCloudAdmin,
    adminCheckResolvedUid,
    isVerifiedSession,
    needsGoogleProfileCompletion,
    localActorUid,
    resolvedAccountName,
  };
}
