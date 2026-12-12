import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractReleaseBodyField,
  findMatchingExistingOtaUpdate,
  normalizeGithubRepoSlug,
  parseGithubReleaseToOtaInput,
} from './githubOtaParser';
import type { OtaUpdateRecord } from '../types/ota';

const VALID_SHA = 'a'.repeat(64);

test('normalizeGithubRepoSlug accepts owner/repo and full GitHub URLs and rejects invalid values', () => {
  assert.equal(normalizeGithubRepoSlug('tronlo/nitro-hotspot'), 'tronlo/nitro-hotspot');
  assert.equal(
    normalizeGithubRepoSlug('https://github.com/tronlo/nitro-hotspot'),
    'tronlo/nitro-hotspot'
  );
  assert.equal(
    normalizeGithubRepoSlug('https://github.com/tronlo/nitro-hotspot.git/'),
    'tronlo/nitro-hotspot'
  );
  assert.equal(
    normalizeGithubRepoSlug('https://github.com/tronlo/nitro-hotspot/releases'),
    'tronlo/nitro-hotspot'
  );

  assert.throws(() => normalizeGithubRepoSlug(''), /يرجى إدخال/);
  assert.throws(() => normalizeGithubRepoSlug('https://gitlab.com/a/b'), /github\.com/);
  assert.throws(() => normalizeGithubRepoSlug('only-owner'), /صيغة المستودع/);
});

test('parseGithubReleaseToOtaInput parses workflow release body + update.zip + optional app-update.apk', () => {
  const body = `Automated OTA Web Bundle Release

- Version: \`1.0.15+9\`
- minNativeVersionCode: \`3\`
- SHA-256: \`${VALID_SHA.toUpperCase()}\`

Status in Firestore will remain \`pending\` until manually approved.`;

  assert.equal(extractReleaseBodyField(body, 'Version'), '1.0.15+9');
  assert.equal(extractReleaseBodyField(body, 'minNativeVersionCode'), '3');

  const parsed = parseGithubReleaseToOtaInput({
    tag_name: 'ota-v1.0.15+9-1234abc',
    name: 'OTA 1.0.15+9',
    body,
    published_at: '2026-12-12T08:00:00Z',
    html_url: 'https://github.com/tronlo/nitro/releases/tag/ota-v1.0.15+9-1234abc',
    assets: [
      {
        name: 'update.zip',
        browser_download_url:
          'https://github.com/tronlo/nitro/releases/download/ota-v1.0.15+9-1234abc/update.zip',
      },
      {
        name: 'app-update.apk',
        browser_download_url:
          'https://github.com/tronlo/nitro/releases/download/ota-v1.0.15+9-1234abc/app-update.apk',
      },
    ],
  });

  assert.equal(parsed.input.versionName, '1.0.15+9');
  assert.equal(parsed.input.minNativeVersionCode, 3);
  assert.equal(parsed.input.sha256, VALID_SHA);
  assert.equal(parsed.input.mandatory, true);
  assert.equal(parsed.hasApk, true);
  assert.ok(parsed.input.zipUrl.endsWith('/update.zip'));
  assert.ok(parsed.input.apkUrl?.endsWith('/app-update.apk'));
});

test('parseGithubReleaseToOtaInput handles releases without APK and rejects missing update.zip or SHA-256', () => {
  const withoutApk = parseGithubReleaseToOtaInput({
    tag_name: 'ota-v1.0.2-abcdef1',
    name: 'OTA 1.0.2',
    body: `- Version: \`1.0.2\`\n- minNativeVersionCode: \`1\`\n- SHA-256: \`${VALID_SHA}\``,
    assets: [
      {
        name: 'update.zip',
        browser_download_url:
          'https://github.com/tronlo/nitro/releases/download/ota-v1.0.2-abcdef1/update.zip',
      },
    ],
  });
  assert.equal(withoutApk.hasApk, false);
  assert.equal(withoutApk.input.apkUrl, undefined);

  assert.throws(
    () =>
      parseGithubReleaseToOtaInput({
        tag_name: 'ota-v1.0.3-abcdef1',
        body: `- SHA-256: \`${VALID_SHA}\``,
        assets: [],
      }),
    /update\.zip/
  );

  assert.throws(
    () =>
      parseGithubReleaseToOtaInput({
        tag_name: 'ota-v1.0.3-abcdef1',
        body: 'No checksum here',
        assets: [
          {
            name: 'update.zip',
            browser_download_url: 'https://github.com/tronlo/nitro/releases/download/v1/update.zip',
          },
        ],
      }),
    /SHA-256/
  );
});

test('findMatchingExistingOtaUpdate detects duplicates by SHA-256 or zipUrl', () => {
  const existing: OtaUpdateRecord[] = [
    {
      id: 'ota_v5_1',
      deploymentVersion: 5,
      versionName: '1.0.5',
      zipUrl: 'https://github.com/tronlo/nitro/releases/download/v5/update.zip',
      sha256: VALID_SHA,
      minNativeVersionCode: 1,
      comment: 'test',
      mandatory: true,
      status: 'pending',
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];

  assert.equal(
    findMatchingExistingOtaUpdate(existing, {
      sha256: VALID_SHA.toUpperCase(),
      zipUrl: 'https://other.example.com/update.zip',
    })?.id,
    'ota_v5_1'
  );

  assert.equal(
    findMatchingExistingOtaUpdate(existing, {
      sha256: 'b'.repeat(64),
      zipUrl: 'https://github.com/tronlo/nitro/releases/download/v5/update.zip',
    })?.id,
    'ota_v5_1'
  );

  assert.equal(
    findMatchingExistingOtaUpdate(existing, {
      sha256: 'b'.repeat(64),
      zipUrl: 'https://github.com/tronlo/nitro/releases/download/v6/update.zip',
    }),
    null
  );
});
