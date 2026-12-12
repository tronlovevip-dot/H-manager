import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SMART_ALERT_SETTINGS,
  evaluateSmartAlerts,
} from './smartAlertsEngine.ts';

test('evaluateSmartAlerts detects spikes, enforces cooldowns, and maps 4 severity levels', () => {
  const now = 10_000_000;
  const mb = 1024 * 1024;

  const firstRun = evaluateSmartAlerts({
    samples: [
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        consumedBytesInWindow: 280 * mb,
        baselineBytesPerWindow: 60 * mb,
      },
      {
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        consumedBytesInWindow: 20 * mb,
        baselineBytesPerWindow: 15 * mb,
      },
    ],
    settings: DEFAULT_SMART_ALERT_SETTINGS,
    quotaPercentRemaining: 65,
    nowMillis: now,
    recentEvents: [],
  });

  assert.equal(firstRun.triggeredEvents.length, 1);
  assert.equal(firstRun.triggeredEvents[0].severity, 'rapid-drain');
  assert.equal(firstRun.highestSeverity, 'rapid-drain');

  // Cooldown prevents duplicate notification within 20 minutes
  const duringCooldown = evaluateSmartAlerts({
    samples: [
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        consumedBytesInWindow: 290 * mb,
        baselineBytesPerWindow: 60 * mb,
      },
    ],
    settings: DEFAULT_SMART_ALERT_SETTINGS,
    quotaPercentRemaining: 60,
    nowMillis: now + 5 * 60_000,
    recentEvents: firstRun.triggeredEvents,
  });
  assert.equal(duringCooldown.triggeredEvents.length, 0);

  // Low quota escalates active high-usage app to quota-low
  const lowQuota = evaluateSmartAlerts({
    samples: [
      {
        packageName: 'com.zhiliaoapp.musically',
        appName: 'TikTok',
        consumedBytesInWindow: 150 * mb,
        baselineBytesPerWindow: 50 * mb,
      },
    ],
    settings: {
      ...DEFAULT_SMART_ALERT_SETTINGS,
      excludedPackages: ['com.google.android.youtube'],
    },
    quotaPercentRemaining: 10,
    nowMillis: now,
    recentEvents: [],
  });
  assert.equal(lowQuota.triggeredEvents.length, 1);
  assert.equal(lowQuota.triggeredEvents[0].severity, 'quota-low');
  assert.equal(lowQuota.highestSeverity, 'quota-low');
});
