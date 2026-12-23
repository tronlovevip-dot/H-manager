import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import {
  applyDropdownContentToConfig,
  countTotalDropdownItems,
  extractDropdownContentFromConfig,
  moveArrayItem,
  parsePortalContentDoc,
  sanitizeDropdownContent,
  sanitizeSpeedOptions,
  serializePortalContentDoc,
  validateDropdownContent,
} from './dropdownContentLogic';

test('extractDropdownContentFromConfig captures all 3 dropdown windows accurately', () => {
  const extracted = extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
  assert.equal(extracted.packages.length, DEFAULT_HOTSPOT_CONFIG.packages.length);
  assert.equal(extracted.salesPoints.length, DEFAULT_HOTSPOT_CONFIG.salesPoints.length);
  assert.equal(extracted.note.length, DEFAULT_HOTSPOT_CONFIG.note.length);
  assert.equal(extracted.offers, DEFAULT_HOTSPOT_CONFIG.offers);
  assert.equal(extracted.whatsappNumber, DEFAULT_HOTSPOT_CONFIG.whatsappNumber);
  assert.equal(extracted.phoneNumber, DEFAULT_HOTSPOT_CONFIG.phoneNumber);
  assert.equal(extracted.loginEndpoint, DEFAULT_HOTSPOT_CONFIG.loginEndpoint);
});

test('validateDropdownContent rejects empty packages, blank titles/prices, and bad endpoints', () => {
  const base = extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
  assert.equal(validateDropdownContent(base).valid, true);

  assert.equal(
    validateDropdownContent({ ...base, packages: [] }).valid,
    false
  );
  assert.equal(
    validateDropdownContent({
      ...base,
      packages: [{ ...base.packages[0], title: '   ' }],
    }).valid,
    false
  );
  assert.equal(
    validateDropdownContent({
      ...base,
      packages: [{ ...base.packages[0], price: '' }],
    }).valid,
    false
  );
  assert.equal(
    validateDropdownContent({
      ...base,
      loginEndpoint: 'javascript:alert(1)',
    }).valid,
    false
  );
});

test('serializePortalContentDoc and parsePortalContentDoc round-trip edited prices, salesPoints, and notes', () => {
  const base = extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
  const edited = sanitizeDropdownContent({
    ...base,
    packages: [
      {
        title: 'باقة نيترو المعدلة',
        time: '12 ساعة',
        size: '1 جيجا',
        speed: '2M/4M',
        price: '300 ريال',
      },
    ],
    offers: 'عرض نهاية الأسبوع الجديد',
    salesPoints: ['بقالة النصر الرئيسية', 'سوبرماركت السلام'],
    note: ['ملاحظة محدثة من لوحة التحكم'],
    whatsappNumber: '+967770001122',
    phoneNumber: '770001122',
    loginEndpoint: 'http://10.0.0.1/login',
    updatedByUid: 'mt_admin_uid',
  });

  const docPayload = serializePortalContentDoc(edited);
  assert.equal(docPayload.setting_id, 'portal_content');
  assert.equal(docPayload.packages_count, 1);
  assert.equal(docPayload.sales_points_count, 2);
  assert.equal(docPayload.notes_count, 1);

  const parsed = parsePortalContentDoc({
    ...docPayload,
    updated_by_uid: 'mt_admin_uid',
  });
  assert.equal(parsed.packages[0].price, '300 ريال');
  assert.equal(parsed.packages[0].title, 'باقة نيترو المعدلة');
  assert.deepEqual(parsed.salesPoints, [
    'بقالة النصر الرئيسية',
    'سوبرماركت السلام',
  ]);
  assert.deepEqual(parsed.note, ['ملاحظة محدثة من لوحة التحكم']);
  assert.equal(parsed.whatsappNumber, '967770001122');
  assert.equal(parsed.updatedByUid, 'mt_admin_uid');

  const appliedConfig = applyDropdownContentToConfig(DEFAULT_HOTSPOT_CONFIG, parsed);
  assert.equal(appliedConfig.packages[0].price, '300 ريال');
  assert.equal(appliedConfig.salesPoints.length, 2);
  assert.equal(appliedConfig.offers, 'عرض نهاية الأسبوع الجديد');
});

test('moveArrayItem reorders items cleanly without mutating bounds', () => {
  assert.deepEqual(moveArrayItem(['a', 'b', 'c'], 1, 'up'), ['b', 'a', 'c']);
  assert.deepEqual(moveArrayItem(['a', 'b', 'c'], 1, 'down'), ['a', 'c', 'b']);
  assert.deepEqual(moveArrayItem(['a', 'b'], 0, 'up'), ['a', 'b']);
  assert.deepEqual(moveArrayItem(['a', 'b'], 1, 'down'), ['a', 'b']);
  assert.equal(
    countTotalDropdownItems({
      packages: [1, 2],
      salesPoints: ['x'],
      note: ['n1', 'n2', 'n3'],
    }),
    6
  );
});

test('speedOptions sanitize, validate, round-trip, and preserve defaults on legacy docs', () => {
  const cleaned = sanitizeSpeedOptions([
    { name: 'سرعة مخصصة', value: '6M/12M', visible: true, default: false },
    { name: 'مكررة', value: '6M/12M', visible: true, default: false },
    { name: 'مخفية', value: '1M/1M', visible: false, default: true },
  ]);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].value, '6M/12M');
  assert.equal(cleaned[0].default, true); // promoted because hidden item cannot remain default
  assert.equal(cleaned[1].default, false);

  const base = extractDropdownContentFromConfig(DEFAULT_HOTSPOT_CONFIG);
  assert.equal(
    validateDropdownContent({
      ...base,
      speedOptions: [{ name: 'خطأ', value: '2M|4M', visible: true, default: true }],
    }).valid,
    false
  );
  assert.equal(
    validateDropdownContent({
      ...base,
      speedOptions: [{ name: 'سرعة مخفية', value: '2M/4M', visible: false, default: false }],
    }).valid,
    false
  );

  const docPayload = serializePortalContentDoc({
    ...base,
    speedOptions: cleaned,
  });
  const parsed = parsePortalContentDoc({ ...docPayload });
  assert.deepEqual(parsed.speedOptions, cleaned);

  const applied = applyDropdownContentToConfig(DEFAULT_HOTSPOT_CONFIG, parsed);
  assert.equal(applied.speedOptions.length, 2);
  assert.equal(applied.speedOptions[0].value, '6M/12M');

  // Legacy Firestore doc without speedOptions falls back cleanly
  const legacyParsed = parsePortalContentDoc({
    setting_id: 'portal_content',
    content_json: JSON.stringify({
      packages: DEFAULT_HOTSPOT_CONFIG.packages,
      offers: 'عرض',
      salesPoints: [],
      networkBannerTitle: 'شبكة نيترو',
      textSlider1: '',
      whatsappNumber: '',
      phoneNumber: '',
      smsErrorNumber: '',
      loginEndpoint: DEFAULT_HOTSPOT_CONFIG.loginEndpoint,
      note: [],
    }),
  });
  assert.equal(legacyParsed.speedOptions?.length, DEFAULT_HOTSPOT_CONFIG.speedOptions.length);
});
