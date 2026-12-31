import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { DEFAULT_HOTSPOT_CONFIG } from './data/defaultConfig';
import type { HotspotConfig } from './types/hotspot';
import { migrateLegacyGatewayConfig } from './utils/mikrotikGateway';
import {
  applyThemeMode,
  loadInitialThemeMode,
  persistThemeMode,
  toggleThemeValue,
  type ThemeMode,
} from './utils/themeMode';
import { PortalPreview } from './components/PortalPreview';
import { MobileGoogleOAuthHandoff } from './components/portal/MobileGoogleOAuthHandoff';
import { EmailVerificationActionView } from './components/portal/EmailVerificationActionView';
import { PasswordResetActionView } from './components/portal/PasswordResetActionView';
import { NitroSplashScreen } from './components/NitroSplashScreen';
import { AmbientMeshBackground } from './components/AmbientMeshBackground';
import type { AmbientMeshMood } from './utils/ambientMeshLogic';
import { parseFirebaseActionUrl } from './utils/passwordResetLogic';
import { shouldShowSplashScreen } from './utils/splashScreenLogic';

const STORAGE_KEY = 'nitro_hotspot_studio_config_v2';

function loadInitialConfig(): HotspotConfig {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return DEFAULT_HOTSPOT_CONFIG;
    const parsed = JSON.parse(saved) as Partial<HotspotConfig>;
    return migrateLegacyGatewayConfig({
      ...DEFAULT_HOTSPOT_CONFIG,
      ...parsed,
      speedOptions: Array.isArray(parsed.speedOptions)
        ? parsed.speedOptions
        : DEFAULT_HOTSPOT_CONFIG.speedOptions,
      packages: Array.isArray(parsed.packages)
        ? parsed.packages
        : DEFAULT_HOTSPOT_CONFIG.packages,
      salesPoints: Array.isArray(parsed.salesPoints)
        ? parsed.salesPoints
        : DEFAULT_HOTSPOT_CONFIG.salesPoints,
      note: Array.isArray(parsed.note)
        ? parsed.note
        : DEFAULT_HOTSPOT_CONFIG.note,
      apps: Array.isArray(parsed.apps)
        ? parsed.apps
        : DEFAULT_HOTSPOT_CONFIG.apps,
    });
  } catch {
    return DEFAULT_HOTSPOT_CONFIG;
  }
}

export default function App() {
  const [config, setConfig] = useState<HotspotConfig>(loadInitialConfig);
  const [themeMode, setThemeMode] = useState<ThemeMode>(loadInitialThemeMode);
  const [ambientMood, setAmbientMood] = useState<AmbientMeshMood>('default');
  const [passwordResetCode, setPasswordResetCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const parsed = parseFirebaseActionUrl(window.location.search);
    return parsed.isPasswordResetAction ? parsed.oobCode : '';
  });
  const [emailVerificationCode, setEmailVerificationCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const parsed = parseFirebaseActionUrl(window.location.search);
    return parsed.isEmailVerificationAction ? parsed.oobCode : '';
  });
  const isAndroidGoogleOAuthHandoff =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('nitro_android_oauth') === '1';

  const [showSplashScreen, setShowSplashScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const parsedAction = parseFirebaseActionUrl(window.location.search);
    return shouldShowSplashScreen({
      search: window.location.search,
      isAndroidGoogleOAuthHandoff:
        new URLSearchParams(window.location.search).get('nitro_android_oauth') === '1',
      hasPasswordResetCode: Boolean(
        parsedAction.isPasswordResetAction && parsedAction.oobCode
      ),
      hasEmailVerificationCode: Boolean(
        parsedAction.isEmailVerificationAction && parsedAction.oobCode
      ),
    });
  });

  const handleSplashComplete = useCallback(() => {
    setShowSplashScreen(false);
  }, []);

  useEffect(() => {
    applyThemeMode(themeMode);
    persistThemeMode(themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleWarmDeepLink = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ route?: string; alertType?: string } | undefined>
      ).detail;
      const route = (detail?.route ?? '').trim().toLowerCase();
      const alertType = (detail?.alertType ?? '').trim().toLowerCase();
      if (
        route === 'portal_login' ||
        route === 'portal-login' ||
        route === 'captive_portal' ||
        route === 'captive-portal' ||
        route === 'quick_login' ||
        route === 'quick-login' ||
        route === 'connection_status' ||
        route === 'connection-status' ||
        route === 'live_connection' ||
        alertType === 'captive_portal' ||
        alertType === 'live_connection'
      ) {
        setShowSplashScreen(false);
      }
    };
    window.addEventListener('nitro:deep-link', handleWarmDeepLink);
    return () => window.removeEventListener('nitro:deep-link', handleWarmDeepLink);
  }, []);

  function handleToggleThemeMode() {
    setThemeMode((prev) => toggleThemeValue(prev));
  }

  function handleUpdateConfig(nextConfig: HotspotConfig) {
    setConfig(nextConfig);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextConfig));
    } catch {
      // Ignore storage quota errors
    }
  }

  function handleExitEmailAction() {
    setPasswordResetCode('');
    setEmailVerificationCode('');
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  }

  const effectiveMood: AmbientMeshMood =
    isAndroidGoogleOAuthHandoff || passwordResetCode || emailVerificationCode
      ? 'default'
      : ambientMood;

  return (
    <MotionConfig reducedMotion="user">
      <AmbientMeshBackground mood={effectiveMood} themeMode={themeMode} />
      {isAndroidGoogleOAuthHandoff ? (
        <MobileGoogleOAuthHandoff themeMode={themeMode} />
      ) : passwordResetCode ? (
        <PasswordResetActionView
          oobCode={passwordResetCode}
          themeMode={themeMode}
          onReturnToPortal={handleExitEmailAction}
        />
      ) : emailVerificationCode ? (
        <EmailVerificationActionView
          oobCode={emailVerificationCode}
          themeMode={themeMode}
          onReturnToPortal={handleExitEmailAction}
        />
      ) : (
        <>
          {showSplashScreen && (
            <NitroSplashScreen onComplete={handleSplashComplete} />
          )}
          <div className="min-h-screen flex flex-col">
            <main className="flex-1 flex flex-col">
              <PortalPreview
                config={config}
                onUpdateConfig={handleUpdateConfig}
                themeMode={themeMode}
                onToggleThemeMode={handleToggleThemeMode}
                onAmbientMoodChange={setAmbientMood}
              />
            </main>
          </div>
        </>
      )}
    </MotionConfig>
  );
}
