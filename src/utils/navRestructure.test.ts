import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampFloatingSupportPosition,
  FLOATING_SUPPORT_BOTTOM_CLEARANCE,
  FLOATING_SUPPORT_BUTTON_SIZE,
  FLOATING_SUPPORT_EDGE_MARGIN,
  FLOATING_SUPPORT_TOP_MARGIN,
  getDefaultFloatingSupportPosition,
  isDragMovementBeyondThreshold,
} from './floatingSupportLogic';
import {
  createClearedVoucherSession,
  resolveHeaderAccountLabel,
  resolveHeaderProfileButtonLabel,
} from './hotspotLogic';
import type { SimulatedSession } from '../types/hotspot';

test('Floating support button clamping & drag threshold logic', () => {
  const defaultPos = getDefaultFloatingSupportPosition(390, 844);
  assert.equal(defaultPos.x, FLOATING_SUPPORT_EDGE_MARGIN);
  assert.ok(defaultPos.y >= FLOATING_SUPPORT_TOP_MARGIN);
  assert.ok(
    defaultPos.y <= 844 - FLOATING_SUPPORT_BUTTON_SIZE - FLOATING_SUPPORT_BOTTOM_CLEARANCE
  );

  // Clamping out-of-bounds positions
  const tooSmall = clampFloatingSupportPosition({ x: -100, y: -50 }, 390, 844);
  assert.equal(tooSmall.x, FLOATING_SUPPORT_EDGE_MARGIN);
  assert.equal(tooSmall.y, FLOATING_SUPPORT_TOP_MARGIN);

  const tooLarge = clampFloatingSupportPosition({ x: 9999, y: 9999 }, 390, 844);
  assert.equal(
    tooLarge.x,
    390 - FLOATING_SUPPORT_BUTTON_SIZE - FLOATING_SUPPORT_EDGE_MARGIN
  );
  assert.equal(
    tooLarge.y,
    844 - FLOATING_SUPPORT_BUTTON_SIZE - FLOATING_SUPPORT_BOTTOM_CLEARANCE
  );

  // Drag threshold distinguishes tap vs drag
  assert.equal(isDragMovementBeyondThreshold(100, 100, 102, 103), false);
  assert.equal(isDragMovementBeyondThreshold(100, 100, 110, 100), true);
});

