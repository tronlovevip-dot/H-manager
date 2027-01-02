import { useEffect, useState } from 'react';
import { NitroCeramicLogo } from '../NitroCeramicLogo';

interface ConnectedWelcomeCardProps {
  packageTitle: string;
  voucherCode?: string | null;
  isSinking?: boolean;
  isCollapsed?: boolean;
  animateEntrance?: boolean;
}

function readIsDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  return (
    root.classList.contains('dark') ||
    root.getAttribute('data-theme') === 'dark'
  );
}

export function ConnectedWelcomeCard({
  packageTitle,
  voucherCode = null,
  isSinking = false,
  isCollapsed = false,
  animateEntrance = true,
}: ConnectedWelcomeCardProps) {
  const [isDark, setIsDark] = useState<boolean>(() => readIsDarkMode());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const syncTheme = () => setIsDark(readIsDarkMode());
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const cleanCode = (voucherCode ?? '').trim();

  return (
    <div
      data-testid="connected-welcome-collapse-wrapper"
      data-sinking={isSinking ? 'true' : 'false'}
      data-collapsed={isCollapsed ? 'true' : 'false'}
      aria-hidden={isCollapsed || undefined}
      className="nn-welcome-collapse-grid mb-3.5"
    >
      <div className="nn-welcome-collapse-inner">
        <section
          aria-label="ترحيب الاتصال بالباقة"
          data-testid="connected-welcome-card"
          className={`relative rounded-[26px] nn-surface-smoked px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3.5 ${
            animateEntrance ? 'nn-welcome-morph-shell' : ''
          }`}
        >
          {/* Right (RTL): Morphed Heading + Success Dot + Recessed Voucher Code Capsule */}
          <div className="flex-1 min-w-0 space-y-2">
            <div
              className={`space-y-0.5 ${
                animateEntrance ? 'nn-welcome-rise-item nn-welcome-rise-delay-1' : ''
              }`}
            >
              <h2
                data-testid="connected-welcome-package-title"
                className="text-lg sm:text-xl font-black tracking-tight text-[#1E2433] dark:text-[#F4F6FB] leading-tight truncate"
              >
                {packageTitle}
              </h2>
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-500 dark:text-[#9AA3B5]">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-[#10B981] shrink-0"
                />
                <span>تم الاتصال بنجاح</span>
              </div>
            </div>

            {cleanCode && (
              <div
                data-testid="connected-welcome-code-capsule"
                dir="ltr"
                className={`inline-flex items-center justify-center max-w-full min-h-[34px] px-4 rounded-full nn-neu-well-sm font-mono font-black text-sm tracking-widest text-[#1E2433] dark:text-[#F4F6FB] tabular-nums [unicode-bidi:isolate] ${
                  animateEntrance ? 'nn-welcome-rise-item nn-welcome-rise-delay-2' : ''
                }`}
              >
                <span className="truncate">{cleanCode}</span>
              </div>
            )}
          </div>

          {/* Left (RTL): Sculpted Ceramic Squircle Housing Embossed NitroCeramicLogo */}
          <div
            data-testid="connected-welcome-logo-tile"
            className={`w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] rounded-[24px] nn-welcome-logo-tile flex items-center justify-center shrink-0 p-2 ${
              animateEntrance ? 'nn-welcome-rise-item nn-welcome-rise-delay-3' : ''
            }`}
          >
            <NitroCeramicLogo
              size={58}
              showWordmark={true}
              theme={isDark ? 'dark' : 'light'}
              className="w-full h-full max-w-[60px] max-h-[60px]"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
