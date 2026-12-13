import { fitDistance, viewOffset, emptyGroup } from '../../src/pointcloud/framing';

const visibleHalfAngles = (fovDeg: number, w: number, h: number, inset: number) => {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  // With the offset the full frame is h + inset tall; the visible part is h - inset of it.
  return { v: t * (h - inset) / (h + inset), hz: t * w / (h + inset) };
};

describe('3D framing', () => {
  it('backs off far enough to fit the box across a narrow phone screen', () => {
    const d = fitDistance(106, 50, 390, 844, 0);
    const { hz } = visibleHalfAngles(50, 390, 844, 0);
    // The whole sphere around the box fits the narrower (horizontal) view.
    expect(106 / d).toBeLessThanOrEqual(Math.sin(Math.atan(hz)) + 1e-9);
    // Wider than the old fixed 2.4 x half (180 m) on a portrait phone.
    expect(d).toBeGreaterThan(180);
  });

  it('fits the space above the controls panel', () => {
    const open = fitDistance(106, 50, 390, 844, 400);
    const { v, hz } = visibleHalfAngles(50, 390, 844, 400);
    expect(106 / open).toBeLessThanOrEqual(Math.sin(Math.atan(Math.min(v, hz))) + 1e-9);
    expect(open).toBeGreaterThan(fitDistance(106, 50, 390, 844, 0));
  });

  it('shifts the picture so the target sits in the middle of the uncovered part', () => {
    expect(viewOffset(390, 844, 0)).toBeNull();
    const o = viewOffset(390, 844, 400)!;
    expect(o).toEqual({ fullW: 390, fullH: 1244, x: 0, y: 400, w: 390, h: 844 });
    // The centre of the full frame lands halfway down the visible 444 px.
    expect(o.fullH / 2 - o.y).toBe((844 - 400) / 2);
  });

  it('ignores an inset that would leave nothing to see', () => {
    expect(viewOffset(390, 844, 900)).toEqual(viewOffset(390, 844, 844 * 0.6));
  });
});

// KL-030: the frame lines are rebuilt while the layers spread apart; each rebuild must free
// the GPU buffers of the lines it replaces.
test('emptying a group frees the geometry of every line in it', () => {
  const freed: number[] = [];
  const group = { children: [1, 2, 3].map((n) => ({ geometry: { dispose: () => freed.push(n) } })) as { geometry?: { dispose(): void } }[], clear() { this.children = []; } };
  emptyGroup(group);
  expect(freed).toEqual([1, 2, 3]);
  expect(group.children).toEqual([]);
});
