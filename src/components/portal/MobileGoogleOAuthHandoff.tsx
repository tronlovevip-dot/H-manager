import { useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, Loader2, LogIn, ShieldCheck } from 'lucide-react';
import { auth } from '../../services/firebaseClient';
import {
  mapFirebaseAuthErrorToArabic,
  sanitizeOAuthToken,
} from '../../utils/nitroFeaturesLogic';
import type { ThemeMode } from '../../utils/themeMode';

interface MobileGoogleOAuthHandoffProps {
  themeMode?: ThemeMode;
}

const ANDROID_AUTH_CALLBACK_BASE = 'nitrohotspot://auth-callback';
const OAUTH_STATE_STORAGE_KEY = 'nitro_android_oauth_state_v1';

function readOAuthSearchParam(name: string): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get(name)?.trim() || '';
}

function resolveInitialOAuthState(): string {
  const fromQuery = readOAuthSearchParam('state');
  if (fromQuery) {
    try {
      window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, fromQuery);
    } catch {
      // Ignore sessionStorage restrictions
    }
    try {
      window.localStorage.setItem(OAUTH_STATE_STORAGE_KEY, fromQuery);
    } catch {
      // Ignore localStorage restrictions
    }
    return fromQuery;
  }
  if (typeof window !== 'undefined') {
    try {
      const fromSession = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY)?.trim();
      if (fromSession) return fromSession;
    } catch {
      // Ignore sessionStorage restrictions
    }
    try {
      return window.localStorage.getItem(OAUTH_STATE_STORAGE_KEY)?.trim() || '';
    } catch {
      return '';
    }
  }
  return '';
}

function buildCallbackUrl(params: Record<string, string>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) {
      search.set(key, value);
    }
  });
  return `${ANDROID_AUTH_CALLBACK_BASE}#${search.toString()}`;
}

export function MobileGoogleOAuthHandoff({
  themeMode = 'dark',
}: MobileGoogleOAuthHandoffProps) {
  const [state] = useState<string>(resolveInitialOAuthState);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [callbackHref, setCallbackHref] = useState<string | null>(null);

  const isLight = themeMode === 'light';

  useEffect(() => {
    if (!callbackHref) return;
    try {
      window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
      window.localStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup error
    }
    window.location.replace(callbackHref);
  }, [callbackHref]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const redirectResult = await getRedirectResult(
          auth,
          browserPopupRedirectResolver
        );
        if (!active || !redirectResult) return;
        const credential = GoogleAuthProvider.credentialFromResult(redirectResult);
        const idToken = sanitizeOAuthToken(credential?.idToken) ?? '';
        const accessToken = sanitizeOAuthToken(credential?.accessToken) ?? '';
        if (!idToken && !accessToken) {
          setError('تم إلغاء تسجيل الدخول بحساب Google أو لم يكتمل استلام رمز المصادقة.');
          setLoading(false);
          return;
        }
        setCallbackHref(
          buildCallbackUrl({
            state,
            id_token: idToken,
            access_token: accessToken,
          })
        );
      } catch (err: unknown) {
        if (!active) return;
        const code = (err as { code?: string })?.code ?? '';
        if (code && code !== 'auth/no-auth-event') {
          console.error('[NITRO OAuth Handoff] getRedirectResult error:', code, err);
          setError(
            mapFirebaseAuthErrorToArabic(
              err,
              'تعذر إتمام تسجيل الدخول عبر Google حالياً.'
            )
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [state]);

  async function handleStartGooglePopup() {
    setError(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(
        auth,
        provider,
        browserPopupRedirectResolver
      );
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const idToken = sanitizeOAuthToken(credential?.idToken) ?? '';
      const accessToken = sanitizeOAuthToken(credential?.accessToken) ?? '';

      if (!idToken && !accessToken) {
        setError('تم إلغاء تسجيل الدخول بحساب Google أو تعذر استلام رمز المصادقة.');
        setLoading(false);
        return;
      }

      const nextUrl = buildCallbackUrl({
        state,
        id_token: idToken,
        access_token: accessToken,
      });
      setCallbackHref(nextUrl);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      console.error('[NITRO OAuth Handoff] signInWithPopup error:', code, err);
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          if (state) {
            window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, state);
          }
          const redirectProvider = new GoogleAuthProvider();
          redirectProvider.setCustomParameters({ prompt: 'select_account' });
          await signInWithRedirect(
            auth,
            redirectProvider,
            browserPopupRedirectResolver
          );
          return;
        } catch (redirectErr: unknown) {
          console.error(
            '[NITRO OAuth Handoff] signInWithRedirect error:',
            redirectErr
          );
          setError(
            mapFirebaseAuthErrorToArabic(
              redirectErr,
              'قام المتصفح بحظر النافذة المنبثقة. اضغط على الزر مجدداً للسماح بها.'
            )
          );
        }
      } else {
        setError(
          mapFirebaseAuthErrorToArabic(
            err,
            'تعذر إتمام تسجيل الدخول عبر Google حالياً.'
          )
        );
      }
      setLoading(false);
    }
  }

  function handleCancelAndReturn() {
    const cancelUrl = buildCallbackUrl({
      cancelled: '1',
      state,
    });
    window.location.replace(cancelUrl);
  }

  return (
    <div
      dir="rtl"
      className={`min-h-screen flex items-center justify-center p-5 ${
        isLight
          ? 'bg-[#F3F5FC] text-[#0F172A]'
          : 'bg-[#050712] text-[#F1F5FF]'
      }`}
    >
      <div
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${
          isLight
            ? 'bg-white border-slate-200/80'
            : 'bg-[#0B1124]/95 border-cyan-500/20'
        }`}
      >
        <div className="flex items-center gap-3 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-lg shadow-cyan-500/25 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              تسجيل الدخول بحساب Google
            </h1>
            <p className="text-xs opacity-70 mt-0.5">
              مصادقة آمنة ومرتبطة مباشرة بحساب تطبيق نيترو 5G نت
            </p>
          </div>
        </div>

        {callbackHref ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3 text-emerald-400">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-sm leading-relaxed">
                تم التحقق من حسابك بنجاح! يتم الآن إعادتك تلقائياً إلى تطبيق نيترو...
              </div>
            </div>
            <a
              href={callbackHref}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg"
            >
              <LogIn className="w-4 h-4" />
              <span>العودة إلى التطبيق الآن</span>
            </a>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed opacity-85">
              اضغط على الزر أدناه لاختيار حسابك في Google وإكمال الجلسة داخل التطبيق بنفس قاعدة البيانات الحية.
            </p>

            {error && (
              <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-rose-400 text-xs leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartGooglePopup}
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ فتح نافذة Google...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>المتابعة بحساب Google</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleCancelAndReturn}
              className={`w-full py-3 px-4 rounded-2xl border text-xs font-semibold transition-all cursor-pointer ${
                isLight
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 text-slate-300 hover:bg-white/5'
              }`}
            >
              إلغاء والعودة إلى التطبيق
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
