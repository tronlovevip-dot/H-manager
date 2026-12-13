import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Edit3,
  Gift,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  Palette,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import type {
  AuthSessionState,
  ClientSyncReport,
  UserMyPrizeRecord,
  UserProfile,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { getSyncLifecycleMeta } from '../../utils/hybridSyncLogic';
import { countVisibleCustomerGifts } from '../../utils/nitroGiftBoxLogic';
import {
  buildPasswordResetSuccessMessage,
  normalizeYemenMobile,
  validateEmail,
  validateYemenMobile,
} from '../../utils/nitroFeaturesLogic';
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

type AuthFormMode = 'login' | 'register' | 'forgot';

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
    | { ok: true; uid: string; welcomeGiftDelivered?: boolean }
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
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onCheckVerification: () => Promise<boolean>;
  onResendVerification: () => Promise<void>;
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
  clientSyncReport?: ClientSyncReport | null;
  onTriggerClientSync?: () => Promise<void> | void;
  isClientSyncing?: boolean;
  savedGifts?: UserMyPrizeRecord[];
  onOpenGiftBox?: () => void;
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
  clientSyncReport = null,
  onTriggerClientSync,
  isClientSyncing = false,
  savedGifts = [],
  onOpenGiftBox,
}: ProfileAuthViewProps) {
  const visibleGiftsCount = countVisibleCustomerGifts(
    savedGifts,
    userProfile?.uid || undefined
  );
  const [mode, setMode] = useState<AuthFormMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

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
    if (!userProfile) return;
    setEditName(userProfile.fullName);
    setEditPhone(userProfile.phone);
    setEditAvatarData(userProfile.avatarData ?? '');
    setCompleteName((prev) => prev || userProfile.fullName || '');
    setCompletePhone((prev) => prev || userProfile.phone || '');
    const parsed = parseAvatarData(userProfile.avatarData);
    if (parsed.kind === 'studio') {
      setStudioGradient(parsed.preset.gradientId);
      setStudioIcon(parsed.preset.iconId);
      setStudioFrame(parsed.preset.frameStyle);
    }
  }, [userProfile, userEmail]);

  const phonePreview = normalizeYemenMobile(phone);
  const phoneCheck = phone.trim() ? validateYemenMobile(phone) : null;

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await onLogin(email, password);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error });
    } else {
      setFeedback({ type: 'success', text: 'تم تسجيل الدخول بنجاح.' });
    }
  }

  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await onRegister({
      fullName,
      email,
      phone,
      password,
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error });
    } else {
      setFeedback({
        type: 'success',
        text: res.welcomeGiftDelivered
          ? 'تم إنشاء الحساب وإرسال رابط التفعيل إلى بريدك الإلكتروني، كما تم إرسال كود هدية ترحيبية تلقائياً إلى رسائل الدعم.'
          : 'تم إنشاء الحساب وإرسال رابط التفعيل إلى بريدك الإلكتروني.',
      });
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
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
    setBusy(true);
    setFeedback(null);
    const res = await onGoogleLogin();
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error });
    } else if (res.needsProfileCompletion) {
      setFeedback({
        type: 'success',
        text: 'تم تسجيل الدخول بحساب Google — يرجى إكمال بياناتك الحقيقية لتفعيل الحساب.',
      });
    }
  }

  async function handleCompleteGoogleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!onCompleteGoogleProfile) return;
    setProfileBusy(true);
    setProfileFeedback(null);
    const res = await onCompleteGoogleProfile({
      fullName: completeName,
      email: completeEmail || userEmail,
      phone: completePhone,
    });
    setProfileBusy(false);
    if (res.ok) {
      AndroidBridge.haptic('success');
      setProfileFeedback({
        type: 'success',
        text: 'تم حفظ بياناتك الحقيقية وتفعيل الحساب بنجاح.',
      });
    } else {
      setProfileFeedback({ type: 'error', text: res.error });
    }
  }

  async function handleVerifyRefresh() {
    setBusy(true);
    setFeedback(null);
    try {
      const verified = await onCheckVerification();
      setFeedback(
        verified
          ? { type: 'success', text: 'تم التحقق من البريد الإلكتروني بنجاح.' }
          : { type: 'error', text: 'لم يتم تأكيد البريد بعد. افتح الرابط المرسل لبريدك.' }
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResendEmail() {
    setBusy(true);
    setFeedback(null);
    try {
      await onResendVerification();
      setFeedback({
        type: 'success',
        text: 'تم إعادة إرسال رابط التفعيل إلى بريدك الإلكتروني.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إعادة الإرسال',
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
    setProfileBusy(true);
    setProfileFeedback(null);
    const res = await onUpdateProfile({
      fullName: editName,
      phone: editPhone,
      avatarData: editAvatarData,
    });
    setProfileBusy(false);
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
  }

  async function handleSavePasswordForm(e: FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    setProfileFeedback(null);
    const res = await onChangePassword({
      currentPassword: currentPasswordInput,
      newPassword: newPasswordInput,
    });
    setProfileBusy(false);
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
  }

  return (
    <div className="space-y-4" data-testid="profile-auth-view">
      {authState !== 'verified' && onBackToVoucherEntry && (
        <button
          type="button"
          data-testid="guest-back-to-voucher-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            onBackToVoucherEntry();
          }}
          className="w-full min-h-[44px] px-4 rounded-2xl hud-action-tile flex items-center justify-center gap-2 text-xs font-extrabold text-sky-700 dark:text-[#00E5FF] cursor-pointer"
        >
          <ArrowRight className="w-4 h-4 shrink-0" />
          <span>العودة إلى صفحة إدخال الكرت</span>
        </button>
      )}

      {/* ================================================================= */}
      {/* TOP: ACCOUNT CARD + AVATAR + EDIT PROFILE & PASSWORD FORMS         */}
      {/* ================================================================= */}
      <section className="rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-3.5 overflow-hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AccountAvatarBadge
              avatarData={editPanelOpen ? editAvatarData : userProfile?.avatarData}
              fullName={userProfile?.fullName || (isAdmin ? 'MT' : '')}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug">
                  {isAdmin
                    ? 'MT'
                    : userProfile?.fullName ||
                      (authState === 'unauthenticated'
                        ? 'حساب المشترك'
                        : 'مشترك نيترو')}
                </h2>
                {isAdmin && (
                  <span
                    data-testid="mt-admin-badge"
                    className="px-2 py-0.5 rounded-lg bg-violet-600/14 dark:bg-[#8B5CF6]/25 border border-violet-500/45 dark:border-[#C084FC]/60 text-[10px] font-black text-violet-800 dark:text-[#E9D5FF]"
                  >
                    MT · الإدارة العليا
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed truncate">
                {userEmail || 'سجل الدخول لحفظ ملفك واستلام الردود والهدايا'}
              </p>
              {userProfile?.phone && (
                <p
                  dir="ltr"
                  className="text-[11px] font-mono font-bold text-blue-700 dark:text-[#93C5FD] tabular-nums text-right"
                >
                  {userProfile.phone}
                </p>
              )}
            </div>
          </div>

          <span
            className={`text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
              authState === 'verified'
                ? 'text-emerald-700 dark:text-emerald-300'
                : authState === 'unverified'
                ? 'text-violet-700 dark:text-[#C4B5FD]'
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

        {/* Account Actions: Edit Profile + Avatar Studio & Change Password */}
        {authState !== 'unauthenticated' && authState !== 'loading' && (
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
                  ? 'bg-sky-500/14 dark:bg-[#00E5FF]/16 border-sky-500/50 dark:border-[#00E5FF]/55 text-sky-700 dark:text-[#00E5FF]'
                  : 'hud-action-tile text-violet-700 dark:text-[#E9D5FF]'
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
                  ? 'bg-violet-600/18 dark:bg-[#8B5CF6]/25 border-violet-500/55 dark:border-[#C084FC]/60 text-violet-900 dark:text-white'
                  : 'hud-action-tile hud-action-tile-blue text-blue-700 dark:text-[#93C5FD]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>تغيير كلمة السر</span>
            </button>
          </div>
        )}

        {/* Expandable Edit Name / Phone / Hybrid Avatar Studio */}
        {editPanelOpen && authState !== 'unauthenticated' && (
          <form
            onSubmit={handleSaveProfileForm}
            className="rounded-2xl hud-subpanel border-sky-500/35 dark:border-[#00E5FF]/35 p-3.5 space-y-3"
            data-testid="profile-edit-form"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1.5">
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
                className="h-8 px-2.5 rounded-lg bg-violet-600/14 dark:bg-[#8B5CF6]/25 border border-violet-500/45 dark:border-[#C084FC]/50 text-[10.5px] font-extrabold text-violet-800 dark:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>رفع صورة مضغوطة</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  اسم المستخدم
                </span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-label="تعديل اسم المستخدم"
                  className="w-full min-h-[42px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                  رقم الهاتف (77xxxxxxx)
                </span>
                <input
                  type="tel"
                  dir="ltr"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  aria-label="تعديل رقم الهاتف"
                  className="w-full min-h-[42px] rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                />
              </label>
            </div>

            {/* Avatar Studio Gradient & Icon Picker */}
            <div className="rounded-xl bg-slate-100/90 dark:bg-black/25 border border-slate-200/85 dark:border-white/[0.08] p-3 space-y-2.5">
              <div className="text-[10.5px] font-bold text-violet-700 dark:text-[#C4B5FD]">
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
                        ? 'scale-110 border-slate-900 dark:border-white ring-2 ring-sky-500 dark:ring-[#00E5FF]'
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
                        ? 'bg-sky-500/18 dark:bg-[#00E5FF]/20 border-sky-500/55 dark:border-[#00E5FF]/60 text-sky-800 dark:text-white'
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
                className="min-h-[42px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer"
              >
                {profileBusy ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
              <button
                type="button"
                onClick={() => setEditPanelOpen(false)}
                className="min-h-[42px] px-3 rounded-xl hud-action-tile text-xs font-bold text-slate-600 dark:text-[#9CA8C7] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        {/* Expandable Change Password Form */}
        {passwordPanelOpen && authState !== 'unauthenticated' && (
          <form
            onSubmit={handleSavePasswordForm}
            className="rounded-2xl hud-subpanel border-violet-500/35 dark:border-[#C084FC]/40 p-3.5 space-y-2.5"
            data-testid="change-password-form"
          >
            <div className="text-xs font-black text-violet-700 dark:text-[#E9D5FF]">
              تحديث كلمة السر (يتطلب كلمة السر الحالية)
            </div>
            <input
              type="password"
              dir="ltr"
              value={currentPasswordInput}
              onChange={(e) => setCurrentPasswordInput(e.target.value)}
              placeholder="كلمة السر الحالية"
              aria-label="كلمة السر الحالية"
              className="w-full min-h-[42px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <input
              type="password"
              dir="ltr"
              value={newPasswordInput}
              onChange={(e) => setNewPasswordInput(e.target.value)}
              placeholder="كلمة السر الجديدة (6 أحرف فأكثر)"
              aria-label="كلمة السر الجديدة"
              className="w-full min-h-[42px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={profileBusy}
                data-testid="submit-change-password-btn"
                className="min-h-[42px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer"
              >
                {profileBusy ? 'جاري التحديث...' : 'تغيير كلمة السر'}
              </button>
              <button
                type="button"
                onClick={() => setPasswordPanelOpen(false)}
                className="min-h-[42px] px-3 rounded-xl hud-action-tile text-xs font-bold text-slate-600 dark:text-[#9CA8C7] cursor-pointer"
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
              className="rounded-2xl hud-subpanel border-amber-500/45 dark:border-amber-400/50 p-4 space-y-3"
              noValidate
            >
              <div className="space-y-1">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  إكمال بيانات التسجيل الحقيقية
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                  يرجى إدخال اسمك الكامل ورقم هاتفك (يمن موبايل 77xxxxxxx) وبريدك الإلكتروني الحقيقي لإتمام التسجيل.
                </p>
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <User className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="text"
                  value={completeName}
                  onChange={(e) => setCompleteName(e.target.value)}
                  placeholder="الاسم الكامل الحقيقي"
                  aria-label="الاسم الكامل لإكمال الحساب"
                  className="w-full min-h-[44px] bg-transparent px-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Phone className="w-4 h-4 text-blue-600 dark:text-[#93C5FD] shrink-0" />
                <input
                  type="tel"
                  dir="ltr"
                  value={completePhone}
                  onChange={(e) => setCompletePhone(e.target.value)}
                  placeholder="رقم يمن موبايل (77xxxxxxx)"
                  aria-label="رقم الهاتف لإكمال الحساب"
                  className="w-full min-h-[44px] bg-transparent px-2.5 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Mail className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="email"
                  dir="ltr"
                  value={completeEmail}
                  onChange={(e) => setCompleteEmail(e.target.value)}
                  placeholder="البريد الإلكتروني الحقيقي"
                  aria-label="البريد الإلكتروني لإكمال الحساب"
                  className="w-full min-h-[44px] bg-transparent px-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={profileBusy}
                data-testid="submit-complete-google-profile-btn"
                className="w-full min-h-[46px] rounded-xl hud-cta-primary text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {profileBusy ? 'جاري التحقق والحفظ...' : 'حفظ البيانات وإكمال التسجيل'}
              </button>
            </form>
          )}

        {authState === 'unverified' && (
          <div className="rounded-2xl hud-subpanel border-violet-500/45 dark:border-[#C084FC]/55 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <MailCheck className="w-5 h-5 text-violet-700 dark:text-[#E9D5FF] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  تأكيد البريد الإلكتروني مطلوب
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  أرسلنا رابط التفعيل إلى <span className="font-mono font-bold">{userEmail}</span>. افتح الرابط ثم اضغط زر التحقق.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVerifyRefresh()}
                className="min-h-[42px] rounded-xl hud-cta-primary text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>تحقق من التفعيل</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResendEmail()}
                className="min-h-[42px] rounded-xl hud-action-tile text-xs font-bold text-violet-700 dark:text-[#C4B5FD] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>إعادة إرسال الرابط</span>
              </button>
            </div>
          </div>
        )}

        {authState !== 'unauthenticated' && authState !== 'loading' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onLogout()}
            className="w-full min-h-[42px] rounded-xl hud-cta-danger text-rose-700 dark:text-rose-200 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج من الحساب</span>
          </button>
        )}
      </section>

      {/* Sign In / Sign Up Forms when unauthenticated */}
      {authState === 'unauthenticated' && (
        <section className="rounded-[26px] hud-glass-panel p-4 sm:p-5 space-y-4 overflow-hidden">
          <div
            role="tablist"
            aria-label="خيارات الحساب"
            className="flex items-stretch gap-1.5"
          >
            {(
              [
                { id: 'login', label: 'تسجيل الدخول', Icon: LogIn },
                { id: 'register', label: 'حساب جديد', Icon: UserPlus },
                { id: 'forgot', label: 'نسيت كلمة السر', Icon: KeyRound },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setMode(id);
                    setFeedback(null);
                  }}
                  className={`flex-auto min-h-[42px] px-2 sm:px-3 rounded-xl text-[10.5px] sm:text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-all ${
                    active ? 'hud-tab-active' : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7]'
                  }`}
                >
                  <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-3" noValidate>
              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Mail className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="البريد الإلكتروني"
                  aria-label="البريد الإلكتروني"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Lock className="w-4 h-4 text-blue-600 dark:text-[#93C5FD] shrink-0" />
                <input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة المرور"
                  aria-label="كلمة المرور"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl hud-cta-primary text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{busy ? 'جاري الدخول...' : 'دخول إلى الحساب'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleClick()}
                className="w-full min-h-[44px] rounded-xl hud-action-tile hud-action-tile-blue text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>الدخول السريع بحساب Google</span>
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3" noValidate>
              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <User className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="الاسم الكامل"
                  aria-label="الاسم الكامل"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="rounded-xl hud-input-chassis flex items-center px-3">
                  <Phone className="w-4 h-4 text-blue-600 dark:text-[#93C5FD] shrink-0" />
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="رقم يمن موبايل (77xxxxxxx)"
                    aria-label="رقم يمن موبايل"
                    className="w-full min-h-[46px] bg-transparent px-2.5 text-sm font-mono font-bold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                {phoneCheck && (
                  <p
                    className={`text-[11px] font-bold flex items-center gap-1 ${
                      phoneCheck.valid ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {phoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>صيغة صحيحة: {phonePreview}</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>{phoneCheck.error}</span>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Mail className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="البريد الإلكتروني"
                  aria-label="البريد الإلكتروني للتسجيل"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Lock className="w-4 h-4 text-blue-600 dark:text-[#93C5FD] shrink-0" />
                <input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة المرور (6 أحرف فأكثر)"
                  aria-label="كلمة المرور للتسجيل"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl hud-cta-primary text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{busy ? 'جاري التحقق والإنشاء...' : 'إنشاء حساب والتحقق'}</span>
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-3" noValidate>
              <div className="rounded-xl hud-input-chassis flex items-center px-3">
                <Mail className="w-4 h-4 text-violet-600 dark:text-[#C4B5FD] shrink-0" />
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="أدخل بريدك المسجل"
                  aria-label="البريد الإلكتروني للاستعادة"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl hud-cta-primary text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{busy ? 'جاري الإرسال...' : 'إرسال رابط استعادة كلمة المرور'}</span>
              </button>

              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
                سيتم إرسال رابط إعادة التعيين مباشرة إلى بريدك الإلكتروني عبر Firebase؛ تأكد من فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk) إذا لم يظهر في صندوق الوارد. إذا سجّلت مسبقاً عبر حساب Google يمكنك الدخول مباشرة بزر Google دون الحاجة لكلمة مرور.
              </p>
            </form>
          )}

          {feedback && (
            <div
              role="alert"
              className={`rounded-xl p-3 text-xs font-bold border ${
                feedback.type === 'error'
                  ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* CUSTOMER GIFT BOX («الهدايا») CARD (Verified Subscribers Only)    */}
      {/* ================================================================= */}
      {authState === 'verified' && !isAdmin && onOpenGiftBox && (
        <section
          data-testid="profile-gift-box-card"
          className="rounded-[22px] hud-glass-panel border-amber-500/35 dark:border-amber-400/35 p-4 overflow-hidden"
        >
          <button
            type="button"
            data-testid="profile-open-gift-box-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onOpenGiftBox();
            }}
            className="w-full flex items-center justify-between gap-3 text-right cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-xl"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400/25 via-violet-500/20 to-cyan-400/20 border border-amber-400/55 flex items-center justify-center text-amber-600 dark:text-amber-300 shadow-[0_6px_18px_-6px_rgba(251,191,36,0.45)] shrink-0">
                <Gift className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  الهدايا
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed truncate">
                  صندوق الهدايا المحفوظة وأكواد الجوائز الخاصة بحسابك
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                data-testid="profile-gift-box-counter"
                className={`min-w-[32px] h-8 px-2.5 rounded-xl border font-mono text-xs font-black flex items-center justify-center tabular-nums ${
                  visibleGiftsCount > 0
                    ? 'bg-amber-500/18 dark:bg-amber-400/20 border-amber-500/45 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-white/[0.06] border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'
                }`}
              >
                {visibleGiftsCount}
              </span>
              <span className="px-2.5 py-1.5 rounded-xl hud-action-tile text-[11px] font-extrabold text-amber-700 dark:text-amber-200">
                فتح
              </span>
            </div>
          </button>
        </section>
      )}

      {/* ================================================================= */}
      {/* HYBRID SYNC: SUBSCRIBER "مزامنة بياناتي" CARD (Subscribers Only) */}
      {/* ================================================================= */}
      {authState === 'verified' && !isAdmin && onTriggerClientSync && (
        <section
          data-testid="profile-client-sync-card"
          className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-black text-slate-900 dark:text-white">مزامنة بياناتي</div>
              <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                تحديث مباشر لحظي بين جهازك ومركز الإدارة MT مع تنظيف سحابي فوري
              </div>
            </div>
            {clientSyncReport && (
              <span
                data-testid="client-sync-status-badge"
                className={`px-2.5 py-1 rounded-full text-[10px] font-black border ${
                  clientSyncReport.latestStatus === 'SYNCED' ||
                  clientSyncReport.latestStatus === 'SAVED_LOCALLY_AT_TARGET'
                    ? 'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 dark:border-emerald-400/45 text-emerald-700 dark:text-emerald-200'
                    : clientSyncReport.latestStatus === 'FAILED'
                    ? 'bg-rose-500/14 dark:bg-rose-500/18 border-rose-500/40 dark:border-rose-400/45 text-rose-700 dark:text-rose-200'
                    : 'bg-sky-500/14 dark:bg-[#00E5FF]/15 border-sky-500/40 dark:border-[#00E5FF]/45 text-sky-700 dark:text-[#00E5FF]'
                }`}
              >
                {getSyncLifecycleMeta(clientSyncReport.latestStatus).labelAr}
              </span>
            )}
          </div>

          {clientSyncReport && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px]">
              <div className="rounded-xl hud-subpanel p-2">
                <div className="text-slate-600 dark:text-[#9CA8C7]">مُرسل</div>
                <div className="font-mono font-black text-slate-900 dark:text-white">
                  {clientSyncReport.sentCount}
                </div>
              </div>
              <div className="rounded-xl hud-subpanel p-2">
                <div className="text-slate-600 dark:text-[#9CA8C7]">مُستقبل</div>
                <div className="font-mono font-black text-sky-700 dark:text-[#00E5FF]">
                  {clientSyncReport.receivedCount}
                </div>
              </div>
              <div className="rounded-xl hud-subpanel p-2">
                <div className="text-slate-600 dark:text-[#9CA8C7]">معلّق / فاشل</div>
                <div className="font-mono font-black text-amber-700 dark:text-amber-300">
                  {clientSyncReport.pendingCount} / {clientSyncReport.failedCount}
                </div>
              </div>
              <div className="rounded-xl hud-subpanel p-2">
                <div className="text-slate-600 dark:text-[#9CA8C7]">الاتصال</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-300">
                  {clientSyncReport.connectionState === 'online'
                    ? 'متصل'
                    : 'غير متصل'}
                </div>
              </div>
            </div>
          )}

          {clientSyncReport?.lastError && (
            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              {clientSyncReport.lastError}
            </p>
          )}

          <button
            type="button"
            disabled={isClientSyncing}
            data-testid="sync-my-data-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              void onTriggerClientSync();
            }}
            className="w-full min-h-[46px] px-4 rounded-xl hud-cta-primary text-xs font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 ${isClientSyncing ? 'animate-spin' : ''}`}
            />
            <span>{isClientSyncing ? 'جارٍ المزامنة...' : 'مزامنة بياناتي'}</span>
          </button>
        </section>
      )}

      {/* ================================================================= */}
      {/* STANDALONE MT SUPER ADMIN CARD — Strictly Separate & MT-Only      */}
      {/* ================================================================= */}
      {authState === 'verified' && isAdmin && (
        <section
          data-testid="profile-admin-hub-card"
          className="rounded-[22px] hud-glass-panel border-violet-500/40 dark:border-[#C084FC]/45 p-4 space-y-2.5 overflow-hidden"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/20 border border-violet-500/40 dark:border-[#C084FC]/50 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                الإدارة العليا MT
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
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
        <section className="rounded-[22px] hud-glass-panel p-4 overflow-hidden">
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
