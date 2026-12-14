// Small RGB raster with just enough drawing for candidate sheets, and a PNG encoder.
import { zlibSync } from 'fflate';

export interface Raster { w: number; h: number; rgb: Uint8Array }
export type Rgb = [number, number, number];

export const raster = (w: number, h: number, fill: Rgb = [0, 0, 0]): Raster => {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) rgb.set(fill, i * 3);
  return { w, h, rgb };
};

export function setPx(r: Raster, x: number, y: number, c: Rgb): void {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= r.w || y >= r.h) return;
  r.rgb.set(c, (y * r.w + x) * 3);
}

/** Paste a grey image, scaled up by a whole factor, with its top-left at (ox, oy). */
export function pasteGray(r: Raster, gray: ArrayLike<number>, w: number, h: number, ox: number, oy: number, scale = 1): void {
  for (let y = 0; y < h * scale; y++) for (let x = 0; x < w * scale; x++) {
    const v = gray[Math.floor(y / scale) * w + Math.floor(x / scale)];
    setPx(r, ox + x, oy + y, [v, v, v]);
  }
}

export function circle(r: Raster, cx: number, cy: number, radius: number, c: Rgb, width = 1): void {
  const n = Math.max(24, Math.ceil(2 * Math.PI * radius));
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    for (let t = 0; t < width; t++) setPx(r, cx + (radius + t) * Math.cos(a), cy + (radius + t) * Math.sin(a), c);
  }
}

export function line(r: Raster, x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let s = 0; s <= n; s++) setPx(r, x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n, c);
}

// 3 x 5 bitmap digits and a few marks, for rank numbers on the overview.
const GLYPHS: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001001001001', '8': '111101111101111', '9': '111101111001111',
  '#': '101111101111101', ' ': '000000000000000',
};

export function text(r: Raster, x: number, y: number, s: string, c: Rgb, scale = 2): void {
  let cx = x;
  for (const ch of s) {
    const g = GLYPHS[ch];
    if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') {
      const gx = i % 3, gy = Math.floor(i / 3);
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) setPx(r, cx + gx * scale + dx, y + gy * scale + dy, c);
    }
    cx += 4 * scale;
  }
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** An 8-bit RGB PNG. */
export function encodePng(r: Raster): Uint8Array {
  const raw = new Uint8Array((r.w * 3 + 1) * r.h);
  for (let y = 0; y < r.h; y++) raw.set(r.rgb.subarray(y * r.w * 3, (y + 1) * r.w * 3), y * (r.w * 3 + 1) + 1);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, r.w); dv.setUint32(4, r.h);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit, truecolour
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** A copy scaled down so its longest side is at most maxSide pixels (block mean); the same raster when it already fits. */
export function shrink(r: Raster, maxSide: number): Raster {
  const f = Math.max(r.w, r.h) / maxSide;
  if (f <= 1) return r;
  const w = Math.max(1, Math.round(r.w / f)), h = Math.max(1, Math.round(r.h / f));
  const out = raster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.min(r.w, Math.floor((x + 1) * f)));
    const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.min(r.h, Math.floor((y + 1) * f)));
    let a = 0, b = 0, c = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const i = (yy * r.w + xx) * 3;
      a += r.rgb[i]; b += r.rgb[i + 1]; c += r.rgb[i + 2]; n++;
    }
    const o = (y * w + x) * 3;
    out.rgb[o] = Math.round(a / n); out.rgb[o + 1] = Math.round(b / n); out.rgb[o + 2] = Math.round(c / n);
  }
  return out;
}
