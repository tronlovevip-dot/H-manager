import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SlidingWindowRateLimiter,
  encodeFirestoreValue,
  decodeFirestoreValue,
  toFirestoreFields,
  fromFirestoreFields,
  sanitizeArabicServerError,
  serverSha256Hex16,
  extractClientIpKey,
} from './firestoreRestCore';
import type { IncomingMessage } from 'node:http';

test('SlidingWindowRateLimiter allows up to limit, blocks excess with retryAfterSeconds, and resets after window', () => {
  const limiter = new SlidingWindowRateLimiter();
  const base = 1_700_000_000_000;

  const r1 = limiter.check({ key: 'uid1:ip1', limit: 3, windowMs: 10_000, nowMs: base });
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 2);
  assert.equal(r1.retryAfterSeconds, 0);

  const r2 = limiter.check({ key: 'uid1:ip1', limit: 3, windowMs: 10_000, nowMs: base + 1_000 });
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 1);

  const r3 = limiter.check({ key: 'uid1:ip1', limit: 3, windowMs: 10_000, nowMs: base + 2_000 });
  assert.equal(r3.allowed, true);
  assert.equal(r3.remaining, 0);

  // 4th request inside the window is rejected
  const r4 = limiter.check({ key: 'uid1:ip1', limit: 3, windowMs: 10_000, nowMs: base + 3_000 });
  assert.equal(r4.allowed, false);
  assert.equal(r4.remaining, 0);
  assert.equal(r4.retryAfterSeconds, 7);

  // Different identity key is isolated and allowed
  const other = limiter.check({ key: 'uid2:ip2', limit: 3, windowMs: 10_000, nowMs: base + 3_000 });
  assert.equal(other.allowed, true);
  assert.equal(other.remaining, 2);

  // Once the oldest timestamp expires (base + 10_001), request succeeds again
  const recovered = limiter.check({
    key: 'uid1:ip1',
    limit: 3,
    windowMs: 10_000,
    nowMs: base + 10_001,
  });
  assert.equal(recovered.allowed, true);
  assert.equal(recovered.remaining, 0);
});

test('Firestore REST value encoding and decoding round-trip all supported primitives', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  assert.deepEqual(encodeFirestoreValue('nitro'), { stringValue: 'nitro' });
  assert.deepEqual(encodeFirestoreValue(42), { integerValue: '42' });
  assert.deepEqual(encodeFirestoreValue(3.5), { doubleValue: 3.5 });
  assert.deepEqual(encodeFirestoreValue(true), { booleanValue: true });
  assert.deepEqual(encodeFirestoreValue(null), { nullValue: null });
  assert.deepEqual(encodeFirestoreValue(now), { timestampValue: '2026-12-10T12:00:00.000Z' });

  const fields = toFirestoreFields({
    title: 'جائزة نيترو',
    attempts: 6,
    ratio: 0.75,
    active: false,
    empty: null,
    ignored: undefined,
    createdAt: now,
  });
  assert.equal('ignored' in fields, false);

  const decoded = fromFirestoreFields(fields as unknown as Record<string, Record<string, unknown>>);
  assert.deepEqual(decoded, {
    title: 'جائزة نيترو',
    attempts: 6,
    ratio: 0.75,
    active: false,
    empty: null,
    createdAt: '2026-12-10T12:00:00.000Z',
  });
  assert.equal(decodeFirestoreValue(undefined), undefined);
});

test('sanitizeArabicServerError preserves safe Arabic errors and strips internal or URL errors', () => {
  const fallback = 'حدث خطأ غير متوقع.';
  assert.equal(
    sanitizeArabicServerError(new Error('مطلوب تسجيل الدخول أولاً.'), fallback),
    'مطلوب تسجيل الدخول أولاً.'
  );
  assert.equal(
    sanitizeArabicServerError(
      new Error('خطأ من https://firestore.googleapis.com/v1/projects/foo'),
      fallback
    ),
    fallback
  );
  assert.equal(
    sanitizeArabicServerError(new Error('PERMISSION_DENIED: missing privileges'), fallback),
    fallback
  );
  assert.equal(
    sanitizeArabicServerError(new Error('ECONNREFUSED 127.0.0.1:443'), fallback),
    fallback
  );
  assert.equal(sanitizeArabicServerError('non-error', fallback), fallback);
});

test('serverSha256Hex16 produces stable 16-char lowercase hex and normalizes card codes', () => {
  const h1 = serverSha256Hex16('  nitro-1234  ');
  const h2 = serverSha256Hex16('NITRO-1234');
  assert.equal(h1.length, 16);
  assert.match(h1, /^[0-9a-f]{16}$/);
  assert.equal(h1, h2);
});

test('extractClientIpKey reads first x-forwarded-for IP and falls back to socket address', () => {
  const req1 = {
    headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as IncomingMessage;
  assert.equal(extractClientIpKey(req1), '203.0.113.5');

  const req2 = {
    headers: {},
    socket: { remoteAddress: '192.168.1.44' },
  } as unknown as IncomingMessage;
  assert.equal(extractClientIpKey(req2), '192.168.1.44');
});
