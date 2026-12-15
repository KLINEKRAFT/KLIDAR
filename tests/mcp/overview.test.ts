// @vitest-environment node
import { composeOverview, MARK, DOT } from '../../mcp/overview';

describe('overview marks', () => {
  // Made-up ground.
  const job = { area: { west: -100.01, south: 30.0, east: -100.0, north: 30.01 }, overviewFactor: 2 } as never;
  const cands = [1, 2].map((rank) => ({ rank, lng: -100.005, lat: 30.005 - rank * 0.001 })) as never;
  const count = (rgb: Uint8Array, c: number[]) => {
    let n = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] === c[0] && rgb[i + 1] === c[1] && rgb[i + 2] === c[2]) n++;
    return n;
  };

  it('composeOverview with marks off holds no mark colour', () => {
    const off = composeOverview(job, cands, () => null, 1, false);
    expect(count(off.rgb, MARK)).toBe(0);
    expect(count(off.rgb, DOT)).toBe(0);
    expect(count(off.rgb, [217, 232, 255])).toBe(0);
    const on = composeOverview(job, cands, () => null, 1);
    expect(count(on.rgb, MARK)).toBeGreaterThan(0);
    expect(count(on.rgb, DOT)).toBeGreaterThan(0);
  });
});