test('Subscriber UI & Navigation restructuring matches all 7 requirements', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');

  // 1 & 3 & 5 & 6: BottomNavBar keeps 5 subscriber tabs (home, usage-analytics ['الاستهلاك'], rewards ['هدايا نيترو'], more, settings)
  const bottomNav = fs.readFileSync(
    path.join(srcRoot, 'components/portal/BottomNavBar.tsx'),
    'utf8'
  );
  assert.ok(bottomNav.includes("id: 'home'"));
  assert.ok(bottomNav.includes("id: 'usage-analytics'"));
  assert.ok(bottomNav.includes("label: 'الاستهلاك'"));
  assert.ok(bottomNav.includes("id: 'rewards'"));
  assert.ok(bottomNav.includes("label: 'هدايا نيترو'"));
  assert.ok(!bottomNav.includes("id: 'games'"));
  assert.ok(bottomNav.includes("id: 'more'"));
  assert.ok(bottomNav.includes("id: 'settings'"));
  assert.ok(!bottomNav.includes('bottom-nav-live-broadcast'));
  assert.ok(!bottomNav.includes("id: 'app-usage'"));
  assert.ok(!bottomNav.includes("id: 'chat'"));
  assert.ok(!bottomNav.includes("id: 'profile'"));

  // 2: SubscriberMoreView keeps Live Broadcast only (Lounge & APK uploads removed)
  const moreAndSettings = fs.readFileSync(
    path.join(srcRoot, 'components/portal/SubscriberMoreAndSettings.tsx'),
    'utf8'
  );
  const moreStart = moreAndSettings.indexOf('export function SubscriberMoreView');
  const settingsStart = moreAndSettings.indexOf('export function SubscriberSettingsView');
  assert.ok(moreStart >= 0 && settingsStart > moreStart);
  const moreBlock = moreAndSettings.slice(moreStart, settingsStart);
  assert.ok(moreBlock.includes('more-live-broadcast-link'));
  assert.ok(!moreBlock.includes('more-local-break-link'));
  assert.ok(!moreBlock.includes('more-cloud-apps-section'));
  assert.ok(!moreBlock.includes('أسعار الكروت'));
  assert.ok(!moreBlock.includes('نقاط البيع'));
  assert.ok(!moreBlock.includes('معلومات الشبكة'));
  assert.ok(!moreBlock.includes('usage-analytics'));

  // 3 & 4: SubscriberSettingsView removes moved App Usage + Card Usage sections & keeps Dark Mode + Permissions + Specialized Alerts
  const settingsBlock = moreAndSettings.slice(settingsStart);
  assert.ok(settingsBlock.includes('data-testid="settings-theme-mode-section"'));
  assert.ok(settingsBlock.includes('testId="theme-mode-toggle-btn"'));
  assert.ok(!settingsBlock.includes('توفير الرصيد وإيقاف تحديثات جوجل'));
  assert.ok(!settingsBlock.includes('مزامنة السحابة'));
  assert.ok(!settingsBlock.includes('settings-open-app-usage-btn'));
  assert.ok(!settingsBlock.includes('settings-open-usage-analytics-btn'));
  assert.ok(!settingsBlock.includes('تقارير الاستهلاك والكروت'));
  assert.ok(settingsBlock.includes('data-testid="settings-open-permissions-btn"'));
  assert.ok(settingsBlock.includes('data-testid="settings-specialized-alerts-section"'));
  assert.ok(settingsBlock.includes('التنبيهات المتخصصة'));
  assert.ok(settingsBlock.includes('تنبيه نسبة المتبقي من الكرت'));
  assert.ok(settingsBlock.includes('تنبيه قرب انتهاء وقت الجلسة'));
  assert.ok(settingsBlock.includes('تنبيه استهلاك التطبيقات المرتفع'));
  assert.ok(settingsBlock.includes('الأصوات والتنبيهات الصوتية HUD'));

  // Unified ConsumptionHubView combines AppDataUsageView & UsageAnalyticsView + real per-app Android VpnService firewall
  const consumptionHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ConsumptionHubView.tsx'),
    'utf8'
  );
  assert.ok(consumptionHub.includes('data-testid="consumption-hub-view"'));
  assert.ok(consumptionHub.includes('<AppDataUsageView'));
  assert.ok(consumptionHub.includes('<UsageAnalyticsView'));

  const appDataUsage = fs.readFileSync(
    path.join(srcRoot, 'components/portal/AppDataUsageView.tsx'),
    'utf8'
  );
  assert.ok(appDataUsage.includes('AndroidBridge.setPackageInternetBlocked'));
  assert.ok(appDataUsage.includes('AndroidBridge.stopFirewallVpnService'));
  assert.ok(appDataUsage.includes('nitro:firewall-changed'));
  assert.ok(appDataUsage.includes('إيقاف البيانات'));
  assert.ok(appDataUsage.includes('تشغيل البيانات'));

  const androidRoot = path.resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot');
  const vpnService = fs.readFileSync(
    path.join(androidRoot, 'firewall/NitroAppFirewallVpnService.kt'),
    'utf8'
  );
  assert.ok(vpnService.includes('addAllowedApplication'));
  assert.ok(vpnService.includes('blockedAppDao') || vpnService.includes('FirewallRepository'));
  const webBridge = fs.readFileSync(
    path.join(androidRoot, 'web/NitroWebBridge.kt'),
    'utf8'
  );
  assert.ok(webBridge.includes('fun setPackageInternetBlocked'));
  assert.ok(webBridge.includes('fun getFirewallStateJson'));
  assert.ok(webBridge.includes('fun stopFirewallVpnService'));

  // 4: ProfileAuthView removes Daylight mode toggle, usage analytics & specialized alerts
  const profileView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(!profileView.includes('profile-theme-mode-card'));
  assert.ok(!profileView.includes('profile-theme-mode-toggle-btn'));
  assert.ok(!profileView.includes('profile-specialized-alerts-section'));
  assert.ok(!profileView.includes('profile-open-usage-analytics-btn'));

  // 5: Top Header (UtilitySideDrawerTrigger) shows Splash logo alone, dynamic username/إنشاء حساب button, and no theme toggle
  const utilityDrawer = fs.readFileSync(
    path.join(srcRoot, 'components/portal/UtilitySideDrawer.tsx'),
    'utf8'
  );
  const drawerStart = utilityDrawer.indexOf('export function UtilitySideDrawer(');
  const topHeaderBlock = utilityDrawer.slice(0, drawerStart);
  assert.ok(topHeaderBlock.includes('data-testid="header-brand-logo"'));
  assert.ok(topHeaderBlock.includes('SPLASH_LOGO_SRC'));
  assert.ok(!topHeaderBlock.includes('5G-NET'));
  assert.ok(!topHeaderBlock.includes('header-brand-title'));
  assert.ok(topHeaderBlock.includes('data-testid="header-profile-btn"'));
  assert.ok(topHeaderBlock.includes('resolveHeaderProfileButtonLabel'));
  assert.ok(!topHeaderBlock.includes('حسابي'));
  assert.ok(!topHeaderBlock.includes('theme-mode-toggle-btn'));

  // 6: Draggable FloatingSupportButton exists & wired in PortalPreview
  const floatingSupport = fs.readFileSync(
    path.join(srcRoot, 'components/portal/FloatingSupportButton.tsx'),
    'utf8'
  );
  assert.ok(floatingSupport.includes('data-testid="floating-support-btn"'));
  assert.ok(floatingSupport.includes('onPointerDown'));
  assert.ok(floatingSupport.includes('onPointerMove'));
  const portalPreview = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );
  assert.ok(portalPreview.includes('<FloatingSupportButton'));

  // 1 & 7: LiveSessionTelemetry removes Local Break card & legacy status action icons
  const statusView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/LiveSessionTelemetry.tsx'),
    'utf8'
  );
  assert.ok(!statusView.includes('status-action-icons'));
  assert.ok(!statusView.includes('الاستراحة المحلية'));
  assert.ok(statusView.includes('showDailyUsage = false'));
  assert.ok(statusView.includes('{showDailyUsage && Boolean(onOpenUsageAnalytics) && ('));
  assert.ok(portalPreview.includes('showDailyUsage={isVerifiedSession}'));

  // Zero fake/demo cards or identitytoolkit revoked-check errors
  const qrModal = fs.readFileSync(
    path.join(srcRoot, 'components/portal/QRScannerModal.tsx'),
    'utf8'
  );
  assert.ok(!qrModal.includes('qr-demo-scan-btn'));
  assert.ok(!qrModal.includes('99551122'));

  const serverRoot = path.resolve(process.cwd(), 'server');
  assert.equal(
    fs.existsSync(path.join(serverRoot, 'wheelControlHandler.ts')),
    false,
    'Legacy wheelControlHandler.ts must be deleted'
  );
  const restCore = fs.readFileSync(
    path.join(serverRoot, 'firestoreRestCore.ts'),
    'utf8'
  );
  const nitroHandler = fs.readFileSync(
    path.join(serverRoot, 'nitroCardsHandler.ts'),
    'utf8'
  );
  const adHandler = fs.readFileSync(
    path.join(serverRoot, 'adRewardHandler.ts'),
    'utf8'
  );
  assert.ok(!restCore.includes('verifyIdToken(idToken, true)'));
  assert.ok(!nitroHandler.includes('verifyIdToken(idToken, true)'));
  assert.ok(!adHandler.includes('verifyIdToken(idToken, true)'));
  assert.ok(nitroHandler.includes('/api/nitro-cards/claim-card-attempts'));

  const utilityFooter = fs.readFileSync(
    path.join(srcRoot, 'components/portal/UtilityActionGrid.tsx'),
    'utf8'
  );
  const cyberSignature = fs.readFileSync(
    path.join(srcRoot, 'components/portal/CyberEngineerSignature.tsx'),
    'utf8'
  );
  const hudThemeCss = fs.readFileSync(
    path.join(srcRoot, 'styles/hudTheme.css'),
    'utf8'
  );
  assert.ok(utilityFooter.includes('data-testid="developer-signature-footer"'));
  assert.ok(utilityFooter.includes('<CyberEngineerSignature'));
  assert.ok(!utilityFooter.includes('mt-signature-emblem'));
  assert.ok(!utilityFooter.includes('mtSigMGrad'));
  assert.ok(!cyberSignature.includes('Developed by'));
  assert.ok(cyberSignature.includes('Eng.MT / م. محمد طه'));
  assert.ok(cyberSignature.includes('مصمم التطبيق / مبرمج الشبكات'));
  assert.ok(cyberSignature.includes('cyber-sig-laser'));
  assert.ok(hudThemeCss.includes('--mt-sig-name-grad'));
  assert.ok(hudThemeCss.includes('.dark {'));

  // Regression guard for phase-5 cleanup: zero test buttons, external QR link, 15s countdown, or hardcoded identities
  const luckGames = fs.readFileSync(
    path.join(srcRoot, 'components/portal/LuckGamesView.tsx'),
    'utf8'
  );
  const firebaseSvc = fs.readFileSync(
    path.join(srcRoot, 'services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(!moreAndSettings.includes('تجربة التنبيه'));
  assert.ok(!portalPreview.includes('onTriggerTestAlert'));
  assert.ok(!portalPreview.includes('ahmedqrraed'));
  assert.ok(!qrModal.includes('ahmedqrraed'));
  assert.ok(!utilityFooter.includes('img/1.jpg'));
  assert.ok(!luckGames.includes('ACTIVATION_SECONDS'));
  assert.ok(!firebaseSvc.includes('770000000'));
  assert.ok(!firebaseSvc.includes('user@nitro.local'));
  assert.ok(portalPreview.includes('countUnreadAdminSupportMessages'));
  assert.ok(portalPreview.includes('needsGoogleProfileCompletion'));
});

