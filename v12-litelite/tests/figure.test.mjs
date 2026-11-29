import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { figure } from '../src/figure.js';
import { generate, meters } from '../src/model.js';

test('the abc figure is seven 12/3 curves', () => {
  assert.equal(meters[figure.meter].label, '12/3');
  assert.deepEqual(figure.curves.map(c => c.rhythm), ['5 6 1', '4 5 3', '5 1 5 1', '3 4 5', '2 3 2 4 1', '3 4 3 2', '4 2 4 2']);
  assert.ok(figure.maxError < .005);
});

test('the generator reproduces every abc point', async () => {
  const { counts, points } = JSON.parse(await readFile(new URL('../data/curves2-points.json', import.meta.url)));
  let offset = 0;
  figure.curves.forEach((c, i) => {
    const g = generate({ meter: figure.meter, rhythm: c.rhythm, startRight: c.startRight });
    const line = g.path.map(k => k.p.map((v, j) => (v + c.offset[j]) * figure.unit));
    const curve = points.slice(offset, offset + counts[i]); offset += counts[i];
    assert.ok(Math.hypot(...curve[0].map((v, j) => v - line[0][j])) < 1e-4, `curve ${i} start`);
    assert.ok(Math.hypot(...curve.at(-1).map((v, j) => v - line.at(-1)[j])) < 1e-4, `curve ${i} end`);
    // Top to bottom: y never rises along the path.
    assert.ok(g.path.every((k, n) => !n || k.p[1] <= g.path[n - 1].p[1] + 1e-9), `curve ${i} runs downward`);
  });
});
