import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, meters, rippleOpacity } from '../src/model.js';
import { meter, rhythms, state, spacing, maxPoints, maxRender, colorHold, colorGlide } from '../src/config.js';

const curves = rhythms.map((rhythm, i) => generate({ meter, rhythm, startRight: i % 2 === 1, spacing }));

test('seven 12/3 rhythms', () => {
  assert.equal(meters[meter].label, '12/3');
  assert.deepEqual(rhythms, ['3 3 3 3', '4 4 4', '5 3 4', '2 6 4', '1 5 5 1', '3 3 2 2 2', '2 4 1 5']);
  for (const g of curves) assert.equal(g.values.reduce((a, b) => a + b), 12);
});

test('starts alternate left, right, left …', () => {
  curves.forEach((g, i) => {
    const first = g.curves[0].samples.find(s => Math.abs(s.p[0]) > .1).p[0];
    assert.equal(first > 0, i % 2 === 1, `curve ${i}`);
  });
});

test('resampled like the Houdini curves: about 0.123 apart, at most 160 points', () => {
  for (const g of curves) {
    assert.ok(g.path.length <= maxPoints && g.path.length >= 150, `${g.path.length} points`);
    const gaps = g.path.slice(1).map((k, i) => Math.hypot(...k.p.map((v, j) => v - g.path[i].p[j])));
    assert.ok(Math.min(...gaps) > .118 && Math.max(...gaps) < .128);
    assert.ok(g.path.every((k, n) => !n || k.p[1] <= g.path[n - 1].p[1] + 1e-9), 'top to bottom');
  }
});

test('settings: v12-lite defaults, opacity two thirds, transparent, full random colour, 960 x 540', () => {
  assert.deepEqual([state.brightness, state.spread, state.softness, state.resolution, state.pz], [.3, 280, 1, .1, .8]);
  assert.ok(Math.abs(state.opacity - .05 * 2 / 3) < 1e-12);
  assert.equal(state.tint, 1); assert.equal(state.colorScale, .667); assert.deepEqual([colorHold, colorGlide], [3, 3]); assert.equal(state.transparent, true); assert.deepEqual(maxRender, { width: 960, height: 540 });
});

test('jing circle: full until halfway, gone when the curves end', () => {
  const d = 4;
  assert.equal(rippleOpacity(0, d), 1); assert.equal(rippleOpacity(.49 * d, d), 1);
  assert.ok(rippleOpacity(.75 * d, d) > .4 && rippleOpacity(.75 * d, d) < .6);
  assert.ok(rippleOpacity(.999 * d, d) < 1e-4); assert.equal(rippleOpacity(d, d), 0);
});
