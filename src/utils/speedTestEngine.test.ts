import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMbps,
  calculateJitterMs,
  formatMbpsDisplay,
  mapMbpsToGaugeRatio,
  describeSpeedGaugeArc,
  classifySpeedQuality,
} from './speedTestEngine';

test('calculateMbps converts byte count and millisecond duration into Mbps accurately', () => {
  assert.equal(calculateMbps(125000, 1000), 1);
  assert.equal(calculateMbps(2500000, 1000), 20);
  assert.equal(calculateMbps(0, 1000), 0);
  assert.equal(calculateMbps(50000, 0), 0);
  assert.equal(calculateMbps(-100, 500), 0);
});

test('calculateJitterMs computes mean successive RTT delta', () => {
  assert.equal(calculateJitterMs([10, 14, 12, 18]), 4);
  assert.equal(calculateJitterMs([15]), 0);
  assert.equal(calculateJitterMs([]), 0);
});

test('formatMbpsDisplay adapts precision across speed ranges', () => {
  assert.equal(formatMbpsDisplay(null), '0.0');
  assert.equal(formatMbpsDisplay(2.456), '2.46');
  assert.equal(formatMbpsDisplay(24.83), '24.8');
  assert.equal(formatMbpsDisplay(142.7), '143');
});

test('mapMbpsToGaugeRatio uses smooth monotonic logarithmic scaling bounded to [0, 1]', () => {
  assert.equal(mapMbpsToGaugeRatio(0), 0);
  assert.equal(mapMbpsToGaugeRatio(100), 1);
  assert.equal(mapMbpsToGaugeRatio(250), 1);
  const low = mapMbpsToGaugeRatio(2);
  const mid = mapMbpsToGaugeRatio(10);
  const high = mapMbpsToGaugeRatio(50);
  assert.ok(low > 0 && low < mid && mid < high && high < 1);
});

test('describeSpeedGaugeArc produces valid 240-degree SVG arc geometry and scale ticks', () => {
  const zero = describeSpeedGaugeArc(0);
  const full = describeSpeedGaugeArc(100);
  assert.ok(zero.trackPath.startsWith('M '));
  assert.equal(Math.round(zero.dashOffset), Math.round(zero.arcLength));
  assert.equal(full.dashOffset, 0);
  assert.equal(zero.ticks.length, 7);
});

test('classifySpeedQuality categorizes throughput and latency with semantic Arabic labels', () => {
  assert.equal(classifySpeedQuality(45, 22).label, 'فائق السرعة');
  assert.equal(classifySpeedQuality(16, 40).label, 'ممتاز');
  assert.equal(classifySpeedQuality(6, 55).label, 'جيد');
  assert.equal(classifySpeedQuality(2, 70).label, 'متوسط');
  assert.equal(classifySpeedQuality(0.6, 120).label, 'ضعيف');
});
