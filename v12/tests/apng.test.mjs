import test from 'node:test';
import assert from 'node:assert/strict';
import { ApngEncoder, colorToAlpha } from '../src/apng.js';

const chunks = bytes => {
  const out = [], view = new DataView(bytes.buffer, bytes.byteOffset);
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    out.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
};

test('APNG: valid structure, changed-rectangle frames, identical frames merged', async () => {
  const w = 6, h = 4, frame = fill => { const f = new Uint8Array(w * h * 4).fill(244); fill?.(f); return f; };
  const enc = new ApngEncoder(w, h, 24);
  await enc.add(frame());
  await enc.add(frame(f => { f[(2 * w + 3) * 4] = 0; }));       // one pixel changes
  await enc.add(frame(f => { f[(2 * w + 3) * 4] = 0; }));       // identical: extends the delay
  const bytes = new Uint8Array(await enc.blob().arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const list = chunks(bytes), types = list.map(c => c.type);
  assert.deepEqual(types, ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND']);
  const ihdr = new DataView(list[0].data.buffer, list[0].data.byteOffset);
  assert.deepEqual([ihdr.getUint32(0), ihdr.getUint32(4), list[0].data[8], list[0].data[9]], [6, 4, 8, 6]);
  assert.equal(new DataView(list[1].data.buffer, list[1].data.byteOffset).getUint32(0), 2);
  const second = new DataView(list[4].data.buffer, list[4].data.byteOffset);
  // sequence 1, a 1 x 1 rectangle at (3, 2), shown for 2 frames at 24 fps
  assert.deepEqual([second.getUint32(0), second.getUint32(4), second.getUint32(8), second.getUint32(12), second.getUint32(16), second.getUint16(20), second.getUint16(22)], [1, 1, 1, 3, 2, 2, 24]);
});

test('colour to alpha: background becomes transparent, and compositing back restores every pixel', () => {
  const bg = [244, 244, 244];
  const pixels = [[244, 244, 244], [20, 22, 25], [250, 236, 240], [200, 210, 244], [0, 0, 0], [255, 255, 255]];
  const rgba = new Uint8Array(pixels.flatMap(p => [...p, 255]));
  const out = colorToAlpha(rgba, bg);
  assert.deepEqual([...out.subarray(0, 4)], [0, 0, 0, 0]);          // background: fully transparent
  assert.ok(out[4 * 4 + 3] === 255 && out[1 * 4 + 3] > 230);       // black / dark curve: (almost) opaque
  assert.ok(out[3 * 4 + 3] < 120);                                  // faint tint darker than the background: translucent
  pixels.forEach((p, i) => {
    const a = out[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[i * 4 + c] * a + bg[c] * (1 - a) - p[c]) <= 1.5, `pixel ${i} channel ${c}`);
  });
});
