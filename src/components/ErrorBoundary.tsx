import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { isDynamicImportError } from '../utils/lazyWithRetry';

const CHUNK_RELOAD_GUARD_KEY = 'nitro_chunk_error_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

interface ErrorBoundaryProps {
  children: ReactNode;
  scopeLabel?: string;
  compact?: boolean;
  resetKey?: string | number;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  retryCount: number;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunkError: false, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      isChunkError: isDynamicImportError(error),
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (
      this.state.hasError &&
      prevProps.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false, isChunkError: false, retryCount: 0 });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      `[NITRO ErrorBoundary${this.props.scopeLabel ? `:${this.props.scopeLabel}` : ''}]`,
      error,
      info
    );
  }

  private tryGuardedPageReload(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const now = Date.now();
      const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
      if (Number.isFinite(last) && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
      window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
      window.location.reload();
      return true;
    } catch {
      return false;
    }
  }

  private handleRetry = () => {
    if (this.state.isChunkError && this.state.retryCount >= 1) {
      if (this.tryGuardedPageReload()) {
        return;
      }
    }
    this.setState((prev) => ({
      hasError: false,
      isChunkError: false,
      retryCount: prev.retryCount + 1,
    }));
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      const heading = this.props.scopeLabel
        ? `تعذر تحميل قسم ${this.props.scopeLabel}`
        : 'حدث خطأ غير متوقع أثناء التشغيل';
      const wrapperClass = this.props.compact
        ? 'my-4 flex items-center justify-center p-2 text-slate-900 dark:text-slate-100'
        : 'min-h-screen flex items-center justify-center p-4 bg-[#F3F5FC] dark:bg-[#060814] text-slate-900 dark:text-slate-100';

      return (
        <div className={wrapperClass} role="alert" data-testid="feature-error-boundary">
          <div className="w-full max-w-md rounded-2xl hud-glass-panel p-6 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-violet-700 dark:text-[#C4B5FD] mx-auto" />
            <h2 className="text-base sm:text-lg font-black">{heading}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.isChunkError
                ? 'تعذر جلب ملفات هذا القسم مؤقتاً بسبب انقطاع الاتصال أو تحديث التطبيق — اضغط إعادة المحاولة لتحميله مجدداً.'
                : 'واجه هذا الجزء عطلاً مؤقتاً. بقية أقسام نظام نيترو ما زالت تعمل بشكل طبيعي — يمكنك إعادة المحاولة الآن.'}
            </p>
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl hud-cta-primary text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
