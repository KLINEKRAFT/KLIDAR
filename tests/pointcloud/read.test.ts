import { readPointsInBox, boxSizeFor, type LazModule } from '../../src/pointcloud/read';
import { mercator } from '../../src/pointcloud/ept';

const LAT = 36.15, LNG = -95.99;
const [CX, CY] = mercator(LNG, LAT);
const K = 1 / Math.cos((LAT * Math.PI) / 180);

/** A LAS file stub: header plus format-1 records at the given mercator offsets from the spot. */
function lasFile(pts: [number, number, number, number][]): Uint8Array {
  const len = 28, b = new ArrayBuffer(227 + pts.length * len), v = new DataView(b);
  v.setUint8(104, 1 | 0x80); v.setUint16(105, len, true);
  [0.01, 0.01, 0.01, CX, CY, 0].forEach((x, i) => v.setFloat64(131 + 8 * i, x, true));
  pts.forEach(([dx, dy, z, cls], i) => {
    const o = 227 + i * len;
    v.setInt32(o, Math.round(dx * 100), true); v.setInt32(o + 4, Math.round(dy * 100), true); v.setInt32(o + 8, Math.round(z * 100), true);
    v.setUint16(o + 12, 100 + i, true); v.setUint8(o + 15, cls);
  });
  return new Uint8Array(b);
}

/** A decoder that hands back the stub's records in order, as laz-perf would after decompressing. */
function fakeLaz(): LazModule {
  const heap = new Uint8Array(1 << 20);
  let next = 8;
  let file = { at: 0, n: 0, len: 0, start: 0 };
  return {
    HEAPU8: heap,
    _malloc: (n: number) => { const p = next; next += n + 8; return p; },
    _free: () => {},
    LASZip: class {
      open(p: number, n: number) { const v = new DataView(heap.buffer, p, n); const len = v.getUint16(105, true); file = { at: 0, n: (n - 227) / len, len, start: p + 227 }; }
      getCount() { return file.n; }
      getPoint(dest: number) { heap.copyWithin(dest, file.start + file.at * file.len, file.start + (file.at + 1) * file.len); file.at++; }
      delete() {}
    },
  };
}

test('reads the points of every covering tile inside the box, in ground metres around the spot', async () => {
  const half = 400;
  const ept = { bounds: [CX - half, CY - half, -half, CX + half, CY + half, half], points: 3, dataType: 'laszip', hierarchyType: 'json' };
  const files: Record<string, unknown> = {
    '/ept.json': ept,
    '/ept-hierarchy/0-0-0-0.json': { '0-0-0-0': 3, '1-0-0-0': 1, '1-1-1-1': 1 },
  };
  const laz: Record<string, Uint8Array> = {
    '0-0-0-0': lasFile([[0, 0, 200, 2], [10 * K, -20 * K, 201, 5], [300, 300, 250, 2]]),
    '1-0-0-0': lasFile([[-30 * K, -30 * K, 199, 2]]),
    '1-1-1-1': lasFile([[50 * K, 60 * K, 210, 6]]),
  };
  const fetcher = vi.fn(async (u: string) => {
    const path = u.replace('https://b/X', '');
    const m = path.match(/ept-data\/(.+)\.laz$/);
    if (m) return new Response(laz[m[1]] as unknown as BodyInit);
    return new Response(JSON.stringify(files[path]));
  });
  const progress: number[] = [];
  const p = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, onProgress: (d, t) => progress.push(d / t) });
  expect(p.n).toBe(4);
  const pts = Array.from({ length: p.n }, (_, i) => [Math.round(p.x[i]), Math.round(p.y[i]), p.cls[i]]).sort((a, b) => a[0] - b[0]);
  expect(pts).toEqual([[-30, -30, 2], [0, 0, 2], [10, -20, 5], [50, 60, 6]]);
  expect(progress.at(-1)).toBe(1);
  expect(p.zMin).toBeGreaterThanOrEqual(199);
  expect(p.boxM).toBe(150);
});

test('the box that was read is reported, and follows a given size', async () => {
  const ept = { bounds: [CX - 400, CY - 400, -400, CX + 400, CY + 400, 400], points: 1, dataType: 'laszip', hierarchyType: 'json' };
  const fetcher = async (u: string) => {
    if (u.endsWith('/ept.json')) return new Response(JSON.stringify(ept));
    if (u.includes('/ept-hierarchy/')) return new Response(JSON.stringify({ '0-0-0-0': 1 }));
    return new Response(lasFile([[100 * K, 0, 200, 2], [0, 0, 200, 2]]) as unknown as BodyInit);
  };
  const big = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, sizeM: 320 });
  expect(big.boxM).toBe(320);
  expect(big.n).toBe(2);
  const small = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never });
  expect(small.n).toBe(1);
});

test('boxSizeFor is 150 with no size, grows with the site, and stops at 600', () => {
  for (const none of [undefined, null, 0, 40]) expect(boxSizeFor(none), String(none)).toBe(150);
  expect(boxSizeFor(200)).toBe(320);
  expect(boxSizeFor(1000)).toBe(600);
  expect(boxSizeFor(33.3)).toBe(150);
  expect(Number.isInteger(boxSizeFor(150.7))).toBe(true);
});

test('a dropped connection is an offline error', async () => {
  const fetcher = async () => { throw new TypeError('x'); };
  await expect(readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never })).rejects.toThrow('offline');
});

test('a file whose body cannot be read counts as a network failure', async () => {
  const { FetchError, readPointsInBox } = await import('../../src/pointcloud/read');
  const fetcher = (async () => ({ ok: true, json: async () => { throw new DOMException('aborted', 'AbortError'); } })) as unknown as typeof fetch;
  await expect(readPointsInBox('https://x/ept', 36, -95, {} as never, { fetcher })).rejects.toBeInstanceOf(FetchError);
});

