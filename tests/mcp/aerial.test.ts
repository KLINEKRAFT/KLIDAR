// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aerialUrlForWindow, aerialUrlForArea, fetchAerial, cachedAerial, AERIAL_SERVICE, type Fetcher } from '../../mcp/aerial';

const win = { zone: 15, x0: 500000, y0: 3900000, cell: 1, w: 200, h: 160, ringFrac: 0.1 };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const reply = (type: string, bytes: Uint8Array, ok = true): Fetcher => async () => ({
  ok,
  headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? type : null) },
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
});

describe('aerial', () => {
  it('asks the same USDA NAIP service as the app aerial layer', () => {
    expect(AERIAL_SERVICE).toBe('https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer');
    expect(aerialUrlForArea({ west: -97.5, south: 35.1, east: -97.4, north: 35.2 }, 100, 80).startsWith(AERIAL_SERVICE + '/exportImage?')).toBe(true);
  });

  it("the window address asks for the window's own bounds and projection", () => {
    const u = aerialUrlForWindow(win);
    expect(u.startsWith('https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer/exportImage?')).toBe(true);
    expect(u).not.toMatch(/USGSNAIPPlus|nationalmap/);
    const q = new URL(u).searchParams;
    expect(q.get('bbox')).toBe('500000,3899840,500200,3900000');
    expect(q.get('bboxSR')).toBe('26915');
    expect(q.get('imageSR')).toBe('26915');
    expect(q.get('size')).toBe('1024,819');
    expect(q.get('format')).toBe('jpg');
    expect(q.get('f')).toBe('image');
  });

  it('caps a window already larger than the maximum', () => {
    const q = new URL(aerialUrlForWindow({ ...win, w: 2000, h: 1000 })).searchParams;
    expect(q.get('size')).toBe('1024,512');
  });

  it('the area address is in degrees at the size given', () => {
    const q = new URL(aerialUrlForArea({ west: -97.5, south: 35.1, east: -97.4, north: 35.2 }, 640, 480)).searchParams;
    expect(q.get('bbox')).toBe('-97.5,35.1,-97.4,35.2');
    expect(q.get('bboxSR')).toBe('4326');
    expect(q.get('imageSR')).toBe('4326');
    expect(q.get('size')).toBe('640,480');
  });

  it('returns the bytes of a good JPEG', async () => {
    expect(await fetchAerial('u', reply('image/jpeg', jpeg))).toEqual(jpeg);
  });

  it('a JSON error answered with 200 gives null', async () => {
    expect(await fetchAerial('u', reply('application/json', new TextEncoder().encode('{"error":{}}')))).toBeNull();
  });

  it('a not-ok answer gives null', async () => {
    expect(await fetchAerial('u', reply('image/jpeg', jpeg, false))).toBeNull();
  });

  it('bytes that are not a JPEG give null', async () => {
    expect(await fetchAerial('u', reply('image/jpeg', new Uint8Array([1, 2, 3, 4])))).toBeNull();
    expect(await fetchAerial('u', reply('image/jpeg', new Uint8Array([])))).toBeNull();
  });

  it('a fetch that throws gives null', async () => {
    expect(await fetchAerial('u', async () => { throw new Error('down'); })).toBeNull();
  });

  it('a fetch that never answers gives null after the timeout', async () => {
    const t = Date.now();
    expect(await fetchAerial('u', () => new Promise(() => {}), 20)).toBeNull();
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it('cachedAerial fetches once', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aerial-'));
    let calls = 0;
    const f: Fetcher = (u, o) => { calls++; return reply('image/jpeg', jpeg)(u, o); };
    expect(await cachedAerial(dir, 'overview', 'u', f)).toEqual(jpeg);
    expect(await cachedAerial(dir, 'overview', 'u', f)).toEqual(jpeg);
    expect(calls).toBe(1);
    expect(existsSync(join(dir, 'aerial', 'overview.jpg'))).toBe(true);
  });

  it('cachedAerial writes nothing when the fetch fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aerial-'));
    expect(await cachedAerial(dir, 'abc-1', 'u', reply('application/json', jpeg))).toBeNull();
    expect(existsSync(join(dir, 'aerial'))).toBe(false);
  });

  it('cachedAerial refuses a name with a slash or dots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aerial-'));
    let calls = 0;
    const f: Fetcher = (u, o) => { calls++; return reply('image/jpeg', jpeg)(u, o); };
    for (const n of ['../x', 'a/b', 'a.b', '', 'A', 'x'.repeat(65)]) expect(await cachedAerial(dir, n, 'u', f)).toBeNull();
    expect(calls).toBe(0);
    expect(readdirSync(dir)).toEqual([]);
  });
});
