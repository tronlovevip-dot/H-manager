import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCardInput,
  toArabicTime,
  toArabicBytes,
  splitArabicBytesParts,
  describeSemiCircularBalanceArc,
  buildWeeklyDailyConsumptionChart,
  hideHalfCard,
  toArabicError,
  calculateUsageStats,
  calculateBalanceBreakdown,
  buildBalanceAreaChart,
  getConnectionStatusDisplay,
  getDefaultSpeedOption,
  formatConfigJs,
  parseConfigJs,
  formatCountdown,
  validateCardCode,
  buildUniformCardCredentials,
  parseDurationToSeconds,
  formatSecondsToMikrotikDuration,
  tickDurationString,
  parseVoucherFromQrPayload,
} from './hotspotLogic';
import {
  loadRecentVouchers,
  removeRecentVoucher,
  saveRecentVoucher,
  type StorageLike,
} from './androidBridge';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';

test('normalizeCardInput strips spaces and converts Arabic digits to Latin', () => {
  assert.equal(normalizeCardInput(' ١٢٣ ٤٥٦ '), '123456');
  assert.equal(normalizeCardInput('٧٨٩:٠'), '78900');
});

test('toArabicTime translates MikroTik uptime format', () => {
  assert.equal(toArabicTime('2d5h10m30s'), '2 يوم 5 ساعة 10 دقيقة 30 ثانية');
  assert.equal(toArabicTime('1h24m10s'), '1 ساعة 24 دقيقة 10 ثانية');
  assert.equal(toArabicTime(''), '');
});

test('toArabicBytes formats bytes, KB, MB, GB in Arabic', () => {
  assert.equal(toArabicBytes(512), '512 بايت');
  assert.equal(toArabicBytes(2048), '2 كيلوبايت');
  assert.equal(toArabicBytes(5 * 1024 * 1024), '5 ميجابايت');
  assert.equal(toArabicBytes(2.5 * 1024 * 1024 * 1024), '2.50 جيجابايت');
});

test('hideHalfCard masks card number after first 4 characters', () => {
  assert.equal(hideHalfCard('77410293'), '7741**');
  assert.equal(hideHalfCard(''), '');
});

test('toArabicError maps MikroTik error strings to friendly Arabic messages', () => {
  assert.equal(
    toArabicError('user 1234 not found'),
    'لقد ادخلت الكرت بطريقة غير صحيحة، الرجاء المحاولة مرة اخرى'
  );
  assert.equal(
    toArabicError('simultaneous session limit reached'),
    'المعذرة ، هذا الكرت مستخدم حالياً في جهاز آخر'
  );
  assert.equal(
    toArabicError('traffic limit reached'),
    'لقد انتهى رصيد هذا الكرت'
  );
  assert.equal(toArabicError('unknown error'), 'حصل خطأ: unknown error');
});

test('calculateUsageStats computes percentage and stroke offset accurately', () => {
  const high = calculateUsageStats(250, 750);
  assert.equal(high.percentage, 75);
  assert.equal(high.strokeColor, '#eab308');

  const full = calculateUsageStats(0, 1000);
  assert.equal(full.percentage, 100);
  assert.equal(full.strokeColor, '#22c55e');
  assert.equal(Math.round(full.strokeDashoffset), 0);

  const critical = calculateUsageStats(900, 100);
  assert.equal(critical.percentage, 10);
  assert.equal(critical.strokeColor, '#dc2626');
});

test('calculateBalanceBreakdown computes exact segment percentages and semantic tiers', () => {
  const optimal = calculateBalanceBreakdown(100, 100, 800);
  assert.equal(optimal.totalBytes, 1000);
  assert.equal(optimal.remainingPercent, 80);
  assert.equal(optimal.downloadPercent, 10);
  assert.equal(optimal.uploadPercent, 10);
  assert.equal(optimal.tier, 'optimal');
  assert.equal(optimal.tierLabel, 'ممتاز');

  const low = calculateBalanceBreakdown(200, 600, 200);
  assert.equal(low.remainingPercent, 20);
  assert.equal(low.tier, 'low');
  assert.equal(low.tierLabel, 'منخفض');

  const empty = calculateBalanceBreakdown(0, 0, 0);
  assert.equal(empty.remainingPercent, 100);
  assert.equal(empty.tier, 'optimal');
});

