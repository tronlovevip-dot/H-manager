import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIsolatedUpdateDir,
  buildTempZipPath,
  computeSha256Hex,
  createDefaultOtaInstalledState,
  evaluateBootStateOnStartup,
  inspectZipArchiveEntries,
  OTA_BOOT_HEALTH_TIMEOUT_MS,
  OTA_MAX_EXTRACTED_BYTES,
  OTA_MAX_ZIP_BYTES,
  stripFileUriScheme,
  transitionToConfirmedBoot,
  transitionToPendingBoot,
  transitionToWatchdogRollback,
  validateCompressedZipSize,
  validateExtractedCumulativeSize,
  validateExtractedIndexHtml,
  validateZipEntryPath,
  verifySha256Digest,
} from './otaEngineLogic';

test('size guards strictly enforce 50MB compressed and 150MB uncompressed limits', () => {
  assert.equal(validateCompressedZipSize(1024).valid, true);
  assert.equal(validateCompressedZipSize(OTA_MAX_ZIP_BYTES).valid, true);
  assert.equal(validateCompressedZipSize(OTA_MAX_ZIP_BYTES + 1).valid, false);
  assert.equal(validateCompressedZipSize(0).valid, false);

  assert.equal(validateExtractedCumulativeSize(OTA_MAX_EXTRACTED_BYTES).valid, true);
  assert.equal(validateExtractedCumulativeSize(OTA_MAX_EXTRACTED_BYTES + 1).valid, false);
});

test('SHA-256 computation and constant-time verification match exact digest and reject tampering', async () => {
  const payload = new TextEncoder().encode('nitro-5g-net-ota-bundle-v1');
  const digest = await computeSha256Hex(payload);
  assert.equal(digest.length, 64);
  assert.equal(verifySha256Digest(digest, digest.toUpperCase()), true);

  const tampered = `${digest.slice(0, 63)}${digest.endsWith('0') ? '1' : '0'}`;
  assert.equal(verifySha256Digest(digest, tampered), false);
  assert.equal(verifySha256Digest('short', digest), false);
});

test('Zip Slip guard blocks path traversal, absolute paths, backslashes, symlinks, dotfiles, and dangerous executables', () => {
  // Valid web assets
  assert.equal(validateZipEntryPath('index.html', false).safe, true);
  assert.equal(validateZipEntryPath('assets/index-Abc123.js', false).safe, true);
  assert.equal(validateZipEntryPath('assets/fonts/cairo.woff2', false).safe, true);
  assert.equal(validateZipEntryPath('assets/', true).safe, true);

  // Zip Slip traversal attacks
  assert.equal(validateZipEntryPath('../evil.html', false).safe, false);
  assert.equal(validateZipEntryPath('assets/../../etc/passwd', false).safe, false);
  assert.equal(validateZipEntryPath('..\\evil.js', false).safe, false);
  assert.equal(validateZipEntryPath('/etc/shadow', false).safe, false);
  assert.equal(validateZipEntryPath('C:/Windows/win.ini', false).safe, false);

  // Symlink attack (Unix S_IFLNK = 0o120000)
  assert.equal(validateZipEntryPath('assets/link.js', false, 0o120777).safe, false);

  // Unexpected dotfiles & executable payloads
  assert.equal(validateZipEntryPath('.env', false).safe, false);
  assert.equal(validateZipEntryPath('assets/.htaccess', false).safe, false);
  assert.equal(validateZipEntryPath('payload.sh', false).safe, false);
  assert.equal(validateZipEntryPath('native.so', false).safe, false);
  assert.equal(validateZipEntryPath('dropper.apk', false).safe, false);
  assert.equal(validateZipEntryPath('__MACOSX/index.html', false).safe, false);
});

test('inspectZipArchiveEntries requires root index.html and rejects Zip Bombs before extraction', () => {
  const validBundle = inspectZipArchiveEntries([
    { name: 'index.html', isDirectory: false, uncompressedSize: 2048 },
    { name: 'assets/', isDirectory: true },
    { name: 'assets/app.js', isDirectory: false, uncompressedSize: 500_000 },
  ]);
  assert.equal(validBundle.valid, true);
  assert.equal(validBundle.hasRootIndexHtml, true);
  assert.equal(validBundle.fileCount, 2);

  const missingIndex = inspectZipArchiveEntries([
    { name: 'assets/app.js', isDirectory: false, uncompressedSize: 1024 },
  ]);
  assert.equal(missingIndex.valid, false);

  const zipBomb = inspectZipArchiveEntries([
    { name: 'index.html', isDirectory: false, uncompressedSize: 2048 },
    { name: 'assets/huge.js', isDirectory: false, uncompressedSize: OTA_MAX_EXTRACTED_BYTES + 10 },
  ]);
  assert.equal(zipBomb.valid, false);
});

