import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Gift,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  Palette,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  WifiOff,
} from 'lucide-react';
import type {
  AuthSessionState,
  UserMyPrizeRecord,
  UserProfile,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { countVisibleCustomerGifts } from '../../utils/nitroGiftBoxLogic';
import {
  buildPasswordResetSuccessMessage,
  normalizeYemenMobile,
  validateEmail,
  validateFullName,
  validatePassword,
  validateYemenMobile,
} from '../../utils/nitroFeaturesLogic';
import {
  canManageVerifiedAccountDetails,
  validateAccountRegistrationInput,
  validateGoogleProfileCompletionInput,
  validateRegistrationEmail,
} from '../../utils/accountRegistrationLogic';
import {
  buildEmailVerificationSentMessage,
  computeResendCooldownRemainingSeconds,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  readEmailVerificationLastSentAt,
} from '../../utils/emailVerificationLogic';
import {
  AVATAR_GRADIENTS,
  AVATAR_ICON_OPTIONS,
  extractNameInitials,
  parseAvatarData,
  serializeAvatarStudioPreset,
  type AvatarFrameStyle,
  type AvatarGradientId,
  type AvatarIconId,
} from '../../utils/profileAvatarLogic';
import {
  AccountAvatarBadge,
  compressAvatarFileToDataUrl,
} from './AccountAvatarDisplay';
import { resolveAccountDisplayName } from '../../utils/supportProfileLogic';

export type AuthFormMode = 'login' | 'register' | 'forgot';

interface ProfileAuthViewProps {
  authState: AuthSessionState;
  userEmail: string;
  userProfile: UserProfile | null;
  activeVoucherCode?: string;
  isVoucherLoggedIn?: boolean;
  onVoucherLogout?: () => void;
  onLogin: (
    email: string,
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRegister: (params: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<
    | {
        ok: true;
        uid: string;
        welcomeGiftDelivered?: boolean;
        verificationEmailSent?: boolean;
        verificationEmailError?: string;
      }
    | { ok: false; error: string }
  >;
  onGoogleLogin: () => Promise<
    { ok: true; needsProfileCompletion?: boolean } | { ok: false; error: string }
  >;
  needsProfileCompletion?: boolean;
  onCompleteGoogleProfile?: (params: {
    fullName: string;
    email: string;
    phone: string;
  }) => Promise<
    { ok: true; welcomeGiftDelivered?: boolean } | { ok: false; error: string }
  >;
  onSendPasswordReset: (email: string) => Promise<void>;
  onCheckVerification: () => Promise<boolean>;
  onResendVerification: () => Promise<{ status: 'sent' | 'already_verified' } | void>;
  onUpdateProfile: (params: {
    fullName: string;
    phone: string;
    avatarData: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onLogout: () => Promise<void>;
  onBackToVoucherEntry?: () => void;
  isAdmin?: boolean;
  fallbackDisplayName?: string;
  savedGifts?: UserMyPrizeRecord[];
  onOpenGiftBox?: () => void;
  initialAuthMode?: AuthFormMode;
  authModeSignal?: number;
}

export function ProfileAuthView({
  authState,
  userEmail,
  userProfile,
  activeVoucherCode = '',
  isVoucherLoggedIn = false,
  onVoucherLogout,
  onLogin,
  onRegister,
  onGoogleLogin,
  needsProfileCompletion = false,
  onCompleteGoogleProfile,
  onSendPasswordReset,
  onCheckVerification,
  onResendVerification,
  onUpdateProfile,
  onChangePassword,
  onLogout,
  onBackToVoucherEntry,
  isAdmin = false,
  fallbackDisplayName = '',
  savedGifts = [],
  onOpenGiftBox,
  initialAuthMode = 'login',
  authModeSignal = 0,
}: ProfileAuthViewProps) {
  const resolvedOwnerName = resolveAccountDisplayName({
    docFullName: userProfile?.fullName,
    authDisplayName: fallbackDisplayName,
    isAdmin,
  });
  const visibleGiftsCount = countVisibleCustomerGifts(
    savedGifts,
    userProfile?.uid || undefined
  );
  const [mode, setMode] = useState<AuthFormMode>(initialAuthMode);
  useEffect(() => {
    setMode(initialAuthMode);
    setFeedback(null);
  }, [initialAuthMode, authModeSignal]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verifyAction, setVerifyAction] = useState<'check' | 'resend' | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState<number>(0);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  // Sync per-account email verification resend cooldown & tick countdown every second
  useEffect(() => {
    if (authState !== 'unverified') {
      setResendCooldownSec(0);
      return;
    }
    const uid = userProfile?.uid ?? '';
    if (!uid) return;
    const remaining = computeResendCooldownRemainingSeconds(
      readEmailVerificationLastSentAt(uid)
    );
    if (remaining > 0) {
      setResendCooldownSec((prev) => Math.max(prev, remaining));
    }
  }, [authState, userProfile?.uid]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldownSec]);

  // Top Account Edit, Avatar Studio & Password Forms
  const [editPanelOpen, setEditPanelOpen] = useState(false);
  const [passwordPanelOpen, setPasswordPanelOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAvatarData, setEditAvatarData] = useState('');
  const [studioGradient, setStudioGradient] =
    useState<AvatarGradientId>('cyan-violet');
  const [studioIcon, setStudioIcon] = useState<AvatarIconId>('shield');
  const [studioFrame, setStudioFrame] = useState<AvatarFrameStyle>('neon-ring');
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);

  const [completeName, setCompleteName] = useState('');
  const [completePhone, setCompletePhone] = useState('');
  const [completeEmail, setCompleteEmail] = useState('');

  useEffect(() => {
    const cleanEmail =
      userEmail && !userEmail.trim().toLowerCase().endsWith('@nitro.local')
        ? userEmail.trim()
        : '';
    if (cleanEmail) {
      setCompleteEmail((prev) => prev || cleanEmail);
    }
    if (!userProfile) {
      if (fallbackDisplayName.trim()) {
        setEditName((prev) => prev || fallbackDisplayName.trim());
        setCompleteName((prev) => prev || fallbackDisplayName.trim());
      }
      return;
    }
    const effectiveName =
      userProfile.fullName.trim() || fallbackDisplayName.trim();
    setEditName(effectiveName);
    setEditPhone(userProfile.phone);
    setEditAvatarData(userProfile.avatarData ?? '');
    setCompleteName((prev) => prev || effectiveName);
    setCompletePhone((prev) => prev || userProfile.phone || '');
    const parsed = parseAvatarData(userProfile.avatarData);
    if (parsed.kind === 'studio') {
      setStudioGradient(parsed.preset.gradientId);
      setStudioIcon(parsed.preset.iconId);
      setStudioFrame(parsed.preset.frameStyle);
    }
  }, [userProfile, userEmail, fallbackDisplayName]);

  const canManageAccountDetails = canManageVerifiedAccountDetails(
    authState,
    needsProfileCompletion
  );

  useEffect(() => {
    if (!canManageAccountDetails) {
      setEditPanelOpen(false);
      setPasswordPanelOpen(false);
    }
  }, [canManageAccountDetails]);

  const phonePreview = normalizeYemenMobile(phone);
  const phoneCheck = phone.trim() ? validateYemenMobile(phone) : null;
  const fullNameCheck = fullName.trim() ? validateFullName(fullName) : null;
  const registerEmailCheck = email.trim()
    ? validateRegistrationEmail(email)
    : null;
  const registerPasswordCheck = password ? validatePassword(password) : null;
  const completePhonePreview = normalizeYemenMobile(completePhone);
  const completePhoneCheck = completePhone.trim()
    ? validateYemenMobile(completePhone)
    : null;

  function clearAuthErrorFeedback() {
    setFeedback((prev) => (prev?.type === 'error' ? null : prev));
  }

  function clearProfileErrorFeedback() {
    setProfileFeedback((prev) => (prev?.type === 'error' ? null : prev));
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onLogin(email, password);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error });
      } else {
        setFeedback({ type: 'success', text: 'تم تسجيل الدخول بنجاح.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تسجيل الدخول حالياً.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const precheck = validateAccountRegistrationInput({
      fullName,
      phone,
      email,
      password,
    });
    if (!precheck.valid) {
      setFeedback({
        type: 'error',
        text: precheck.error ?? 'يرجى التحقق من صحة جميع الحقول المطلوبة.',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onRegister({
        fullName: precheck.normalized.fullName,
        email: precheck.normalized.email,
        phone: precheck.normalized.phone,
        password: precheck.normalized.password,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error });
      } else if (res.verificationEmailSent === false) {
        setResendCooldownSec(0);
        setFeedback({
          type: 'error',
          text: res.verificationEmailError
            ? `تم إنشاء الحساب بنجاح، لكن تعذر إرسال رابط التفعيل تلقائياً: ${res.verificationEmailError} اضغط «إعادة إرسال الرابط» الآن.`
            : 'تم إنشاء الحساب بنجاح، لكن تعذر إرسال رابط التفعيل تلقائياً. اضغط «إعادة إرسال الرابط» الآن.',
        });
      } else {
        setResendCooldownSec(Math.ceil(EMAIL_VERIFICATION_RESEND_COOLDOWN_MS / 1000));
        setFeedback({
          type: 'success',
          text: buildEmailVerificationSentMessage(email, {
            welcomeGiftDelivered: res.welcomeGiftDelivered,
          }),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إنشاء الحساب حالياً.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmedEmail = email.trim();
    const emailCheck = validateEmail(trimmedEmail);
    if (!emailCheck.valid) {
      setFeedback({
        type: 'error',
        text: emailCheck.error ?? 'صيغة البريد الإلكتروني غير صحيحة',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await onSendPasswordReset(trimmedEmail);
      setFeedback({
        type: 'success',
        text: buildPasswordResetSuccessMessage(trimmedEmail),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إرسال رابط استعادة كلمة المرور',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleClick() {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onGoogleLogin();
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error });
      } else if (res.needsProfileCompletion) {
        setFeedback({
          type: 'success',
          text: 'تم تسجيل الدخول بحساب Google — يرجى إكمال بياناتك الحقيقية لتفعيل الحساب.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteGoogleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!onCompleteGoogleProfile || profileBusy) return;
    const precheck = validateGoogleProfileCompletionInput({
      fullName: completeName,
      phone: completePhone,
      email: completeEmail || userEmail,
    });
    if (!precheck.valid) {
      setProfileFeedback({
        type: 'error',
        text: precheck.error ?? 'يرجى التحقق من صحة بيانات الحساب المدخلة.',
      });
      return;
    }
    setProfileBusy(true);
    setProfileFeedback(null);
    try {
      const res = await onCompleteGoogleProfile({
        fullName: precheck.normalized.fullName,
        email: precheck.normalized.email,
        phone: precheck.normalized.phone,
      });
      if (res.ok) {
        AndroidBridge.haptic('success');
        setProfileFeedback({
          type: 'success',
          text: res.welcomeGiftDelivered
            ? 'تم حفظ بياناتك الحقيقية وتفعيل الحساب بنجاح، وتم إرسال كود هديتك الترحيبية تلقائياً إلى رسائل الدعم.'
            : 'تم حفظ بياناتك الحقيقية وتفعيل الحساب بنجاح.',
        });
      } else {
        setProfileFeedback({ type: 'error', text: res.error });
      }
    } catch (err) {
      setProfileFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ بيانات الحساب.',
      });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleVerifyRefresh() {
    if (busy) return;
    setBusy(true);
    setVerifyAction('check');
    setFeedback(null);
    try {
      const verified = await onCheckVerification();
      setFeedback(
        verified
          ? { type: 'success', text: 'تم التحقق من البريد الإلكتروني وتفعيل الحساب بنجاح.' }
          : {
              type: 'error',
              text: 'لم يتم تأكيد البريد بعد. افتح الرابط المرسل لبريدك (وتأكد من مجلد Spam / Junk) ثم اضغط تحقق مجدداً.',
            }
      );
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر التحقق من حالة التفعيل.',
      });
    } finally {
      setVerifyAction(null);
      setBusy(false);
    }
  }

  async function handleResendEmail() {
    if (busy || resendCooldownSec > 0) return;
    setBusy(true);
    setVerifyAction('resend');
    setFeedback(null);
    try {
      const result = await onResendVerification();
      if (result && result.status === 'already_verified') {
        setResendCooldownSec(0);
        setFeedback({
          type: 'success',
          text: 'تم تفعيل بريدك الإلكتروني بالفعل! جاري فتح الحساب...',
        });
      } else {
        setResendCooldownSec(Math.ceil(EMAIL_VERIFICATION_RESEND_COOLDOWN_MS / 1000));
        setFeedback({
          type: 'success',
          text: buildEmailVerificationSentMessage(userEmail, { isResend: true }),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إعادة إرسال رابط التفعيل حالياً.',
      });
    } finally {
      setVerifyAction(null);
      setBusy(false);
    }
  }

  async function handleLogoutClick() {
    if (busy) return;
    setBusy(true);
    try {
      await onLogout();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تسجيل الخروج حالياً.',
      });
    } finally {
      setBusy(false);
    }
  }

  function applyStudioPreset(
    g = studioGradient,
    i = studioIcon,
    f = studioFrame
  ) {
    setStudioGradient(g);
    setStudioIcon(i);
    setStudioFrame(f);
    const encoded = serializeAvatarStudioPreset({
      gradientId: g,
      iconId: i,
      frameStyle: f,
      initials: extractNameInitials(editName || userProfile?.fullName || 'NT'),
    });
    setEditAvatarData(encoded);
  }

  async function handleAvatarFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileBusy(true);
    setProfileFeedback(null);
    try {
      const compressed = await compressAvatarFileToDataUrl(file);
      setEditAvatarData(compressed);
      setProfileFeedback({
        type: 'success',
        text: 'تم ضغط الصورة وتجهيزها — اضغط «حفظ التعديلات» لتثبيتها.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر معالجة الصورة',
      });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleSaveProfileForm(e: FormEvent) {
    e.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileFeedback(null);
    try {
      const res = await onUpdateProfile({
        fullName: editName,
        phone: editPhone,
        avatarData: editAvatarData,
      });
      if (res.ok) {
        AndroidBridge.haptic('success');
        setProfileFeedback({
          type: 'success',
          text: 'تم حفظ بيانات الحساب والصورة بنجاح.',
        });
        setEditPanelOpen(false);
      } else {
        setProfileFeedback({ type: 'error', text: res.error });
      }
    } catch (err) {
      setProfileFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ بيانات الحساب.',
      });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleSavePasswordForm(e: FormEvent) {
    e.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileFeedback(null);
    try {
      const res = await onChangePassword({
        currentPassword: currentPasswordInput,
        newPassword: newPasswordInput,
      });
      if (res.ok) {
        AndroidBridge.haptic('success');
        setCurrentPasswordInput('');
        setNewPasswordInput('');
        setPasswordPanelOpen(false);
        setProfileFeedback({
          type: 'success',
          text: 'تم تحديث كلمة السر بنجاح.',
        });
      } else {
        setProfileFeedback({ type: 'error', text: res.error });
      }
    } catch (err) {
      setProfileFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تحديث كلمة السر.',
      });
    } finally {
      setProfileBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="profile-auth-view">
      {authState !== 'verified' && onBackToVoucherEntry && (
        <div
          className={
            authState === 'unauthenticated' ? 'w-full max-w-[400px] mx-auto' : undefined
          }
        >
          <button
            type="button"
            data-testid="guest-back-to-voucher-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onBackToVoucherEntry();
            }}
            className="w-full min-h-[44px] px-4 rounded-2xl nn-btn-secondary flex items-center justify-center gap-2 text-xs font-extrabold text-purple-700 dark:text-[#C084FC] cursor-pointer"
          >
            <ArrowRight className="w-4 h-4 shrink-0" />
            <span>العودة إلى صفحة إدخال الكرت</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* TOP: ACCOUNT CARD + AVATAR + EDIT PROFILE & PASSWORD FORMS         */}
      {/* ================================================================= */}
      {authState !== 'unauthenticated' && (
      <section className="relative rounded-[26px] hud-glass-panel nn-membership-card p-4 sm:p-5 space-y-3.5 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/70 dark:border-white/[0.06]">
          <span className="text-[11px] font-extrabold text-amber-800 dark:text-[#D4B274]">
            {isAdmin ? 'الإدارة العليا · نيترو' : 'عضوية نيترو الخاصة'}
          </span>
          <span
            className={`text-[10.5px] font-extrabold whitespace-nowrap shrink-0 ${
              authState === 'verified'
                ? 'text-emerald-700 dark:text-emerald-300'
                : authState === 'unverified'
                ? 'text-amber-700 dark:text-[#E5C88F]'
                : 'text-slate-500 dark:text-[#9CA8C7]'
            }`}
          >
            {authState === 'verified'
              ? 'حساب موثق'
              : authState === 'unverified'
              ? 'بانتظار التفعيل'
              : authState === 'loading'
              ? 'جاري التحميل...'
              : 'غير مسجل'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AccountAvatarBadge
              avatarData={editPanelOpen ? editAvatarData : userProfile?.avatarData}
              fullName={resolvedOwnerName}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA] leading-snug">
                  {resolvedOwnerName || 'مشترك نيترو'}
                </h2>
                {isAdmin && (
                  <span
                    data-testid="mt-admin-badge"
                    className="px-2 py-0.5 rounded-lg bg-amber-500/14 dark:bg-[#D4B274]/16 border border-amber-500/40 dark:border-[#D4B274]/45 text-[10px] font-black text-amber-800 dark:text-[#E8CFA0]"
                  >
                    {resolvedOwnerName === 'MT' ? 'MT · الإدارة العليا' : 'الإدارة العليا'}
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-[#9AA5BC] leading-relaxed truncate">
                {userEmail || 'سجل الدخول لحفظ ملفك واستلام الردود والهدايا'}
              </p>
              {userProfile?.phone && (
                <p
                  dir="ltr"
                  className="text-[11px] font-mono font-bold text-purple-700 dark:text-[#C084FC] tabular-nums text-right"
                >
                  {userProfile.phone}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Account Actions: Edit Profile + Avatar Studio & Change Password (verified complete accounts only) */}
        {canManageAccountDetails && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="toggle-edit-profile-btn"
              onClick={() => {
                setPasswordPanelOpen(false);
                setProfileFeedback(null);
                setEditPanelOpen((v) => !v);
              }}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                editPanelOpen
                  ? 'bg-purple-500/14 dark:bg-[#C084FC]/14 border-purple-500/50 dark:border-[#C084FC]/50 text-purple-700 dark:text-[#C084FC]'
                  : 'nn-btn-secondary text-slate-800 dark:text-[#D9E0EC]'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>تعديل الحساب والصورة</span>
            </button>

            <button
              type="button"
              data-testid="toggle-change-password-btn"
              onClick={() => {
                setEditPanelOpen(false);
                setProfileFeedback(null);
                setPasswordPanelOpen((v) => !v);
              }}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                passwordPanelOpen
                  ? 'bg-amber-500/16 dark:bg-[#D4B274]/16 border-amber-500/45 dark:border-[#D4B274]/50 text-amber-900 dark:text-[#E8CFA0]'
                  : 'nn-btn-secondary text-slate-800 dark:text-[#D9E0EC]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>تغيير كلمة السر</span>
            </button>
          </div>
        )}

        {/* Expandable Edit Name / Phone / Hybrid Avatar Studio */}
        {canManageAccountDetails && editPanelOpen && (
          <form
            onSubmit={handleSaveProfileForm}
            className="rounded-2xl nn-surface-midnight border-purple-500/30 dark:border-[#C084FC]/25 p-3.5 space-y-3"
            data-testid="profile-edit-form"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5" />
                <span>تعديل الاسم والهاتف واستوديو الصورة</span>
              </span>
              <input
                ref={avatarFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleAvatarFileSelected(e)}
              />
              <button
                type="button"
                onClick={() => avatarFileRef.current?.click()}
                className="h-8 px-2.5 rounded-lg nn-header-chip text-[10.5px] font-extrabold text-amber-800 dark:text-[#E8CFA0] inline-flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>رفع صورة مضغوطة</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9AA5BC]">
                  اسم المستخدم
                </span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-label="تعديل اسم المستخدم"
                  className="w-full min-h-[42px] rounded-xl nn-input-shell px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9AA5BC]">
                  رقم الهاتف (77xxxxxxx)
                </span>
                <input
                  type="tel"
                  dir="ltr"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  aria-label="تعديل رقم الهاتف"
                  className="w-full min-h-[42px] rounded-xl nn-input-shell px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                />
              </label>
            </div>

            {/* Avatar Studio Gradient & Icon Picker */}
            <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 border border-slate-200/85 dark:border-white/[0.08] p-3 space-y-2.5">
              <div className="text-[10.5px] font-bold text-purple-700 dark:text-[#D8B4FE]">
                استوديو الصور الرمزية NITRO
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_GRADIENTS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => applyStudioPreset(g.id, studioIcon, studioFrame)}
                    title={g.labelAr}
                    className={`w-7 h-7 rounded-lg cursor-pointer border transition-transform ${
                      studioGradient === g.id
                        ? 'scale-110 border-slate-900 dark:border-white ring-2 ring-purple-500 dark:ring-[#C084FC]'
                        : 'border-slate-300/60 dark:border-white/20'
                    }`}
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${g.fromHex}, ${g.toHex})`,
                    }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {AVATAR_ICON_OPTIONS.map((ic) => (
                  <button
                    key={ic.id}
                    type="button"
                    onClick={() => applyStudioPreset(studioGradient, ic.id, studioFrame)}
                    className={`h-7 px-2 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                      studioIcon === ic.id
                        ? 'bg-purple-500/18 dark:bg-[#C084FC]/20 border-purple-500/55 dark:border-[#C084FC]/60 text-purple-800 dark:text-white'
                        : 'bg-white/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
                    }`}
                  >
                    {ic.labelAr}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={profileBusy}
                data-testid="save-profile-edit-btn"
                className="min-h-[42px] px-4 rounded-xl nn-btn-primary text-xs font-black cursor-pointer"
              >
                {profileBusy ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
              <button
                type="button"
                onClick={() => setEditPanelOpen(false)}
                className="min-h-[42px] px-3 rounded-xl nn-btn-secondary text-xs font-bold text-slate-600 dark:text-[#9AA5BC] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        {/* Expandable Change Password Form */}
        {canManageAccountDetails && passwordPanelOpen && (
          <form
            onSubmit={handleSavePasswordForm}
            className="rounded-2xl nn-surface-midnight border-amber-500/30 dark:border-[#D4B274]/30 p-3.5 space-y-2.5"
            data-testid="change-password-form"
          >
            <div className="text-xs font-black text-amber-800 dark:text-[#E8CFA0]">
              تحديث كلمة السر (يتطلب كلمة السر الحالية)
            </div>
            <input
              type="password"
              dir="ltr"
              value={currentPasswordInput}
              onChange={(e) => setCurrentPasswordInput(e.target.value)}
              placeholder="كلمة السر الحالية"
              aria-label="كلمة السر الحالية"
              className="w-full min-h-[42px] rounded-xl nn-input-shell px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <input
              type="password"
              dir="ltr"
              value={newPasswordInput}
              onChange={(e) => setNewPasswordInput(e.target.value)}
              placeholder="كلمة السر الجديدة (6 أحرف فأكثر)"
              aria-label="كلمة السر الجديدة"
              className="w-full min-h-[42px] rounded-xl nn-input-shell px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={profileBusy}
                data-testid="submit-change-password-btn"
                className="min-h-[42px] px-4 rounded-xl nn-btn-primary text-xs font-black cursor-pointer"
              >
                {profileBusy ? 'جاري التحديث...' : 'تغيير كلمة السر'}
              </button>
              <button
                type="button"
                onClick={() => setPasswordPanelOpen(false)}
                className="min-h-[42px] px-3 rounded-xl nn-btn-secondary text-xs font-bold text-slate-600 dark:text-[#9AA5BC] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        {profileFeedback && (
          <div
            role="status"
            className={`rounded-xl p-3 text-xs font-bold border ${
              profileFeedback.type === 'error'
                ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {profileFeedback.text}
          </div>
        )}

        {authState === 'verified' &&
          !isAdmin &&
          needsProfileCompletion &&
          onCompleteGoogleProfile && (
            <form
              onSubmit={handleCompleteGoogleProfileSubmit}
              data-testid="google-profile-completion-card"
              className="rounded-2xl nn-surface-midnight border-amber-500/40 dark:border-[#D4B274]/40 p-4 space-y-3"
              noValidate
            >
              <div className="space-y-1">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  إكمال بيانات التسجيل الحقيقية
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9AA5BC] leading-relaxed">
                  يرجى إدخال اسمك الكامل ورقم هاتفك (يمن موبايل 77xxxxxxx) وبريدك الإلكتروني الحقيقي لإتمام التسجيل.
                </p>
              </div>

              <div className="rounded-xl nn-input-shell flex items-center px-3">
                <User className="w-4 h-4 text-amber-600 dark:text-[#D4B274] shrink-0" />
                <input
                  type="text"
                  value={completeName}
                  onChange={(e) => {
                    setCompleteName(e.target.value);
                    clearProfileErrorFeedback();
                  }}
                  placeholder="الاسم الكامل الحقيقي"
                  aria-label="الاسم الكامل لإكمال الحساب"
                  className="w-full min-h-[44px] bg-transparent px-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="rounded-xl nn-input-shell flex items-center px-3">
                  <Phone className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
                  <input
                    type="tel"
                    dir="ltr"
                    value={completePhone}
                    onChange={(e) => {
                      setCompletePhone(e.target.value);
                      clearProfileErrorFeedback();
                    }}
                    placeholder="رقم يمن موبايل (77xxxxxxx)"
                    aria-label="رقم الهاتف لإكمال الحساب"
                    className="w-full min-h-[44px] bg-transparent px-2.5 text-xs font-mono placeholder:font-sans font-bold text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
                {completePhoneCheck && (
                  <p
                    className={`px-1 text-[11px] font-bold flex items-start gap-1.5 leading-relaxed ${
                      completePhoneCheck.valid
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {completePhoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>صيغة صحيحة: {completePhonePreview}</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{completePhoneCheck.error}</span>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="rounded-xl nn-input-shell flex items-center px-3">
                <Mail className="w-4 h-4 text-amber-600 dark:text-[#D4B274] shrink-0" />
                <input
                  type="email"
                  dir="ltr"
                  value={completeEmail}
                  onChange={(e) => {
                    setCompleteEmail(e.target.value);
                    clearProfileErrorFeedback();
                  }}
                  placeholder="البريد الإلكتروني الحقيقي"
                  aria-label="البريد الإلكتروني لإكمال الحساب"
                  className="w-full min-h-[44px] bg-transparent px-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={profileBusy}
                data-testid="submit-complete-google-profile-btn"
                className="w-full min-h-[46px] rounded-xl nn-btn-primary text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {profileBusy ? 'جاري التحقق والحفظ...' : 'حفظ البيانات وإكمال التسجيل'}
              </button>
            </form>
          )}

        {authState === 'unverified' && (
          <div
            data-testid="email-verification-card"
            className="rounded-2xl nn-surface-midnight border-amber-500/40 dark:border-[#D4B274]/40 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <MailCheck className="w-5 h-5 text-amber-700 dark:text-[#D4B274] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  تأكيد البريد الإلكتروني مطلوب
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  أرسلنا رابط التفعيل إلى{' '}
                  <span dir="ltr" className="font-mono font-bold break-all">
                    {userEmail}
                  </span>
                  . افتح الرابط ثم عد إلى التطبيق ليتم تفعيل الحساب تلقائياً أو اضغط «تحقق من التفعيل».
                </p>
                <p className="text-[11px] text-amber-800/90 dark:text-[#E5C88F]/85 leading-relaxed">
                  ملاحظة: إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، يرجى فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk).
                </p>
              </div>
            </div>

            {feedback && (
              <div
                role="alert"
                data-testid="email-verification-feedback"
                className={`rounded-xl p-3 text-xs font-bold border leading-relaxed ${
                  feedback.type === 'error'
                    ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                data-testid="verify-email-refresh-btn"
                onClick={() => void handleVerifyRefresh()}
                className="min-h-[42px] rounded-xl nn-btn-primary text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 ${verifyAction === 'check' ? 'animate-spin' : ''}`}
                />
                <span>
                  {verifyAction === 'check' ? 'جاري التحقق...' : 'تحقق من التفعيل'}
                </span>
              </button>
              <button
                type="button"
                disabled={busy || resendCooldownSec > 0}
                data-testid="resend-verification-email-btn"
                onClick={() => void handleResendEmail()}
                className="min-h-[42px] rounded-xl nn-btn-secondary text-xs font-bold text-amber-700 dark:text-[#E8CFA0] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Mail className="w-4 h-4 shrink-0" />
                <span>
                  {verifyAction === 'resend'
                    ? 'جاري الإرسال...'
                    : resendCooldownSec > 0
                    ? `إعادة الإرسال بعد ${resendCooldownSec}ث`
                    : 'إعادة إرسال الرابط'}
                </span>
              </button>
            </div>
          </div>
        )}

        {authState !== 'loading' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogoutClick()}
            className="w-full min-h-[42px] rounded-xl hud-cta-danger text-rose-700 dark:text-rose-200 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <LogOut className="w-4 h-4" />
            <span>{busy ? 'جاري تسجيل الخروج...' : 'تسجيل الخروج من الحساب'}</span>
          </button>
        )}
      </section>
      )}

      {/* Sign In / Sign Up Forms when unauthenticated */}
      {authState === 'unauthenticated' && (
        <section
          data-testid="auth-login-card"
          className="relative w-full max-w-[400px] mx-auto rounded-[32px] hud-glass-panel nn-surface-floating px-6 py-8 sm:px-8 sm:py-9 space-y-6 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-hairline-top-gold" />
          <div className="space-y-1.5 text-center">
            <span className="text-[11px] font-extrabold text-amber-800 dark:text-[#D4B274] block">
              حساب نيترو الخاص
            </span>
            <h2 className="text-[26px] sm:text-[30px] font-black tracking-tight text-center leading-tight text-slate-900 dark:text-[#F4F6FA]">
              {mode === 'login'
                ? 'تسجيل الدخول'
                : mode === 'register'
                ? 'إنشاء حساب'
                : 'استعادة كلمة المرور'}
            </h2>
          </div>

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
              <div className="space-y-3.5">
                <div className="rounded-[18px] nn-input-shell flex items-center">
                  <input
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="البريد الإلكتروني"
                    aria-label="البريد الإلكتروني"
                    className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                  />
                </div>

                <div className="space-y-2">
                  <div className="rounded-[18px] nn-input-shell flex items-center pl-2">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="كلمة المرور"
                      aria-label="كلمة المرور"
                      className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={
                        showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                      }
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-[#9AA5BC] hover:text-purple-700 dark:hover:text-[#C084FC] cursor-pointer shrink-0"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="px-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setFeedback(null);
                      }}
                      className="text-xs font-bold text-purple-700 dark:text-[#C084FC] hover:underline cursor-pointer"
                    >
                      نسيت كلمة المرور؟
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[54px] rounded-[18px] nn-btn-primary text-sm sm:text-[15px] font-black flex items-center justify-center cursor-pointer disabled:opacity-60"
              >
                <span>{busy ? 'جاري الدخول...' : 'تسجيل الدخول'}</span>
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4" noValidate>
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <div className="rounded-[18px] nn-input-shell flex items-center">
                    <input
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        clearAuthErrorFeedback();
                      }}
                      placeholder="الاسم الكامل"
                      aria-label="الاسم الكامل"
                      className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none"
                    />
                  </div>
                  {fullNameCheck && !fullNameCheck.valid && (
                    <p className="px-2 text-[11px] font-bold flex items-start gap-1.5 leading-relaxed text-rose-600 dark:text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{fullNameCheck.error}</span>
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="rounded-[18px] nn-input-shell flex items-center">
                    <input
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        clearAuthErrorFeedback();
                      }}
                      placeholder="رقم يمن موبايل (77xxxxxxx)"
                      aria-label="رقم يمن موبايل"
                      className="w-full min-h-[52px] bg-transparent px-5 text-sm font-mono placeholder:font-sans font-bold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                    />
                  </div>
                  {phoneCheck && (
                    <p
                      className={`px-2 text-[11px] font-bold flex items-start gap-1.5 leading-relaxed ${
                        phoneCheck.valid
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {phoneCheck.valid ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>صيغة صحيحة: {phonePreview}</span>
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{phoneCheck.error}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="rounded-[18px] nn-input-shell flex items-center">
                    <input
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearAuthErrorFeedback();
                      }}
                      placeholder="البريد الإلكتروني"
                      aria-label="البريد الإلكتروني للتسجيل"
                      className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                    />
                  </div>
                  {registerEmailCheck && !registerEmailCheck.valid && (
                    <p className="px-2 text-[11px] font-bold flex items-start gap-1.5 leading-relaxed text-rose-600 dark:text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{registerEmailCheck.error}</span>
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="rounded-[18px] nn-input-shell flex items-center pl-2">
                    <input
                      type={showRegisterPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearAuthErrorFeedback();
                      }}
                      placeholder="كلمة المرور (6 أحرف فأكثر)"
                      aria-label="كلمة المرور للتسجيل"
                      className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegisterPassword((prev) => !prev)}
                      aria-label={
                        showRegisterPassword
                          ? 'إخفاء كلمة المرور'
                          : 'إظهار كلمة المرور'
                      }
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-[#9AA5BC] hover:text-purple-700 dark:hover:text-[#C084FC] cursor-pointer shrink-0"
                    >
                      {showRegisterPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {registerPasswordCheck && !registerPasswordCheck.valid && (
                    <p className="px-2 text-[11px] font-bold flex items-start gap-1.5 leading-relaxed text-rose-600 dark:text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{registerPasswordCheck.error}</span>
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[54px] rounded-[18px] nn-btn-primary text-sm sm:text-[15px] font-black flex items-center justify-center cursor-pointer disabled:opacity-60"
              >
                <span>{busy ? 'جاري التحقق والإنشاء...' : 'إنشاء حساب والتحقق'}</span>
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4" noValidate>
              <div className="rounded-[18px] nn-input-shell flex items-center">
                <input
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="أدخل بريدك المسجل"
                  aria-label="البريد الإلكتروني للاستعادة"
                  className="w-full min-h-[52px] bg-transparent px-5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#7E8AA4] focus:outline-none text-right"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[54px] rounded-[18px] nn-btn-primary text-sm sm:text-[15px] font-black flex items-center justify-center cursor-pointer disabled:opacity-60"
              >
                <span>{busy ? 'جاري الإرسال...' : 'إرسال رابط استعادة كلمة المرور'}</span>
              </button>

              <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC] leading-relaxed text-center px-1">
                سيتم إرسال رابط إعادة التعيين مباشرة إلى بريدك الإلكتروني عبر Firebase؛ تأكد من فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk) إذا لم يظهر في صندوق الوارد. إذا سجّلت مسبقاً عبر حساب Google يمكنك الدخول مباشرة بزر Google دون الحاجة لكلمة مرور.
              </p>
            </form>
          )}

          {feedback && (
            <div
              role="alert"
              className={`rounded-2xl p-3 text-xs font-bold border text-center ${
                feedback.type === 'error'
                  ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div className="space-y-3.5 pt-1">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="h-px flex-1 bg-slate-200 dark:bg-white/[0.10]" />
                <p className="text-xs font-bold text-slate-500 dark:text-[#9AA5BC] whitespace-nowrap">
                  أو
                </p>
                <span aria-hidden="true" className="h-px flex-1 bg-slate-200 dark:bg-white/[0.10]" />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleClick()}
                aria-label="الدخول السريع بحساب Google"
                title="الدخول السريع بحساب Google"
                className="w-full min-h-[48px] px-4 rounded-[18px] bg-white hover:bg-slate-50 dark:bg-white/[0.06] dark:hover:bg-white/[0.11] border border-slate-300/85 dark:border-white/[0.14] text-slate-900 dark:text-[#F4F6FA] text-sm font-extrabold inline-flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer disabled:opacity-55"
              >
                <svg
                  className="w-5 h-5 shrink-0"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>المتابعة عبر Google</span>
              </button>
            </div>
          )}

          <div className="pt-1 text-center">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setFeedback(null);
                }}
                className="text-xs font-bold text-purple-700 dark:text-[#C084FC] hover:underline cursor-pointer"
              >
                ليس لديك حساب؟ إنشاء حساب جديد
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setFeedback(null);
                }}
                className="text-xs font-bold text-purple-700 dark:text-[#C084FC] hover:underline cursor-pointer"
              >
                لديك حساب بالفعل؟ تسجيل الدخول
              </button>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* CUSTOMER GIFT BOX («الهدايا») CARD (Verified Subscribers Only)    */}
      {/* ================================================================= */}
      {authState === 'verified' && !isAdmin && onOpenGiftBox && (
        <section
          data-testid="profile-gift-box-card"
          className="relative rounded-[22px] hud-glass-panel nn-membership-card p-4 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-hairline-top-gold" />
          <button
            type="button"
            data-testid="profile-open-gift-box-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenGiftBox();
            }}
            className="w-full flex items-center justify-between gap-3 text-right cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B274] rounded-xl"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/12 dark:bg-[#D4B274]/14 border border-amber-500/40 dark:border-[#D4B274]/40 flex items-center justify-center text-amber-700 dark:text-[#E8CFA0] shrink-0">
                <Gift className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black text-slate-900 dark:text-[#F4F6FA]">
                  الهدايا
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC] leading-relaxed truncate">
                  صندوق الهدايا المحفوظة وأكواد الجوائز الخاصة بحسابك
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                data-testid="profile-gift-box-counter"
                className={`min-w-[32px] h-8 px-2.5 rounded-xl border font-mono text-xs font-black flex items-center justify-center tabular-nums ${
                  visibleGiftsCount > 0
                    ? 'bg-amber-500/16 dark:bg-[#D4B274]/18 border-amber-500/40 dark:border-[#D4B274]/45 text-amber-800 dark:text-[#E8CFA0]'
                    : 'bg-slate-100 dark:bg-white/[0.06] border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'
                }`}
              >
                {visibleGiftsCount}
              </span>
              <span className="px-2.5 py-1.5 rounded-xl nn-btn-gold text-[11px] font-extrabold">
                فتح
              </span>
            </div>
          </button>
        </section>
      )}

      {/* ================================================================= */}
      {/* STANDALONE MT SUPER ADMIN CARD — Strictly Separate & MT-Only      */}
      {/* ================================================================= */}
      {authState === 'verified' && isAdmin && (
        <section
          data-testid="profile-admin-hub-card"
          className="relative rounded-[22px] hud-glass-panel nn-admin-canopy p-4 space-y-2.5 overflow-hidden"
        >
          <span aria-hidden="true" className="nn-hairline-top-gold" />
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/14 dark:bg-[#D4B274]/16 border border-amber-500/40 dark:border-[#D4B274]/45 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-[#E8CFA0]" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA]">
                الإدارة العليا MT
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC] leading-relaxed">
                للوصول إلى إدارة العملاء، الفائزين، الجوائز، الدعم، الإعلانات، والقاعدة استخدم القائمة السفلية الأفقية.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* ACTIVE VOUCHER LOGOUT (Subscribers when voucher is connected)     */}
      {/* ================================================================= */}
      {authState === 'verified' && !isAdmin && isVoucherLoggedIn && onVoucherLogout && (
        <section className="rounded-[22px] hud-glass-panel nn-surface-smoked p-4 overflow-hidden">
          <button
            type="button"
            data-testid="profile-voucher-logout-btn"
            onClick={() => {
              AndroidBridge.haptic('medium');
              onVoucherLogout();
            }}
            className="w-full min-h-[48px] px-4 rounded-xl hud-cta-danger text-rose-700 dark:text-rose-200 text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <WifiOff className="w-4 h-4" />
            <span>تسجيل الخروج من الكرت ({activeVoucherCode || 'نشط'})</span>
          </button>
        </section>
      )}
    </div>
  );
}
