import { createWindowCache, cropGrid } from '../../src/elevation/windowCache';
import type { Grid } from '../../src/scan/grid';
import type { UtmWindow } from '../../src/elevation/window';

const gridFor = (w: UtmWindow): Grid => {
  const data = new Float32Array(w.w * w.h);
  for (let r = 0; r < w.h; r++) for (let c = 0; c < w.w; c++) data[r * w.w + c] = (w.y0 - r - 4000) * 1000 + (w.x0 + c - 1000);
  return { w: w.w, h: w.h, cell: 1, x0: w.x0, y0: w.y0, zone: w.zone, data };
};
const BIG: UtmWindow = { x0: 1000, y0: 5000, w: 100, h: 80, zone: 15 };
const tiles = [{ url: 'u', project: 'P', published: '' }];

test('cropGrid cuts a window out of a larger grid, or says it cannot', () => {
  const g = gridFor(BIG);
  const c = cropGrid(g, { x0: 1010, y0: 4990, w: 20, h: 30, zone: 15 })!;
  expect([c.w, c.h, c.x0, c.y0]).toEqual([20, 30, 1010, 4990]);
  expect(c.data[0]).toBe(990 * 1000 + 10);
  expect(c.data[29 * 20 + 19]).toBe((990 - 29) * 1000 + 29);
  expect(cropGrid(g, BIG)).toBe(g);
  expect(cropGrid(g, { ...BIG, x0: 1050 })).toBeNull();
  expect(cropGrid(g, { ...BIG, zone: 14, w: 10, h: 10 })).toBeNull();
});

test('the same window is read once, even when asked for twice at the same time', async () => {
  const read = vi.fn(async (w: UtmWindow) => ({ grid: gridFor(w), tiles }));
  const cache = createWindowCache(read);
  const [a, b] = await Promise.all([cache.get(BIG), cache.get(BIG)]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(a.grid).toBe(b.grid);
  const inner = await cache.get({ x0: 1020, y0: 4980, w: 40, h: 40, zone: 15 });
  expect(read).toHaveBeenCalledTimes(1);
  expect(inner.grid.x0).toBe(1020);
  expect(inner.tiles).toBe(tiles);
  await cache.get({ ...BIG, x0: 3000 });
  expect(read).toHaveBeenCalledTimes(2);
});

test('a failed read is not kept, so the next ask tries again', async () => {
  let n = 0;
  const cache = createWindowCache(async (w) => { if (n++ === 0) throw new Error('offline'); return { grid: gridFor(w), tiles }; });
  await expect(cache.get(BIG)).rejects.toThrow('offline');
  expect((await cache.get(BIG)).grid.w).toBe(100);
});
