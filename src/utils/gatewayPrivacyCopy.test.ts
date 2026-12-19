import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import {
  getLiveConnectionHealthPresentation,
  getRuntimeStateSummaryAr,
} from './liveNotificationLogic';
import { resolveHotspotGatewayUrls } from './mikrotikGateway';

const FORBIDDEN_GATEWAY_COPY_RE = /بوابة|البوابة|هوتسبوت|جسر الميكروتيك|في الراوتر/;

test('user-facing portal, subscriber, admin UI, and metadata never expose gateway name or 10.0.0.1 copy', () => {
  const root = process.cwd();
  const uiFilesToGuard = [
    'index.html',
    'metadata.json',
    'src/components/PortalPreview.tsx',
    'src/components/NitroNetworkGuardGate.tsx',
    'src/components/ErrorBoundary.tsx',
    'src/components/portal/LiveSessionTelemetry.tsx',
    'src/components/portal/UtilitySideDrawer.tsx',
    'src/components/portal/SmartLiveNotificationCard.tsx',
    'src/components/portal/UsageAnalyticsView.tsx',
    'src/components/portal/RejectedVoucherNoticeModal.tsx',
    'src/components/portal/OnboardingAppScreenPreview.tsx',
    'src/components/portal/PasswordResetActionView.tsx',
    'src/components/portal/admin/AdminDropdownContentSection.tsx',
    'src/components/portal/admin/AdminTopConsumersSection.tsx',
    'src/components/portal/admin/AdminCustomersSection.tsx',
    'src/components/portal/admin/AdminAdsControlSection.tsx',
    'src/components/portal/admin/AdminWheelControlSection.tsx',
    'src/state/useHotspotSessionDomain.ts',
    'src/utils/mikrotikGateway.ts',
    'src/utils/mikrotikBridge.ts',
    'src/utils/liveNotificationLogic.ts',
    'src/utils/networkGuardLogic.ts',
    'src/utils/rejectedVoucherAnalysisLogic.ts',
    'src/utils/wheelControlLogic.ts',
    'src/utils/dropdownContentLogic.ts',
    'src/utils/speedTestEngine.ts',
    'src/utils/adminManagementLogic.ts',
    'src/utils/adminControlHubLogic.ts',
  ];

  for (const rel of uiFilesToGuard) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(
      content,
      FORBIDDEN_GATEWAY_COPY_RE,
      `Found forbidden gateway terminology in ${rel}`
    );
  }

  // Ensure default welcome messages do not expose 10.0.0.1 while internal loginEndpoint stays intact
  assert.ok(!DEFAULT_HOTSPOT_CONFIG.welcomeMessage.includes('10.0.0.1'));
  assert.equal(resolveHotspotGatewayUrls(DEFAULT_HOTSPOT_CONFIG.loginEndpoint).host, '10.0.0.1');

  // Ensure live notification Arabic presentations use النظام instead of البوابة or gateway host IP
  const unreachable = getLiveConnectionHealthPresentation('GATEWAY_UNREACHABLE', '10.0.0.1');
  assert.match(unreachable.labelAr, /النظام/);
  assert.doesNotMatch(unreachable.labelAr, FORBIDDEN_GATEWAY_COPY_RE);
  assert.doesNotMatch(unreachable.detailAr, FORBIDDEN_GATEWAY_COPY_RE);
  assert.ok(!unreachable.detailAr.includes('10.0.0.1'));

  const connected = getLiveConnectionHealthPresentation('CONNECTED', '10.0.0.1');
  assert.ok(!connected.detailAr.includes('10.0.0.1'));
  assert.doesNotMatch(connected.detailAr, FORBIDDEN_GATEWAY_COPY_RE);

  const waiting = getRuntimeStateSummaryAr('WAITING_LOGIN');
  assert.doesNotMatch(waiting.detailAr, FORBIDDEN_GATEWAY_COPY_RE);
});

test('Android Kotlin user-facing error strings and notification copy never leak gateway name or IP', () => {
  const root = process.cwd();
  const androidFilesToGuard = [
    'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt',
    'app/src/main/java/com/nitro/hotspot/data/repository/HotspotRepository.kt',
    'app/src/main/java/com/nitro/hotspot/data/repository/SpeedTestRepository.kt',
    'app/src/main/java/com/nitro/hotspot/data/repository/DefaultHotspotConfig.kt',
    'app/src/main/java/com/nitro/hotspot/alerts/NitroLiveNotificationMath.kt',
    'app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt',
    'app/src/main/java/com/nitro/hotspot/utils/DropdownContentMath.kt',
    'app/src/main/java/com/nitro/hotspot/utils/AdminControlHubMath.kt',
  ];

  for (const rel of androidFilesToGuard) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(
      content,
      FORBIDDEN_GATEWAY_COPY_RE,
      `Found forbidden gateway terminology in ${rel}`
    );
  }

  // Confirm internal routing endpoint remains intact in Android DefaultHotspotConfig
  const androidDefaultCfg = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/data/repository/DefaultHotspotConfig.kt'),
    'utf8'
  );
  assert.match(androidDefaultCfg, /loginEndpoint = "http:\/\/10\.0\.0\.1\/login"/);
  assert.doesNotMatch(androidDefaultCfg, /welcomeMessage = "[^"]*10\.0\.0\.1/);
});
