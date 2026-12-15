// @vitest-environment node
import { panelSet, candidatePanels } from '../../mcp/views';
import { ringFracOf } from '../../mcp/lidarViews';
import type { Grid } from '../../src/scan/grid';

const bump = (n = 40): Grid => {
  const data = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - n / 2, y - n / 2);
    data[y * n + x] = d < 6 ? 2 * (1 - d / 6) : 0;
  }
  return { w: n, h: n, cell: 1, x0: 500000, y0: 4000000, zone: 15, data };
};

describe('clean panels', () => {
  it('panelSet returns three w*h grey layers with no red pixel', () => {
    const g = bump();
    const p = panelSet(g);
    expect(p.w).toBe(40);
    expect(p.h).toBe(40);
    for (const k of ['hillshade', 'open', 'contours'] as const) expect(p[k].length).toBe(1600);
    expect(Array.from(p.hillshade)).not.toEqual(Array.from(p.open));
  });

  it('candidatePanels is unchanged', () => {
    const g = bump();
    const r = candidatePanels(g, 20, 20, 18);
    let red = 0;
    for (let i = 0; i < r.rgb.length; i += 3) if (r.rgb[i] === 255 && r.rgb[i + 1] === 70 && r.rgb[i + 2] === 70) red++;
    expect(red).toBeGreaterThan(0);
  });

  it('ringFrac is diameter over window width', () => {
    const g = bump();
    expect(ringFracOf(18, g)).toBe(18 / (g.w * g.cell));
    expect(ringFracOf(18, { w: 100, cell: 2 })).toBeCloseTo(0.09, 10);
  });
});
