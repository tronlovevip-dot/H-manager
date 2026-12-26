import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateRecordingByteBudget,
  MAX_SUPPORT_AUDIO_RAW_BYTES,
  WARN_SUPPORT_AUDIO_RAW_BYTES,
} from './supportMediaLogic';
import {
  detectRecommendedOemGuide,
  PERMISSION_OEM_GUIDES,
} from './permissionsOnboardingLogic';
import { formatArabicKickoffTime } from './rewardsHubConfig';
import { shouldEnableLiteGlassMode } from './devicePerformanceMode';

test('evaluateRecordingByteBudget flags 80% warning and hard cap accurately', () => {
  const start = evaluateRecordingByteBudget(0);
  assert.equal(start.nearLimit, false);
  assert.equal(start.exceeded, false);
  assert.equal(start.ratio, 0);

  const warn = evaluateRecordingByteBudget(WARN_SUPPORT_AUDIO_RAW_BYTES);
  assert.equal(warn.nearLimit, true);
  assert.equal(warn.exceeded, false);
  assert.ok(warn.ratio >= 0.79);

  const capped = evaluateRecordingByteBudget(MAX_SUPPORT_AUDIO_RAW_BYTES);
  assert.equal(capped.nearLimit, true);
  assert.equal(capped.exceeded, true);
  assert.equal(capped.ratio, 1);
});

test('detectRecommendedOemGuide detects popular Yemen budget Android manufacturers', () => {
  assert.equal(detectRecommendedOemGuide('Mozilla/5.0 Redmi Note 11', 33), 'xiaomi');
  assert.equal(detectRecommendedOemGuide('Mozilla/5.0 Infinix X6815', 31), 'transsion');
  assert.equal(detectRecommendedOemGuide('Mozilla/5.0 TECNO KG5k', 31), 'transsion');
  assert.equal(detectRecommendedOemGuide('Mozilla/5.0 SM-A145F', 34), 'samsung');
  assert.equal(detectRecommendedOemGuide('Mozilla/5.0 Generic Android', 34), 'android13');
  assert.equal(PERMISSION_OEM_GUIDES.length, 4);
  for (const guide of PERMISSION_OEM_GUIDES) {
    assert.ok(guide.stepsAr.length >= 3);
  }
});

test('shouldEnableLiteGlassMode activates only on low-memory, low-core, or reduced-motion devices', () => {
  assert.equal(shouldEnableLiteGlassMode({ deviceMemory: 2, hardwareConcurrency: 8 }), true);
  assert.equal(shouldEnableLiteGlassMode({ deviceMemory: 4, hardwareConcurrency: 8 }), true);
  assert.equal(shouldEnableLiteGlassMode({ deviceMemory: 8, hardwareConcurrency: 4 }), true);
  assert.equal(shouldEnableLiteGlassMode({ prefersReducedMotion: true }), true);
  assert.equal(shouldEnableLiteGlassMode({ deviceMemory: 8, hardwareConcurrency: 8 }), false);
  assert.equal(shouldEnableLiteGlassMode({}), false);
});

test('formatArabicKickoffTime outputs deterministic Latin digits in ar-YE locale', () => {
  const formatted = formatArabicKickoffTime('2026-12-25T18:30:00Z');
  assert.ok(formatted.length > 0 && formatted !== '—');
  assert.match(formatted, /[0-9]/);
});

test('Android firewall revoke notification and Android 15 monitor WorkManager fallback are wired', () => {
  const root = process.cwd();
  const vpnKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/firewall/NitroAppFirewallVpnService.kt'),
    'utf8'
  );
  const helperKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  const monitorKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/alerts/AppUsageMonitorService.kt'),
    'utf8'
  );

  assert.ok(helperKt.includes('NOTIFICATION_ID_FIREWALL_REVOKED'));
  assert.ok(helperKt.includes('fun notifyFirewallRevoked('));
  assert.ok(helperKt.includes('fun cancelFirewallRevokedNotification('));
  assert.ok(vpnKt.includes('NitroNotificationHelper.notifyFirewallRevoked('));
  assert.ok(vpnKt.includes('NitroNotificationHelper.cancelFirewallRevokedNotification('));
  assert.ok(monitorKt.includes('UsageAlertWorker.schedulePeriodic('));
  assert.ok(monitorKt.includes('UsageAlertWorker.runImmediateOnce('));
});