test('buildBalanceAreaChart creates smooth SVG spline/area paths and bounded points', () => {
  const chart = buildBalanceAreaChart([98, 94, 89, 84, 79], 320, 104);
  assert.equal(chart.points.length, 5);
  assert.ok(chart.linePath.startsWith('M '));
  assert.ok(chart.areaPath.endsWith(' Z'));
  assert.equal(chart.latestValue, 79);
  assert.equal(chart.minValue, 79);
  assert.equal(chart.maxValue, 98);
  assert.equal(chart.gridLines.length, 3);

  const single = buildBalanceAreaChart([120]);
  assert.equal(single.points.length, 2);
  assert.equal(single.latestValue, 100);
});

test('getConnectionStatusDisplay maps online and offline states cleanly', () => {
  const online = getConnectionStatusDisplay(true);
  assert.equal(online.status, 'online');
  assert.equal(online.compactLabel, 'متصل');
  assert.equal(online.label, 'متصل بالإنترنت');

  const offline = getConnectionStatusDisplay(false);
  assert.equal(offline.status, 'offline');
  assert.equal(offline.label, 'انقطع الاتصال');
  assert.equal(offline.compactLabel, 'انقطع الاتصال');
});

test('getDefaultSpeedOption returns the default visible speed or falls back to first visible', () => {
  const def = getDefaultSpeedOption(DEFAULT_HOTSPOT_CONFIG.speedOptions);
  assert.equal(def?.value, '1M/2M');

  const noDefault = getDefaultSpeedOption([
    { value: '1M/1M', name: 'Eco', default: false, visible: true },
    { value: '2M/2M', name: 'Normal', default: false, visible: true },
  ]);
  assert.equal(noDefault?.value, '1M/1M');
});

test('formatConfigJs and parseConfigJs round-trip configuration safely', () => {
  const updated = {
    ...DEFAULT_HOTSPOT_CONFIG,
    siteName: 'NITRO PRO',
    offers: 'عرض خاص جديد',
  };
  const jsText = formatConfigJs(updated);
  assert.ok(jsText.startsWith('window.siteConfig = '));

  const parsed = parseConfigJs(jsText, DEFAULT_HOTSPOT_CONFIG);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.config.siteName, 'NITRO PRO');
    assert.equal(parsed.config.offers, 'عرض خاص جديد');
  }
});

test('formatCountdown formats remaining milliseconds cleanly', () => {
  assert.equal(formatCountdown(125000), '2 دقائق و 5 ثانية');
});

test('validateCardCode enforces length, empty state, and allowed characters', () => {
  assert.equal(validateCardCode('').valid, false);
  assert.equal(validateCardCode('   ').valid, false);
  assert.equal(validateCardCode('123').valid, false);
  assert.equal(validateCardCode('١٢٣').valid, false);
  assert.equal(validateCardCode('12@34').valid, false);
  assert.deepEqual(validateCardCode(' ٧٧٤١ ٠٢٩٣ '), { valid: true, error: null });
  assert.deepEqual(validateCardCode('Nitro-2026'), { valid: true, error: null });
});

test('buildUniformCardCredentials produces identical normalized username and password', () => {
  const creds = buildUniformCardCredentials(' ٧٧٤١ ٠٢٩٣ ');
  assert.equal(creds.username, '77410293');
  assert.equal(creds.password, '77410293');
  assert.equal(creds.username, creds.password);
});

test('duration parsing and ticking updates MikroTik uptime and countdown accurately', () => {
  assert.equal(parseDurationToSeconds('1h24m10s'), 5050);
  assert.equal(formatSecondsToMikrotikDuration(5051), '1h24m11s');
  assert.equal(tickDurationString('1h24m59s', 1), '1h25m0s');
  assert.equal(tickDurationString('0h0m1s', -5), '0s');
});