test('Voucher logout clears session username and resets header label to disconnected', () => {
  const activeSession: SimulatedSession = {
    loggedIn: true,
    username: '77123456',
    ip: '10.0.0.15',
    speedValue: '2M',
    blockGoogleUpdates: true,
    bytesIn: 1024,
    bytesOut: 2048,
    remainBytesTotal: 500_000,
    sessionTimeLeft: '1h0m0s',
    uptime: '0h10m0s',
  };

  assert.equal(
    resolveHeaderAccountLabel({
      loggedIn: activeSession.loggedIn,
      username: activeSession.username,
      isAdmin: false,
    }),
    '7712**'
  );

  // Even if loggedIn is false with a stale username, header label must NOT show voucher code
  assert.equal(
    resolveHeaderAccountLabel({
      loggedIn: false,
      username: '77123456',
      isAdmin: false,
    }),
    'غير متصل'
  );

  const cleared = createClearedVoucherSession(activeSession);
  assert.equal(cleared.loggedIn, false);
  assert.equal(cleared.username, '');
  assert.equal(cleared.bytesIn, 0);
  assert.equal(cleared.bytesOut, 0);
  assert.equal(cleared.remainBytesTotal, 0);
  assert.equal(cleared.sessionTimeLeft, '');
  assert.equal(cleared.uptime, '0h0m0s');
  assert.equal(cleared.blockGoogleUpdates, true);
  assert.equal(
    resolveHeaderAccountLabel({
      loggedIn: cleared.loggedIn,
      username: cleared.username,
      isAdmin: false,
    }),
    'غير متصل'
  );
  assert.equal(
    resolveHeaderAccountLabel({
      loggedIn: false,
      username: '',
      isAdmin: true,
      adminDisplayName: 'MT',
    }),
    'الإدارة MT'
  );
  assert.equal(
    resolveHeaderAccountLabel({
      loggedIn: true,
      username: '',
      isAdmin: false,
    }),
    'متصل'
  );
});

