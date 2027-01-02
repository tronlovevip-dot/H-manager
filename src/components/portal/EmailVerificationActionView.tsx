import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MailCheck,
} from 'lucide-react';
import { applyEmailVerificationActionCode } from '../../services/nitroFirebaseService';
import type { ThemeMode } from '../../utils/themeMode';

interface EmailVerificationActionViewProps {
  oobCode: string;
  themeMode?: ThemeMode;
  onReturnToPortal: () => void;
}

type VerifyStage = 'verifying' | 'success' | 'invalid';

export function EmailVerificationActionView({
  oobCode,
  themeMode = 'dark',
  onReturnToPortal,
}: EmailVerificationActionViewProps) {
  const [stage, setStage] = useState<VerifyStage>('verifying');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isLight = themeMode === 'light';

  useEffect(() => {
    let active = true;
    setStage('verifying');
    setErrorMessage(null);

    void (async () => {
      const result = await applyEmailVerificationActionCode(oobCode);
      if (!active) return;
      if (result.ok) {
        setStage('success');
      } else {
        setErrorMessage(result.error);
        setStage('invalid');
      }
    })();

    return () => {
      active = false;
    };
  }, [oobCode]);

  return (
    <div
      dir="rtl"
      data-testid="email-verification-action-view"
      data-noir-scope="true"
      className={`min-h-screen flex items-center justify-center p-5 ${
        isLight
          ? 'bg-[#EBF0F6] text-[#1E2433]'
          : 'bg-[#1B1E28] text-[#F4F6FB]'
      }`}
    >
      <div className="relative w-full max-w-md rounded-3xl hud-glass-panel nn-surface-floating p-6 space-y-5 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/40 dark:border-[#C084FC]/42 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
            <MailCheck className="w-6 h-6" />
          </div>
          <div>
            <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
              NITRO ACCOUNT VERIFICATION
            </span>
            <h1 className="text-lg font-extrabold tracking-tight">
              تفعيل البريد الإلكتروني
            </h1>
            <p className="text-xs opacity-70 mt-0.5">
              توثيق آمن لحسابك في منظومة نيترو 5G نت
            </p>
          </div>
        </div>

        {stage === 'verifying' && (
          <div
            role="status"
            className="rounded-2xl nn-surface-midnight border-purple-500/25 dark:border-[#C084FC]/25 p-5 flex flex-col items-center text-center gap-3"
          >
            <Loader2 className="w-7 h-7 animate-spin text-purple-600 dark:text-[#C084FC]" />
            <p className="text-sm font-bold">
              جارٍ تأكيد وتفعيل بريدك الإلكتروني...
            </p>
          </div>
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
                  تم تفعيل بريدك الإلكتروني بنجاح!
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  أصبح حسابك موثّقاً الآن ويمكنك استخدام جميع مزايا تطبيق نيترو من الهدايا والدعم المباشر وتوقعات المباريات.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onReturnToPortal}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-purple-600 hover:from-emerald-400 hover:to-purple-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
            >
              <ArrowRight className="w-4 h-4" />
              <span>الانتقال إلى تطبيق نيترو</span>
            </button>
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
                <p className="text-sm font-extrabold">
                  رابط التفعيل غير صالح أو منتهي
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  {errorMessage ||
                    'انتهت صلاحية رابط التفعيل أو تم استخدامه مسبقاً. يمكنك العودة لصفحة الحساب وطلب رابط تفعيل جديد.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onReturnToPortal}
              className="w-full py-3.5 px-4 rounded-2xl nn-btn-primary font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى نظام نيترو</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
