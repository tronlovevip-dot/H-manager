import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampUpdatePercent,
  computeDownloadStagePercent,
  computeExtractionStagePercent,
  formatUpdateTransferBytes,
  normalizeOtaProgressPayload,
  parseRemoteVersionManifest,
  resolveUpdateChangelogItems,
  resolveUpdateStageLabelAr,
  shouldShowUpdateProgressBanner,
} from './appUpdateProgressLogic';

test('clampUpdatePercent clamps out-of-range and non-finite inputs safely', () => {
  assert.equal(clampUpdatePercent(-12), 0);
  assert.equal(clampUpdatePercent(42.6), 43);
  assert.equal(clampUpdatePercent(155), 100);
  assert.equal(clampUpdatePercent(Number.NaN), 0);
});

test('computeDownloadStagePercent and computeExtractionStagePercent advance monotonically across 12..90%', () => {
  assert.equal(computeDownloadStagePercent(0, 1000), 12);
  assert.equal(computeDownloadStagePercent(500, 1000), 43);
  assert.equal(computeDownloadStagePercent(1000, 1000), 74);

  const unknownLengthMid = computeDownloadStagePercent(1024 * 1024, 0);
  assert.ok(unknownLengthMid > 12 && unknownLengthMid < 74);

  assert.equal(computeExtractionStagePercent(0, 40), 75);
  assert.equal(computeExtractionStagePercent(40, 40), 90);
});

test('normalizeOtaProgressPayload parses progress percentage, stage, and Arabic changelog', () => {
  const normalized = normalizeOtaProgressPayload({
    stage: 'DOWNLOADING',
    percent: 58,
    version: 1770009999,
    buildNumber: 84,
    title: 'تحديث نيترو #84',
    summary: 'إضافة شريط تقدم التحديث وتوحيد تبويب الدعم',
    changelog: [
      'شريط تقدم مئوي أثناء تثبيت التحديثات',
      'توحيد واجهة الدعم للعملاء مع لوحة الإدارة',
    ],
    downloadedBytes: 1_200_000,
    totalBytes: 2_000_000,
  });

  assert.ok(normalized);
  assert.equal(normalized.stage, 'DOWNLOADING');
  assert.equal(normalized.percent, 58);
  assert.equal(normalized.buildNumber, 84);
  assert.equal(normalized.changelog.length, 2);
  assert.ok(normalized.stageLabelAr.includes('58%'));
  assert.equal(
    formatUpdateTransferBytes(normalized.downloadedBytes, normalized.totalBytes),
    '1.1 MB / 1.9 MB'
  );
  assert.equal(shouldShowUpdateProgressBanner(normalized, null), true);

  // Ready state forces 100% and respects per-version dismissal
  const ready = normalizeOtaProgressPayload({
    stage: 'READY',
    percent: 96,
    version: 1770009999,
  });
  assert.ok(ready);
  assert.equal(ready.percent, 100);
  assert.equal(shouldShowUpdateProgressBanner(ready, null), true);
  assert.equal(shouldShowUpdateProgressBanner(ready, 1770009999), false);
});

test('parseRemoteVersionManifest accepts HTTPS manifest with changelog and rejects HTTP', () => {
  const valid = parseRemoteVersionManifest({
    version: 1770010000,
    buildNumber: 91,
    zipUrl: 'https://github.com/org/repo/releases/download/ota-latest/update.zip',
    updatedAt: '2026-12-26T10:00:00Z',
    title: 'تحديث نيترو #91',
    summary: 'تحسينات الأداء',
    changelog: ['ميزة شريط التحديثات', 'تحديث تبويب الدعم'],
  });
  assert.ok(valid);
  assert.equal(valid.buildNumber, 91);
  assert.deepEqual(valid.changelog, ['ميزة شريط التحديثات', 'تحديث تبويب الدعم']);

  assert.equal(
    parseRemoteVersionManifest({
      version: 100,
      zipUrl: 'http://insecure.example/update.zip',
    }),
    null
  );
});

test('resolveUpdateChangelogItems falls back cleanly when manifest has summary or empty notes', () => {
  const fromSummary = resolveUpdateChangelogItems({
    title: 'تحديث',
    summary: 'إصلاح تسجيل الكرت • تسريع التحديثات',
    changelog: [],
  });
  assert.deepEqual(fromSummary, ['إصلاح تسجيل الكرت', 'تسريع التحديثات']);

  const fallback = resolveUpdateChangelogItems({
    title: 'تحديث',
    summary: '',
    changelog: [],
  });
  assert.ok(fallback.length >= 2);
  assert.ok(resolveUpdateStageLabelAr('ACTIVATING', 97).includes('تثبيت'));
});

test('Integration contracts: Android OTA progress, workflow release notes, and Customer/Admin unified Support tab', () => {
  const root = process.cwd();
  const otaKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/ota/NitroOtaManager.kt'),
    'utf8'
  );
  const mainActivityKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/MainActivity.kt'),
    'utf8'
  );
  const bridgeKt = fs.readFileSync(
    path.join(root, 'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'),
    'utf8'
  );
  const otaWorkflow = fs.readFileSync(
    path.join(root, '.github/workflows/ota-web-release.yml'),
    'utf8'
  );
  const supportChat = fs.readFileSync(
    path.join(root, 'src/components/portal/SupportChatView.tsx'),
    'utf8'
  );
  const bottomNav = fs.readFileSync(
    path.join(root, 'src/components/portal/BottomNavBar.tsx'),
    'utf8'
  );
  const updateCard = fs.readFileSync(
    path.join(root, 'src/components/portal/AppUpdateProgressCard.tsx'),
    'utf8'
  );

  assert.ok(otaKt.includes('getProgressStateJson'), 'NitroOtaManager must expose live progress JSON');
  assert.ok(otaKt.includes('changelog'), 'NitroOtaManager must parse changelog notes');
  assert.ok(mainActivityKt.includes('nitro:ota-progress'), 'MainActivity must dispatch nitro:ota-progress to WebView');
  assert.ok(bridgeKt.includes('getOtaProgressJson'), 'NitroWebBridge must expose getOtaProgressJson');
  assert.ok(bridgeKt.includes('applyReadyOtaUpdateNow'), 'NitroWebBridge must expose applyReadyOtaUpdateNow');
  assert.ok(otaWorkflow.includes('changelog'), 'OTA release workflow must emit changelog notes into version.json');

  // Compact update card keeps only header metadata, transfer bytes, percentage, and progress bar
  assert.ok(updateCard.includes('app-update-progress-bar'), 'AppUpdateProgressCard must render progress bar');
  assert.ok(updateCard.includes('app-update-transfer-bytes'), 'AppUpdateProgressCard must render transfer bytes');
  assert.ok(!updateCard.includes('app-update-changelog-box'), 'AppUpdateProgressCard must not render verbose changelog box');
  assert.ok(!updateCard.includes('/ 100%'), 'AppUpdateProgressCard must not duplicate percentage as X% / 100%');

  // Customer Support tab uses AdminInboxSection viewport sheet + MessageSquare tab icon
  assert.ok(supportChat.includes('computeAdminChatViewportFrame'), 'SupportChatView must sync mobile viewport sheet like AdminInboxSection');
  assert.ok(supportChat.includes('createPortal'), 'SupportChatView must portal full-viewport mobile sheet like AdminInboxSection');
  assert.ok(supportChat.includes('useHardwareBackHandler'), 'SupportChatView must support hardware back like AdminInboxSection');
  assert.ok(bottomNav.includes("id: 'chat', label: 'الدعم', Icon: MessageSquare"), 'Customer Support nav tab must use MessageSquare icon matching Admin');
});
