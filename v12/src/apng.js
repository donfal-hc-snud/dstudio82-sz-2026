// Minimal APNG (animated PNG) encoder, no dependencies.
// Frames are RGBA, 8 bit (transparent background). Each frame stores only the rectangle that changed since the
// previous one (dispose NONE, blend SOURCE), and identical frames extend the previous delay.

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes, crc = 0xffffffff) {
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return crc;
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

const u32 = (...values) => {
  const out = new Uint8Array(values.length * 4), view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint32(i * 4, v));
  return out;
};

async function zlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Colour to alpha: turn a known flat background into transparency. Each pixel gets the
// smallest alpha that, composited back over the background, reproduces it exactly
// (dark curves stay opaque; faint light becomes a translucent tint).
export function colorToAlpha(rgba, background) {
  const out = new Uint8Array(rgba.length), b = background.map(v => v / 255);
  for (let i = 0; i < rgba.length; i += 4) {
    let a = 0;
    for (let c = 0; c < 3; c++) {
      const v = rgba[i + c] / 255, k = v > b[c] ? (v - b[c]) / (1 - b[c]) : v < b[c] ? (b[c] - v) / b[c] : 0;
      if (k > a) a = k;
    }
    if (a < 0.5 / 255) continue; // fully transparent
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(Math.min(1, Math.max(0, (rgba[i + c] / 255 - b[c]) / a + b[c])) * 255);
    out[i + 3] = Math.round(a * 255);
  }
  return out;
}

export class ApngEncoder {
  constructor(width, height, fps) {
    Object.assign(this, { width, height, fps, frames: [], previous: null });
  }
  // rgba: top-down RGBA bytes of the whole canvas.
  async add(rgba) {
    const { width, height } = this;
    let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
    if (this.previous) {
      x0 = width; y0 = height; x1 = -1; y1 = -1;
      const prev = this.previous;
      for (let y = 0; y < height; y++) {
        const base = y * width * 4;
        for (let x = 0; x < width; x++) {
          const i = base + x * 4;
          if (rgba[i] !== prev[i] || rgba[i + 1] !== prev[i + 1] || rgba[i + 2] !== prev[i + 2] || rgba[i + 3] !== prev[i + 3]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            y1 = y;
          }
        }
      }
      if (x1 < 0) { this.frames.at(-1).delay++; return; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, stride = w * 4, raw = new Uint8Array(h * (stride + 1));
    // Filter "Up" on every row: smooth light gradients compress far better than unfiltered.
    let above = new Uint8Array(stride);
    const line = new Uint8Array(stride);
    for (let y = 0; y < h; y++) {
      const src = ((y0 + y) * width + x0) * 4, out = y * (stride + 1);
      line.set(rgba.subarray(src, src + stride));
      raw[out] = 2;
      for (let k = 0; k < stride; k++) raw[out + 1 + k] = (line[k] - above[k]) & 0xff;
      above = line.slice();
    }
    this.frames.push({ x: x0, y: y0, w, h, delay: 1, data: await zlib(raw) });
    this.previous = rgba.slice();
  }
  blob() {
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, this.width);
    new DataView(ihdr.buffer).setUint32(4, this.height);
    ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
    parts.push(chunk('IHDR', ihdr), chunk('acTL', u32(this.frames.length, 0))); // 0 = loop forever
    let sequence = 0;
    this.frames.forEach((f, i) => {
      const fctl = new Uint8Array(26), view = new DataView(fctl.buffer);
      [sequence++, f.w, f.h, f.x, f.y].forEach((v, k) => view.setUint32(k * 4, v));
      view.setUint16(20, f.delay);
      view.setUint16(22, this.fps);
      fctl[24] = 0; // dispose: none
      fctl[25] = 0; // blend: source
      parts.push(chunk('fcTL', fctl));
      if (i === 0) parts.push(chunk('IDAT', f.data));
      else {
        const fdat = new Uint8Array(4 + f.data.length);
        new DataView(fdat.buffer).setUint32(0, sequence++);
        fdat.set(f.data, 4);
        parts.push(chunk('fdAT', fdat));
      }
    });
    parts.push(chunk('IEND', new Uint8Array(0)));
    return new Blob(parts, { type: 'image/apng' });
  }
}
