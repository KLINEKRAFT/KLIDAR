// @vitest-environment node
import { heightPatch, sharedLookup } from '../../mcp/lidarViews';
import { openCommand } from '../../mcp/openFile';
import { dome, flat } from '../scan/synth';

const unpack = (b64: string) => { const b = Buffer.from(b64, 'base64'); return new Uint16Array(b.buffer, b.byteOffset, b.byteLength / 2); };

test('the height patch keeps every 1 m cell of a pick-sized window, in centimetres above its lowest point', () => {
  const g = dome(flat(160, 160, 120), 80, 80, 20, 3);
  const r = heightPatch(g);
  expect([r.w, r.h, r.cellM]).toEqual([160, 160, 1]);
  const z = unpack(r.z);
  expect(z).toHaveLength(160 * 160);
  expect(Math.min(...z)).toBe(0);
  // The dome's 3 m top, to the centimetre (cell centres sit half a metre off its peak).
  const peak = Math.max(...z);
  expect(peak).toBeGreaterThanOrEqual(298);
  expect(r.riseM).toBeCloseTo(3, 1);
  const top = z.indexOf(peak);
  expect(Math.abs((top % 160) - 79.5)).toBeLessThanOrEqual(1);
  expect(Math.abs(Math.floor(top / 160) - 79.5)).toBeLessThanOrEqual(1);
});

test('a window over 256 cells a side is sampled down by whole cells, keeping its shape', () => {
  const g = dome(flat(600, 600, 50), 300, 300, 60, 4);
  const r = heightPatch(g);
  expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(256);
  expect(r.cellM).toBe(3);
  expect([r.w, r.h]).toEqual([200, 200]);
  const z = unpack(r.z);
  // Block means lower a sharp top a little, never raise it.
  expect(Math.max(...z)).toBeGreaterThan(380);
  expect(Math.max(...z)).toBeLessThanOrEqual(400);
});

test('missing lidar cells do not break the patch', () => {
  const g = flat(64, 64, 50);
  g.data.fill(NaN, 0, 64 * 8);
  const r = heightPatch(g);
  expect(unpack(r.z).every((v) => Number.isFinite(v))).toBe(true);
  expect(r.riseM).toBe(0);
});

test('files are opened by the system opener with the path as a single argument', () => {
  expect(openCommand('darwin', '/Users/x/KLIDAR Reports/a b/report.html')).toEqual(['open', ['/Users/x/KLIDAR Reports/a b/report.html']]);
  expect(openCommand('linux', '/tmp/r.html')[0]).toBe('xdg-open');
});

describe('the lidar file lookup is shared between nearby spots', () => {
  const tiles = [{ url: 'https://x/a.tif', project: 'P', published: '2020' }];
  it('asks the index once for two windows in the same 5 km cell, and again for one far away', async () => {
    const find = vi.fn(async (_b: number[]) => tiles);
    const look = sharedLookup(find);
    expect(await look([-100.021, 30.011, -100.019, 30.013])).toBe(tiles);
    await look([-100.011, 30.021, -100.009, 30.023]);
    expect(find).toHaveBeenCalledTimes(1);
    // The question asked covers the whole cell, so the answer holds for every window inside it.
    expect(find.mock.calls[0][0]).toEqual([-100.05, 30.0, -100.0, 30.05]);
    await look([-99.821, 30.011, -99.819, 30.013]);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('a failed lookup is asked again next time', async () => {
    const find = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(tiles);
    const look = sharedLookup(find);
    await expect(look([-100.021, 30.011, -100.019, 30.013])).rejects.toThrow('down');
    expect(await look([-100.021, 30.011, -100.019, 30.013])).toBe(tiles);
  });
});