test('parseVoucherFromQrPayload extracts normalized voucher codes from plain text, URLs, and JSON', () => {
  assert.equal(parseVoucherFromQrPayload(' ٧٧٤١٠٢٩٣ '), '77410293');
  assert.equal(
    parseVoucherFromQrPayload('http://www.n.net/login?username=٨٨٢٠١٩٤٤&dst=http://google.com'),
    '88201944'
  );
  assert.equal(parseVoucherFromQrPayload('{"code":"Nitro-2026"}'), 'Nitro-2026');
  assert.equal(parseVoucherFromQrPayload('12'), null);
});

test('recent voucher persistence starts empty, prepends unique saved cards, and removes entries', () => {
  const mem = new Map<string, string>();
  const mockStorage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
  };

  const initial = loadRecentVouchers(mockStorage);
  assert.equal(initial.length, 0);

  const afterSave = saveRecentVoucher(' ٩٩٥٥١١٢٢ ', mockStorage);
  assert.equal(afterSave[0].username, '99551122');
  assert.equal(afterSave.length, 1);

  const afterSecondSave = saveRecentVoucher('44112233', mockStorage);
  assert.equal(afterSecondSave[0].username, '44112233');
  assert.equal(afterSecondSave.length, 2);

  const reloaded = loadRecentVouchers(mockStorage);
  assert.equal(reloaded[0].username, '44112233');

  const afterRemove = removeRecentVoucher('99551122', mockStorage);
  assert.ok(!afterRemove.some((c) => c.username === '99551122'));
  assert.equal(afterRemove.length, 1);
});

test('splitArabicBytesParts splits value and Arabic unit cleanly for Hero Balance Card', () => {
  const gb = splitArabicBytesParts(2904 * 1024 * 1024);
  assert.equal(gb.value, '2.84');
  assert.equal(gb.unit, 'جيجابايت');
  assert.equal(gb.full, '2.84 جيجابايت');

  const mb = splitArabicBytesParts(636 * 1024 * 1024);
  assert.equal(mb.value, '636');
  assert.equal(mb.unit, 'ميجابايت');
});

test('describeSemiCircularBalanceArc computes 210-degree arc path, dashOffset, and lit ticks', () => {
  const arc78 = describeSemiCircularBalanceArc(78);
  assert.equal(arc78.clampedPercent, 78);
  assert.ok(arc78.trackPath.startsWith('M '));
  assert.ok(arc78.arcLength > 350);
  assert.ok(arc78.dashOffset > 0 && arc78.dashOffset < arc78.arcLength);
  assert.equal(arc78.ticks.length, 29);

  const arc100 = describeSemiCircularBalanceArc(100);
  assert.equal(arc100.dashOffset, 0);
  assert.ok(arc100.ticks.every((t) => t.isLit));
});

test('buildWeeklyDailyConsumptionChart produces 7 Arabic weekday points and smooth area paths', () => {
  const chart = buildWeeklyDailyConsumptionChart([420, 580, 510, 740, 636, 890, 789]);
  assert.equal(chart.points.length, 7);
  assert.equal(chart.points[0].dayLabel, 'سبت');
  assert.equal(chart.points[6].dayLabel, 'جمعة');
  assert.ok(chart.linePath.includes(' C '));
  assert.ok(chart.areaPath.endsWith(' Z'));
  assert.equal(chart.peakMb, 890);
});

test('calculateUsageStats and calculateBalanceBreakdown treat open unlimited balance (hasDataQuota=false) as optimal non-expired', () => {
  const stats = calculateUsageStats(500 * 1024 * 1024, 0, false);
  assert.equal(stats.percentage, 100);
  assert.equal(Math.round(stats.strokeDashoffset), 0);
  assert.equal(stats.strokeColor, '#22c55e');

  const breakdown = calculateBalanceBreakdown(50 * 1024 * 1024, 450 * 1024 * 1024, 0, false);
  assert.equal(breakdown.remainingPercent, 100);
  assert.equal(breakdown.tier, 'optimal');
  assert.equal(breakdown.tierLabel, 'غير محدود');
  assert.equal(breakdown.totalBytes, 500 * 1024 * 1024);
});


