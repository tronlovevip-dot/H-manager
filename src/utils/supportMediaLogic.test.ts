import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupportMessagePreviewText,
  evaluateTripleTap,
  formatAudioDuration,
  MAX_SUPPORT_AUDIO_DATA_URL_CHARS,
  MAX_SUPPORT_IMAGE_DATA_URL_CHARS,
  normalizeAudioDataUrlMime,
  normalizeHiddenThreadUid,
  validateSupportMediaAttachment,
} from './supportMediaLogic';
import { filterAdminSupportThreads } from './adminHubLogic';
import type { AdminSupportThread } from '../types/nitroFeatures';

test('formatAudioDuration formats seconds into m:ss', () => {
  assert.equal(formatAudioDuration(0), '0:00');
  assert.equal(formatAudioDuration(9), '0:09');
  assert.equal(formatAudioDuration(65), '1:05');
  assert.equal(formatAudioDuration(-5), '0:00');
});

test('buildSupportMessagePreviewText favors caption then Arabic media label', () => {
  assert.equal(
    buildSupportMessagePreviewText({ text: '  فاتورة الدفع  ', mediaType: 'IMAGE' }),
    'فاتورة الدفع'
  );
  assert.equal(buildSupportMessagePreviewText({ mediaType: 'IMAGE' }), '📷 صورة');
  assert.equal(
    buildSupportMessagePreviewText({ mediaType: 'AUDIO', mediaDurationSeconds: 12 }),
    '🎤 رسالة صوتية (0:12)'
  );
});

test('validateSupportMediaAttachment accepts valid image/audio and rejects oversized or invalid payloads', () => {
  const validImg = validateSupportMediaAttachment({
    mediaType: 'IMAGE',
    mediaDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    mediaMimeType: 'image/jpeg',
    mediaFileName: 'shot.jpg',
  });
  assert.equal(validImg.ok, true);

  const invalidImg = validateSupportMediaAttachment({
    mediaType: 'IMAGE',
    mediaDataUrl: 'data:text/html;base64,PHNjcmlwdD4=',
    mediaMimeType: 'image/jpeg',
  });
  assert.equal(invalidImg.ok, false);

  const oversizedImg = validateSupportMediaAttachment({
    mediaType: 'IMAGE',
    mediaDataUrl: `data:image/jpeg;base64,${'A'.repeat(MAX_SUPPORT_IMAGE_DATA_URL_CHARS)}`,
    mediaMimeType: 'image/jpeg',
  });
  assert.equal(oversizedImg.ok, false);

  const validAudio = validateSupportMediaAttachment({
    mediaType: 'AUDIO',
    mediaDataUrl: 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEB',
    mediaMimeType: 'audio/webm',
    mediaDurationSeconds: 14,
  });
  assert.equal(validAudio.ok, true);
  if (validAudio.ok) {
    assert.equal(validAudio.normalized.mediaDurationSeconds, 14);
  }

  const oversizedAudio = validateSupportMediaAttachment({
    mediaType: 'AUDIO',
    mediaDataUrl: `data:audio/webm;base64,${'A'.repeat(MAX_SUPPORT_AUDIO_DATA_URL_CHARS)}`,
    mediaMimeType: 'audio/webm',
  });
  assert.equal(oversizedAudio.ok, false);
});

test('normalizeAudioDataUrlMime strips browser codec suffixes into clean base64 data URL', () => {
  const out = normalizeAudioDataUrlMime(
    'data:audio/webm;codecs=opus;base64,GkXfo59ChoEB',
    'audio/webm'
  );
  assert.equal(out.dataUrl, 'data:audio/webm;base64,GkXfo59ChoEB');
  assert.equal(out.mimeType, 'audio/webm');
});

test('evaluateTripleTap triggers strictly on 3 taps within window and resets', () => {
  const r1 = evaluateTripleTap([], 1000, 900);
  assert.equal(r1.triggered, false);
  const r2 = evaluateTripleTap(r1.nextTimestamps, 1300, 900);
  assert.equal(r2.triggered, false);
  const r3 = evaluateTripleTap(r2.nextTimestamps, 1700, 900);
  assert.equal(r3.triggered, true);
  assert.deepEqual(r3.nextTimestamps, []);

  // Expired tap outside window should not trigger
  const expired = evaluateTripleTap([1000, 1100], 2500, 900);
  assert.equal(expired.triggered, false);
  assert.deepEqual(expired.nextTimestamps, [2500]);
});

test('normalizeHiddenThreadUid returns safe Firestore doc IDs', () => {
  const id = normalizeHiddenThreadUid('vip_customer-01');
  assert.equal(id, 'hidden_vip_customer-01');
  const fallback = normalizeHiddenThreadUid('أحمد');
  assert.match(fallback, /^hidden_[a-zA-Z0-9_-]+$/);
});

test('filterAdminSupportThreads hides isHidden threads by default unless includeHidden=true', () => {
  const threads: AdminSupportThread[] = [
    {
      uid: 'u1',
      userName: 'ظاهر',
      userPhone: '771111111',
      lastMessage: 'مرحبا',
      updatedAtMillis: 2000,
      unreadByAdmin: 1,
      isHidden: false,
      messages: [],
    },
    {
      uid: 'u2',
      userName: 'مخفي',
      userPhone: '772222222',
      lastMessage: 'رسالة خاصة',
      updatedAtMillis: 3000,
      unreadByAdmin: 2,
      isHidden: true,
      messages: [],
    },
  ];
  assert.deepEqual(
    filterAdminSupportThreads({ threads, searchQuery: '', statusFilter: 'ALL' }).map(
      (t) => t.uid
    ),
    ['u1']
  );
  assert.deepEqual(
    filterAdminSupportThreads({
      threads,
      searchQuery: '',
      statusFilter: 'ALL',
      includeHidden: true,
    }).map((t) => t.uid),
    ['u2', 'u1']
  );
});

test('filterAdminSupportThreads prioritizes unread threads ahead of newer read threads', () => {
  const threads: AdminSupportThread[] = [
    {
      uid: 'read-newest',
      userName: 'مقروء أحدث',
      userPhone: '770000001',
      lastMessage: 'تم',
      updatedAtMillis: 9000,
      unreadByAdmin: 0,
      messages: [],
    },
    {
      uid: 'unread-older',
      userName: 'غير مقروء أقدم',
      userPhone: '770000002',
      lastMessage: 'أحتاج مساعدة',
      updatedAtMillis: 2000,
      unreadByAdmin: 1,
      messages: [],
    },
    {
      uid: 'unread-newer',
      userName: 'غير مقروء أحدث',
      userPhone: '770000003',
      lastMessage: 'عاجل',
      updatedAtMillis: 5000,
      unreadByAdmin: 3,
      messages: [],
    },
  ];

  assert.deepEqual(
    filterAdminSupportThreads({ threads, searchQuery: '', statusFilter: 'ALL' }).map(
      (t) => t.uid
    ),
    ['unread-newer', 'unread-older', 'read-newest']
  );
});

