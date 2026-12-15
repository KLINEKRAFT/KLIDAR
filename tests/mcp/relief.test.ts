// @vitest-environment node
import { reliefPatch, sharedLookup } from '../../mcp/lidarViews';
import { openCommand } from '../../mcp/openFile';
import { dome, flat } from '../scan/synth';

test('the relief patch is a small square of heights in centimetres above its lowest point', () => {
  const g = dome(flat(200, 160, 120), 100, 80, 20, 3);
  const r = reliefPatch(g, 16);
  expect(r.n).toBe(16);
  expect(r.z).toHaveLength(256);
  expect(Math.min(...r.z)).toBe(0);
  // The dome's 3 m top, a little lower after averaging 10 m blocks.
  expect(Math.max(...r.z)).toBeGreaterThan(150);
  expect(Math.max(...r.z)).toBeLessThanOrEqual(300);
  expect(r.cellM).toBe(10);
  // The highest cell sits in the middle.
  const top = r.z.indexOf(Math.max(...r.z));
  expect(Math.abs((top % 16) - 7.5)).toBeLessThan(1.6);
});

test('missing lidar cells do not break the relief', () => {
  const g = flat(64, 64, 50);
  g.data.fill(NaN, 0, 64 * 8);
  const r = reliefPatch(g, 8);
  expect(r.z.every((v) => Number.isFinite(v))).toBe(true);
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
