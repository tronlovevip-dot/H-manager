import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_EXTERNAL_URL_PROTOCOLS,
  sanitizeExternalUrl,
} from './androidBridge';

test('sanitizeExternalUrl allows strictly whitelisted protocols (https, http, tel, sms, mailto)', () => {
  assert.deepEqual(
    Array.from(ALLOWED_EXTERNAL_URL_PROTOCOLS).sort(),
    ['http:', 'https:', 'mailto:', 'sms:', 'tel:']
  );

  assert.equal(
    sanitizeExternalUrl('https://wa.me/967771234567'),
    'https://wa.me/967771234567'
  );
  assert.equal(
    sanitizeExternalUrl('  HTTP://10.0.0.1/status  '),
    'http://10.0.0.1/status'
  );
  assert.equal(sanitizeExternalUrl('tel:+967771234567'), 'tel:+967771234567');
  assert.equal(sanitizeExternalUrl('sms:+967771234567'), 'sms:+967771234567');
  assert.equal(
    sanitizeExternalUrl('mailto:support@nitro.example'),
    'mailto:support@nitro.example'
  );
});

test('sanitizeExternalUrl rejects unsafe schemes (javascript, data, vbscript, file, intent) and malformed URLs', () => {
  const blockedUrls = [
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(document.cookie)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'intent://scan/#Intent;scheme=zxing;end',
    'blob:https://example.com/1234',
    'ftp://example.com/file.apk',
    'tel:',
    'sms:   ',
    'mailto:',
    'https://',
    '/relative/path',
    'not a url',
  ];

  for (const url of blockedUrls) {
    assert.equal(
      sanitizeExternalUrl(url),
      null,
      `Expected unsafe or malformed URL to be rejected: ${JSON.stringify(url)}`
    );
  }
});
