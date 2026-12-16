// @vitest-environment node
import { packPoints, CLASS_GROUPS } from '../../mcp/lidarPoints';
import type { PointSet } from '../../src/pointcloud/types';
import { terrainOf } from '../../src/pointcloud/terrain';

const set = (over: Partial<PointSet> = {}): PointSet => ({
  n: 4,
  x: Float32Array.from([-75, 0, 75, 30]), y: Float32Array.from([-75, 0, 75, -30]), z: Float32Array.from([140, 142.5, 150, 139]),
  intensity: Uint16Array.from([0, 500, 1000, 4000]), cls: Uint8Array.from([2, 5, 6, 7]),
  zMin: 140, zMax: 150, iMax: 1000, dataset: 'OK_Test_2017', year: 2017, boxM: 150, ...over,
});
const i16 = (b64: string) => { const b = Buffer.from(b64, 'base64'); return new Int16Array(b.buffer, b.byteOffset, b.length / 2); };
const u16 = (b64: string) => { const b = Buffer.from(b64, 'base64'); return new Uint16Array(b.buffer, b.byteOffset, b.length / 2); };
const u8 = (b64: string) => [...Buffer.from(b64, 'base64')];

describe('lidar points packed for the report page', () => {
  it('keeps position to a few millimetres and height to a centimetre', () => {
    const p = packPoints(set());
    expect(p.n).toBe(4);
    expect(p.halfM).toBe(75);
    expect(p.riseM).toBe(10);
    const xy = i16(p.xy);
    expect(xy).toHaveLength(8);
    expect((xy[0] / 32767) * p.halfM).toBeCloseTo(-75, 2);
    expect((xy[6] / 32767) * p.halfM).toBeCloseTo(30, 2);
    expect((xy[7] / 32767) * p.halfM).toBeCloseTo(-30, 2);
    // Centimetres above the low end of the height range; a point below it sits at zero.
    expect([...u16(p.z)]).toEqual([0, 250, 1000, 0]);
  });

  it('groups the classes as the phone does and scales brightness to the usual maximum', () => {
    const p = packPoints(set());
    expect(u8(p.cls).map((g) => CLASS_GROUPS[g])).toEqual(['ground', 'vegetation', 'buildings', 'noise']);
    expect(u8(p.int)).toEqual([0, 128, 255, 255]);
    expect(p.dataset).toBe('OK_Test_2017');
    expect(p.year).toBe(2017);
  });

  it('holds only base64 text, so it can sit in the page data', () => {
    const p = packPoints(set());
    for (const s of [p.xy, p.z, p.cls, p.int]) expect(s).toMatch(/^[A-Za-z0-9+/=]+$/);
  });

  it('carries no ground fields when the points have no terrain', () => {
    const p = packPoints(set());
    expect(p.gnd).toBeUndefined();
    expect(p.rel).toBeUndefined();
  });

  it('carries the ground flag, local relief in centimetres and the ground height range when there is terrain', () => {
    // A flat ground grid at 140 m with a tree standing 9 m over it.
    const xs: number[] = [], ys: number[] = [], zs: number[] = [], cs: number[] = [];
    for (let y = -10; y < 10; y++) for (let x = -10; x < 10; x++) { xs.push(x + 0.5); ys.push(y + 0.5); zs.push(140 + (x === 0 && y === 0 ? 0.6 : 0)); cs.push(2); }
    xs.push(4.5); ys.push(4.5); zs.push(149); cs.push(1);
    const q = set({ n: xs.length, x: Float32Array.from(xs), y: Float32Array.from(ys), z: Float32Array.from(zs), intensity: new Uint16Array(xs.length), cls: Uint8Array.from(cs), zMin: 140, zMax: 149 });
    q.terrain = terrainOf(q, { radiusM: 5 });
    const p = packPoints(q);
    const g = u8(p.gnd!);
    expect(g).toHaveLength(q.n);
    expect(g[0]).toBe(1);
    expect(g[q.n - 1]).toBe(0);
    const rel = new Int8Array(Buffer.from(p.rel!, 'base64'));
    expect(rel[10 * 20 + 10]).toBeGreaterThan(50);
    expect(Math.abs(rel[0])).toBeLessThan(10);
    expect(p.gLoM).toBeCloseTo(0, 1);
    expect(p.gHiM!).toBeLessThan(1);
    expect(p.seen).toBe(1);
  });
});

