import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PORTAL_MEDIA_CONFIG,
  filterAvailableCloudApps,
  filterAvailableSliderImages,
  isCloudDownloadUrl,
  isCloudImageUrl,
  parsePortalMediaDoc,
  serializePortalMediaDoc,
} from './portalMediaLogic';

test('isCloudDownloadUrl accepts HTTPS cloud URLs and rejects local or placeholder APK links', () => {
  assert.equal(isCloudDownloadUrl(''), false);
  assert.equal(isCloudDownloadUrl('app1.apk'), false);
  assert.equal(isCloudDownloadUrl('http://10.0.0.1/app1.apk'), false);
  assert.equal(isCloudDownloadUrl('http://localhost:3000/app.apk'), false);
  assert.equal(isCloudDownloadUrl('http://example.com/app.apk'), false);
  assert.equal(
    isCloudDownloadUrl('https://firebasestorage.googleapis.com/v0/b/demo/o/app1.apk?alt=media'),
    true
  );
});

test('isCloudImageUrl validates cloud HTTPS URLs and compressed data URIs', () => {
  assert.equal(isCloudImageUrl('img/1.jpg'), false);
  assert.equal(isCloudImageUrl('http://10.0.0.1/img/1.jpg'), false);
  assert.equal(
    isCloudImageUrl('https://firebasestorage.googleapis.com/v0/b/demo/o/slide1.jpg?alt=media'),
    true
  );
  assert.equal(isCloudImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
});

test('filterAvailableCloudApps hides apps without real cloud download URLs', () => {
  const filtered = filterAvailableCloudApps([
    {
      id: '5g-nitro',
      name: '5G NITRO',
      description: 'Client portal',
      apkFile: '',
      icon: 'signal',
    },
    {
      id: 'nitro-media',
      name: 'نيترو ميديا',
      description: 'Media app',
      apkFile: 'app2.apk',
      icon: 'tv',
    },
    {
      id: 'nitro-vpn',
      name: 'NITRO VPN',
      description: 'VPN app',
      apkFile: 'https://cdn.example.com/nitro-vpn.apk',
      icon: 'shield',
    },
  ]);

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'nitro-vpn');
  assert.equal(filtered[0].apkFile, 'https://cdn.example.com/nitro-vpn.apk');
});

test('filterAvailableSliderImages filters invalid URLs and caps at 12 slides', () => {
  const input = [
    { id: 'bad', imageUrl: 'img/1.jpg', title: 'placeholder' },
    ...Array.from({ length: 14 }, (_, idx) => ({
      id: `s_${idx}`,
      imageUrl: `https://cdn.example.com/slide_${idx}.jpg`,
      title: `Slide ${idx}`,
    })),
  ];

  const filtered = filterAvailableSliderImages(input);
  assert.equal(filtered.length, 12);
  assert.equal(filtered[0].id, 's_0');
});

test('serializePortalMediaDoc and parsePortalMediaDoc round-trip valid cloud assets and strip fake URLs', () => {
  const payload = serializePortalMediaDoc({
    apps: [
      {
        id: 'app-local',
        name: 'Local App',
        description: 'Should strip url',
        apkFile: 'http://10.0.0.1/app1.apk',
        icon: 'signal',
      },
      {
        id: 'app-cloud',
        name: 'Cloud App',
        description: 'Valid URL',
        apkFile: 'https://storage.googleapis.com/nitro/app.apk',
        icon: 'tv',
      },
    ],
    sliderImages: [
      { id: 's1', imageUrl: 'https://storage.googleapis.com/nitro/banner.jpg', title: 'عرض' },
    ],
    sliderVisible: true,
  });

  const parsed = parsePortalMediaDoc(payload);
  assert.equal(parsed.sliderVisible, true);
  assert.equal(parsed.sliderImages.length, 1);
  assert.equal(parsed.apps.length, 2);
  assert.equal(parsed.apps[0].apkFile, '');
  assert.equal(parsed.apps[1].apkFile, 'https://storage.googleapis.com/nitro/app.apk');

  assert.deepEqual(parsePortalMediaDoc(null), DEFAULT_PORTAL_MEDIA_CONFIG);
});