test('validateExtractedIndexHtml verifies structural integrity before WebView switch', () => {
  const validHtml =
    '<!doctype html><html lang="ar"><head><title>NITRO</title></head><body><div id="root"></div></body></html>';
  assert.equal(validateExtractedIndexHtml(validHtml).valid, true);
  assert.equal(validateExtractedIndexHtml('').valid, false);
  assert.equal(validateExtractedIndexHtml('<html>truncated').valid, false);
});

test('isolated update directory paths and file URI stripping behave predictably', () => {
  assert.equal(buildIsolatedUpdateDir(7), 'updates/v_7');
  assert.equal(buildTempZipPath(7), 'updates/tmp_v_7.zip');
  assert.equal(
    stripFileUriScheme('file:///data/user/0/com.nitro.hotspot/files/updates/v_7/'),
    '/data/user/0/com.nitro.hotspot/files/updates/v_7'
  );
  assert.throws(() => buildIsolatedUpdateDir(0));
});

test('Boot Health Handshake preserves old version until confirmBootHealth succeeds, then cleans up old dir', () => {
  // Start on stable v2
  const stableV2 = {
    ...createDefaultOtaInstalledState(),
    currentDeploymentVersion: 2,
    currentBundleDir: 'updates/v_2',
    currentServerBasePath: '/data/app/files/updates/v_2',
    bootStatus: 'stable' as const,
  };

  // Switch to v3 as pending_boot — v2 MUST be preserved!
  const pendingV3 = transitionToPendingBoot(stableV2, {
    deploymentVersion: 3,
    bundleDir: 'updates/v_3',
    serverBasePath: '/data/app/files/updates/v_3',
    nowMillis: 1_700_000_000_000,
  });
  assert.equal(pendingV3.bootStatus, 'pending_boot');
  assert.equal(pendingV3.currentDeploymentVersion, 3);
  assert.equal(pendingV3.previousDeploymentVersion, 2);
  assert.equal(pendingV3.previousBundleDir, 'updates/v_2');
  assert.equal(pendingV3.previousServerBasePath, '/data/app/files/updates/v_2');

  // Startup #1 after switch: arms 10-second health window and marks bootAttemptCount = 1
  const boot1 = evaluateBootStateOnStartup(pendingV3);
  assert.equal(boot1.type, 'START_HEALTH_WINDOW');
  if (boot1.type === 'START_HEALTH_WINDOW') {
    assert.equal(boot1.timeoutMs, OTA_BOOT_HEALTH_TIMEOUT_MS);
    assert.equal(boot1.nextState.bootAttemptCount, 1);

    // App mounts cleanly within 10s -> confirmBootHealth() marks stable and returns v2 dir for cleanup
    const confirmed = transitionToConfirmedBoot(boot1.nextState, 1_700_000_003_000);
    assert.equal(confirmed.wasPending, true);
    assert.equal(confirmed.nextState.bootStatus, 'stable');
    assert.equal(confirmed.nextState.currentDeploymentVersion, 3);
    assert.equal(confirmed.obsoleteBundleDirToDelete, 'updates/v_2');
  }
});

test('Boot Health Handshake automatically restores previous version on crash or 10s timeout', () => {
  const stableV2 = {
    ...createDefaultOtaInstalledState(),
    currentDeploymentVersion: 2,
    currentBundleDir: 'updates/v_2',
    currentServerBasePath: '/data/app/files/updates/v_2',
    bootStatus: 'stable' as const,
  };

  const pendingV3 = transitionToPendingBoot(stableV2, {
    deploymentVersion: 3,
    bundleDir: 'updates/v_3',
    serverBasePath: '/data/app/files/updates/v_3',
    nowMillis: 1_700_000_000_000,
  });

  // Boot 1 starts, marks attempt = 1, then crashes before confirmBootHealth()
  const boot1 = evaluateBootStateOnStartup(pendingV3);
  assert.equal(boot1.type, 'START_HEALTH_WINDOW');

  // Boot 2 detects failed prior boot (bootAttemptCount === 1) => AUTO_ROLLBACK_REQUIRED to v2!
  const boot2 = evaluateBootStateOnStartup(boot1.nextState);
  assert.equal(boot2.type, 'AUTO_ROLLBACK_REQUIRED');
  if (boot2.type === 'AUTO_ROLLBACK_REQUIRED') {
    assert.equal(boot2.restoreServerBasePath, '/data/app/files/updates/v_2');
    assert.equal(boot2.failedBundleDir, 'updates/v_3');
    assert.equal(boot2.failedDeploymentVersion, 3);
    assert.equal(boot2.nextState.bootStatus, 'stable');
    assert.equal(boot2.nextState.currentDeploymentVersion, 2);
    assert.equal(boot2.nextState.lastFailedDeploymentVersion, 3);
  }

  // Watchdog 10s timeout also triggers rollback to v2 cleanly
  const watchdogRollback = transitionToWatchdogRollback(boot1.nextState);
  assert.equal(watchdogRollback.restoreServerBasePath, '/data/app/files/updates/v_2');
  assert.equal(watchdogRollback.failedBundleDir, 'updates/v_3');
  assert.equal(watchdogRollback.nextState.currentDeploymentVersion, 2);
});
