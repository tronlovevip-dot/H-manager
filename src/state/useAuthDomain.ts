import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import type { AuthSessionState, UserProfile } from '../types/nitroFeatures';
import { auth, db } from '../services/firebaseClient';
import {
  backfillUniquenessIndex,
  isUserProfileComplete,
  logoutAccount,
  verifyUserIsCloudAdmin,
} from '../services/nitroFirebaseService';

export interface UseAuthDomainParams {
  onBriefNotice: (msg: string) => void;
}

export function useAuthDomain({ onBriefNotice }: UseAuthDomainParams) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authState, setAuthState] = useState<AuthSessionState>('unauthenticated');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userProfileLoaded, setUserProfileLoaded] = useState<boolean>(false);
  const [verifiedCloudAdmin, setVerifiedCloudAdmin] = useState<boolean>(false);
  const [adminCheckResolvedUid, setAdminCheckResolvedUid] = useState<string | null>(
    null
  );

  const uniquenessBackfilledUidRef = useRef<string | null>(null);
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  // Firebase Auth Observer (Auth identity & verification only)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAuthState('unauthenticated');
        setUserProfile(null);
        setUserProfileLoaded(false);
        return;
      }
      setAuthState(user.emailVerified ? 'verified' : 'unverified');
    });
    return () => unsubAuth();
  }, []);

  // Real-time User Profile Snapshot (Auto sign-out if deleted)
  useEffect(() => {
    if (!firebaseUser) {
      setUserProfileLoaded(false);
      return;
    }
    setUserProfileLoaded(false);
    const unsubProfile = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        setUserProfileLoaded(true);
        if (!snap.exists()) {
          setUserProfile(null);
          return;
        }
        const d = snap.data();
        const deleted = Boolean(d.is_deleted);
        if (deleted) {
          void logoutAccount();
          onBriefNoticeRef.current('تم إغلاق الحساب من قبل الإدارة.');
          return;
        }
        const profile: UserProfile = {
          uid: String(d.uid ?? firebaseUser.uid),
          fullName: String(d.full_name ?? ''),
          email: String(d.email ?? firebaseUser.email ?? ''),
          phone: String(d.phone ?? ''),
          role: d.role === 'admin' ? 'admin' : 'user',
          isDeleted: false,
          remainingGameAttempts:
            typeof d.remaining_game_attempts === 'number'
              ? d.remaining_game_attempts
              : 0,
          avatarData: typeof d.avatar_data === 'string' ? d.avatar_data : '',
        };
        setUserProfile(profile);
        if (
          firebaseUser.emailVerified &&
          uniquenessBackfilledUidRef.current !== profile.uid
        ) {
          uniquenessBackfilledUidRef.current = profile.uid;
          void backfillUniquenessIndex(profile);
        }
      },
      () => {
        setUserProfileLoaded(true);
      }
    );
    return () => unsubProfile();
  }, [firebaseUser]);

  // Strict MT Super Admin Privilege Check (Firebase Claims / /admins/{uid} + Trusted Device ECDSA Key)
  useEffect(() => {
    let cancelled = false;
    if (authState !== 'verified' || !firebaseUser) {
      setVerifiedCloudAdmin(false);
      setAdminCheckResolvedUid(null);
      return;
    }
    void verifyUserIsCloudAdmin(firebaseUser)
      .then((ok) => {
        if (!cancelled) {
          setVerifiedCloudAdmin(ok);
          setAdminCheckResolvedUid(firebaseUser.uid);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVerifiedCloudAdmin(false);
          setAdminCheckResolvedUid(firebaseUser.uid);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authState, firebaseUser]);

  const isCloudAdmin = verifiedCloudAdmin;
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
      !isUserProfileComplete(userProfile)
  );
  const localActorUid = firebaseUser?.uid || 'local-device-subscriber';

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
  };
}