test('Header profile button displays user name when logged in and إنشاء حساب for guests or missing names', () => {
  assert.equal(
    resolveHeaderProfileButtonLabel({
      isVerifiedSession: false,
      customerName: 'Mohammed Taha',
      isAdmin: false,
    }),
    'إنشاء حساب'
  );
  assert.equal(
    resolveHeaderProfileButtonLabel({
      isVerifiedSession: true,
      customerName: '   ',
      isAdmin: false,
    }),
    'إنشاء حساب'
  );
  assert.equal(
    resolveHeaderProfileButtonLabel({
      isVerifiedSession: true,
      customerName: '  Mohammed Taha  ',
      isAdmin: false,
    }),
    'Mohammed Taha'
  );
  assert.equal(
    resolveHeaderProfileButtonLabel({
      isVerifiedSession: true,
      customerName: '',
      isAdmin: true,
      adminDisplayName: 'MT',
    }),
    'MT'
  );

  const portalPreviewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PortalPreview.tsx'),
    'utf8'
  );
  assert.ok(portalPreviewSrc.includes("setProfileAuthMode('register')"));
  assert.ok(portalPreviewSrc.includes('initialAuthMode={profileAuthMode}'));
  assert.ok(portalPreviewSrc.includes('authModeSignal={profileAuthModeSignal}'));

  const profileAuthSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(profileAuthSrc.includes("initialAuthMode = 'login'"));
  assert.ok(profileAuthSrc.includes('setMode(initialAuthMode);'));
});
