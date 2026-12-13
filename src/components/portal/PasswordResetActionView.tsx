import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import {
  confirmPasswordResetAction,
  verifyPasswordResetActionCode,
} from '../../services/nitroFirebaseService';
import { validatePassword } from '../../utils/nitroFeaturesLogic';
import type { ThemeMode } from '../../utils/themeMode';

interface PasswordResetActionViewProps {
  oobCode: string;
  themeMode?: ThemeMode;
  onReturnToPortal: () => void;
}

type ResetStage = 'verifying' | 'ready' | 'invalid' | 'success';

export function PasswordResetActionView({
  oobCode,
  themeMode = 'dark',
  onReturnToPortal,
}: PasswordResetActionViewProps) {
  const [stage, setStage] = useState<ResetStage>('verifying');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isLight = themeMode === 'light';

  useEffect(() => {
    let active = true;
    setStage('verifying');
    setErrorMessage(null);

    void (async () => {
      const result = await verifyPasswordResetActionCode(oobCode);
      if (!active) return;
      if (result.ok) {
        setVerifiedEmail(result.email);
        setStage('ready');
      } else {
        setErrorMessage(result.error);
        setStage('invalid');
      }
    })();

    return () => {
      active = false;
    };
  }, [oobCode]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const passCheck = validatePassword(newPassword);
    if (!passCheck.valid) {
      setErrorMessage(passCheck.error ?? 'كلمة المرور يجب أن لا تقل عن 6 أحرف.');
      return;
    }

    if (newPassword.trim() !== confirmPassword.trim()) {
      setErrorMessage('كلمتا المرور غير متطابقتين. يرجى التأكد وإعادة المحاولة.');
      return;
    }

    setSubmitting(true);
    const result = await confirmPasswordResetAction(oobCode, newPassword);
    setSubmitting(false);

    if (result.ok) {
      setStage('success');
      return;
    }
    setErrorMessage(result.error);
  }

  return (
    <div
      dir="rtl"
      data-testid="password-reset-action-view"
      className={`min-h-screen flex items-center justify-center p-5 ${
        isLight
          ? 'bg-[#F3F5FC] text-[#0F172A]'
          : 'bg-[#050712] text-[#F1F5FF]'
      }`}
    >
      <div
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl space-y-5 ${
          isLight
            ? 'bg-white border-slate-200/80'
            : 'bg-[#0B1124]/95 border-cyan-500/20'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center text-white shadow-lg shadow-cyan-500/25 shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              إعادة تعيين كلمة المرور
            </h1>
            <p className="text-xs opacity-70 mt-0.5">
              تحديث آمن لحسابك في بوابة نيترو 5G نت
            </p>
          </div>
        </div>

        {stage === 'verifying' && (
          <div
            role="status"
            className="rounded-2xl border border-cyan-500/25 bg-cyan-500/10 p-5 flex flex-col items-center text-center gap-3"
          >
            <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
            <p className="text-sm font-bold">
              جارٍ التحقق من صلاحية رابط إعادة التعيين...
            </p>
          </div>
        )}

        {stage === 'invalid' && (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 flex items-start gap-3 text-rose-500 dark:text-rose-300"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-extrabold">رابط الاستعادة غير صالح أو منتهي</p>
                <p className="text-xs leading-relaxed opacity-90">
                  {errorMessage ||
                    'انتهت صلاحية هذا الرابط أو تم استخدامه مسبقاً. يرجى طلب رابط جديد من شاشة تسجيل الدخول.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onReturnToPortal}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى بوابة نيترو</span>
            </button>
          </div>
        )}

        {stage === 'ready' && (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {verifiedEmail && (
              <div
                className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-700'
                    : 'bg-white/[0.04] border-white/10 text-slate-300'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>الحساب:</span>
                <span dir="ltr" className="font-mono font-bold truncate">
                  {verifiedEmail}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="nitro-new-password"
                className="block text-xs font-bold opacity-85"
              >
                كلمة المرور الجديدة
              </label>
              <div
                className={`rounded-2xl border flex items-center px-3 ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 focus-within:border-cyan-500'
                    : 'bg-white/[0.04] border-white/15 focus-within:border-cyan-400'
                }`}
              >
                <Lock className="w-4 h-4 text-cyan-500 shrink-0" />
                <input
                  id="nitro-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="6 أحرف أو أرقام على الأقل"
                  autoComplete="new-password"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  {showNewPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="nitro-confirm-password"
                className="block text-xs font-bold opacity-85"
              >
                تأكيد كلمة المرور الجديدة
              </label>
              <div
                className={`rounded-2xl border flex items-center px-3 ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 focus-within:border-cyan-500'
                    : 'bg-white/[0.04] border-white/15 focus-within:border-cyan-400'
                }`}
              >
                <Lock className="w-4 h-4 text-violet-500 shrink-0" />
                <input
                  id="nitro-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="أعد كتابة كلمة المرور"
                  autoComplete="new-password"
                  className="w-full min-h-[46px] bg-transparent px-2.5 text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? 'إخفاء تأكيد كلمة المرور'
                      : 'إظهار تأكيد كلمة المرور'
                  }
                  className="p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2 text-rose-500 dark:text-rose-300 text-xs leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer transition-all"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ حفظ كلمة المرور الجديدة...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>حفظ كلمة المرور الجديدة</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onReturnToPortal}
              className={`w-full py-3 px-4 rounded-2xl border text-xs font-semibold transition-all cursor-pointer ${
                isLight
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 text-slate-300 hover:bg-white/5'
              }`}
            >
              إلغاء والعودة إلى البوابة
            </button>
          </form>
        )}

        {stage === 'success' && (
          <div className="space-y-4">
            <div
              role="status"
              className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3 text-emerald-600 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-extrabold">
                  تم تحديث كلمة المرور بنجاح!
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  يمكنك الآن تسجيل الدخول إلى حسابك باستخدام كلمة المرور الجديدة مباشرة.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onReturnToPortal}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
            >
              <ArrowRight className="w-4 h-4" />
              <span>الانتقال لتسجيل الدخول</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