function cloud(failing: (key: string, tryNo: number) => boolean) {
  const half = 400;
  const files: Record<string, unknown> = {
    '/ept.json': { bounds: [CX - half, CY - half, -half, CX + half, CY + half, half], points: 3, dataType: 'laszip', hierarchyType: 'json' },
    '/ept-hierarchy/0-0-0-0.json': { '0-0-0-0': 3, '1-0-0-0': 1, '1-1-1-1': 1 },
  };
  const laz: Record<string, Uint8Array> = {
    '0-0-0-0': lasFile([[0, 0, 200, 2]]), '1-0-0-0': lasFile([[-30 * K, -30 * K, 199, 2]]), '1-1-1-1': lasFile([[50 * K, 60 * K, 210, 6]]),
  };
  const tries: Record<string, number> = {};
  return async (u: string) => {
    const path = u.replace('https://b/X', '');
    const m = path.match(/ept-data\/(.+)\.laz$/);
    if (!m) return new Response(JSON.stringify(files[path]));
    tries[m[1]] = (tries[m[1]] ?? 0) + 1;
    if (failing(m[1], tries[m[1]])) throw new TypeError('reset');
    return new Response(laz[m[1]] as unknown as BodyInit);
  };
}

test('one point file that cannot be fetched is skipped and the rest still load', async () => {
  const progress: number[] = [];
  const p = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: cloud((k) => k === '1-0-0-0') as never, retryMs: 0, onProgress: (d, t) => progress.push(d / t) });
  expect(p.n).toBe(2);
  expect(progress.at(-1)).toBe(1);
});

test('a point file that fails once is fetched again', async () => {
  const p = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: cloud((k, n) => k === '1-0-0-0' && n === 1) as never, retryMs: 0 });
  expect(p.n).toBe(3);
});

test('when every point file fails the load fails as offline', async () => {
  await expect(readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: cloud(() => true) as never, retryMs: 0 })).rejects.toThrow('offline');
});

test('a large box never returns more points than the cap, even when the stored tile counts under-state what is inside it', async () => {
  const ept = { bounds: [CX - 400, CY - 400, -400, CX + 400, CY + 400, 400], points: 1, dataType: 'laszip', hierarchyType: 'json' };
  const inside: [number, number, number, number][] = Array.from({ length: 60 }, (_, i) => [(i - 30) * K, (i % 7) * K, 200 + (i % 5), 2]);
  const fetcher = async (u: string) => {
    if (u.endsWith('/ept.json')) return new Response(JSON.stringify(ept));
    if (u.includes('/ept-hierarchy/')) return new Response(JSON.stringify({ '0-0-0-0': 4 }));
    return new Response(lasFile(inside) as unknown as BodyInit);
  };
  const p = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, sizeM: 600, cap: 10 });
  expect(p.n).toBeLessThanOrEqual(10);
  expect(p.n).toBeGreaterThanOrEqual(5);
  expect(p.x.length).toBe(p.n);
  expect(p.cls.length).toBe(p.n);
  expect(p.boxM).toBe(600);
});

test('when stored tile counts over-state what is in the box, strideCap keeps more of it while cap still bounds the result', async () => {
  const ept = { bounds: [CX - 400, CY - 400, -400, CX + 400, CY + 400, 400], points: 1, dataType: 'laszip', hierarchyType: 'json' };
  const inside: [number, number, number, number][] = Array.from({ length: 40 }, (_, i) => [(i - 20) * K, (i % 7) * K, 200, 2]);
  const fetcher = async (u: string) => {
    if (u.endsWith('/ept.json')) return new Response(JSON.stringify(ept));
    // The tile says 4,000 points, as a deep tile that mostly lies outside the box would; 40 are inside.
    if (u.includes('/ept-hierarchy/')) return new Response(JSON.stringify({ '0-0-0-0': 4000 }));
    return new Response(lasFile(inside) as unknown as BodyInit);
  };
  const tight = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, cap: 50 });
  expect(tight.n).toBeLessThan(5);
  const loose = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, cap: 50, strideCap: 5000 });
  expect(loose.n).toBe(40);
  const capped = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, cap: 20, strideCap: 5000 });
  expect(capped.n).toBeLessThanOrEqual(20);
});

test('cutting down to the cap keeps the ground points and thins the rest first', async () => {
  const ept = { bounds: [CX - 400, CY - 400, -400, CX + 400, CY + 400, 400], points: 1, dataType: 'laszip', hierarchyType: 'json' };
  // 20 ground points and 40 others; the cap of 30 holds all of the ground and a share of the rest.
  const inside: [number, number, number, number][] = Array.from({ length: 60 }, (_, i) => [(i - 30) * K, (i % 7) * K, 200, i % 3 === 0 ? 2 : 1]);
  const fetcher = async (u: string) => {
    if (u.endsWith('/ept.json')) return new Response(JSON.stringify(ept));
    if (u.includes('/ept-hierarchy/')) return new Response(JSON.stringify({ '0-0-0-0': 60 }));
    return new Response(lasFile(inside) as unknown as BodyInit);
  };
  const p = await readPointsInBox('https://b/X', LAT, LNG, fakeLaz(), { fetcher: fetcher as never, cap: 30, strideCap: 5000 });
  expect(p.n).toBeLessThanOrEqual(30);
  expect(Array.from(p.cls).filter((c) => c === 2).length).toBe(20);
  expect(Array.from(p.cls).filter((c) => c === 1).length).toBeGreaterThan(0);
});
